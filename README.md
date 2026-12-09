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

MIT — demo/reference implementation for the hackathon submission.
