# Deploy to GitHub + Vercel

Use the **source zip** (`certichain-ai-armoriq-upgraded.zip` / `certichain-ai-armoriq-github.zip`), not the full offline bundle. `node_modules` and `.next` must not be committed.

---

## 1. Create the GitHub repository

On <https://github.com/new>:

- Repository name: `certichain-ai-armoriq`
- Visibility: your choice
- **Do not** add a README, `.gitignore`, or license (the project already has them)

Then, from the extracted project folder:

```powershell
cd certichain-ai-armoriq-main
git init
git add .
git commit -m "CertiChain AI x ArmorIQ: governed credential agent with real Algorand minting"
git branch -M main
git remote add origin https://github.com/<YOUR_USERNAME>/certichain-ai-armoriq.git
git push -u origin main
```

If Git asks for credentials, use a GitHub Personal Access Token as the password, or sign in with Git Credential Manager.

### What is committed

`src/`, `contracts/` (including compiled artifacts), `prisma/`, `public/samples/`, `scripts/`, `README.md`, `DEPLOY.md`, `armoriq.yaml`, `package.json`, `package-lock.json`, config files.

Ignored automatically: `node_modules/`, `.next/`, `.env*`, `data/`, `contracts/deployment.*.json`.

> Never commit `.env.local`. The repository contains only `.env.example`.

---

## 2. Create the Neon database

1. Create a project at <https://neon.tech>.
2. Copy the **pooled** connection string.
3. Apply the schema once from your machine:

```powershell
cd certichain-ai-armoriq-main
$env:DATABASE_URL="postgresql://USER:PASSWORD@HOST/DB?sslmode=require"
npx prisma migrate deploy
```

This creates `hold_requests` and `audit_events`.

Without `DATABASE_URL` on Vercel, the app still boots (using `/tmp`) but HOLDs and audit events are **not durable**. Use Neon for the real demo.

---

## 3. Deploy the Algorand contract (once, locally)

Real minting needs the deployed registry and a funded registrar key.

```powershell
npm install
npm run contract:build
npm run contract:deploy
```

With no mnemonic, the script prints a fresh TestNet account. Fund it at <https://bank.testnet.algorand.network/>, add it to `.env.local`, and re-run:

```env
ALGORAND_NETWORK=testnet
ALGORAND_MNEMONIC=<25-word mnemonic>
```

The script prints and saves:

```env
ALGORAND_APP_ID=<app id>
ALGORAND_APP_ADDRESS=<app address>
```

Keep `contracts/deployment.testnet.json` locally; it is gitignored.

---

## 4. Import the project into Vercel

1. Open <https://vercel.com/new>.
2. Import the GitHub repository.
3. Framework preset: **Next.js** (auto-detected).
4. Root directory: `./`
5. Build command: leave default (`npm run build`). It runs `prisma generate && next build`.
6. Add the environment variables below, then **Deploy**.

### Required for the full demo

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | Neon pooled PostgreSQL connection string |
| `AUDIT_SECRET` | long random string (e.g. `openssl rand -base64 48`) |
| `ALGORAND_NETWORK` | `testnet` |
| `ALGORAND_APP_ID` | app ID from `npm run contract:deploy` |
| `ALGORAND_APP_ADDRESS` | app address from the deploy receipt |
| `ALGORAND_MNEMONIC` | 25-word registrar mnemonic (Secret) |
| `ALGORAND_RECIPIENT` | optional holder address |

### Optional

| Variable | Purpose |
| --- | --- |
| `OPENAI_API_KEY` / `OPENAI_MODEL` | live planner via OpenAI-compatible API |
| `ANTHROPIC_API_KEY` / `ANTHROPIC_MODEL` | live planner via Anthropic |
| `GOOGLE_API_KEY` / `GEMINI_MODEL` | live planner via Gemini |
| `LLM_PROVIDER` | force `openai`, `anthropic`, or `google` |
| `ARMORIQ_API_KEY` | live ArmorIQ IAP intent tokens |
| `ARMORIQ_USER_EMAIL` | registrar email in audit events |

Set them for **Production, Preview, and Development** unless you intentionally want different modes.

### Security notes

- Never prefix secrets with `NEXT_PUBLIC_`.
- `ALGORAND_MNEMONIC` controls real TestNet funds and the audit signer. Use a dedicated TestNet-only account.
- `AUDIT_SECRET` is the HMAC signing key when no mnemonic is configured. Rotating it invalidates verification of existing HMAC-signed chains.
- The app intentionally exposes no secret values via `/api/health`; it only reports mode badges.

---

## 5. Verify the deployment

Open:

- `https://<project>.vercel.app/` — UI loads
- `https://<project>.vercel.app/api/health` — check badges and `database.reachable: true`
- Run **Mint Credential On-Chain**, approve it in **Registrar Queue**, then open the explorer link
- Upload `public/samples/poisoned-certificate.pdf` and confirm both privileged tools are `BLOCKED`
- Open **Audit Trail → Re-verify** and confirm `all chains verified`

---

## Vercel-specific behaviour

- **Uploads are limited to 4 MB** because of Vercel's serverless request-size limit. The UI, API, and parser all enforce 4 MB.
- **File store fallback writes to `/tmp`** on Vercel. It prevents crashes but is ephemeral. Configure `DATABASE_URL` for persistence.
- **SSE streaming** (`/api/agent/stream`) works on Vercel's Node functions. The route declares `maxDuration = 60`.
- **Policy loading** has an embedded `armoriq.yaml` fallback, so a missing bundle file cannot disable the firewall. It fails closed.
- **Contract artifacts** are committed for local deployment; runtime minting only needs `ALGORAND_APP_ID` + mnemonic.

---

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Build error `Environment variable not found: DATABASE_URL` | Add `DATABASE_URL` in Vercel → Settings → Environment Variables, then redeploy. |
| Queue does not persist between requests | You are on the `/tmp` fallback. Add `DATABASE_URL` and run `npx prisma migrate deploy`. |
| Approve fails with `INSUFFICIENT_FUNDS` | Fund the registrar account from the TestNet dispenser. |
| Approve fails with `BOX_OR_APP_MISSING` | Wrong `ALGORAND_APP_ID` or the app was not deployed to the selected network. |
| `registrar only` assertion failure | `ALGORAND_MNEMONIC` is not the account that deployed the app. |
| Mint receipt says `verified: false` | Inspect `verification` on the hold; it lists the exact failing check. |
| Upload returns 413 | Reduce the file below 4 MB or paste the text instead. |
| Live LLM never enabled | Add a supported API key and redeploy; check the planner badge on the console. |

For a fully offline walkthrough, run `npm run demo:offline`.
