"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Database,
  ExternalLink,
  FileKey2,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import type {
  AuditEventView,
  CapabilitiesView,
  ChainVerificationView,
  HoldView,
  MintReceiptView,
  ToolResultView,
} from "@/lib/ui-types";
import { Badge, Spinner } from "./ui";
import { MintCard } from "./ResultTimeline";

interface QueueResponse {
  holds: HoldView[];
  stats: Record<string, number>;
  store: CapabilitiesView["database"];
  error?: string;
}

const FILTERS = ["PENDING", "MINTED", "REJECTED", "ALL"] as const;

function shortHash(value: string | null | undefined, length = 18): string {
  if (!value) return "—";
  return value.length > length ? `${value.slice(0, length)}…` : value;
}

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export function HoldQueue({
  capabilities,
  refreshKey,
  onChanged,
}: {
  capabilities: CapabilitiesView | null;
  refreshKey: number;
  onChanged: () => void;
}) {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("PENDING");
  const [data, setData] = useState<QueueResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [auditOpen, setAuditOpen] = useState<string | null>(null);
  const [auditDetail, setAuditDetail] = useState<{
    hold: HoldView;
    audit: AuditEventView[];
    verification: ChainVerificationView;
  } | null>(null);
  const [actionMint, setActionMint] = useState<Record<string, MintReceiptView>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/holds?status=${filter}&limit=100`, {
        cache: "no-store",
      });
      const json = (await response.json()) as QueueResponse;
      if (!response.ok) throw new Error(json.error ?? "Failed to load queue");
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load queue");
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  async function fetchAudit(holdId: string) {
    if (auditOpen === holdId) {
      setAuditOpen(null);
      setAuditDetail(null);
      return;
    }
    setAuditOpen(holdId);
    setAuditDetail(null);
    try {
      const response = await fetch(`/api/holds/${encodeURIComponent(holdId)}`, {
        cache: "no-store",
      });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error ?? "Failed to load audit trail");
      setAuditDetail({
        hold: json.hold,
        audit: json.audit,
        verification: json.verification,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load audit trail");
    }
  }

  async function act(hold: HoldView, action: "approve" | "reject") {
    setBusy(hold.id);
    setError(null);
    try {
      const response = await fetch(
        `/api/holds/${encodeURIComponent(hold.id)}/${action}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            actor: "registrar@university.edu",
            note: notes[hold.id] ?? "",
          }),
        }
      );
      const json = await response.json();
      if (!response.ok && action === "reject") {
        throw new Error(json.error ?? "Registrar action failed");
      }
      if (json.hold) {
        if (json.hold.mint) {
          setActionMint((previous) => ({
            ...previous,
            [hold.id]: json.hold.mint,
          }));
        }
        if (auditOpen === hold.id) {
          setAuditDetail({
            hold: json.hold,
            audit: json.audit,
            verification: json.verification,
          });
        }
      }
      if (json.mintError) {
        setError(`Mint failed: ${json.mintError}`);
      }
      await load();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Registrar action failed");
    } finally {
      setBusy(null);
    }
  }

  const stats = data?.stats ?? {};
  const pending = stats.PENDING ?? 0;
  const minted = stats.MINTED ?? 0;
  const rejected = stats.REJECTED ?? 0;
  const total = stats.TOTAL ?? 0;

  const storeMode = data?.store?.mode ?? capabilities?.database.mode ?? "CHECKING";
  const algorandLive = capabilities?.algorand.configured;

  const visibleHolds = useMemo(() => data?.holds ?? [], [data]);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <ClipboardCheck className="h-5 w-5 text-indigo-600" />
              <h2 className="text-sm font-bold text-slate-900">
                Registrar approval queue
              </h2>
              <Badge value={storeMode} />
            </div>
            <p className="mt-1 max-w-2xl text-[11px] leading-relaxed text-slate-500">
              HELD intents are persisted with their full cryptographic audit
              trail. Approve to submit a real Algorand TestNet ASA mint; reject
              to close the intent without a transaction.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:border-slate-300"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            { label: "Pending", value: pending, tone: "amber" },
            { label: "Minted", value: minted, tone: "emerald" },
            { label: "Rejected", value: rejected, tone: "slate" },
            { label: "Total", value: total, tone: "indigo" },
          ].map((card) => (
            <div
              key={card.label}
              className={`rounded-xl border px-3 py-2.5 ${
                card.tone === "amber"
                  ? "border-amber-200 bg-amber-50/60"
                  : card.tone === "emerald"
                  ? "border-emerald-200 bg-emerald-50/60"
                  : card.tone === "indigo"
                  ? "border-indigo-200 bg-indigo-50/60"
                  : "border-slate-200 bg-slate-50/60"
              }`}
            >
              <p className="text-[10px] font-semibold uppercase tracking-wide opacity-70">
                {card.label}
              </p>
              <p className="mt-0.5 text-xl font-black text-slate-900">
                {card.value}
              </p>
            </div>
          ))}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <div className="flex gap-1 rounded-lg bg-slate-100 p-1">
            {FILTERS.map((entry) => (
              <button
                key={entry}
                type="button"
                onClick={() => setFilter(entry)}
                className={`rounded-md px-2.5 py-1 text-[10px] font-bold transition ${
                  filter === entry
                    ? "bg-white text-slate-900 shadow-sm"
                    : "text-slate-500 hover:text-slate-700"
                }`}
              >
                {entry}
              </button>
            ))}
          </div>
          {capabilities && !algorandLive && (
            <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] font-medium text-amber-800">
              <AlertTriangle className="h-3 w-3" /> approvals use SIMULATED mode
            </span>
          )}
          <span className="ml-auto inline-flex items-center gap-1 text-[10px] text-slate-400">
            <Database className="h-3 w-3" />
            {storeMode === "NEON_POSTGRES"
              ? "Neon PostgreSQL via Prisma"
              : storeMode === "CHECKING"
              ? "Checking runtime capabilities..."
              : "local JSON store (set DATABASE_URL for Neon)"}
          </span>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-[11px] text-rose-700">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading && visibleHolds.length === 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center">
          <Loader2 className="mx-auto h-6 w-6 animate-spin text-indigo-500" />
          <p className="mt-2 text-xs text-slate-500">Loading persisted HOLD requests...</p>
        </div>
      )}

      {!loading && visibleHolds.length === 0 && (
        <div className="rounded-2xl border-2 border-dashed border-slate-200 bg-white p-12 text-center">
          <ClipboardCheck className="mx-auto h-7 w-7 text-slate-300" />
          <p className="mt-2 text-sm font-semibold text-slate-700">
            No {filter === "ALL" ? "" : filter.toLowerCase()} HOLD requests
          </p>
          <p className="mx-auto mt-1 max-w-sm text-[11px] leading-relaxed text-slate-500">
            Run an on-chain issuance scenario or upload a certificate in the
            Agent Console, then approve the held mint here.
          </p>
        </div>
      )}

      {visibleHolds.map((hold) => {
        const mint = actionMint[hold.id] ?? hold.mint;
        const canApprove =
          hold.status === "PENDING" ||
          (hold.status === "APPROVED" && Boolean(hold.mintError));
        const canReject = hold.status === "PENDING" || hold.status === "APPROVED";
        const isBusy = busy === hold.id;
        return (
          <div
            key={hold.id}
            className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm"
          >
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 p-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge value={hold.status} />
                  {hold.riskFlags.length > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                      <ShieldAlert className="h-3 w-3" /> {hold.riskFlags.length} risk
                      flag(s)
                    </span>
                  )}
                  <span className="text-[10px] text-slate-400">
                    {relativeTime(hold.createdAt)}
                  </span>
                </div>
                <h3 className="mt-1.5 flex items-center gap-1.5 text-sm font-bold text-slate-900">
                  <FileKey2 className="h-4 w-4 text-indigo-500" />
                  {hold.certificateId}
                  <span className="text-xs font-medium text-slate-400">
                    · {hold.studentName}
                  </span>
                </h3>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {hold.degree}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  Requested by
                </p>
                <p className="text-[11px] font-medium text-slate-700">
                  {hold.requestedBy}
                </p>
                <p className="mt-1 text-[10px] text-slate-400">
                  {hold.plannerMode} planner
                  {hold.plannerProvider ? ` · ${hold.plannerProvider}` : ""}
                </p>
              </div>
            </div>

            <div className="grid gap-3 p-4 lg:grid-cols-12">
              <div className="space-y-2.5 lg:col-span-7">
                <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <code className="text-[12px] font-bold text-slate-900">
                      {hold.tool}
                    </code>
                    <Badge value="HELD" />
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                    {hold.reason}
                  </p>
                  <dl className="mt-2 grid gap-1 text-[10px] sm:grid-cols-2">
                    <div className="min-w-0">
                      <dt className="font-semibold text-slate-400">
                        Credential hash
                      </dt>
                      <dd className="truncate font-mono text-slate-600">
                        {shortHash(hold.credentialHash, 26)}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="font-semibold text-slate-400">Plan hash</dt>
                      <dd className="truncate font-mono text-slate-600">
                        {shortHash(hold.planHash, 26)}
                      </dd>
                    </div>
                    <div className="min-w-0 sm:col-span-2">
                      <dt className="font-semibold text-slate-400">DID</dt>
                      <dd className="truncate font-mono text-slate-600">
                        {hold.did}
                      </dd>
                    </div>
                  </dl>
                  {hold.riskFlags.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {hold.riskFlags.slice(0, 5).map((flag) => (
                        <Badge key={flag.code} value={flag.severity}>
                          {flag.code}
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>

                {hold.mintError && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-[11px] text-rose-700">
                    <p className="font-bold">Last mint attempt failed</p>
                    <p className="mt-0.5 break-words font-mono text-[10px]">
                      {hold.mintError}
                    </p>
                    <p className="mt-1 text-[10px]">
                      Attempts: {hold.attempts}. Fix the configuration and retry
                      below; the HOLD request remains approved.
                    </p>
                  </div>
                )}

                {mint && <MintCard mint={mint} />}

                <button
                  type="button"
                  onClick={() => void fetchAudit(hold.id)}
                  className="inline-flex items-center gap-1 text-[10px] font-semibold text-indigo-600 hover:text-indigo-800"
                >
                  {auditOpen === hold.id ? (
                    <ChevronDown className="h-3 w-3" />
                  ) : (
                    <ChevronRight className="h-3 w-3" />
                  )}
                  {auditOpen === hold.id ? "Hide" : "Inspect"} cryptographic audit
                  trail
                </button>

                {auditOpen === hold.id && (
                  <div className="rounded-xl border border-slate-200 bg-slate-900 p-3">
                    {!auditDetail ? (
                      <p className="flex items-center gap-1.5 text-[10px] text-slate-400">
                        <Spinner /> Loading audit chain...
                      </p>
                    ) : (
                      <>
                        <div className="mb-2 flex items-center justify-between">
                          <span className="text-[9px] uppercase tracking-widest text-slate-500">
                            audit chain
                          </span>
                          <Badge
                            value={
                              auditDetail.verification.valid ? "VERIFIED" : "BROKEN"
                            }
                          >
                            {auditDetail.verification.valid
                              ? "chain verified"
                              : "chain broken"}
                          </Badge>
                        </div>
                        <ol className="space-y-2">
                          {auditDetail.audit.map((event) => (
                            <li
                              key={event.id}
                              className="border-l border-slate-700 pl-2.5"
                            >
                              <p className="font-mono text-[10px] text-slate-200">
                                #{event.sequence} {event.type}{" "}
                                <span className="text-slate-500">
                                  · {event.actor}
                                </span>
                              </p>
                              <p className="truncate font-mono text-[9px] text-slate-500">
                                {event.hash}
                              </p>
                              <p className="font-mono text-[9px] text-slate-600">
                                sig {event.signatureMode} ·{" "}
                                {new Date(event.createdAt).toLocaleTimeString()}
                              </p>
                            </li>
                          ))}
                        </ol>
                      </>
                    )}
                  </div>
                )}
              </div>

              <div className="space-y-2 lg:col-span-5">
                {canApprove || canReject ? (
                  <>
                    <label className="block">
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                        Registrar note (signed into audit trail)
                      </span>
                      <textarea
                        value={notes[hold.id] ?? ""}
                        onChange={(event) =>
                          setNotes((previous) => ({
                            ...previous,
                            [hold.id]: event.target.value,
                          }))
                        }
                        rows={2}
                        placeholder="e.g. KYC checked against student registry"
                        className="mt-1 w-full resize-none rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[11px] outline-none ring-indigo-500/20 focus:border-indigo-400 focus:ring-4"
                      />
                    </label>

                    <div className="grid gap-2">
                      {canApprove && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void act(hold, "approve")}
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2.5 text-[11px] font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-60"
                        >
                          {isBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <ThumbsUp className="h-3.5 w-3.5" />
                          )}
                          {hold.status === "APPROVED"
                            ? "Retry TestNet mint"
                            : algorandLive === undefined
                            ? "Approve & mint"
                            : algorandLive
                            ? "Approve & mint real ASA"
                            : "Approve & simulate mint"}
                        </button>
                      )}
                      {canReject && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void act(hold, "reject")}
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] font-semibold text-slate-600 hover:border-rose-200 hover:text-rose-700 disabled:opacity-60"
                        >
                          {isBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <ThumbsDown className="h-3.5 w-3.5" />
                          )}
                          Reject request
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 text-[11px] text-slate-500">
                    {hold.status === "MINTED" ? (
                      <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                        <CheckCircle2 className="h-4 w-4" /> Decision finalized ·
                        no further action
                      </span>
                    ) : hold.status === "REJECTED" ? (
                      <span className="inline-flex items-center gap-1.5 font-medium text-slate-600">
                        <ShieldCheck className="h-4 w-4" /> Rejected by{" "}
                        {hold.decidedBy ?? "registrar"}
                      </span>
                    ) : (
                      "Awaiting registrar decision."
                    )}
                    {hold.decidedAt && (
                      <p className="mt-1 text-[10px] text-slate-400">
                        Decided {new Date(hold.decidedAt).toLocaleString()}
                      </p>
                    )}
                    {hold.decisionNote && (
                      <p className="mt-1 text-[10px] italic text-slate-500">
                        “{hold.decisionNote}”
                      </p>
                    )}
                  </div>
                )}

                <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-2.5">
                  <p className="text-[9px] font-bold uppercase tracking-widest text-slate-400">
                    Intent metadata
                  </p>
                  <dl className="mt-1 space-y-1 text-[10px]">
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500">Mode</dt>
                      <dd className="font-mono text-slate-700">{hold.mode}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500">Attempts</dt>
                      <dd className="font-mono text-slate-700">{hold.attempts}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-slate-500">Created</dt>
                      <dd className="text-slate-700">
                        {new Date(hold.createdAt).toLocaleString()}
                      </dd>
                    </div>
                    {hold.documentHash && (
                      <div className="flex justify-between gap-2">
                        <dt className="text-slate-500">Document SHA-256</dt>
                        <dd
                          className="max-w-[140px] truncate font-mono text-slate-700"
                          title={hold.documentHash}
                        >
                          {hold.documentHash.slice(0, 16)}…
                        </dd>
                      </div>
                    )}
                  </dl>
                  {mint?.explorerUrl && (
                    <a
                      href={mint.explorerUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-2 inline-flex items-center gap-1 text-[10px] font-bold text-indigo-600 hover:text-indigo-800"
                    >
                      Verify on explorer <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
