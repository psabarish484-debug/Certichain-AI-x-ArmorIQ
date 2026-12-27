"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  ClipboardCheck,
  Layers,
  LayoutDashboard,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Wrench,
} from "lucide-react";
import type { CapabilitiesView, HealthResponse } from "@/lib/ui-types";
import { Badge, Dot } from "@/components/ui";
import { ScenarioConsole } from "@/components/ScenarioConsole";
import { HoldQueue } from "@/components/HoldQueue";
import { AuditTrail } from "@/components/AuditTrail";
import { SetupGuide } from "@/components/SetupGuide";

type TabId = "console" | "queue" | "audit" | "setup";

const TABS: Array<{
  id: TabId;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: "console", label: "Agent Console", icon: Sparkles },
  { id: "queue", label: "Registrar Queue", icon: ClipboardCheck },
  { id: "audit", label: "Audit Trail", icon: ShieldCheck },
  { id: "setup", label: "Live Setup", icon: Wrench },
];

export default function CertiChainArmorIQPage() {
  const [tab, setTab] = useState<TabId>("console");
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const loadHealth = useCallback(async () => {
    setRefreshing(true);
    try {
      const response = await fetch("/api/health", { cache: "no-store" });
      const json = (await response.json()) as HealthResponse;
      if (!response.ok) throw new Error("Health check failed");
      setHealth(json);
      setHealthError(null);
    } catch (err) {
      setHealthError(err instanceof Error ? err.message : "Health check failed");
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  const capabilities: CapabilitiesView | null = health?.capabilities ?? null;
  const pending = health?.queue?.PENDING ?? 0;
  const totalHolds = health?.queue?.TOTAL ?? 0;
  const minted = health?.queue?.MINTED ?? 0;
  const rejected = health?.queue?.REJECTED ?? 0;

  function refreshAll() {
    setRefreshKey((value) => value + 1);
    void loadHealth();
  }

  const algorandLive = capabilities?.algorand.configured ?? false;
  const llmLive = capabilities?.llm.mode === "LIVE_LLM";
  const dbLive = capabilities?.database.mode === "NEON_POSTGRES";
  const runtimePending = !health;
  const pendingBadge = healthError ? "UNAVAILABLE" : "CHECKING";
  const pendingLabel = healthError ? "UNAVAILABLE" : "CHECKING…";
  const runtimeHint = healthError
    ? "runtime status unavailable"
    : "checking runtime…";

  return (
    <main className="min-h-screen bg-[radial-gradient(ellipse_at_top,_#eef2ff_0%,_#f8fafc_45%,_#f8fafc_100%)]">
      <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/85 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-sm">
              <Layers className="h-5 w-5" />
            </span>
            <div>
              <h1 className="text-sm font-black tracking-tight text-slate-900">
                CertiChain AI <span className="text-slate-400">×</span> ArmorIQ
              </h1>
              <p className="text-[10px] font-medium text-slate-500">
                Governed credential agent · Algorand TestNet · live intent firewall
              </p>
            </div>
          </div>

          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            <Badge value={capabilities?.llm.mode ?? pendingBadge}>
              {capabilities ? undefined : pendingLabel}
            </Badge>
            <Badge value={capabilities?.algorand.mode ?? pendingBadge}>
              {capabilities ? undefined : pendingLabel}
            </Badge>
            <Badge value={capabilities?.database.mode ?? pendingBadge}>
              {capabilities ? undefined : pendingLabel}
            </Badge>
            <Badge value={capabilities?.armoriq.mode ?? pendingBadge}>
              {capabilities ? undefined : pendingLabel}
            </Badge>
            <button
              type="button"
              onClick={refreshAll}
              className="ml-1 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[10px] font-semibold text-slate-600 hover:border-slate-300"
              title="Refresh capabilities and queue"
            >
              <RefreshCw className={`h-3 w-3 ${refreshing ? "animate-spin" : ""}`} />
              Sync
            </button>
          </div>
        </div>

        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-1 px-4 pb-2 sm:px-6">
          {TABS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-bold transition ${
                  active
                    ? "bg-slate-900 text-white shadow-sm"
                    : "text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
                {item.id === "queue" && pending > 0 && (
                  <span className="rounded-full bg-amber-400 px-1.5 text-[9px] font-black text-amber-950">
                    {pending}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6">
        {/* Status strip */}
        <section className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            {
              label: "Pending holds",
              value: health ? pending : "—",
              hint: runtimePending ? runtimeHint : "awaiting registrar",
              tone: pending > 0 ? "amber" : "slate",
            },
            {
              label: "Minted on-chain",
              value: health ? minted : "—",
              hint: runtimePending
                ? runtimeHint
                : algorandLive
                ? "real TestNet ASA"
                : "simulated receipts",
              tone: "emerald",
            },
            {
              label: "Rejected intents",
              value: health ? rejected : "—",
              hint: runtimePending ? runtimeHint : "no transaction",
              tone: "slate",
            },
            {
              label: "Total intents",
              value: health ? totalHolds : "—",
              hint: runtimePending ? runtimeHint : "persisted, audited",
              tone: "indigo",
            },
          ].map((card) => (
            <div
              key={card.label}
              className={`rounded-xl border px-3 py-2.5 ${
                card.tone === "amber"
                  ? "border-amber-200 bg-amber-50/70"
                  : card.tone === "emerald"
                  ? "border-emerald-200 bg-emerald-50/70"
                  : card.tone === "indigo"
                  ? "border-indigo-200 bg-indigo-50/70"
                  : "border-slate-200 bg-white"
              }`}
            >
              <p className="flex items-center gap-1 text-[9px] font-bold uppercase tracking-widest text-slate-500">
                <Activity className="h-3 w-3" /> {card.label}
              </p>
              <p className="mt-0.5 text-2xl font-black leading-none text-slate-900">
                {card.value}
              </p>
              <p className="mt-1 text-[10px] text-slate-500">{card.hint}</p>
            </div>
          ))}
        </section>

        {healthError && (
          <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-700">
            {healthError}
          </div>
        )}

        {!health && !healthError && (
          <div className="mb-4 flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50/60 px-3 py-2.5 text-[11px] text-indigo-800">
            <Dot /> Connecting to the governed agent runtime...
          </div>
        )}

        {tab === "console" && (
          <ScenarioConsole
            capabilities={capabilities}
            onQueueChanged={loadHealth}
            onNavigate={(next) => setTab((next as TabId) ?? "console")}
          />
        )}
        {tab === "queue" && (
          <HoldQueue
            capabilities={capabilities}
            refreshKey={refreshKey}
            onChanged={loadHealth}
          />
        )}
        {tab === "audit" && <AuditTrail refreshKey={refreshKey} />}
        {tab === "setup" && <SetupGuide capabilities={capabilities} />}

        <footer className="mt-8 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 text-[10px] text-slate-400">
          <p>
            ArmorIQ intent firewall · TealScript registry on Algorand · Prisma
            audit store
          </p>
          <p className="inline-flex items-center gap-1.5">
            <span className={`h-1.5 w-1.5 rounded-full ${!health ? "bg-slate-300" : llmLive ? "bg-violet-500" : "bg-slate-300"}`} />
            planner {!health ? "checking…" : llmLive ? "live" : "deterministic"}
            <span className={`h-1.5 w-1.5 rounded-full ${!health ? "bg-slate-300" : dbLive ? "bg-sky-500" : "bg-slate-300"}`} />
            store {!health ? "checking…" : dbLive ? "postgres" : "file"}
            <span
              className={`h-1.5 w-1.5 rounded-full ${!health ? "bg-slate-300" : algorandLive ? "bg-emerald-500" : "bg-amber-400"}`}
            />
            chain {!health ? "checking…" : algorandLive ? "live" : "simulated"}
          </p>
        </footer>
      </div>
    </main>
  );
}
