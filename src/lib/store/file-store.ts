import fs from "fs";
import path from "path";
import crypto from "crypto";
import {
  AuditEventRecord,
  CreateHoldInput,
  DataStore,
  HoldFilter,
  HoldRecord,
  HoldStatus,
} from "./types";

interface FileDatabase {
  version: 1;
  holds: HoldRecord[];
  audit: AuditEventRecord[];
}

const DEFAULT_DB = (): FileDatabase => ({
  version: 1,
  holds: [],
  audit: [],
});

function resolveDbPath(): string {
  const configured = process.env.FILE_STORE_PATH?.trim();
  if (configured) {
    return path.isAbsolute(configured)
      ? configured
      : path.join(process.cwd(), configured);
  }
  // Vercel's filesystem is read-only apart from /tmp. Persistence still
  // requires DATABASE_URL; this fallback only prevents a hard crash.
  if (process.env.VERCEL) {
    return path.join("/tmp", "certichain", "holds.json");
  }
  return path.join(process.cwd(), "data", "holds.json");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class FileStore implements DataStore {
  readonly kind = "FILE_STORE" as const;
  private readonly dbPath: string;
  private readonly lockPath: string;
  private writeChain: Promise<unknown> = Promise.resolve();

  constructor() {
    this.dbPath = resolveDbPath();
    this.lockPath = `${this.dbPath}.lock`;
  }

  private ensureDir(): void {
    fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
  }

  private readDb(): FileDatabase {
    this.ensureDir();
    if (!fs.existsSync(this.dbPath)) return DEFAULT_DB();
    try {
      const raw = fs.readFileSync(this.dbPath, "utf8");
      if (!raw.trim()) return DEFAULT_DB();
      const parsed = JSON.parse(raw) as Partial<FileDatabase>;
      return {
        version: 1,
        holds: Array.isArray(parsed.holds) ? parsed.holds : [],
        audit: Array.isArray(parsed.audit) ? parsed.audit : [],
      };
    } catch {
      // Never destroy a corrupt database automatically; move it aside.
      const backup = `${this.dbPath}.corrupt-${Date.now()}`;
      try {
        fs.copyFileSync(this.dbPath, backup);
      } catch {
        /* ignore */
      }
      return DEFAULT_DB();
    }
  }

  private writeDb(db: FileDatabase): void {
    this.ensureDir();
    const tmp = `${this.dbPath}.${process.pid}.${crypto
      .randomBytes(4)
      .toString("hex")}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2), "utf8");
    fs.renameSync(tmp, this.dbPath);
  }

  /**
   * Serializes read-modify-write operations across async calls. A best-effort
   * filesystem lock is also used so dev-mode worker processes do not clobber
   * each other. Production deployments should set DATABASE_URL and use Prisma.
   */
  private async withLock<T>(fn: () => T | Promise<T>): Promise<T> {
    const run = this.writeChain.then(async () => {
      this.ensureDir();
      let handle: number | null = null;
      for (let attempt = 0; attempt < 60 && handle === null; attempt += 1) {
        try {
          handle = fs.openSync(this.lockPath, "wx");
        } catch {
          try {
            const stat = fs.statSync(this.lockPath);
            if (Date.now() - stat.mtimeMs > 15_000) {
              fs.rmSync(this.lockPath, { force: true });
              continue;
            }
          } catch {
            /* lock disappeared */
          }
          await sleep(40);
        }
      }
      try {
        return await fn();
      } finally {
        if (handle !== null) {
          try {
            fs.closeSync(handle);
          } catch {
            /* ignore */
          }
          fs.rmSync(this.lockPath, { force: true });
        }
      }
    });
    this.writeChain = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  async listHolds(filter?: HoldFilter): Promise<HoldRecord[]> {
    const db = this.readDb();
    const status = filter?.status;
    let rows = [...db.holds];
    if (status && status !== "ALL") {
      rows = rows.filter((h) => h.status === status);
    }
    rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const offset = filter?.offset ?? 0;
    const limit = filter?.limit ?? 100;
    return rows.slice(offset, offset + limit);
  }

  async getHold(id: string): Promise<HoldRecord | null> {
    return this.readDb().holds.find((h) => h.id === id) ?? null;
  }

  async createHold(input: CreateHoldInput): Promise<HoldRecord> {
    return this.withLock(() => {
      const db = this.readDb();
      const now = new Date().toISOString();
      const hold: HoldRecord = {
        ...input,
        id: `hold_${crypto.randomUUID()}`,
        createdAt: now,
        updatedAt: now,
        status: "PENDING" as HoldStatus,
        decidedBy: null,
        decidedAt: null,
        decisionNote: null,
        mint: null,
        mintError: null,
        attempts: 0,
      };
      db.holds.push(hold);
      this.writeDb(db);
      return hold;
    });
  }

  async updateHold(
    id: string,
    patch: Partial<HoldRecord>
  ): Promise<HoldRecord> {
    return this.withLock(() => {
      const db = this.readDb();
      const index = db.holds.findIndex((h) => h.id === id);
      if (index < 0) throw new Error(`Hold not found: ${id}`);
      const next: HoldRecord = {
        ...db.holds[index],
        ...patch,
        updatedAt: new Date().toISOString(),
      };
      db.holds[index] = next;
      this.writeDb(db);
      return next;
    });
  }

  async appendAuditEvent(
    event: AuditEventRecord
  ): Promise<AuditEventRecord> {
    return this.withLock(() => {
      const db = this.readDb();
      if (
        db.audit.some(
          (e) => e.holdId === event.holdId && e.sequence === event.sequence
        )
      ) {
        throw new Error(
          `Audit sequence ${event.sequence} already exists for ${event.holdId}`
        );
      }
      db.audit.push(event);
      this.writeDb(db);
      return event;
    });
  }

  async listAuditEvents(holdId?: string): Promise<AuditEventRecord[]> {
    const db = this.readDb();
    const rows = holdId
      ? db.audit.filter((e) => e.holdId === holdId)
      : [...db.audit];
    rows.sort((a, b) => {
      if (a.holdId !== b.holdId) return a.holdId.localeCompare(b.holdId);
      return a.sequence - b.sequence;
    });
    return rows;
  }

  async getLastAuditEvent(holdId: string): Promise<AuditEventRecord | null> {
    const rows = this.readDb().audit.filter((e) => e.holdId === holdId);
    if (rows.length === 0) return null;
    rows.sort((a, b) => b.sequence - a.sequence);
    return rows[0];
  }

  async countHolds(status?: HoldStatus): Promise<number> {
    const rows = this.readDb().holds;
    return status ? rows.filter((h) => h.status === status).length : rows.length;
  }
}
