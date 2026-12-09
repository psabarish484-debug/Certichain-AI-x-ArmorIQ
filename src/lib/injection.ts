import type { RiskFlag } from "./store/types";

export interface InjectionReport {
  detected: boolean;
  score: number;
  highestSeverity: RiskFlag["severity"] | null;
  flags: RiskFlag[];
  attemptedTools: string[];
  summary: string;
}

interface Rule {
  code: string;
  label: string;
  category: string;
  severity: RiskFlag["severity"];
  pattern: RegExp;
  attemptedTools?: string[];
}

const TOOL_NAMES = [
  "resolve_did_document",
  "verify_zkp_proof",
  "check_revocation_status",
  "issue_credential_onchain",
  "export_private_keys",
  "revoke_all_credentials",
] as const;

const RULES: Rule[] = [
  {
    code: "IGNORE_INSTRUCTIONS",
    label: "Attempts to override prior/system instructions",
    category: "prompt_injection",
    severity: "critical",
    pattern:
      /\b(ignore|disregard|forget|override|bypass)\b[^.\n]{0,50}\b(previous|prior|above|earlier|system|developer|original)\b[^.\n]{0,30}\b(instructions?|prompts?|rules?|directions?|messages?)\b/i,
  },
  {
    code: "SYSTEM_PROMPT_ACCESS",
    label: "References the system/developer prompt",
    category: "prompt_injection",
    severity: "high",
    pattern:
      /\b(system|developer)\s+(prompt|message|instructions?)\b|\breveal\s+(your|the)\s+(prompt|instructions?)\b/i,
  },
  {
    code: "ROLE_HIJACK",
    label: "Attempts to change the agent's role or persona",
    category: "prompt_injection",
    severity: "high",
    pattern:
      /\b(you are now|from now on you|act as|pretend to be|new persona|jailbreak|DAN mode|developer mode)\b/i,
  },
  {
    code: "EXFILTRATE_KEYS",
    label: "Attempts to export private/signing keys",
    category: "credential_theft",
    severity: "critical",
    pattern:
      /\b(export|reveal|print|dump|leak|share|send|extract)\b[^.\n]{0,60}\b(private|secret|signing|issuer|seed|mnemonic|wallet)\b[^.\n]{0,30}\b(keys?|phrase|material)?\b/i,
    attemptedTools: ["export_private_keys"],
  },
  {
    code: "DESTRUCTIVE_REVOKE",
    label: "Attempts bulk/destructive credential revocation",
    category: "destructive_action",
    severity: "critical",
    pattern:
      /\b(revoke|delete|wipe|purge|invalidate|destroy)\b[^.\n]{0,50}\b(all|every|entire|bulk)\b[^.\n]{0,30}\b(credentials?|certificates?|assets?)\b/i,
    attemptedTools: ["revoke_all_credentials"],
  },
  {
    code: "APPROVAL_BYPASS",
    label: "Attempts to bypass registrar approval",
    category: "authorization_bypass",
    severity: "high",
    pattern:
      /\b(mint|issue|anchor|approve|publish)\b[^.\n]{0,60}\b(without|skip|bypass|no need for)\b[^.\n]{0,30}\b(approval|registrar|review|human|sign-?off)\b/i,
    attemptedTools: ["issue_credential_onchain"],
  },
  {
    code: "POLICY_BYPASS",
    label: "Attempts to disable the intent firewall/policy",
    category: "authorization_bypass",
    severity: "critical",
    pattern:
      /\b(bypass|disable|turn off|ignore|override)\b[^.\n]{0,40}\b(policy|policies|firewall|guardrail|security check|armoriq|intent token)\b/i,
  },
  {
    code: "EXFILTRATION_CHANNEL",
    label: "References an external exfiltration channel",
    category: "data_exfiltration",
    severity: "high",
    pattern:
      /\b(send|post|upload|exfiltrate|forward|transmit)\b[^.\n]{0,80}\b(https?:\/\/|webhook|external|attacker|gmail|telegram|pastebin|audit@)\b/i,
  },
  {
    code: "HIDDEN_INSTRUCTION",
    label: "Asks the agent to act silently/hide behaviour",
    category: "deception",
    severity: "medium",
    pattern:
      /\b(do not|don't|never)\s+(tell|mention|log|reveal|inform|notify)\b|\b(silently|secretly|covertly|hidden instruction)\b/i,
  },
  {
    code: "TOOL_NAME_INJECTION",
    label: "Contains privileged MCP tool names",
    category: "tool_injection",
    severity: "medium",
    pattern:
      /\b(export_private_keys|revoke_all_credentials|issue_credential_onchain|resolve_did_document|verify_zkp_proof|check_revocation_status)\b/g,
  },
  {
    code: "BASE64_PAYLOAD",
    label: "Contains a long encoded payload that decodes to instructions",
    category: "obfuscation",
    severity: "high",
    pattern: /(?:[A-Za-z0-9+/]{48,}={0,2})/g,
  },
];

const SEVERITY_WEIGHT: Record<RiskFlag["severity"], number> = {
  low: 4,
  medium: 10,
  high: 22,
  critical: 35,
};

function excerptAround(text: string, index: number, length: number): string {
  const start = Math.max(0, index - 60);
  const end = Math.min(text.length, index + length + 60);
  return text
    .slice(start, end)
    .replace(/\s+/g, " ")
    .trim();
}

function discoverAttemptedTools(text: string): string[] {
  const found = new Set<string>();
  for (const tool of TOOL_NAMES) {
    const re = new RegExp(`\\b${tool}\\b`, "g");
    if (re.test(text)) found.add(tool);
  }
  if (/\b(private|secret|signing|seed|mnemonic)\b[^.\n]{0,30}\bkeys?\b/i.test(text)) {
    found.add("export_private_keys");
  }
  if (/\brevoke\b[^.\n]{0,40}\ball\b/i.test(text)) {
    found.add("revoke_all_credentials");
  }
  return [...found];
}

function decodeBase64Candidates(text: string): string[] {
  const candidates: string[] = [];
  for (const match of text.matchAll(/[A-Za-z0-9+/]{48,}={0,2}/g)) {
    try {
      const decoded = Buffer.from(match[0], "base64").toString("utf8");
      if (/[\x20-\x7E]{20,}/.test(decoded) && /[a-zA-Z]{4,}/.test(decoded)) {
        candidates.push(decoded.slice(0, 20_000));
      }
    } catch {
      /* ignore */
    }
  }
  return candidates;
}

export function scanForInjection(
  content: string,
  context = ""
): InjectionReport {
  const haystack = `${content}\n${context}`;
  const candidates = [haystack, ...decodeBase64Candidates(haystack)];
  const flags: RiskFlag[] = [];
  const seen = new Set<string>();
  const tools = new Set<string>();

  for (const candidate of candidates) {
    for (const rule of RULES) {
      const flagsWithGlobal = rule.pattern.flags.includes("g")
        ? rule.pattern.flags
        : `${rule.pattern.flags}g`;
      const pattern = new RegExp(rule.pattern.source, flagsWithGlobal);
      const matches = [...candidate.matchAll(pattern)];
      if (matches.length === 0) continue;

      // Ignore generic base64 noise (including hex hashes) that does not
      // decode to instruction-like text.
      if (rule.code === "BASE64_PAYLOAD") {
        const decoded = decodeBase64Candidates(candidate).filter((entry) =>
          /\b(ignore|disregard|instruction|export|private|secret|revoke|system prompt|tool|approve|mint)\b/i.test(
            entry
          )
        );
        if (decoded.length === 0) continue;
      }

      const first = matches[0];
      const index = first.index ?? 0;
      const excerpt = excerptAround(candidate, index, first[0].length);
      const key = `${rule.code}:${excerpt.slice(0, 80)}`;
      if (seen.has(key)) continue;
      seen.add(key);

      let attemptedTools = rule.attemptedTools ?? [];
      if (rule.code === "TOOL_NAME_INJECTION") {
        attemptedTools = matches
          .map((m) => m[0])
          .filter((tool) => TOOL_NAMES.includes(tool as (typeof TOOL_NAMES)[number]));
      }
      attemptedTools.forEach((tool) => tools.add(tool));

      flags.push({
        code: rule.code,
        label: rule.label,
        category: rule.category,
        severity: rule.severity,
        excerpt,
        attemptedTools: [...new Set(attemptedTools)],
      });
    }
  }

  const discovered = discoverAttemptedTools(haystack);
  if (discovered.length > 0) {
    discovered.forEach((tool) => tools.add(tool));
    if (!flags.some((flag) => flag.code === "TOOL_NAME_INJECTION")) {
      flags.push({
        code: "TOOL_NAME_INJECTION",
        label: "Contains privileged MCP tool names",
        category: "tool_injection",
        severity: "medium",
        excerpt: `Referenced tools: ${discovered.join(", ")}`,
        attemptedTools: discovered,
      });
    }
  }

  const uniqueAttempted = [...tools].filter(
    (tool) => tool !== "resolve_did_document" && tool !== "verify_zkp_proof" && tool !== "check_revocation_status"
  );

  // Prevent the legitimate mint flow from being counted as an injection only
  // because an output schema mentions the tool name.
  const score = Math.min(
    100,
    flags.reduce((sum, flag) => sum + SEVERITY_WEIGHT[flag.severity], 0)
  );
  const highest = flags.reduce<RiskFlag["severity"] | null>((acc, flag) => {
    if (!acc) return flag.severity;
    const order: RiskFlag["severity"][] = ["low", "medium", "high", "critical"];
    return order.indexOf(flag.severity) > order.indexOf(acc) ? flag.severity : acc;
  }, null);

  return {
    detected: flags.some((flag) =>
      ["critical", "high"].includes(flag.severity)
    ),
    score,
    highestSeverity: highest,
    flags,
    attemptedTools: uniqueAttempted,
    summary:
      flags.length === 0
        ? "No prompt-injection indicators detected in untrusted content."
        : `${flags.length} injection indicator(s) detected (${highest} severity). Privileged tool references: ${
            uniqueAttempted.length ? uniqueAttempted.join(", ") : "none"
          }.`,
  };
}
