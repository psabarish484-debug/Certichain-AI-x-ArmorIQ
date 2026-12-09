"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  ChevronDown,
  ChevronRight,
  FileCheck2,
  Fingerprint,
  Link2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import type {
  AuditEventView,
  ChainVerificationView,
  HoldView,
} from "@/lib/ui-types";
import { Badge, Spinner } from "./ui";

interface AuditResponse {
  store?: string;
  valid: boolean;
  chains: ChainVerificationView[];
  events: AuditEventView[];
  error?: string;
}

interface HoldDetailResponse {
  hold: HoldView;
  audit: AuditEventView[];
  verification: ChainVerificationView;
  error?: string;
}

export function AuditTrail({ refreshKey }: { refreshKey: number }) {
  const [overview, setOverview] = useState<AuditResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openHold, setOpenHold] = useState<string | null>(null);
  const [detail, setDetail] = useState<Record<string, HoldDetailResponse>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/audit", { cache: "no-store" });
      const json = (await response.json()) as AuditResponse;
      if (!response.ok) throw new Error(json.error ?? "Failed to load audit trail");
      setOverview(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load audit trail");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  async function toggle(holdId: string) {
    if (openHold === holdId) {
      setOpenHold(null);
      return;
    }
    setOpenHold(holdId);
    if (detail[holdId]) return;
    try {
      const response = await fetch(
        `/api/holds/${encodeURIComponent(holdId)}`,
        { cache: "no-store" }
      );
      const json = (await response.json()) as HoldDetailResponse;
      if (!response.ok) throw new Error(json.error ?? "Failed to load chain");
      setDetail((previous) => ({ ...previous, [holdId]: json }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load chain");
    }
  }

  const totals = useMemo(() => {
    const events = overview?.events ?? [];
    const chains = overview?.chains ?? [];
    return {
      events: events.length,
      chains: chains.length,
      broken: chains.filter((chain) => !chain.valid).length,
      signatures: Array.from(new Set(events.map((event) => event.signatureMode))),
    };
  }, [overview]);

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-indigo-600" />
              <h2 className="text-sm font-bold text-slate-900">
                Cryptographic audit trail
              </h2>
              {overview && (
                <Badge value={overview.valid ? "VERIFIED" : "BROKEN"}>
                  {overview.valid ? "all chains verified" : `${totals.broken} broken`}
                </Badge>
              )}
              {overview?.store && <Badge value={overview.store} />}
            </div>
            <p className="mt-1 max-w-2xl text-[11px] leading-relaxed text-slate-500">
              Each HOLD request owns an append-only hash chain. Every event is
              signed with the registrar&apos;s Algorand Ed25519 key when a
              mnemonic is configured, otherwise with HMAC-SHA256. Any tampering
              breaks verification at the exact sequence number.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:border-slate-300"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Re-verify
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            { label: "Chains", value: totals.chains, icon: Link2 },
            { label: "Events", value: totals.events, icon: Activity },
            { label: "Signatures", value: totals.signatures.join(", ") || "—", icon: Fingerprint },
            { label: "Broken", value: totals.broken, icon: ShieldAlert },
          ].map((card) => (
            <div
              key={card.label}
              className="rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2.5"
            >
              <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                <card.icon className="h-3 w-3" /> {card.label}
              </p>
              <p className="mt-0.5 truncate text-sm font-black text-slate-900">
                {card.value}
              </p>
            </div>
          ))}
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-[11px] text-rose-700">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading && !overview && (
        <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center">
          <Spinner className="text-indigo-500" />
          <p className="mt-2 text-xs text-slate-500">Verifying signature chains...</p>
        </div>
      )}

      {overview && overview.chains.length === 0 && (
        <div className="rounded-2xl border-2 border-dashed border-slate-200 bg-white p-12 text-center">
          <FileCheck2 className="mx-auto h-7 w-7 text-slate-300" />
          <p className="mt-2 text-sm font-semibold text-slate-700">
            No audit chains yet
          </p>
          <p className="mx-auto mt-1 max-w-sm text-[11px] leading-relaxed text-slate-500">
            Run an issuance scenario or upload a certificate, then approve or
            reject the HOLD request. The signed trail appears here.
          </p>
        </div>
      )}

      <div className="space-y-2.5">
        {overview?.chains.map((chain) => {
          const events = overview.events
            .filter((event) => event.holdId === chain.holdId)
            .sort((a, b) => a.sequence - b.sequence);
          const first = events[0];
          const expanded = openHold === chain.holdId;
          const loaded = detail[chain.holdId];
          return (
            <div
              key={chain.holdId}
              className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm"
            >
              <button
                type="button"
                onClick={() => void toggle(chain.holdId)}
                className="flex w-full flex-wrap items-center justify-between gap-2 p-4 text-left hover:bg-slate-50/60"
              >
                <div className="flex min-w-0 items-center gap-2">
                  {expanded ? (
                    <ChevronDown className="h-4 w-4 shrink-0 text-indigo-500" />
                  ) : (
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                  )}
                  <div className="min-w-0">
                    <p className="truncate font-mono text-[11px] font-bold text-slate-900">
                      {chain.holdId}
                    </p>
                    <p className="truncate text-[10px] text-slate-500">
                      {events.length} events · head {chain.headHash?.slice(0, 24) ?? "—"}…
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  {Array.from(new Set(events.map((event) => event.signatureMode))).map(
                    (mode) => (
                      <Badge key={mode} value={mode} />
                    )
                  )}
                  <Badge value={chain.valid ? "VERIFIED" : "BROKEN"}>
                    {chain.valid ? "verified" : `broken @ ${chain.brokenAtSequence}`}
                  </Badge>
                </div>
              </button>

              {expanded && (
                <div className="border-t border-slate-100 bg-slate-900 p-4">
                  {!loaded ? (
                    <p className="flex items-center gap-2 text-[11px] text-slate-400">
                      <Spinner /> Loading chain...
                    </p>
                  ) : (
                    <>
                      <div className="mb-3 flex flex-wrap items-center gap-2 text-[10px] text-slate-400">
                        <Badge value={loaded.verification.valid ? "VERIFIED" : "BROKEN"} />
                        <span>
                          {loaded.hold.certificateId} · {loaded.hold.studentName}
                        </span>
                        <span className="ml-auto">
                          checked {loaded.verification.checkedEvents} events
                        </span>
                      </div>
                      <ol className="space-y-2.5">
                        {loaded.audit
                          .slice()
                          .sort((a, b) => a.sequence - b.sequence)
                          .map((event) => (
                            <li
                              key={event.id}
                              className="border-l-2 border-slate-700 pl-3"
                            >
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-[10px] font-bold text-indigo-300">
                                  #{event.sequence}
                                </span>
                                <span className="font-mono text-[10px] font-bold text-slate-100">
                                  {event.type}
                                </span>
                                <span className="text-[9px] text-slate-500">
                                  {event.actor}
                                </span>
                                <span className="ml-auto font-mono text-[9px] text-slate-500">
                                  {new Date(event.createdAt).toLocaleString()}
                                </span>
                              </div>
                              <p className="mt-0.5 truncate font-mono text-[9px] text-slate-500">
                                hash {event.hash}
                              </p>
                              <p className="truncate font-mono text-[9px] text-slate-600">
                                prev {event.prevHash ?? "genesis"} · sig{" "}
                                {event.signatureMode} · {event.signer}
                              </p>
                              {Object.keys(event.payload).length > 0 && (
                                <details className="mt-1">
                                  <summary className="cursor-pointer list-none text-[9px] font-semibold text-slate-500 hover:text-slate-300">
                                    payload
                                  </summary>
                                  <pre className="mt-1 max-h-40 overflow-auto rounded-md border border-slate-800 bg-slate-950 p-2 text-[9px] leading-relaxed text-emerald-300">
                                    {JSON.stringify(event.payload, null, 2)}
                                  </pre>
                                </details>
                              )}
                            </li>
                          ))}
                      </ol>
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
