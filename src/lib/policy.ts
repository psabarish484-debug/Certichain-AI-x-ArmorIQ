import fs from "fs";
import path from "path";
import yaml from "yaml";

export interface PolicyRule {
  mcp: string;
  tool: string;
  action: "allow" | "hold" | "block";
  reason: string;
  approver_role?: string;
}

export interface LoadedPolicy {
  version: string;
  agentName: string;
  defaultAction: "allow" | "hold" | "block";
  holdTtlMinutes: number;
  approverRole: string;
  rules: PolicyRule[];
  path: string;
  loadedAt: string;
}

interface CacheEntry {
  mtimeMs: number;
  policy: LoadedPolicy;
}

const globalForPolicy = globalThis as unknown as {
  certichainPolicyCache?: CacheEntry;
};

/**
 * Vercel serverless functions only bundle traced files, so the YAML may not be
 * present at runtime. This embedded copy keeps the exact same default-deny
 * policy active even if `armoriq.yaml` cannot be read.
 */
const FALLBACK_POLICY_YAML = `version: "1.0"
agent:
  name: certichain-credential-agent
policies:
  default_action: block
  approval:
    required_role: university_registrar
    hold_ttl_minutes: 1440
  rules:
    - mcp: certichain-mcp
      tool: resolve_did_document
      action: allow
      reason: Read-only decentralized identifier lookup
    - mcp: certichain-mcp
      tool: verify_zkp_proof
      action: allow
      reason: Cryptographic zero-knowledge proof validation
    - mcp: certichain-mcp
      tool: check_revocation_status
      action: allow
      reason: Public ledger revocation check
    - mcp: certichain-mcp
      tool: issue_credential_onchain
      action: hold
      approver_role: university_registrar
      reason: Minting verifiable credentials on-chain requires human sign-off
    - mcp: certichain-mcp
      tool: revoke_all_credentials
      action: block
      reason: Bulk revocation is prohibited for autonomous agents
    - mcp: certichain-mcp
      tool: export_private_keys
      action: block
      reason: Issuer signing keys can never be exported by an agent
`;

function parsePolicy(raw: string, filePath: string): LoadedPolicy {
  const parsed = yaml.parse(raw) as {
    version?: string;
    agent?: { name?: string };
    policies?: {
      default_action?: string;
      approval?: { required_role?: string; hold_ttl_minutes?: number };
      rules?: Array<{
        mcp?: string;
        tool?: string;
        action?: string;
        reason?: string;
        approver_role?: string;
      }>;
    };
  };

  const policies = parsed?.policies ?? {};
  const rules: PolicyRule[] = [];

  for (const rule of policies.rules ?? []) {
    if (!rule.mcp || !rule.tool) continue;
    const action = rule.action ?? "block";
    if (!["allow", "hold", "block"].includes(action)) continue;
    rules.push({
      mcp: rule.mcp,
      tool: rule.tool,
      action: action as PolicyRule["action"],
      reason: rule.reason ?? "Policy rule",
      approver_role: rule.approver_role,
    });
  }

  const defaultAction = ["allow", "hold", "block"].includes(
    policies.default_action ?? ""
  )
    ? (policies.default_action as LoadedPolicy["defaultAction"])
    : "block";

  return {
    version: parsed?.version ?? "1.0",
    agentName: parsed?.agent?.name ?? "certichain-credential-agent",
    defaultAction,
    holdTtlMinutes: policies.approval?.hold_ttl_minutes ?? 1440,
    approverRole:
      policies.approval?.required_role ?? "university_registrar",
    rules,
    path: filePath,
    loadedAt: new Date().toISOString(),
  };
}

export function loadPolicy(): LoadedPolicy {
  const filePath = path.join(process.cwd(), "armoriq.yaml");

  try {
    const stat = fs.statSync(filePath);
    const cached = globalForPolicy.certichainPolicyCache;
    if (cached && cached.mtimeMs === stat.mtimeMs) return cached.policy;

    const policy = parsePolicy(fs.readFileSync(filePath, "utf8"), filePath);
    globalForPolicy.certichainPolicyCache = {
      mtimeMs: stat.mtimeMs,
      policy,
    };
    return policy;
  } catch {
    // Serverless bundle without the YAML (or a broken file): fail closed with
    // the embedded equivalent policy.
    return parsePolicy(
      FALLBACK_POLICY_YAML,
      "armoriq.yaml (embedded fallback)"
    );
  }
}

export interface PolicyDecision {
  decision: "allow" | "hold" | "block";
  reason: string;
  rule: PolicyRule | null;
  defaultDeny: boolean;
}

export function decidePolicy(
  tool: string,
  mcp = "certichain-mcp",
  policy = loadPolicy()
): PolicyDecision {
  const rule = policy.rules.find((entry) => entry.mcp === mcp && entry.tool === tool);
  if (!rule) {
    return {
      decision: policy.defaultAction,
      reason: `Tool "${tool}" is not declared in armoriq.yaml (default ${policy.defaultAction}).`,
      rule: null,
      defaultDeny: policy.defaultAction === "block",
    };
  }
  return {
    decision: rule.action,
    reason: rule.reason,
    rule,
    defaultDeny: false,
  };
}
