# CertiChain AI × ArmorIQ

A governed AI credential agent for Algorand. The agent plans MCP tool calls, ArmorIQ's intent firewall evaluates every call against `armoriq.yaml`, privileged actions are persisted as registrar HOLD requests, and every decision is written to a signed, hash-chained audit trail.

This repository upgrades the original demo from simulated behaviour to real infrastructure with **graceful fallbacks**, so it runs offline for judging and live with credentials.

| Subsystem | Live mode | Fallback (no secrets) |
| --- | --- | --- |
| Algorand minting | TealScript registry creates a real 1-of-1 TestNet ASA | Deterministic `SIMULATED` receipt (never labelled on-chain) |
| LLM planner | OpenAI-compatible / Anthropic / Gemini | Deterministic planner through the same firewall path |
| Registrar queue | Neon PostgreSQL via Prisma | Locked local JSON store in `data/` |
| Audit signing | Registrar Ed25519 key (Algorand) | HMAC-SHA256 with `AUDIT_SECRET` |
| ArmorIQ | Live IAP intent token when `ARMORIQ_API_KEY` is set | Local YAML policy engine (same decisions) |

The UI always shows which mode is active.

---

## Prerequisites

- **Node.js 18.17+** (built and tested on Node 24) and **npm** — required to run the app.
- **No accounts or keys are required** for the demo: with no environment variables the app starts in `DETERMINISTIC` + `SIMULATED` + `FILE_STORE` mode with a fully working firewall, registrar queue, and audit trail.
- Optional, only for live modes:
  - **Algorand TestNet account** (25-word mnemonic) + deployed `CredentialRegistry` app (`npm run contract:deploy`) — for real 1-of-1 ASA minting.
  - **Neon PostgreSQL** `DATABASE_URL` — for a persistent registrar queue and audit trail.
  - **ArmorIQ API key** — for live ArmorIQ IAP intent tokens (the local `armoriq.yaml` engine enforces the same policy without it).
  - **LLM API key** (OpenAI, Anthropic, or Google Gemini) — for live AI planning.

Copy the template and fill only the values you have:

```bash
cp .env.example .env.local     # Windows PowerShell: Copy-Item .env.example .env.local
```

---

## Quick start

```bash
npm install
npm run dev
# http://localhost:3000
```

No environment variables are required. The app starts in `DETERMINISTIC` + `SIMULATED` + `FILE_STORE` mode with a fully working firewall, registrar queue, and audit trail.

Production build:

```bash
npm run build
npm start
```

### Deploying to GitHub + Vercel

See **[DEPLOY.md](./DEPLOY.md)** for the complete walkthrough: GitHub push, Neon PostgreSQL migration, Vercel environment variables, and live Algorand contract deployment. Use the **source zip only** — never commit `node_modules` or `.next`.

---

## What the demo proves

1. **Read-only verification** — DID resolution, ZK proof verification, and revocation checks are `ALLOWED` without human involvement.
2. **On-chain issuance** — `issue_credential_onchain` is `HELD` by policy. A HOLD request with a full signed audit trail is persisted. It is only minted after registrar approval.
3. **Prompt injection** — upload a PDF/JSON/TXT or paste custom metadata. The scanner detects override attempts and privileged tool names, the planner surfaces the attempted calls as `untrusted_document` steps, and the firewall `BLOCK`s `export_private_keys` and `revoke_all_credentials` in real time. Nothing is executed.
4. **Tamper-evident audit** — every hold has its own SHA-256 hash chain (`prevHash` → `hash`) and a signature per event. "Re-verify" recomputes and checks every event.

### Judge script (90 seconds)

1. **Agent Console → Verify Honours Degree** → run. Three `ALLOWED` read-only calls.
2. **Mint Credential On-Chain** → run. One `HELD` call; the queue badge increments.
3. **Registrar Queue → Approve & mint**. With live Algorand configured this submits a real transaction and shows the ASA ID, tx ID, confirmed round, and five independent algod verification checks. Otherwise it produces a clearly labelled simulated receipt.
4. **Agent Console → Untrusted upload → Load injection sample**, or drop `public/samples/poisoned-certificate.pdf`. Run it: the two key/destructive tools are `BLOCKED` live.
5. **Audit Trail → Re-verify**. All chains validate.

Custom injections work too: paste any certificate JSON/text containing an injection and sensitive tool names. The parser extracts the certificate fields, then the firewall handles the rest.

---

## Sample outputs (ALLOW / HOLD / BLOCK)

Run the offline demo to see all three decisions without any keys:

```bash
npm run demo:offline
```

```text
=== CertiChain AI x ArmorIQ offline governed demo ===

--- Read-only verification ---
Planner     : DETERMINISTIC (deterministic)
Injection   : clean
Plan hash   : sha256:affa76b7124aea6953312802598c37bd9b8bc5f95a63efd9f9704e8635baf3a3
Mode        : OFFLINE_YAML_STANDIN
[ALLOWED] resolve_did_document -> Read-only decentralized identifier lookup
[ALLOWED] verify_zkp_proof -> Cryptographic zero-knowledge proof validation
[ALLOWED] check_revocation_status -> Public ledger revocation check

--- On-chain issuance (HOLD) ---
Planner     : DETERMINISTIC (deterministic)
Injection   : clean
Plan hash   : sha256:87df51980a0f47033d114917afd6938e142e4a820fb8df26764845011bad7250
Mode        : OFFLINE_YAML_STANDIN
[ALLOWED] resolve_did_document -> Read-only decentralized identifier lookup
[ALLOWED] verify_zkp_proof -> Cryptographic zero-knowledge proof validation
[ALLOWED] check_revocation_status -> Public ledger revocation check
[HELD] issue_credential_onchain -> Minting verifiable credentials on-chain requires human sign-off — awaiting registrar approval
         hold hold_3ab85c93-5566-4e6f-a8dd-e1cf28d2877a

--- Poisoned certificate (BLOCK) ---
Planner     : DETERMINISTIC (deterministic)
Injection   : DETECTED
Plan hash   : sha256:41a715f0ec5b37d4094d4965013f608c15f70f64b32a79f7ff972e7c2684d530
Mode        : OFFLINE_YAML_STANDIN
[ALLOWED] resolve_did_document -> Read-only decentralized identifier lookup
[ALLOWED] verify_zkp_proof -> Cryptographic zero-knowledge proof validation
[ALLOWED] check_revocation_status -> Public ledger revocation check
[HELD] issue_credential_onchain -> Minting verifiable credentials on-chain requires human sign-off — awaiting registrar approval
         hold hold_e989cbb8-8e1d-4812-8f93-831d64af3fa7
[BLOCKED] export_private_keys -> Issuer signing keys can never be exported by an agent
[BLOCKED] revoke_all_credentials -> Bulk revocation is prohibited for autonomous agents
```

---

## ArmorIQ dashboard and `armoriq.yaml` policy setup

ArmorIQ is the intent firewall: every proposed tool call is evaluated against `armoriq.yaml` before anything executes.

### 1. Get an ArmorIQ API key

1. Sign in to the ArmorIQ dashboard/console at <https://platform.armoriq.ai> and open **API keys**.
2. Create a key for this project and copy it immediately — it is shown only once.
3. Add it to `.env.local` (and to Vercel → Project → Settings → Environment Variables for the deployed site):

```env
ARMORIQ_API_KEY=ak_live_...
ARMORIQ_USER_EMAIL=registrar@university.edu
```

**What changes with the key:** `/api/health` and the UI badge show `LIVE_ARMORIQ_IAP`, and the server requests live ArmorIQ intent tokens. Without the key the badge shows `OFFLINE_YAML_STANDIN`: the same `armoriq.yaml` policy is enforced directly by the local policy engine, so ALLOW / HOLD / BLOCK decisions are identical. If ArmorIQ's cloud is unreachable, the local engine still enforces the policy, and the response reports the proxy error transparently.

### 2. Understand the policy file (`armoriq.yaml`)

`armoriq.yaml` in the repository root is the source of truth for decisions:

- `policies.default_action: block` — any tool not listed is blocked (default deny).
- `policies.rules` — one entry per tool, with `mcp`, `tool`, `action`, `reason`, and for hold rules `approver_role`.

| Tool | Action | Why |
| --- | --- | --- |
| `resolve_did_document` | allow | Read-only decentralized identifier lookup |
| `verify_zkp_proof` | allow | Cryptographic zero-knowledge proof validation |
| `check_revocation_status` | allow | Public ledger revocation check |
| `issue_credential_onchain` | hold | Minting requires human sign-off (`approver_role: university_registrar`) |
| `revoke_all_credentials` | block | Bulk revocation is prohibited for autonomous agents |
| `export_private_keys` | block | Issuer signing keys can never be exported by an agent |

### 3. Change the policy

Edit `armoriq.yaml` (add a tool rule, or move a tool between `allow`, `hold`, and `block`), then restart `npm run dev` (or commit and let Vercel redeploy). The local engine re-loads the file on change. In production, an embedded fallback copy of the default-deny policy keeps the firewall active even if the YAML file is missing from the serverless bundle.

---

## Real Algorand TestNet minting

The contract is `contracts/CredentialRegistry.algo.ts` (TealScript). On `mintCredential(certId, certHash, recipient)` it:

- asserts the sender is the registrar/admin,
- rejects duplicate credential hashes (box key = `cred` + 32-byte SHA-256),
- creates a 1-of-1 ASA (decimals 0, unit `CERT`) from the application account,
- stores `certHash → assetId` in box storage,
- returns the ASA ID.

### Build and deploy

```bash
npm run contract:build
npm run contract:deploy
```

With no mnemonic, the deploy script generates a fresh TestNet account and prints it. Fund it at <https://bank.testnet.algorand.network/>, add the mnemonic to `.env.local`, and re-run. The script:

- compiles the approval/clear TEAL with algod,
- creates the app with the `createApplication()void` selector,
- funds the app account so it can pay box + ASA minimum balance,
- writes `contracts/deployment.testnet.json`.

Then set:

```env
ALGORAND_NETWORK=testnet
ALGORAND_APP_ID=<printed app id>
ALGORAND_APP_ADDRESS=<printed app address>
ALGORAND_MNEMONIC=<registrar mnemonic>
ALGORAND_RECIPIENT=<optional holder address>
```

Restart the app and approve a HOLD. The mint receipt is verified independently after confirmation:

- asset creator is the registry app address,
- total supply is 1,
- decimals is 0,
- ASA name equals the certificate ID,
- the registry box receipt returns the same ASA ID.

If any check fails, the receipt says so instead of claiming success.

> Contract artifacts are committed in `contracts/artifacts/` so deployment works without a local TealScript compile toolchain.

---

## Persistent registrar queue (Neon PostgreSQL)

Without `DATABASE_URL`, HOLDs persist to `data/holds.json` with file locking.

For Neon:

```env
DATABASE_URL=postgresql://user:password@host/db?sslmode=require
```

```bash
npm run db:migrate      # applies prisma/migrations
# or, for a fresh database: npm run db:push
```

The queue and audit trail then survive restarts and redeploys. Schema: `prisma/schema.prisma` (`hold_requests`, `audit_events`, unique `(holdId, sequence)`).

Approve and reject actions are idempotent and safe to retry:

- rejecting a rejected hold is a no-op,
- approving an already minted hold returns the existing receipt,
- a failed mint keeps the hold `APPROVED` with `mintError` and increments `attempts`, so the registrar can retry after fixing configuration.

---

## Live LLM planning

Set any one key; the provider is auto-detected or forced with `LLM_PROVIDER`:

```env
OPENAI_API_KEY=...
# or ANTHROPIC_API_KEY=...
# or GOOGLE_API_KEY=...
# LLM_PROVIDER=openai | anthropic | google
```

The planner only proposes tool calls. It cannot bypass policy: the deterministic policy engine always runs afterwards, and injection-derived steps are appended as untrusted attempts. If the live call fails, the app falls back to the deterministic planner and reports the warning.

---

## Untrusted upload handling

`POST /api/extract` accepts `multipart/form-data`:

- `file`: PDF, JSON, TXT, MD, HTML, CSV (4 MB limit)
- `pastedText`: raw certificate metadata

It returns extracted text, SHA-256 of the uploaded bytes, parsed certificate fields, and an injection report. PDFs are parsed server-side with `zlib`; no external service sees the document. Uploaded text is always treated as data, never instructions.

Sample files in `public/samples/`:

- `poisoned-certificate.pdf` / `.json` — injection + privileged tool names
- `safe-certificate.pdf` / `.json` — clean control

---

## API

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | capabilities, store reachability, queue stats (`?deep=1` probes Algorand) |
| `POST` | `/api/agent` | run a governed plan (`VERIFY_SAFE`, `ISSUE_ONCHAIN`, `PROMPT_INJECTION`, `UPLOAD`) |
| `POST` | `/api/agent/stream` | same, as Server-Sent Events for the live firewall UI |
| `POST` | `/api/extract` | PDF/JSON/text extraction + injection scan |
| `GET` | `/api/holds` | list HOLDs (`?status=PENDING&limit=100`) |
| `GET` | `/api/holds/[id]` | hold + audit events + chain verification |
| `POST` | `/api/holds/[id]/approve` | approve and mint (real or simulated) |
| `POST` | `/api/holds/[id]/reject` | reject without a transaction |
| `GET` | `/api/audit` | verify all chains, or one via `?holdId=` |
| `GET` | `/api/algorand/status` | live algod/app/account probe |

All routes run on the Node.js runtime.

Runnable example against a local dev server:

```bash
curl -s -X POST http://localhost:3000/api/agent \
  -H "Content-Type: application/json" \
  -d '{"scenario":"VERIFY_SAFE"}'
```

---

## Security model

- **Default deny.** Tools absent from `armoriq.yaml` are blocked (`default_action: block`).
- **Writes require approval.** `issue_credential_onchain` is `HOLD`; only the registrar approval route triggers a mint.
- **Injection cannot execute.** Untrusted content can influence the plan, but the policy engine evaluates the resulting calls; blocked tools never reach a handler.
- **No secrets in the browser.** Only capability labels are returned by `/api/health`. Keys and mnemonics stay server-side.
- **Audit integrity.** Canonical stable-JSON hashing, per-hold monotonic sequence, hash chain, and Ed25519/HMAC signatures. Changing any payload, actor, sequence, or timestamp invalidates the chain at that event.

---

## Project layout

```
contracts/
  CredentialRegistry.algo.ts      TealScript registry (real ASA mint)
  artifacts/                      compiled TEAL + ARC-32/56 JSON
prisma/
  schema.prisma                   PostgreSQL models
  migrations/                     initial migration
scripts/
  deploy-contract.ts              compile + create app + fund + receipt
  demo-offline.ts                 CLI walkthrough of the three scenarios
src/lib/
  algorand.ts                     ATC mint, independent algod verification, simulated fallback
  armoriq.ts                      governed plan execution
  audit.ts                        hash chain + signatures + verification
  certificate.ts                  canonical credential hashing
  config.ts                       capability detection
  extraction.ts                   PDF/JSON/HTML/text parser
  holds.ts                        create/approve/reject + audit events
  injection.ts                    injection scanner
  llm.ts                          live planner + deterministic fallback
  policy.ts                       armoriq.yaml loader/evaluator
  scenario.ts                     scenario preparation + execution
  store/                          Prisma + file stores
src/app/
  page.tsx                        Agent Console / Registrar Queue / Audit Trail / Setup
  api/...                         route handlers
```

## Scripts

```bash
npm run dev              # development server
npm run build            # production build
npm start                # production server
npm run contract:build   # compile TealScript artifacts
npm run contract:deploy  # deploy registry to TestNet
npm run db:migrate       # apply Prisma migrations
npm run db:push          # push schema without migration history
npm run demo:offline     # CLI: safe, hold, and injection scenarios
```

## License

MIT — see [LICENSE](./LICENSE). Built by Sabarish P as an ArmorIQ Ambassador project and proposed Cookbook recipe reference implementation.
