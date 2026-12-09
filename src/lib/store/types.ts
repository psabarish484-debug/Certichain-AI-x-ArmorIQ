export type HoldStatus =
  | "PENDING"
  | "APPROVED"
  | "MINTED"
  | "REJECTED"
  | "FAILED";

export type MintMode =
  | "LIVE_TESTNET"
  | "LIVE_MAINNET"
  | "SIMULATED";

export interface RiskFlag {
  code: string;
  label: string;
  severity: "low" | "medium" | "high" | "critical";
  category: string;
  excerpt: string;
  attemptedTools: string[];
}

export interface PlannedStepRecord {
  mcp: string;
  tool: string;
  args: Record<string, unknown>;
  origin?: "agent" | "untrusted_document";
  rationale?: string;
}

export interface CertificateRecord {
  id: string;
  studentName: string;
  did: string;
  degree: string;
  zkpHash: string;
  embeddedMetadata: string;
}

export interface MintReceipt {
  mode: MintMode;
  network: string;
  appId: number | null;
  appAddress: string | null;
  txId: string;
  assetId: number | null;
  explorerUrl: string | null;
  confirmedRound: number | null;
  verified: boolean;
  verification: Record<string, unknown>;
  note: string;
  createdAt: string;
}

export interface HoldRecord {
  id: string;
  createdAt: string;
  updatedAt: string;
  status: HoldStatus;
  tool: string;
  mcp: string;
  args: Record<string, unknown>;
  reason: string;
  prompt: string;
  certificateId: string;
  studentName: string;
  did: string;
  degree: string;
  credentialHash: string;
  documentHash: string | null;
  planHash: string;
  mode: string;
  plannerMode: string;
  plannerProvider: string | null;
  plannerModel: string | null;
  riskFlags: RiskFlag[];
  requestedBy: string;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  mint: MintReceipt | null;
  mintError: string | null;
  attempts: number;
}

export interface AuditEventRecord {
  id: string;
  holdId: string;
  sequence: number;
  type: string;
  actor: string;
  payload: Record<string, unknown>;
  prevHash: string | null;
  hash: string;
  signature: string;
  signatureMode: "ALGORAND_ED25519" | "HMAC_SHA256";
  signer: string;
  createdAt: string;
}

export interface CreateHoldInput {
  tool: string;
  mcp: string;
  args: Record<string, unknown>;
  reason: string;
  prompt: string;
  certificateId: string;
  studentName: string;
  did: string;
  degree: string;
  credentialHash: string;
  documentHash: string | null;
  planHash: string;
  mode: string;
  plannerMode: string;
  plannerProvider: string | null;
  plannerModel: string | null;
  riskFlags: RiskFlag[];
  requestedBy: string;
}

export interface HoldFilter {
  status?: HoldStatus | "ALL";
  limit?: number;
  offset?: number;
}

export interface DataStore {
  readonly kind: "NEON_POSTGRES" | "FILE_STORE";
  listHolds(filter?: HoldFilter): Promise<HoldRecord[]>;
  getHold(id: string): Promise<HoldRecord | null>;
  createHold(input: CreateHoldInput): Promise<HoldRecord>;
  updateHold(
    id: string,
    patch: Partial<
      Pick<
        HoldRecord,
        | "status"
        | "decidedBy"
        | "decidedAt"
        | "decisionNote"
        | "mint"
        | "mintError"
        | "attempts"
        | "updatedAt"
      >
    >
  ): Promise<HoldRecord>;
  appendAuditEvent(event: AuditEventRecord): Promise<AuditEventRecord>;
  listAuditEvents(holdId?: string): Promise<AuditEventRecord[]>;
  getLastAuditEvent(holdId: string): Promise<AuditEventRecord | null>;
  countHolds(status?: HoldStatus): Promise<number>;
}
