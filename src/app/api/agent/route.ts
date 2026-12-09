import { NextResponse } from "next/server";
import {
  executePrepared,
  plannerPublicView,
  prepareScenario,
  ScenarioBody,
} from "@/lib/scenario";
import { getCapabilities } from "@/lib/config";
import { errorResponse } from "@/lib/errors";
import { loadPolicy } from "@/lib/policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as ScenarioBody;
    const userEmail =
      body.requestedBy?.trim() ||
      process.env.ARMORIQ_USER_EMAIL ||
      "registrar@university.edu";

    const prepared = await prepareScenario(body);
    const execution = await executePrepared(prepared, userEmail);
    const capabilities = getCapabilities();
    const policy = loadPolicy();

    return NextResponse.json({
      scenario: prepared.scenario,
      ...execution,
      prompt: prepared.prompt,
      certificate: prepared.certificate,
      userEmail,
      credentialHash: prepared.credentialHash,
      documentHash: prepared.documentHash,
      injection: prepared.injection,
      planner: plannerPublicView(prepared.planner),
      steps: prepared.steps,
      policy: {
        defaultAction: policy.defaultAction,
        approverRole: policy.approverRole,
        rules: policy.rules,
        path: policy.path,
      },
      capabilities,
    });
  } catch (err) {
    const e = errorResponse(err);
    return NextResponse.json(
      { error: e.message, code: e.code },
      { status: e.status }
    );
  }
}
