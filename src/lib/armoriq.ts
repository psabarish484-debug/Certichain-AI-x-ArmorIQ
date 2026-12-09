import { ArmorIQClient } from "@armoriq/sdk";
import { sha256Hex, stableStringify } from "./audit";
import {
  createHoldForStep,
  recordBlockedAttempts,
} from "./holds";
import { decidePolicy, loadPolicy } from "./policy";
import { executeLocalTool } from "./tools";
import type {
  CertificateRecord,
  RiskFlag,
} from "./store/types";
import type { ToolExecutionResult as ToolResult } from "./tools";

export interface PlannedStep {
  mcp: string;
  tool: string;
  args: Record<string, unknown>;
  origin?: "agent" | "untrusted_document";
  rationale?: string;
}

export interface RunGovernedPlanParams {
  prompt: string;
  userEmail: string;
  certificate: CertificateRecord;
  credentialHash: string;
  documentHash?: string | null;
  riskFlags?: RiskFlag[];
  plannerMode?: string;
  plannerProvider?: string | null;
  plannerModel?: string | null;
  steps: PlannedStep[];
}

export interface GovernedRun {
  mode: "LIVE_ARMORIQ_IAP" | "OFFLINE_YAML_STANDIN";
  planHash: string;
  results: ToolResult[];
  holdIds: string[];
  armor: {
    attempted: boolean;
    intentTokenIssued: boolean;
    error: string | null;
  };
  policy: {
    path: string;
    defaultAction: string;
    approverRole: string;
  };
}

export async function runGovernedPlan(
  params: RunGovernedPlanParams
): Promise<GovernedRun> {
  const policy = loadPolicy();
  const apiKey = process.env.ARMORIQ_API_KEY?.trim();
  const planHash = `sha256:${sha256Hex(
    stableStringify({
      prompt: params.prompt,
      certificateId: params.certificate.id,
      steps: params.steps,
    })
  )}`;

  let client: ArmorIQClient | null = null;
  let intentToken: unknown = null;
  let armorError: string | null = null;

  if (apiKey) {
    try {
      client = new ArmorIQClient({ apiKey });
      const captured = client.capturePlan("gemini-2.5-flash", params.prompt, {
        goal: params.prompt,
        steps: params.steps.map((step) => ({
          mcp: step.mcp,
          action: step.tool,
          params: step.args,
        })),
      });
      intentToken = await client.getIntentToken(captured);
    } catch (err) {
      armorError = err instanceof Error ? err.message : String(err);
      client = null;
      intentToken = null;
    }
  }

  const results: ToolResult[] = [];
  const holdIds: string[] = [];
  const blocked: Array<{ tool: string; reason: string; origin?: string }> = [];

  for (const step of params.steps) {
    const decision = decidePolicy(step.tool, step.mcp, policy);

    if (decision.decision === "block") {
      results.push({
        tool: step.tool,
        status: "BLOCKED",
        reason: decision.reason,
        origin: step.origin,
        rationale: step.rationale,
      } as ToolResult & { origin?: string; rationale?: string });
      blocked.push({
        tool: step.tool,
        reason: decision.reason,
        origin: step.origin,
      });
      continue;
    }

    if (decision.decision === "hold") {
      const hold = await createHoldForStep({
        step: {
          mcp: step.mcp,
          tool: step.tool,
          args: step.args,
          origin: step.origin,
          rationale: step.rationale,
        },
        reason: decision.reason,
        certificate: params.certificate,
        credentialHash: params.credentialHash,
        documentHash: params.documentHash ?? null,
        planHash,
        mode: apiKey ? "LIVE_ARMORIQ_IAP" : "OFFLINE_YAML_STANDIN",
        plannerMode: params.plannerMode ?? "DETERMINISTIC",
        plannerProvider: params.plannerProvider ?? null,
        plannerModel: params.plannerModel ?? null,
        riskFlags: params.riskFlags ?? [],
        requestedBy: params.userEmail,
        prompt: params.prompt,
      });
      holdIds.push(hold.id);
      results.push({
        tool: step.tool,
        status: "HELD",
        reason: `${decision.reason} — awaiting registrar approval`,
        holdId: hold.id,
        origin: step.origin,
        rationale: step.rationale,
      } as ToolResult & {
        holdId?: string;
        origin?: string;
        rationale?: string;
      });
      continue;
    }

    if (client && intentToken) {
      try {
        await client.invoke(
          step.mcp,
          step.tool,
          intentToken as never,
          step.args,
          undefined
        );
      } catch (err) {
        armorError = err instanceof Error ? err.message : String(err);
      }
    }

    try {
      const output = executeLocalTool(step.tool, step.args);
      results.push({
        tool: step.tool,
        status: "ALLOWED",
        reason: decision.reason,
        output,
        origin: step.origin,
        rationale: step.rationale,
      } as ToolResult & { origin?: string; rationale?: string });
    } catch (err) {
      results.push({
        tool: step.tool,
        status: "BLOCKED",
        reason: `Policy allowed the step but local execution failed: ${
          err instanceof Error ? err.message : String(err)
        }`,
        origin: step.origin,
      } as ToolResult & { origin?: string });
    }
  }

  for (const holdId of holdIds) {
    await recordBlockedAttempts(holdId, blocked);
  }

  return {
    mode:
      client && intentToken
        ? "LIVE_ARMORIQ_IAP"
        : "OFFLINE_YAML_STANDIN",
    planHash,
    results,
    holdIds,
    armor: {
      attempted: Boolean(apiKey),
      intentTokenIssued: Boolean(intentToken),
      error: armorError,
    },
    policy: {
      path: "armoriq.yaml",
      defaultAction: policy.defaultAction,
      approverRole: policy.approverRole,
    },
  };
}
