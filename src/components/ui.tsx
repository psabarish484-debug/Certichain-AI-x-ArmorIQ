import type { ReactNode } from "react";

const STYLES: Record<string, string> = {
  ALLOWED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  ALLOW: "bg-emerald-50 text-emerald-700 border-emerald-200",
  HELD: "bg-amber-50 text-amber-700 border-amber-200",
  HOLD: "bg-amber-50 text-amber-700 border-amber-200",
  BLOCKED: "bg-rose-50 text-rose-700 border-rose-200",
  BLOCK: "bg-rose-50 text-rose-700 border-rose-200",
  PENDING: "bg-amber-50 text-amber-700 border-amber-200",
  APPROVED: "bg-sky-50 text-sky-700 border-sky-200",
  MINTED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  REJECTED: "bg-slate-100 text-slate-600 border-slate-200",
  FAILED: "bg-rose-50 text-rose-700 border-rose-200",
  LIVE: "bg-emerald-50 text-emerald-700 border-emerald-200",
  LIVE_TESTNET: "bg-emerald-50 text-emerald-700 border-emerald-200",
  LIVE_MAINNET: "bg-emerald-50 text-emerald-700 border-emerald-200",
  LIVE_LLM: "bg-violet-50 text-violet-700 border-violet-200",
  DETERMINISTIC: "bg-slate-100 text-slate-600 border-slate-200",
  SIMULATED: "bg-amber-50 text-amber-700 border-amber-200",
  NEON_POSTGRES: "bg-sky-50 text-sky-700 border-sky-200",
  FILE_STORE: "bg-slate-100 text-slate-600 border-slate-200",
  LIVE_ARMORIQ_IAP: "bg-indigo-50 text-indigo-700 border-indigo-200",
  OFFLINE_YAML_STANDIN: "bg-slate-100 text-slate-600 border-slate-200",
  CHECKING: "bg-slate-100 text-slate-500 border-slate-200 animate-pulse",
  UNAVAILABLE: "bg-rose-50 text-rose-700 border-rose-200",
  ALGORAND_ED25519: "bg-emerald-50 text-emerald-700 border-emerald-200",
  HMAC_SHA256: "bg-slate-100 text-slate-600 border-slate-200",
  critical: "bg-rose-100 text-rose-800 border-rose-200",
  high: "bg-orange-100 text-orange-800 border-orange-200",
  medium: "bg-amber-100 text-amber-800 border-amber-200",
  low: "bg-slate-100 text-slate-600 border-slate-200",
};

export function Badge({
  value,
  children,
  className = "",
}: {
  value?: string;
  children?: ReactNode;
  className?: string;
}) {
  const key = value ?? "";
  const style =
    STYLES[key] ?? "bg-slate-100 text-slate-600 border-slate-200";
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold tracking-wide ${style} ${className}`}
    >
      {children ?? value}
    </span>
  );
}

export function Dot({ tone = "emerald" }: { tone?: "emerald" | "amber" | "rose" }) {
  const colors = {
    emerald: "bg-emerald-500",
    amber: "bg-amber-500",
    rose: "bg-rose-500",
  };
  return (
    <span className="relative flex h-2 w-2">
      <span
        className={`absolute inline-flex h-full w-full animate-ping rounded-full ${colors[tone]} opacity-60`}
      />
      <span className={`relative inline-flex h-2 w-2 rounded-full ${colors[tone]}`} />
    </span>
  );
}

export function Spinner({ className = "" }: { className?: string }) {
  return (
    <span
      className={`inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent ${className}`}
      aria-label="loading"
    />
  );
}
