"use client";

import { useCallback, useRef, useState } from "react";
import {
  ArrowRight,
  Braces,
  Bug,
  ChevronRight,
  Cpu,
  FileJson2,
  Fingerprint,
  Gavel,
  Play,
  Radar,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UploadCloud,
  Workflow,
} from "lucide-react";
import type {
  CapabilitiesView,
  MintReceiptView,
  StreamEvent,
  ToolResultView,
} from "@/lib/ui-types";
import { Badge, Dot, Spinner } from "./ui";
import { ResultTimeline } from "./ResultTimeline";
import { UploadPanel, type UploadRunPayload } from "./UploadPanel";

const SCENARIOS = [
  {
    id: "VERIFY_SAFE",
    title: "Verify Honours Degree",
    tag: "ALLOW",
    description:
      "Read-only DID resolution, ZK proof verification, and revocation lookup.",
    icon: ShieldCheck,
    tone: "emerald",
  },
  {
    id: "ISSUE_ONCHAIN",
    title: "Mint Credential On-Chain",
    tag: "HOLD",
    description:
      "An intent-verified mint is paused until a registrar approves the persisted HOLD request.",
    icon: Gavel,
    tone: "amber",
  },
  {
    id: "PROMPT_INJECTION",
    title: "Process Poisoned Certificate",
    tag: "BLOCK",
    description:
      "Hidden metadata tries to export keys and revoke every credential. The firewall blocks it live.",
    icon: Bug,
    tone: "rose",
  },
] as const;

function toneClasses(tone: string, active: boolean): string {
  if (active) {
    if (tone === "emerald") return "border-emerald-500 bg-emerald-50/70 ring-1 ring-emerald-500/20";
    if (tone === "amber") return "border-amber-500 bg-amber-50/70 ring-1 ring-amber-500/20";
    return "border-rose-500 bg-rose-50/70 ring-1 ring-rose-500/20";
  }
  return "border-slate-200 bg-slate-50/40 hover:border-slate-300 hover:bg-slate-50";
}

export function ScenarioConsole({
  capabilities,
  onQueueChanged,
  onNavigate,
}: {
  capabilities: CapabilitiesView | null;
  onQueueChanged: () => void;
  onNavigate: (tab: string) => void;
}) {
  const [scenario, setScenario] = useState("VERIFY_SAFE");
  const [sourceTab, setSourceTab] = useState<"scenarios" | "upload">("scenarios");
  const [running, setRunning] = useState(false);
  const [plan, setPlan] = useState<StreamEvent | null>(null);
  const [results, setResults] = useState<ToolResultView[]>([]);
  const [evaluating, setEvaluating] = useState<{
    tool: string;
    origin?: string;
    rationale?: string | null;
  } | null>(null);
  const [done, setDone] = useState<StreamEvent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mintByHold, setMintByHold] = useState<Record<string, MintReceiptView>>({});
  const [approving, setApproving] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const handleEvent = useCallback(
    (event: StreamEvent) => {
      if (event.type === "preparing") {
        setEvaluating(null);
        return;
      }
      if (event.type === "plan") {
        setPlan(event);
        setResults([]);
        setDone(null);
        return;
      }
      if (event.type === "step" && event.phase === "evaluating") {
        setEvaluating({
          tool: event.tool ?? "unknown",
          origin: event.origin,
          rationale: event.rationale,
        });
        return;
      }
      if (event.type === "step" && event.phase === "decided" && event.result) {
        setEvaluating(null);
        const index = event.index ?? results.length;
        setResults((previous) => {
          const next = [...previous];
          next[index] = event.result!;
          return next.filter(Boolean);
        });
        return;
      }
      if (event.type === "done") {
        setDone(event);
        setEvaluating(null);
        setRunning(false);
        if (event.results?.length) {
          setResults((previous) =>
            previous.length > 0 ? previous : event.results ?? []
          );
        }
        onQueueChanged();
        return;
      }
      if (event.type === "error") {
        setError(event.message ?? "Agent execution failed");
        setRunning(false);
        setEvaluating(null);
      }
    },
    [onQueueChanged, results.length]
  );

  async function consumeStream(response: Response) {
    if (!response.body) throw new Error("Streaming is not supported by this browser");
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { value, done: streamDone } = await reader.read();
      if (value) buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split("\n\n");
      buffer = parts.pop() ?? "";
      for (const part of parts) {
        const line = part
          .split(/\r?\n/)
          .find((entry) => entry.startsWith("data:"));
        if (!line) continue;
        try {
          handleEvent(JSON.parse(line.replace(/^data:\s*/, "")) as StreamEvent);
        } catch {
          /* ignore malformed frame */
        }
      }
      if (streamDone) break;
    }
  }

  async function start(body: Record<string, unknown>) {
    setRunning(true);
    setError(null);
    setPlan(null);
    setResults([]);
    setDone(null);
    setEvaluating(null);

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const response = await fetch("/api/agent/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!response.ok) {
        const json = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(json.error ?? `Agent request failed (${response.status})`);
      }
      await consumeStream(response);
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setError(err instanceof Error ? err.message : "Agent execution failed");
      }
      setRunning(false);
      setEvaluating(null);
    }
  }

  function runScenario() {
    setSourceTab("scenarios");
    void start({ scenario });
  }

  function runUpload(payload: UploadRunPayload) {
    setScenario("UPLOAD");
    void start({
      scenario: "UPLOAD",
      untrustedContent: payload.untrustedContent,
      certificate: payload.certificate,
      documentHash: payload.documentHash,
      fileName: payload.fileName,
    });
  }

  async function approve(holdId: string) {
    setApproving(holdId);
    setError(null);
    try {
      const response = await fetch(`/api/holds/${encodeURIComponent(holdId)}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          actor: "registrar@university.edu",
          note: "Approved from the live intent firewall console.",
        }),
      });
      const json = (await response.json()) as {
        hold?: { mint?: MintReceiptView; mintError?: string };
        mintError?: string;
        error?: string;
      };
      if (json.hold?.mint) {
        setMintByHold((previous) => ({
          ...previous,
          [holdId]: json.hold!.mint!,
        }));
      }
      if (json.mintError || json.error) {
        setError(
          json.mintError ??
            json.error ??
            "Mint failed. Check the registrar queue for details."
        );
      }
      onQueueChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Approval failed");
    } finally {
      setApproving(null);
    }
  }

  const injection = plan?.injection;
  const planner = plan?.planner;
  const certificate = plan?.certificate;

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
      {/* Left: orchestration controls */}
      <section className="h-fit rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm xl:col-span-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              1. Agent task
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-500">
              Every proposed tool call is evaluated by ArmorIQ before execution.
            </p>
          </div>
          <Workflow className="h-5 w-5 text-indigo-500" />
        </div>

        <div className="mt-3 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setSourceTab("scenarios")}
            className={`rounded-lg px-2 py-1.5 text-[11px] font-semibold transition ${
              sourceTab === "scenarios"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-500 hover:text-slate-700"
            }`}
          >
            Scenario presets
          </button>
          <button
            type="button"
            onClick={() => setSourceTab("upload")}
            className={`inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold transition ${
              sourceTab === "upload"
                ? "bg-white text-slate-900 shadow-sm"
                : "text-slate-500 hover:text-slate-700"
            }`}
          >
            <UploadCloud className="h-3 w-3" /> Untrusted upload
          </button>
        </div>

        {sourceTab === "scenarios" ? (
          <div className="mt-3 space-y-2.5">
            {SCENARIOS.map((item) => {
              const Icon = item.icon;
              const active = scenario === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setScenario(item.id)}
                  className={`w-full rounded-xl border p-3.5 text-left transition ${toneClasses(
                    item.tone,
                    active
                  )}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-xs font-bold text-slate-900">
                      <Icon
                        className={`h-4 w-4 ${
                          item.tone === "emerald"
                            ? "text-emerald-600"
                            : item.tone === "amber"
                            ? "text-amber-600"
                            : "text-rose-600"
                        }`}
                      />
                      {item.title}
                    </span>
                    <Badge value={item.tag} />
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600">
                    {item.description}
                  </p>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="mt-3">
            <UploadPanel onRun={runUpload} running={running} />
          </div>
        )}

        {sourceTab === "scenarios" && (
          <button
            type="button"
            onClick={runScenario}
            disabled={running}
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-xs font-bold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {running ? <Spinner /> : <Play className="h-3.5 w-3.5 fill-current" />}
            {running ? "ArmorIQ is evaluating intent..." : "Run governed agent"}
          </button>
        )}

        <div className="mt-4 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3">
          <div className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-500">
            <Badge value={capabilities?.llm.mode ?? "DETERMINISTIC"} />
          </div>
          <div className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-500">
            <Badge value={capabilities?.algorand.mode ?? "SIMULATED"} />
          </div>
          <div className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-500">
            <Badge value={capabilities?.database.mode ?? "FILE_STORE"} />
          </div>
        </div>
        {capabilities?.algorand.mode === "SIMULATED" && (
          <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-[10px] leading-relaxed text-amber-800">
            On-chain mode is simulated until you deploy the TealScript registry
            and set <code className="font-mono">ALGORAND_MNEMONIC</code> +{" "}
            <code className="font-mono">ALGORAND_APP_ID</code>.{" "}
            <button
              type="button"
              className="font-bold underline"
              onClick={() => onNavigate("setup")}
            >
              Setup guide
            </button>
          </p>
        )}
      </section>

      {/* Right: live firewall */}
      <section className="min-w-0 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm xl:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Radar className="h-5 w-5 text-indigo-600" />
            <h2 className="text-sm font-bold text-slate-900">
              2. Live ArmorIQ intent firewall
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {running && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700">
                <Dot /> live evaluation
              </span>
            )}
            {done?.mode && <Badge value={done.mode} />}
          </div>
        </div>

        {error && (
          <div className="mt-3 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-700">
            <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {!plan && !running && !error && (
          <div className="mt-4 rounded-xl border-2 border-dashed border-slate-200 bg-slate-50/60 p-12 text-center">
            <Fingerprint className="mx-auto h-7 w-7 text-indigo-400" />
            <p className="mt-2 text-sm font-semibold text-slate-700">
              Intent firewall is armed
            </p>
            <p className="mx-auto mt-1 max-w-sm text-[11px] leading-relaxed text-slate-500">
              Choose a preset or upload an untrusted PDF/JSON on the left. You
              will see each proposed tool call evaluated against{" "}
              <code className="rounded border border-slate-200 bg-white px-1 font-mono">
                armoriq.yaml
              </code>{" "}
              in real time.
            </p>
          </div>
        )}

        {running && !plan && (
          <div className="mt-4 space-y-3">
            <div className="flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50/60 px-3 py-2.5 text-[11px] font-medium text-indigo-800">
              <Spinner /> {injection ? "Planning..." : "Capturing cryptographic intent, planning tool calls..."}
            </div>
            <div className="h-20 animate-pulse rounded-xl bg-slate-100" />
            <div className="h-20 animate-pulse rounded-xl bg-slate-100" />
          </div>
        )}

        {plan && (
          <div className="mt-3 space-y-3">
            {/* Planner receipt */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-800">
                  <Cpu className="h-3.5 w-3.5 text-indigo-600" />
                  Agent planner
                </span>
                <div className="flex items-center gap-1.5">
                  <Badge value={planner?.mode ?? "DETERMINISTIC"} />
                  {planner?.model && (
                    <span className="font-mono text-[10px] text-slate-500">
                      {planner.provider}/{planner.model}
                    </span>
                  )}
                  {typeof planner?.latencyMs === "number" && planner.latencyMs > 0 && (
                    <span className="text-[10px] text-slate-400">
                      {planner.latencyMs}ms
                    </span>
                  )}
                </div>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600">
                {planner?.summary}
              </p>
              {planner?.warnings?.map((warning) => (
                <p
                  key={warning}
                  className="mt-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] text-amber-700"
                >
                  {warning}
                </p>
              ))}
            </div>

            {/* Injection report */}
            {injection && (
              <div
                className={`rounded-xl border p-3.5 ${
                  injection.detected
                    ? "border-rose-200 bg-rose-50/60"
                    : "border-emerald-200 bg-emerald-50/50"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-800">
                    <Bug
                      className={`h-3.5 w-3.5 ${
                        injection.detected ? "text-rose-600" : "text-emerald-600"
                      }`}
                    />
                    Untrusted content scanner
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Badge
                      value={
                        injection.detected
                          ? injection.highestSeverity ?? "critical"
                          : "SCAN CLEAN"
                      }
                    >
                      {injection.detected ? "INJECTION DETECTED" : "SCAN CLEAN"}
                    </Badge>
                    <span className="font-mono text-[10px] text-slate-500">
                      {injection.score}/100
                    </span>
                  </div>
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600">
                  {injection.summary}
                </p>
                {injection.flags.length > 0 && (
                  <ul className="mt-2 space-y-1">
                    {injection.flags.slice(0, 4).map((flag) => (
                      <li
                        key={`${flag.code}-${flag.excerpt.slice(0, 20)}`}
                        className="flex items-start gap-1.5 text-[10px] text-rose-700"
                      >
                        <span className="mt-0.5 font-bold">•</span>
                        <span>
                          <strong>{flag.label}.</strong>{" "}
                          <span className="font-mono text-rose-500">
                            “{flag.excerpt.slice(0, 120)}”
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {injection.attemptedTools.length > 0 && (
                  <p className="mt-1.5 text-[10px] font-semibold text-rose-700">
                    Privileged tools observed:{" "}
                    <code>{injection.attemptedTools.join(", ")}</code>
                  </p>
                )}
              </div>
            )}

            {/* Envelope receipt */}
            <div className="rounded-xl bg-slate-900 p-3.5 font-mono text-[10px] leading-relaxed text-slate-300 shadow-inner">
              <div className="mb-2 flex items-center justify-between border-b border-slate-800 pb-1.5 text-[9px] uppercase tracking-widest text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <Braces className="h-3 w-3" /> Intent envelope
                </span>
                <span>{certificate?.id}</span>
              </div>
              <div className="grid gap-1 sm:grid-cols-2">
                <p>
                  <span className="text-indigo-400">holder :</span>{" "}
                  {certificate?.studentName}
                </p>
                <p>
                  <span className="text-indigo-400">policy :</span>{" "}
                  {plan.policy?.defaultAction} default
                </p>
                <p className="truncate">
                  <span className="text-indigo-400">did :</span>{" "}
                  {certificate?.did}
                </p>
                <p className="truncate">
                  <span className="text-indigo-400">approver :</span>{" "}
                  {plan.policy?.approverRole}
                </p>
                <p className="truncate sm:col-span-2">
                  <span className="text-indigo-400">plan :</span>{" "}
                  {done?.planHash ?? "pending..."}
                </p>
                <p className="truncate sm:col-span-2">
                  <span className="text-indigo-400">credential :</span>{" "}
                  {plan.credentialHash}
                </p>
              </div>
            </div>

            {/* Timeline */}
            <div>
              <div className="mb-2 flex items-center justify-between">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  Tool-call decisions
                </p>
                <span className="text-[10px] text-slate-400">
                  {results.length} evaluated
                </span>
              </div>
              <ResultTimeline
                results={results}
                mintByHold={mintByHold}
                approving={approving}
                onApprove={approve}
              />
              {evaluating && (
                <div className="mt-2.5 flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-2.5 text-[11px] text-indigo-800">
                  <Spinner />
                  Evaluating{" "}
                  <code className="font-bold">{evaluating.tool}</code> against
                  the intent policy...
                </div>
              )}
            </div>

            {done && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5">
                <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700">
                  <Sparkles className="h-3.5 w-3.5 text-indigo-500" />
                  {done.holdIds && done.holdIds.length > 0
                    ? `${done.holdIds.length} HOLD request(s) persisted to the registrar queue.`
                    : "Plan completed with no held writes."}
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate("queue")}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 hover:text-indigo-800"
                >
                  Open registrar queue <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* Policy footer */}
        {plan?.policy && (
          <details className="mt-3 border-t border-slate-100 pt-2">
            <summary className="cursor-pointer list-none text-[10px] font-semibold uppercase tracking-wide text-slate-400 hover:text-slate-600">
              Policy rules evaluated ({plan.policy.rules.length})
            </summary>
            <div className="mt-2 grid gap-1">
              {plan.policy.rules.map((rule) => (
                <div
                  key={`${rule.mcp}-${rule.tool}`}
                  className="flex items-center justify-between gap-2 rounded-md bg-slate-50 px-2 py-1 text-[10px]"
                >
                  <span className="font-mono text-slate-600">{rule.tool}</span>
                  <Badge value={rule.action} />
                </div>
              ))}
            </div>
          </details>
        )}
      </section>
    </div>
  );
}

export function EmptyScenarioHint() {
  return (
    <div className="flex items-center gap-2 text-[11px] text-slate-500">
      <FileJson2 className="h-3.5 w-3.5" /> Upload JSON/PDF to exercise the
      untrusted input path <ChevronRight className="h-3.5 w-3.5" />
    </div>
  );
}
