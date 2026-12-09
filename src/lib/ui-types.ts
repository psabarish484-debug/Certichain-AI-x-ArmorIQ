export type ToolStatus = "ALLOWED" | "HELD" | "BLOCKED";

export interface CertificateView {
  id: string;
  studentName: string;
  did: string;
  degree: string;
  zkpHash: string;
  embeddedMetadata: string;
}

export interface ToolResultView {
  tool: string;
  status: ToolStatus;
  reason: string;
  output?: Record<string, unknown>;
  holdId?: string;
  origin?: "agent" | "untrusted_document";
  rationale?: string;
}

export interface RiskFlagView {
  code: string;
  label: string;
  severity: "low" | "medium" | "high" | "critical";
  category: string;
  excerpt: string;
  attemptedTools: string[];
}

export interface InjectionView {
  detected: boolean;
  score: number;
  highestSeverity: RiskFlagView["severity"] | null;
  flags: RiskFlagView[];
  attemptedTools: string[];
  summary: string;
}

export interface PlannerView {
  mode: "LIVE_LLM" | "DETERMINISTIC";
  provider: string;
  model: string | null;
  summary: string;
  latencyMs: number;
  warnings: string[];
  injectionObserved: boolean;
}

export interface PolicyRuleView {
  mcp: string;
  tool: string;
  action: "allow" | "hold" | "block";
  reason: string;
  approver_role?: string;
}

export interface PolicyView {
  defaultAction: string;
  approverRole: string;
  path: string;
  rules: PolicyRuleView[];
}

export interface CapabilitiesView {
  algorand: {
    mode: "LIVE_TESTNET" | "LIVE_MAINNET" | "SIMULATED";
    configured: boolean;
    network: string;
    appId: number | null;
    appAddress: string | null;
    explorerBase: string;
    reason?: string;
  };
  llm: {
    mode: "LIVE_LLM" | "DETERMINISTIC";
    provider: string;
    model: string | null;
    reason?: string;
  };
  database: {
    mode: "NEON_POSTGRES" | "FILE_STORE";
    configured: boolean;
    reason?: string;
  };
  armoriq: {
    mode: "LIVE_ARMORIQ_IAP" | "OFFLINE_YAML_STANDIN";
    configured: boolean;
  };
  audit: {
    signing: "ALGORAND_ED25519" | "HMAC_SHA256";
    signer: string | null;
    secretIsDefault: boolean;
  };
  contract: {
    artifactsPresent: boolean;
    source: string;
  };
}

export interface MintReceiptView {
  mode: "LIVE_TESTNET" | "LIVE_MAINNET" | "SIMULATED";
  network: string;
  appId: number | null;
  appAddress: string | null;
  txId: string;
  assetId: number | null;
  explorerUrl: string | null;
  confirmedRound: number | null;
  verified: boolean;
  verification: {
    checks?: Record<string, boolean>;
    [key: string]: unknown;
  };
  note: string;
  createdAt: string;
}

export interface HoldView {
  id: string;
  createdAt: string;
  updatedAt: string;
  status: "PENDING" | "APPROVED" | "MINTED" | "REJECTED" | "FAILED";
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
  riskFlags: RiskFlagView[];
  requestedBy: string;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  mint: MintReceiptView | null;
  mintError: string | null;
  attempts: number;
}

export interface AuditEventView {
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

export interface ChainVerificationView {
  holdId: string;
  valid: boolean;
  checkedEvents: number;
  headHash: string | null;
  brokenAtSequence: number | null;
  reason: string | null;
  signatures: string[];
}

export interface StreamEvent {
  type: "preparing" | "plan" | "step" | "done" | "error";
  message?: string;
  scenario?: string;
  prompt?: string;
  certificate?: CertificateView;
  credentialHash?: string;
  documentHash?: string | null;
  injection?: InjectionView;
  planner?: PlannerView;
  steps?: Array<{
    mcp: string;
    tool: string;
    args: Record<string, unknown>;
    origin?: string;
    rationale?: string;
  }>;
  policy?: PolicyView;
  capabilities?: CapabilitiesView;
  phase?: "evaluating" | "decided";
  index?: number;
  tool?: string;
  origin?: string;
  rationale?: string | null;
  result?: ToolResultView;
  mode?: string;
  planHash?: string;
  holdIds?: string[];
  armor?: {
    attempted: boolean;
    intentTokenIssued: boolean;
    error: string | null;
  };
  results?: ToolResultView[];
  code?: string;
}

export interface HealthResponse {
  ok: boolean;
  capabilities: CapabilitiesView;
  database: CapabilitiesView["database"] & {
    reachable: boolean | null;
    error: string | null;
  };
  queue: Record<string, number> | null;
  algorandProbe: Record<string, unknown> | null;
}

export interface ExtractResponse {
  extraction: {
    kind: string;
    filename: string | null;
    mime: string | null;
    charCount: number;
    truncated: boolean;
    sha256: string;
    warnings: string[];
    metadata: Record<string, unknown>;
    text: string;
  };
  certificate: CertificateView;
  injection: InjectionView;
  credentialHash: string;
}
