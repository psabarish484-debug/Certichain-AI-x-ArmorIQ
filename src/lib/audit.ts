import crypto from "crypto";
import { getAlgorandSettings } from "./config";
import {
  AuditEventRecord,
  DataStore,
  HoldRecord,
} from "./store/types";

const DEFAULT_AUDIT_SECRET = "certichain-dev-audit-secret-change-me";

export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((entry) => stableStringify(entry)).join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys
    .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
    .join(",")}}`;
}

export function sha256Hex(input: string | Buffer): string {
  return crypto.createHash("sha256").update(input).digest("hex");
}

export function credentialHashOf(payload: unknown): string {
  return sha256Hex(stableStringify(payload));
}

interface SignatureResult {
  signature: string;
  signatureMode: AuditEventRecord["signatureMode"];
  signer: string;
}

function signHash(hash: string): SignatureResult {
  const algo = getAlgorandSettings();

  if (algo.mnemonic) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const algosdk = require("algosdk");
      const account = algosdk.mnemonicToSecretKey(algo.mnemonic);
      const signature = algosdk.signBytes(
        new Uint8Array(Buffer.from(hash, "utf8")),
        account.sk
      );
      return {
        signature: Buffer.from(signature).toString("base64"),
        signatureMode: "ALGORAND_ED25519",
        signer: account.addr.toString(),
      };
    } catch {
      // Fall through to HMAC if the configured mnemonic is invalid.
    }
  }

  const secret = process.env.AUDIT_SECRET?.trim() || DEFAULT_AUDIT_SECRET;
  return {
    signature: crypto
      .createHmac("sha256", secret)
      .update(hash)
      .digest("base64"),
    signatureMode: "HMAC_SHA256",
    signer: "hmac-sha256",
  };
}

function verifyHashSignature(event: AuditEventRecord): boolean {
  try {
    if (event.signatureMode === "ALGORAND_ED25519") {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const algosdk = require("algosdk");
      return algosdk.verifyBytes(
        new Uint8Array(Buffer.from(event.hash, "utf8")),
        new Uint8Array(Buffer.from(event.signature, "base64")),
        event.signer
      );
    }
    const secret = process.env.AUDIT_SECRET?.trim() || DEFAULT_AUDIT_SECRET;
    const expected = crypto
      .createHmac("sha256", secret)
      .update(event.hash)
      .digest("base64");
    return crypto.timingSafeEqual(
      Buffer.from(expected),
      Buffer.from(event.signature)
    );
  } catch {
    return false;
  }
}

function eventHashInput(
  event: Pick<
    AuditEventRecord,
    "holdId" | "sequence" | "type" | "actor" | "payload" | "prevHash" | "createdAt"
  >
): string {
  return stableStringify({
    holdId: event.holdId,
    sequence: event.sequence,
    type: event.type,
    actor: event.actor,
    payload: event.payload,
    prevHash: event.prevHash,
    createdAt: event.createdAt,
  });
}

export async function appendAuditEvent(
  store: DataStore,
  holdId: string,
  input: {
    type: string;
    actor: string;
    payload?: Record<string, unknown>;
    createdAt?: string;
  }
): Promise<AuditEventRecord> {
  let last = await store.getLastAuditEvent(holdId);
  const sequence = (last?.sequence ?? 0) + 1;
  const createdAt = input.createdAt ?? new Date().toISOString();
  const prevHash = last?.hash ?? null;
  const payload = input.payload ?? {};

  const hash = sha256Hex(
    eventHashInput({
      holdId,
      sequence,
      type: input.type,
      actor: input.actor,
      payload,
      prevHash,
      createdAt,
    })
  );
  const signed = signHash(hash);

  const event: AuditEventRecord = {
    id: `audit_${crypto.randomUUID()}`,
    holdId,
    sequence,
    type: input.type,
    actor: input.actor,
    payload,
    prevHash,
    hash,
    signature: signed.signature,
    signatureMode: signed.signatureMode,
    signer: signed.signer,
    createdAt,
  };

  try {
    return await store.appendAuditEvent(event);
  } catch (err) {
    // A concurrent writer may have taken this sequence. Retry once with the
    // fresh chain head.
    last = await store.getLastAuditEvent(holdId);
    const retrySequence = (last?.sequence ?? 0) + 1;
    if (retrySequence === sequence) throw err;
    const retryPrev = last?.hash ?? null;
    const retryHash = sha256Hex(
      eventHashInput({
        holdId,
        sequence: retrySequence,
        type: input.type,
        actor: input.actor,
        payload,
        prevHash: retryPrev,
        createdAt,
      })
    );
    const retrySigned = signHash(retryHash);
    return store.appendAuditEvent({
      ...event,
      sequence: retrySequence,
      prevHash: retryPrev,
      hash: retryHash,
      signature: retrySigned.signature,
      signatureMode: retrySigned.signatureMode,
      signer: retrySigned.signer,
    });
  }
}

export interface ChainVerification {
  holdId: string;
  valid: boolean;
  checkedEvents: number;
  headHash: string | null;
  brokenAtSequence: number | null;
  reason: string | null;
  signatures: AuditEventRecord["signatureMode"][];
}

export function verifyAuditChain(
  holdId: string,
  events: AuditEventRecord[]
): ChainVerification {
  const sorted = [...events].sort((a, b) => a.sequence - b.sequence);
  let prevHash: string | null = null;
  let expectedSequence = 1;
  const signatures = new Set<AuditEventRecord["signatureMode"]>();

  for (const event of sorted) {
    signatures.add(event.signatureMode);
    if (event.sequence !== expectedSequence) {
      return {
        holdId,
        valid: false,
        checkedEvents: sorted.length,
        headHash: sorted[sorted.length - 1]?.hash ?? null,
        brokenAtSequence: event.sequence,
        reason: `Expected audit sequence ${expectedSequence}, found ${event.sequence}`,
        signatures: Array.from(signatures),
      };
    }
    if (event.prevHash !== prevHash) {
      return {
        holdId,
        valid: false,
        checkedEvents: sorted.length,
        headHash: sorted[sorted.length - 1]?.hash ?? null,
        brokenAtSequence: event.sequence,
        reason: `prevHash mismatch at sequence ${event.sequence}`,
        signatures: Array.from(signatures),
      };
    }
    const recomputed = sha256Hex(
      eventHashInput({
        holdId: event.holdId,
        sequence: event.sequence,
        type: event.type,
        actor: event.actor,
        payload: event.payload,
        prevHash: event.prevHash,
        createdAt: event.createdAt,
      })
    );
    if (recomputed !== event.hash) {
      return {
        holdId,
        valid: false,
        checkedEvents: sorted.length,
        headHash: sorted[sorted.length - 1]?.hash ?? null,
        brokenAtSequence: event.sequence,
        reason: `Hash mismatch at sequence ${event.sequence}`,
        signatures: Array.from(signatures),
      };
    }
    if (!verifyHashSignature(event)) {
      return {
        holdId,
        valid: false,
        checkedEvents: sorted.length,
        headHash: sorted[sorted.length - 1]?.hash ?? null,
        brokenAtSequence: event.sequence,
        reason: `Signature invalid at sequence ${event.sequence}`,
        signatures: Array.from(signatures),
      };
    }
    prevHash = event.hash;
    expectedSequence += 1;
  }

  return {
    holdId,
    valid: true,
    checkedEvents: sorted.length,
    headHash: prevHash,
    brokenAtSequence: null,
    reason: null,
    signatures: Array.from(signatures),
  };
}

export async function verifyAllChains(store: DataStore): Promise<{
  valid: boolean;
  chains: ChainVerification[];
  events: AuditEventRecord[];
}> {
  const events = await store.listAuditEvents();
  const byHold = new Map<string, AuditEventRecord[]>();
  for (const event of events) {
    const list = byHold.get(event.holdId) ?? [];
    list.push(event);
    byHold.set(event.holdId, list);
  }
  const chains = [...byHold.entries()].map(([holdId, list]) =>
    verifyAuditChain(holdId, list)
  );
  return {
    valid: chains.every((chain) => chain.valid),
    chains,
    events,
  };
}

/** Hash of the credential fields used by the on-chain contract. */
export function computeCredentialHash(hold: HoldRecord): string {
  return credentialHashOf({
    certificateId: hold.certificateId,
    studentName: hold.studentName,
    did: hold.did,
    degree: hold.degree,
    credentialHash: hold.credentialHash || undefined,
  });
}
