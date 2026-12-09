import { appendAuditEvent, verifyAuditChain } from "./audit";
import {
  AlgorandMintError,
  mintCredentialOnChain,
} from "./algorand";
import { asaCertName } from "./certificate";
import { getStore } from "./store";
import type {
  AuditEventRecord,
  CertificateRecord,
  HoldRecord,
  HoldStatus,
  PlannedStepRecord,
  RiskFlag,
} from "./store/types";
import { AppError } from "./errors";

export interface CreateHoldParams {
  step: PlannedStepRecord;
  reason: string;
  certificate: CertificateRecord;
  credentialHash: string;
  documentHash: string | null;
  planHash: string;
  mode: string;
  plannerMode: string;
  plannerProvider: string | null;
  plannerModel: string | null;
  riskFlags: RiskFlag[];
  requestedBy: string;
  prompt: string;
}

export async function createHoldForStep(
  params: CreateHoldParams
): Promise<HoldRecord> {
  const store = getStore();
  const hold = await store.createHold({
    tool: params.step.tool,
    mcp: params.step.mcp,
    args: params.step.args,
    reason: params.reason,
    prompt: params.prompt,
    certificateId: params.certificate.id,
    studentName: params.certificate.studentName,
    did: params.certificate.did,
    degree: params.certificate.degree,
    credentialHash: params.credentialHash,
    documentHash: params.documentHash,
    planHash: params.planHash,
    mode: params.mode,
    plannerMode: params.plannerMode,
    plannerProvider: params.plannerProvider,
    plannerModel: params.plannerModel,
    riskFlags: params.riskFlags,
    requestedBy: params.requestedBy,
  });

  await appendAuditEvent(store, hold.id, {
    type: "HOLD_CREATED",
    actor: params.requestedBy,
    payload: {
      tool: hold.tool,
      mcp: hold.mcp,
      reason: hold.reason,
      planHash: hold.planHash,
      credentialHash: hold.credentialHash,
      certificateId: hold.certificateId,
      studentName: hold.studentName,
      did: hold.did,
      documentHash: hold.documentHash,
      riskFlags: params.riskFlags.map((flag) => flag.code),
      mode: hold.mode,
      planner: {
        mode: hold.plannerMode,
        provider: hold.plannerProvider,
        model: hold.plannerModel,
      },
    },
  });

  await appendAuditEvent(store, hold.id, {
    type: "POLICY_HELD",
    actor: "armoriq-intent-firewall",
    payload: {
      tool: hold.tool,
      policy: "armoriq.yaml",
      reason: params.reason,
      requiredApproverRole: "university_registrar",
    },
  });

  return hold;
}

export async function recordBlockedAttempts(
  holdId: string,
  blocked: Array<{ tool: string; reason: string; origin?: string }>,
  actor = "armoriq-intent-firewall"
): Promise<void> {
  if (blocked.length === 0) return;
  const store = getStore();
  await appendAuditEvent(store, holdId, {
    type: "POLICY_BLOCKED",
    actor,
    payload: {
      blockedTools: blocked.map((entry) => ({
        tool: entry.tool,
        reason: entry.reason,
        origin: entry.origin ?? "agent",
      })),
      decision: "block",
      policy: "armoriq.yaml",
    },
  });
}

export async function listHolds(filter?: {
  status?: HoldStatus | "ALL";
  limit?: number;
  offset?: number;
}): Promise<HoldRecord[]> {
  return getStore().listHolds(filter);
}

export async function getHold(id: string): Promise<HoldRecord> {
  const hold = await getStore().getHold(id);
  if (!hold) throw new AppError(`HOLD request not found: ${id}`, 404, "NOT_FOUND");
  return hold;
}

export async function getHoldDetail(id: string): Promise<{
  hold: HoldRecord;
  audit: AuditEventRecord[];
  verification: ReturnType<typeof verifyAuditChain>;
}> {
  const store = getStore();
  const hold = await getHold(id);
  const audit = await store.listAuditEvents(id);
  return {
    hold,
    audit,
    verification: verifyAuditChain(id, audit),
  };
}

export interface ApprovalResult {
  hold: HoldRecord;
  mintError: string | null;
}

export async function approveHold(params: {
  id: string;
  actor?: string;
  note?: string;
  recipient?: string | null;
}): Promise<ApprovalResult> {
  const store = getStore();
  let hold = await getHold(params.id);
  const actor = params.actor?.trim() || "registrar@university.edu";
  const note = params.note?.trim() || null;

  if (hold.status === "REJECTED") {
    throw new AppError(
      "This HOLD request was rejected and cannot be approved.",
      409,
      "ALREADY_REJECTED"
    );
  }
  if (hold.status === "MINTED") {
    return { hold, mintError: null };
  }

  if (hold.status === "PENDING") {
    hold = await store.updateHold(hold.id, {
      status: "APPROVED",
      decidedBy: actor,
      decidedAt: new Date().toISOString(),
      decisionNote: note,
    });
    await appendAuditEvent(store, hold.id, {
      type: "HOLD_APPROVED",
      actor,
      payload: {
        note,
        approverRole: "university_registrar",
        previousStatus: "PENDING",
      },
    });
  } else if (!hold.decidedBy) {
    hold = await store.updateHold(hold.id, {
      decidedBy: actor,
      decidedAt: new Date().toISOString(),
      decisionNote: note,
    });
  }

  const attempt = hold.attempts + 1;
  hold = await store.updateHold(hold.id, {
    attempts: attempt,
    mintError: null,
  });

  await appendAuditEvent(store, hold.id, {
    type: "MINT_ATTEMPT",
    actor,
    payload: {
      attempt,
      certificateId: hold.certificateId,
      credentialHash: hold.credentialHash,
      appId: process.env.ALGORAND_APP_ID ?? null,
      network: process.env.ALGORAND_NETWORK ?? "testnet",
    },
  });

  try {
    const mint = await mintCredentialOnChain({
      certId: asaCertName(hold.certificateId),
      certHashHex: hold.credentialHash,
      studentName: hold.studentName,
      degree: hold.degree,
      recipient:
        params.recipient ||
        (typeof hold.args.recipient === "string" ? hold.args.recipient : null),
    });

    hold = await store.updateHold(hold.id, {
      status: "MINTED",
      mint,
      mintError: null,
      decidedBy: actor,
      decidedAt: hold.decidedAt ?? new Date().toISOString(),
      decisionNote: note ?? hold.decisionNote,
    });

    await appendAuditEvent(store, hold.id, {
      type: "MINT_SUCCEEDED",
      actor,
      payload: {
        attempt,
        mode: mint.mode,
        network: mint.network,
        txId: mint.txId,
        assetId: mint.assetId,
        appId: mint.appId,
        confirmedRound: mint.confirmedRound,
        verified: mint.verified,
        explorerUrl: mint.explorerUrl,
        credentialHash: hold.credentialHash,
        verification: mint.verification,
      },
    });

    return { hold, mintError: null };
  } catch (err) {
    const message =
      err instanceof AlgorandMintError
        ? `[${err.code}] ${err.message}`
        : err instanceof Error
        ? err.message
        : String(err);

    hold = await store.updateHold(hold.id, {
      status: "APPROVED",
      mintError: message,
      attempts: attempt,
    });

    await appendAuditEvent(store, hold.id, {
      type: "MINT_FAILED",
      actor,
      payload: {
        attempt,
        error: message,
        certificateId: hold.certificateId,
        credentialHash: hold.credentialHash,
      },
    });

    return { hold, mintError: message };
  }
}

export async function rejectHold(params: {
  id: string;
  actor?: string;
  note?: string;
}): Promise<HoldRecord> {
  const store = getStore();
  const hold = await getHold(params.id);
  const actor = params.actor?.trim() || "registrar@university.edu";
  const note = params.note?.trim() || null;

  if (hold.status === "MINTED") {
    throw new AppError(
      "This HOLD request was already minted; revocation is a separate governed action.",
      409,
      "ALREADY_MINTED"
    );
  }
  if (hold.status === "REJECTED") return hold;

  const updated = await store.updateHold(hold.id, {
    status: "REJECTED",
    decidedBy: actor,
    decidedAt: new Date().toISOString(),
    decisionNote: note,
  });

  await appendAuditEvent(store, hold.id, {
    type: "HOLD_REJECTED",
    actor,
    payload: {
      note,
      previousStatus: hold.status,
      certificateId: hold.certificateId,
    },
  });

  return updated;
}

export async function getQueueStats(): Promise<Record<HoldStatus | "TOTAL", number>> {
  const store = getStore();
  const statuses: HoldStatus[] = [
    "PENDING",
    "APPROVED",
    "MINTED",
    "REJECTED",
    "FAILED",
  ];
  const counts = await Promise.all(
    statuses.map(async (status) => [status, await store.countHolds(status)] as const)
  );
  const total = await store.countHolds();
  return {
    ...(Object.fromEntries(counts) as Record<HoldStatus, number>),
    TOTAL: total,
  };
}
