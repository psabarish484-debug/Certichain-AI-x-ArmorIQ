"use client";

import {
  CheckCircle2,
  Clock3,
  ExternalLink,
  FileKey2,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type {
  MintReceiptView,
  ToolResultView,
} from "@/lib/ui-types";
import { Badge, Spinner } from "./ui";

function ResultIcon({ status }: { status: ToolResultView["status"] }) {
  if (status === "ALLOWED")
    return <CheckCircle2 className="h-4 w-4 text-emerald-600" />;
  if (status === "HELD") return <Clock3 className="h-4 w-4 text-amber-600" />;
  return <ShieldAlert className="h-4 w-4 text-rose-600" />;
}

export function MintCard({ mint }: { mint: MintReceiptView }) {
  const checks = mint.verification?.checks ?? {};
  const simulated = mint.mode === "SIMULATED";
  return (
    <div
      className={`mt-3 rounded-xl border p-3.5 ${
        simulated
          ? "border-amber-200 bg-amber-50/60"
          : "border-emerald-200 bg-emerald-50/50"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
          <FileKey2
            className={`h-4 w-4 ${simulated ? "text-amber-600" : "text-emerald-600"}`}
          />
          {simulated ? "Simulated mint receipt" : "Verified TestNet mint"}
        </div>
        <div className="flex items-center gap-1.5">
          <Badge value={mint.mode} />
          {!simulated && (
            <Badge value={mint.verified ? "VERIFIED" : "CHECK FAILED"}>
              {mint.verified ? (
                <>
                  <ShieldCheck className="h-3 w-3" /> verified
                </>
              ) : (
                "check failed"
              )}
            </Badge>
          )}
        </div>
      </div>

      <dl className="mt-3 grid gap-2 text-[11px] sm:grid-cols-2">
        <div className="min-w-0">
          <dt className="font-semibold uppercase tracking-wide text-slate-500">
            Transaction
          </dt>
          <dd className="truncate font-mono text-slate-800" title={mint.txId}>
            {mint.txId}
          </dd>
        </div>
        <div>
          <dt className="font-semibold uppercase tracking-wide text-slate-500">
            ASA ID
          </dt>
          <dd className="font-mono text-slate-800">{mint.assetId ?? "—"}</dd>
        </div>
        <div>
          <dt className="font-semibold uppercase tracking-wide text-slate-500">
            Confirmed round
          </dt>
          <dd className="font-mono text-slate-800">{mint.confirmedRound ?? "—"}</dd>
        </div>
        <div>
          <dt className="font-semibold uppercase tracking-wide text-slate-500">
            App ID
          </dt>
          <dd className="font-mono text-slate-800">{mint.appId ?? "—"}</dd>
        </div>
      </dl>

      {Object.keys(checks).length > 0 && (
        <ul className="mt-3 grid gap-1 text-[11px] sm:grid-cols-2">
          {Object.entries(checks).map(([check, ok]) => (
            <li
              key={check}
              className={`flex items-center gap-1.5 ${
                ok ? "text-emerald-700" : "text-rose-700"
              }`}
            >
              {ok ? (
                <CheckCircle2 className="h-3 w-3" />
              ) : (
                <ShieldAlert className="h-3 w-3" />
              )}
              <span className="font-mono">{check}</span>
            </li>
          ))}
        </ul>
      )}

      <p className="mt-2 text-[11px] leading-relaxed text-slate-600">
        {mint.note}
      </p>

      {mint.explorerUrl && (
        <a
          href={mint.explorerUrl}
          target="_blank"
          rel="noreferrer"
          className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:text-indigo-800"
        >
          Open transaction in explorer <ExternalLink className="h-3 w-3" />
        </a>
      )}
    </div>
  );
}

export function ResultTimeline({
  results,
  mintByHold,
  approving,
  onApprove,
}: {
  results: ToolResultView[];
  mintByHold: Record<string, MintReceiptView>;
  approving: string | null;
  onApprove: (holdId: string) => void;
}) {
  if (results.length === 0) {
    return (
      <div className="rounded-xl border-2 border-dashed border-slate-200 bg-slate-50/60 p-10 text-center">
        <Sparkles className="mx-auto h-6 w-6 text-indigo-400" />
        <p className="mt-2 text-sm font-semibold text-slate-700">
          Awaiting governed plan
        </p>
        <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
          Pick a scenario or upload an untrusted certificate. The ArmorIQ
          firewall evaluates every proposed tool call against{" "}
          <code className="rounded border border-slate-200 bg-white px-1">
            armoriq.yaml
          </code>
          .
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      {results.map((result, index) => {
        const mint = result.holdId ? mintByHold[result.holdId] : undefined;
        return (
          <div
            key={`${result.tool}-${index}`}
            className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-[0_1px_0_rgba(15,23,42,0.03)]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <ResultIcon status={result.status} />
                <code className="truncate text-[13px] font-bold text-slate-900">
                  {result.tool}
                </code>
                {result.origin === "untrusted_document" && (
                  <span className="rounded-md border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-rose-700">
                    untrusted metadata
                  </span>
                )}
              </div>
              <Badge value={result.status} />
            </div>

            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              {result.reason}
            </p>
            {result.rationale && (
              <p className="mt-1 text-[11px] italic leading-relaxed text-slate-500">
                Agent rationale: {result.rationale}
              </p>
            )}

            {result.status === "HELD" && result.holdId && (
              <button
                type="button"
                onClick={() => onApprove(result.holdId!)}
                disabled={approving === result.holdId}
                className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {approving === result.holdId ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Approving &
                    minting...
                  </>
                ) : (
                  <>
                    <ShieldCheck className="h-3.5 w-3.5" /> Approve &amp; mint
                    on-chain
                  </>
                )}
              </button>
            )}

            {mint && <MintCard mint={mint} />}

            {result.output && (
              <details className="group mt-2.5">
                <summary className="cursor-pointer list-none text-[11px] font-semibold text-indigo-600 hover:text-indigo-800">
                  View tool output
                </summary>
                <pre className="mt-1.5 max-h-52 overflow-auto rounded-lg border border-slate-800 bg-slate-900 p-3 text-[10px] leading-relaxed text-emerald-300">
                  {JSON.stringify(result.output, null, 2)}
                </pre>
              </details>
            )}
          </div>
        );
      })}

      {approving && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <Spinner /> Submitting the registrar transaction to Algorand TestNet...
        </div>
      )}
    </div>
  );
}
