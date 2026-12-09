import { DataStore } from "./types";
import { FileStore } from "./file-store";

const globalForStore = globalThis as unknown as {
  certichainStore?: DataStore;
};

/**
 * Neon PostgreSQL via Prisma when DATABASE_URL is configured, otherwise a
 * durable local JSON store so the demo runs with zero infrastructure.
 */
export function getStore(): DataStore {
  if (globalForStore.certichainStore) return globalForStore.certichainStore;

  // Dynamic import keeps Prisma out of the module graph when the demo is
  // running in file-store mode (and avoids connecting during builds).
  if (process.env.DATABASE_URL?.trim()) {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { PrismaStore } = require("./prisma-store") as typeof import("./prisma-store");
    globalForStore.certichainStore = new PrismaStore();
  } else {
    globalForStore.certichainStore = new FileStore();
  }

  return globalForStore.certichainStore;
}

export * from "./types";
