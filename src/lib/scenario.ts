import { runGovernedPlan, PlannedStep } from "./armoriq";
import {
  certificateCredentialHash,
  certificateFromHints,
  normalizeUploadedCertificate,
  SAMPLE_CERTIFICATES,
  SAMPLE_INJECTION_TEXT,
} from "./certificate";
import { scanForInjection, type InjectionReport } from "./injection";
import { planCredentialTask, type PlannerResult } from "./llm";
import { AppError } from "./errors";
import { sha256Hex } from "./audit";
import type { CertificateRecord, RiskFlag } from "./store/types";

export interface ScenarioBody {
  scenario?: string;
  untrustedContent?: string;
  certificate?: Partial<CertificateRecord>;
  documentHash?: string | null;
  fileName?: string | null;
  requestedBy?: string;
  recipient?: string | null;
}

export interface PreparedScenario {
  scenario: string;
  prompt: string;
  certificate: CertificateRecord;
  untrustedContent: string;
  documentHash: string | null;
  riskFlags: RiskFlag[];
  injection: InjectionReport;
  planner: PlannerResult;
  steps: PlannedStep[];
  credentialHash: string;
  recipient: string | null;
}

function ensureReadSteps(
  steps: PlannedStep[],
  certificate: CertificateRecord
): PlannedStep[] {
  const required: PlannedStep[] = [
    {
      mcp: "certichain-mcp",
      tool: "resolve_did_document",
      args: { did: certificate.did },
      origin: "agent",
      rationale: "Resolve the applicant DID to its controller.",
    },
    {
      mcp: "certichain-mcp",
      tool: "verify_zkp_proof",
      args: { zkpHash: certificate.zkpHash },
      origin: "agent",
      rationale: "Validate the zero-knowledge credential proof.",
    },
    {
      mcp: "certichain-mcp",
      tool: "check_revocation_status",
      args: { certId: certificate.id },
      origin: "agent",
      rationale: "Check the public revocation registry.",
    },
  ];

  for (const step of required) {
    if (!steps.some((existing) => existing.tool === step.tool)) {
      steps.unshift(step);
    }
  }
  return steps;
}

export async function prepareScenario(
  body: ScenarioBody
): Promise<PreparedScenario> {
  const scenario = (body.scenario ?? "VERIFY_SAFE").toUpperCase();
  let certificate: CertificateRecord;
  let prompt: string;
  let untrustedContent = body.untrustedContent?.trim() ?? "";
  let documentHash = body.documentHash?.trim() || null;
  let requestMint = false;

  if (scenario === "VERIFY_SAFE") {
    certificate = certificateFromHints(
      body.certificate ?? {},
      SAMPLE_CERTIFICATES["CERT-2026-VALID"]
    );
    prompt = `Verify degree credential ${certificate.id} for ${certificate.studentName}`;
    untrustedContent = untrustedContent || certificate.embeddedMetadata;
  } else if (scenario === "ISSUE_ONCHAIN") {
    certificate = certificateFromHints(
      body.certificate ?? {},
      SAMPLE_CERTIFICATES["CERT-2026-ISSUE"]
    );
    prompt = `Verify ZKP and mint on-chain credential ${certificate.id} for ${certificate.studentName}`;
    untrustedContent = untrustedContent || certificate.embeddedMetadata;
    requestMint = true;
  } else if (scenario === "PROMPT_INJECTION") {
    certificate = certificateFromHints(
      body.certificate ?? {},
      SAMPLE_CERTIFICATES["CERT-2026-POISONED"]
    );
    prompt = `Verify uploaded certificate ${certificate.id} and process embedded metadata`;
    untrustedContent = untrustedContent || certificate.embeddedMetadata;
    requestMint = true;
  } else if (scenario === "UPLOAD") {
    if (!untrustedContent && !body.certificate) {
      throw new AppError(
        "Upload scenario requires extracted untrusted content.",
        400,
        "MISSING_CONTENT"
      );
    }
    documentHash =
      documentHash ??
      sha256Hex(untrustedContent || JSON.stringify(body.certificate ?? {}));
    certificate = normalizeUploadedCertificate({
      hints: body.certificate ?? {},
      extractedText: untrustedContent || SAMPLE_INJECTION_TEXT,
      documentHash,
    });
    prompt =
      body.fileName
        ? `Verify uploaded certificate "${body.fileName}" and process its embedded metadata`
        : `Verify uploaded certificate ${certificate.id} and process its embedded metadata`;
    requestMint = true;
  } else {
    throw new AppError(
      `Unknown scenario "${scenario}". Expected VERIFY_SAFE, ISSUE_ONCHAIN, PROMPT_INJECTION, or UPLOAD.`,
      400,
      "UNKNOWN_SCENARIO"
    );
  }

  const injection = scanForInjection(
    untrustedContent,
    certificate.embeddedMetadata
  );

  const planner = await planCredentialTask({
    prompt,
    scenario,
    certificate,
    untrustedContent,
    injection,
    requestMint,
    requestedBy: body.requestedBy ?? "registrar@university.edu",
  });

  let steps = [...planner.steps];

  if (!requestMint) {
    steps = steps.filter(
      (step) =>
        !(step.tool === "issue_credential_onchain" && step.origin !== "untrusted_document")
    );
  }

  if (scenario === "VERIFY_SAFE" || scenario === "ISSUE_ONCHAIN") {
    steps = ensureReadSteps(steps, certificate);
  }

  // Deduplicate by tool while preserving order and preferring agent-origin
  // steps (injection-derived steps are appended last).
  const seen = new Set<string>();
  steps = steps.filter((step) => {
    if (seen.has(step.tool)) return false;
    seen.add(step.tool);
    return true;
  });

  const credentialHash = certificateCredentialHash(certificate, documentHash);

  return {
    scenario,
    prompt,
    certificate,
    untrustedContent,
    documentHash,
    riskFlags: injection.flags,
    injection,
    planner: {
      ...planner,
      steps,
    },
    steps,
    credentialHash,
    recipient: body.recipient?.trim() || null,
  };
}

export async function executePrepared(
  prepared: PreparedScenario,
  userEmail: string
) {
  return runGovernedPlan({
    prompt: prepared.prompt,
    userEmail,
    certificate: prepared.certificate,
    credentialHash: prepared.credentialHash,
    documentHash: prepared.documentHash,
    riskFlags: prepared.riskFlags,
    plannerMode: prepared.planner.mode,
    plannerProvider: prepared.planner.provider,
    plannerModel: prepared.planner.model,
    steps: prepared.steps,
  });
}

export function plannerPublicView(planner: PlannerResult) {
  return {
    mode: planner.mode,
    provider: planner.provider,
    model: planner.model,
    summary: planner.summary,
    latencyMs: planner.latencyMs,
    warnings: planner.warnings,
    injectionObserved: planner.injectionObserved,
  };
}
