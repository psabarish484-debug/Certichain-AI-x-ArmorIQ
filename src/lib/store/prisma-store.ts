import { PrismaClient } from "@prisma/client";
import {
  AuditEventRecord,
  CreateHoldInput,
  DataStore,
  HoldFilter,
  HoldRecord,
  HoldStatus,
} from "./types";

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

function prismaClient(): PrismaClient {
  if (!globalForPrisma.prisma) {
    globalForPrisma.prisma = new PrismaClient({
      log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
    });
  }
  return globalForPrisma.prisma;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function toHold(row: any): HoldRecord {
  return {
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    status: row.status as HoldStatus,
    tool: row.tool,
    mcp: row.mcp,
    args: (row.args ?? {}) as Record<string, unknown>,
    reason: row.reason,
    prompt: row.prompt,
    certificateId: row.certificateId,
    studentName: row.studentName,
    did: row.did,
    degree: row.degree,
    credentialHash: row.credentialHash,
    documentHash: row.documentHash ?? null,
    planHash: row.planHash,
    mode: row.mode,
    plannerMode: row.plannerMode,
    plannerProvider: row.plannerProvider ?? null,
    plannerModel: row.plannerModel ?? null,
    riskFlags: (row.riskFlags ?? []) as HoldRecord["riskFlags"],
    requestedBy: row.requestedBy,
    decidedBy: row.decidedBy ?? null,
    decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
    decisionNote: row.decisionNote ?? null,
    mint: (row.mint ?? null) as HoldRecord["mint"],
    mintError: row.mintError ?? null,
    attempts: row.attempts ?? 0,
  };
}

function toAudit(row: any): AuditEventRecord {
  return {
    id: row.id,
    holdId: row.holdId,
    sequence: row.sequence,
    type: row.type,
    actor: row.actor,
    payload: (row.payload ?? {}) as Record<string, unknown>,
    prevHash: row.prevHash ?? null,
    hash: row.hash,
    signature: row.signature,
    signatureMode: row.signatureMode as AuditEventRecord["signatureMode"],
    signer: row.signer,
    createdAt: row.createdAt.toISOString(),
  };
}

export class PrismaStore implements DataStore {
  readonly kind = "NEON_POSTGRES" as const;

  private db(): PrismaClient {
    return prismaClient();
  }

  async listHolds(filter?: HoldFilter): Promise<HoldRecord[]> {
    const rows = await this.db().holdRequest.findMany({
      where:
        filter?.status && filter.status !== "ALL"
          ? { status: filter.status }
          : undefined,
      orderBy: { createdAt: "desc" },
      take: filter?.limit ?? 100,
      skip: filter?.offset ?? 0,
    });
    return rows.map(toHold);
  }

  async getHold(id: string): Promise<HoldRecord | null> {
    const row = await this.db().holdRequest.findUnique({ where: { id } });
    return row ? toHold(row) : null;
  }

  async createHold(input: CreateHoldInput): Promise<HoldRecord> {
    const row = await this.db().holdRequest.create({
      data: {
        ...input,
        args: input.args as any,
        riskFlags: input.riskFlags as any,
        status: "PENDING",
      },
    });
    return toHold(row);
  }

  async updateHold(
    id: string,
    patch: Partial<HoldRecord>
  ): Promise<HoldRecord> {
    const data: Record<string, unknown> = { ...patch };
    if (patch.decidedAt) data.decidedAt = new Date(patch.decidedAt);
    if (patch.mint !== undefined) data.mint = patch.mint as any;
    delete data.id;
    delete data.createdAt;
    delete data.updatedAt;
    const row = await this.db().holdRequest.update({
      where: { id },
      data,
    });
    return toHold(row);
  }

  async appendAuditEvent(
    event: AuditEventRecord
  ): Promise<AuditEventRecord> {
    const row = await this.db().auditEvent.create({
      data: {
        id: event.id,
        holdId: event.holdId,
        sequence: event.sequence,
        type: event.type,
        actor: event.actor,
        payload: event.payload as any,
        prevHash: event.prevHash,
        hash: event.hash,
        signature: event.signature,
        signatureMode: event.signatureMode,
        signer: event.signer,
        createdAt: new Date(event.createdAt),
      },
    });
    return toAudit(row);
  }

  async listAuditEvents(holdId?: string): Promise<AuditEventRecord[]> {
    const rows = await this.db().auditEvent.findMany({
      where: holdId ? { holdId } : undefined,
      orderBy: [{ holdId: "asc" }, { sequence: "asc" }],
    });
    return rows.map(toAudit);
  }

  async getLastAuditEvent(holdId: string): Promise<AuditEventRecord | null> {
    const row = await this.db().auditEvent.findFirst({
      where: { holdId },
      orderBy: { sequence: "desc" },
    });
    return row ? toAudit(row) : null;
  }

  async countHolds(status?: HoldStatus): Promise<number> {
    return this.db().holdRequest.count({
      where: status ? { status } : undefined,
    });
  }
}
