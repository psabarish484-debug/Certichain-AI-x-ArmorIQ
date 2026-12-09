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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function POST(req: Request) {
  let body: ScenarioBody;
  try {
    body = (await req.json()) as ScenarioBody;
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const userEmail =
    body.requestedBy?.trim() ||
    process.env.ARMORIQ_USER_EMAIL ||
    "registrar@university.edu";

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (event: Record<string, unknown>) => {
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify(event)}\n\n`)
        );
      };

      try {
        emit({
          type: "preparing",
          message: "Capturing intent and planning tool calls...",
        });

        const prepared = await prepareScenario(body);
        const policy = loadPolicy();

        emit({
          type: "plan",
          scenario: prepared.scenario,
          prompt: prepared.prompt,
          certificate: prepared.certificate,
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
          capabilities: getCapabilities(),
        });

        const execution = await executePrepared(prepared, userEmail);
        const holdIds = execution.holdIds;

        for (let index = 0; index < execution.results.length; index += 1) {
          const result = execution.results[index];
          emit({
            type: "step",
            phase: "evaluating",
            index,
            tool: result.tool,
            origin: result.origin ?? "agent",
            rationale: result.rationale ?? null,
          });
          await sleep(320);
          emit({
            type: "step",
            phase: "decided",
            index,
            result,
          });
          await sleep(160);
        }

        emit({
          type: "done",
          mode: execution.mode,
          planHash: execution.planHash,
          holdIds,
          armor: execution.armor,
          results: execution.results,
        });
      } catch (err) {
        const e = errorResponse(err);
        emit({ type: "error", message: e.message, code: e.code });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
