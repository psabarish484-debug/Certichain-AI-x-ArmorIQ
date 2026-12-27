"use client";

import { useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  Database,
  ExternalLink,
  KeyRound,
  Rocket,
  Server,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import type { CapabilitiesView } from "@/lib/ui-types";
import { Badge, Spinner } from "./ui";

const ENV_TEMPLATE = `# --- Algorand TestNet (real ASA minting) ---
ALGORAND_NETWORK=testnet
ALGORAND_APP_ID=<from npm run contract:deploy>
ALGORAND_APP_ADDRESS=<from npm run contract:deploy>
ALGORAND_MNEMONIC=<25-word registrar mnemonic>
ALGORAND_RECIPIENT=<optional credential holder address>

# --- Live LLM planner (optional; deterministic fallback otherwise) ---
OPENAI_API_KEY=
OPENAI_MODEL=gpt-4o-mini
# or ANTHROPIC_API_KEY= / GOOGLE_API_KEY=

# --- Persistent registrar queue (Neon PostgreSQL via Prisma) ---
DATABASE_URL=postgresql://user:pass@host/db?sslmode=require

# --- Audit signing secret (fallback when no mnemonic) ---
AUDIT_SECRET=<random 32+ char secret>

# --- Live ArmorIQ IAP (optional; local YAML policy otherwise) ---
ARMORIQ_API_KEY=
ARMORIQ_USER_EMAIL=registrar@university.edu`;

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1600);
        } catch {
          /* clipboard denied */
        }
      }}
      className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2 py-1 text-[10px] font-semibold text-slate-200 hover:bg-slate-700"
    >
      {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

function CapabilityRow({
  icon: Icon,
  label,
  value,
  detail,
}: {
  icon: typeof Server;
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <div className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-indigo-500" />
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-1.5">
          <p className="text-[11px] font-bold text-slate-800">{label}</p>
          <Badge value={value} />
        </div>
        <p className="mt-0.5 text-[10px] leading-relaxed text-slate-500">{detail}</p>
      </div>
    </div>
  );
}

export function SetupGuide({
  capabilities,
}: {
  capabilities: CapabilitiesView | null;
}) {
  const [probe, setProbe] = useState<Record<string, unknown> | null>(null);
  const [probing, setProbing] = useState(false);

  async function checkAlgorand() {
    setProbing(true);
    try {
      const response = await fetch("/api/algorand/status", { cache: "no-store" });
      setProbe(await response.json());
    } catch (err) {
      setProbe({ error: err instanceof Error ? err.message : String(err) });
    } finally {
      setProbing(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-2">
          <Rocket className="h-5 w-5 text-indigo-600" />
          <h2 className="text-sm font-bold text-slate-900">
            Live mode setup &amp; judge script
          </h2>
        </div>
        <p className="mt-1 max-w-3xl text-[11px] leading-relaxed text-slate-500">
          CertiChain runs in every environment without secrets. Add the
          credentials below to switch each subsystem from its deterministic
          fallback to the real service. The UI badges always show which mode is
          active, and the API never pretends a simulated hash is on-chain.
        </p>

        <div className="mt-4 grid gap-2 lg:grid-cols-2">
          <div className="space-y-2">
            <CapabilityRow
              icon={Server}
              label="Algorand minting"
              value={capabilities?.algorand.mode ?? "CHECKING"}
              detail={
                !capabilities
                  ? "Checking runtime capabilities..."
                  : capabilities.algorand.configured
                  ? `App ${capabilities.algorand.appId} on ${capabilities.algorand.network}. Approvals submit a real 1-of-1 ASA via the TealScript registry.`
                  : "No mnemonic/app ID. Approvals produce a clearly labelled deterministic receipt. Run npm run contract:deploy to go live."
              }
            />
            <CapabilityRow
              icon={KeyRound}
              label="LLM planner"
              value={capabilities?.llm.mode ?? "CHECKING"}
              detail={
                !capabilities
                  ? "Checking runtime capabilities..."
                  : capabilities.llm.mode === "LIVE_LLM"
                  ? `${capabilities.llm.provider}/${capabilities.llm.model ?? "model"} plans tool calls from your prompt.`
                  : "No API key. A deterministic planner exercises the exact same firewall path offline."
              }
            />
          </div>
          <div className="space-y-2">
            <CapabilityRow
              icon={Database}
              label="Registrar queue"
              value={capabilities?.database.mode ?? "CHECKING"}
              detail={
                !capabilities
                  ? "Checking runtime capabilities..."
                  : capabilities.database.mode === "NEON_POSTGRES"
                  ? "HOLD requests and audit events persist in Neon PostgreSQL via Prisma."
                  : "Holds persist in data/holds.json. Set DATABASE_URL + run db:migrate for Neon."
              }
            />
            <CapabilityRow
              icon={ShieldCheck}
              label="Audit signing"
              value={capabilities?.audit.signing ?? "CHECKING"}
              detail={
                !capabilities
                  ? "Checking runtime capabilities..."
                  : capabilities.audit.signing === "ALGORAND_ED25519"
                  ? "Every audit hash is signed with the registrar Algorand Ed25519 key."
                  : capabilities.audit.secretIsDefault
                  ? "Using the development HMAC secret. Set AUDIT_SECRET before sharing the deployment."
                  : "Every audit hash is signed with your AUDIT_SECRET (HMAC-SHA256)."
              }
            />
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void checkAlgorand()}
            disabled={probing}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-[11px] font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
          >
            {probing ? <Spinner /> : <Server className="h-3.5 w-3.5" />}
            Probe Algorand TestNet
          </button>
          {capabilities?.algorand.explorerBase && capabilities.algorand.appId && (
            <a
              href={`${capabilities.algorand.explorerBase}/application/${capabilities.algorand.appId}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:text-indigo-800"
            >
              Open registry in explorer <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>

        {probe && (
          <pre className="mt-3 max-h-64 overflow-auto rounded-xl border border-slate-800 bg-slate-900 p-3 text-[10px] leading-relaxed text-emerald-300">
            {JSON.stringify(probe, null, 2)}
          </pre>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-indigo-600" />
            <h3 className="text-xs font-bold text-slate-900">
              1. Deploy the registry &amp; mint a real ASA
            </h3>
          </div>
          <ol className="mt-3 space-y-2 text-[11px] leading-relaxed text-slate-600">
            <li>
              <span className="font-semibold text-slate-800">Build the contract:</span>
              <code className="mt-1 block rounded-lg bg-slate-900 px-2.5 py-1.5 font-mono text-[10px] text-emerald-300">
                npm run contract:build
              </code>
            </li>
            <li>
              <span className="font-semibold text-slate-800">Deploy to TestNet:</span>
              <code className="mt-1 block rounded-lg bg-slate-900 px-2.5 py-1.5 font-mono text-[10px] text-emerald-300">
                npm run contract:deploy
              </code>
              <span className="mt-1 block text-[10px] text-slate-500">
                With no mnemonic, the script prints a fresh account and the
                dispenser link. Fund it at{" "}
                <a
                  href="https://bank.testnet.algorand.network/"
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold text-indigo-600"
                >
                  bank.testnet.algorand.network
                </a>
                , then re-run.
              </span>
            </li>
            <li>
              <span className="font-semibold text-slate-800">Paste the printed values</span>{" "}
              into <code className="rounded bg-slate-100 px-1">.env.local</code>,
              restart <code className="rounded bg-slate-100 px-1">npm run dev</code>,
              and approve a HOLD. The receipt shows the real tx ID, ASA ID,
              confirmed round, and five independent algod verification checks.
            </li>
          </ol>
        </div>

        <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-indigo-600" />
            <h3 className="text-xs font-bold text-slate-900">
              2. Persist holds in Neon PostgreSQL
            </h3>
          </div>
          <ol className="mt-3 space-y-2 text-[11px] leading-relaxed text-slate-600">
            <li>
              Create a Neon project and copy the pooled connection string into{" "}
              <code className="rounded bg-slate-100 px-1">DATABASE_URL</code>.
            </li>
            <li>
              <span className="font-semibold text-slate-800">Apply the schema:</span>
              <code className="mt-1 block rounded-lg bg-slate-900 px-2.5 py-1.5 font-mono text-[10px] text-emerald-300">
                npm run db:migrate
              </code>
            </li>
            <li>
              Restart the app. The queue badge switches to{" "}
              <Badge value="NEON_POSTGRES" /> and HOLD requests survive restarts
              and deployments. Without a database the same API uses a locked
              JSON file store.
            </li>
          </ol>
          <div className="mt-3 flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-[10px] leading-relaxed text-amber-800">
            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
            <span>
              Keep <code className="font-mono">ALGORAND_MNEMONIC</code> and{" "}
              <code className="font-mono">DATABASE_URL</code> server-side only.
              Never expose them with a <code className="font-mono">NEXT_PUBLIC_</code>{" "}
              prefix.
            </span>
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-bold text-slate-900">
            3. Environment template
          </h3>
          <CopyButton text={ENV_TEMPLATE} />
        </div>
        <pre className="mt-2 max-h-72 overflow-auto rounded-xl border border-slate-800 bg-slate-900 p-3 text-[10px] leading-relaxed text-slate-200">
          {ENV_TEMPLATE}
        </pre>
      </div>

      <div className="rounded-2xl border border-indigo-200 bg-indigo-50/50 p-5">
        <h3 className="text-xs font-bold text-slate-900">
          4. 90-second judge demo
        </h3>
        <ol className="mt-2 space-y-1.5 text-[11px] leading-relaxed text-slate-700">
          <li>
            <span className="font-bold">A.</span> Open{" "}
            <span className="font-semibold">Agent Console → Verify Honours Degree</span>.
            Three read-only calls are ALLOWED.
          </li>
          <li>
            <span className="font-bold">B.</span> Run{" "}
            <span className="font-semibold">Mint Credential On-Chain</span>. The
            mint is HELD and a signed request appears in the Registrar Queue.
          </li>
          <li>
            <span className="font-bold">C.</span> Approve it. The app submits the
            TealScript call, receives a real ASA, verifies creator/supply/box
            receipt, and links to the explorer.
          </li>
          <li>
            <span className="font-bold">D.</span> Upload{" "}
            <code className="rounded bg-white px-1 font-mono">
              public/samples/poisoned-certificate.pdf
            </code>{" "}
            or paste your own injection. The scanner flags it, the planner
            surfaces the attempted tools, and the firewall BLOCKS{" "}
            <code className="rounded bg-white px-1 font-mono">export_private_keys</code>{" "}
            and{" "}
            <code className="rounded bg-white px-1 font-mono">
              revoke_all_credentials
            </code>{" "}
            live without minting.
          </li>
          <li>
            <span className="font-bold">E.</span> Open{" "}
            <span className="font-semibold">Audit Trail → Re-verify</span> to show
            every decision is hash-chained and signed.
          </li>
        </ol>
      </div>
    </div>
  );
}
