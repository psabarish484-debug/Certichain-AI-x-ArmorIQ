import fs from "fs";
import path from "path";

export type NetworkName = "testnet" | "mainnet" | "localnet";

export interface AlgorandSettings {
  network: NetworkName;
  algodServer: string;
  algodPort: string;
  algodToken: string;
  indexerServer: string;
  explorerBase: string;
  appId: number | null;
  appAddress: string | null;
  mnemonic: string | null;
  recipient: string | null;
  configured: boolean;
}

const NETWORKS: Record<
  NetworkName,
  { algod: string; indexer: string; explorer: string }
> = {
  testnet: {
    algod: "https://testnet-api.algonode.cloud",
    indexer: "https://testnet-idx.algonode.cloud",
    explorer: "https://lora.algokit.io/testnet",
  },
  mainnet: {
    algod: "https://mainnet-api.algonode.cloud",
    indexer: "https://mainnet-idx.algonode.cloud",
    explorer: "https://lora.algokit.io/mainnet",
  },
  localnet: {
    algod: "http://localhost",
    indexer: "http://localhost",
    explorer: "http://localhost",
  },
};

export function getAlgorandSettings(): AlgorandSettings {
  const network = (process.env.ALGORAND_NETWORK ?? "testnet") as NetworkName;
  const preset = NETWORKS[network] ?? NETWORKS.testnet;

  const algodServer =
    process.env.ALGORAND_ALGOD_SERVER?.trim() || preset.algod;
  const algodPort =
    process.env.ALGORAND_ALGOD_PORT?.trim() ||
    (network === "localnet" ? "4001" : "443");
  const algodToken = process.env.ALGORAND_ALGOD_TOKEN?.trim() || "";

  const appIdRaw = process.env.ALGORAND_APP_ID?.trim();
  const appId = appIdRaw && /^\d+$/.test(appIdRaw) ? Number(appIdRaw) : null;

  let appAddress = process.env.ALGORAND_APP_ADDRESS?.trim() || null;
  if (!appAddress && appId) {
    try {
      // Lazily required so this module stays edge-safe.
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const algosdk = require("algosdk");
      appAddress = algosdk.getApplicationAddress(appId).toString();
    } catch {
      appAddress = null;
    }
  }

  const mnemonic = process.env.ALGORAND_MNEMONIC?.trim() || null;

  return {
    network,
    algodServer,
    algodPort,
    algodToken,
    indexerServer:
      process.env.ALGORAND_INDEXER_SERVER?.trim() || preset.indexer,
    explorerBase:
      process.env.ALGORAND_EXPLORER_BASE?.trim() || preset.explorer,
    appId,
    appAddress,
    mnemonic,
    recipient: process.env.ALGORAND_RECIPIENT?.trim() || null,
    configured: Boolean(mnemonic && appId),
  };
}

export interface AppCapabilities {
  algorand: {
    mode: "LIVE_TESTNET" | "LIVE_MAINNET" | "SIMULATED";
    configured: boolean;
    network: NetworkName;
    appId: number | null;
    appAddress: string | null;
    explorerBase: string;
    reason?: string;
  };
  llm: {
    mode: "LIVE_LLM" | "DETERMINISTIC";
    provider: string;
    model: string | null;
    reason?: string;
  };
  database: {
    mode: "NEON_POSTGRES" | "FILE_STORE";
    configured: boolean;
    reason?: string;
  };
  armoriq: {
    mode: "LIVE_ARMORIQ_IAP" | "OFFLINE_YAML_STANDIN";
    configured: boolean;
  };
  audit: {
    signing: "ALGORAND_ED25519" | "HMAC_SHA256";
    signer: string | null;
    secretIsDefault: boolean;
  };
  contract: {
    artifactsPresent: boolean;
    source: string;
  };
}

export function detectLlmProvider(): {
  provider: string;
  model: string;
  apiKey: string | null;
  baseUrl?: string;
} {
  const explicit = (process.env.LLM_PROVIDER ?? "").trim().toLowerCase();

  const openaiKey =
    process.env.OPENAI_API_KEY?.trim() || process.env.LLM_API_KEY?.trim();
  const anthropicKey = process.env.ANTHROPIC_API_KEY?.trim();
  const googleKey =
    process.env.GOOGLE_API_KEY?.trim() || process.env.GEMINI_API_KEY?.trim();

  if (explicit === "anthropic" && anthropicKey) {
    return {
      provider: "anthropic",
      model: process.env.ANTHROPIC_MODEL?.trim() || "claude-3-5-sonnet-latest",
      apiKey: anthropicKey,
    };
  }
  if (explicit === "google" && googleKey) {
    return {
      provider: "google",
      model: process.env.GEMINI_MODEL?.trim() || "gemini-2.0-flash",
      apiKey: googleKey,
    };
  }
  if (explicit === "openai" && openaiKey) {
    return {
      provider: "openai",
      model: process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini",
      apiKey: openaiKey,
      baseUrl:
        process.env.OPENAI_BASE_URL?.trim() || "https://api.openai.com/v1",
    };
  }

  if (openaiKey) {
    return {
      provider: "openai",
      model: process.env.OPENAI_MODEL?.trim() || "gpt-4o-mini",
      apiKey: openaiKey,
      baseUrl:
        process.env.OPENAI_BASE_URL?.trim() || "https://api.openai.com/v1",
    };
  }
  if (anthropicKey) {
    return {
      provider: "anthropic",
      model: process.env.ANTHROPIC_MODEL?.trim() || "claude-3-5-sonnet-latest",
      apiKey: anthropicKey,
    };
  }
  if (googleKey) {
    return {
      provider: "google",
      model: process.env.GEMINI_MODEL?.trim() || "gemini-2.0-flash",
      apiKey: googleKey,
    };
  }

  return { provider: "deterministic", model: "", apiKey: null };
}

export function getCapabilities(): AppCapabilities {
  const algo = getAlgorandSettings();
  const llm = detectLlmProvider();
  const databaseUrl = process.env.DATABASE_URL?.trim();
  const armoriqKey = process.env.ARMORIQ_API_KEY?.trim();
  const auditSecret = process.env.AUDIT_SECRET?.trim();
  const contractPath = path.join(
    process.cwd(),
    "contracts",
    "artifacts",
    "CredentialRegistry.arc4.json"
  );

  const algorandMode = !algo.configured
    ? "SIMULATED"
    : algo.network === "mainnet"
    ? "LIVE_MAINNET"
    : "LIVE_TESTNET";

  return {
    algorand: {
      mode: algorandMode,
      configured: algo.configured,
      network: algo.network,
      appId: algo.appId,
      appAddress: algo.appAddress,
      explorerBase: algo.explorerBase,
      reason: algo.configured
        ? undefined
        : "Set ALGORAND_MNEMONIC and ALGORAND_APP_ID (run npm run contract:deploy) for real TestNet minting.",
    },
    llm: {
      mode: llm.apiKey ? "LIVE_LLM" : "DETERMINISTIC",
      provider: llm.provider,
      model: llm.model || null,
      reason: llm.apiKey
        ? undefined
        : "Set OPENAI_API_KEY, ANTHROPIC_API_KEY, or GOOGLE_API_KEY to enable live planning. The deterministic planner is used otherwise.",
    },
    database: {
      mode: databaseUrl ? "NEON_POSTGRES" : "FILE_STORE",
      configured: Boolean(databaseUrl),
      reason: databaseUrl
        ? undefined
        : "Set DATABASE_URL (Neon pooled connection string) to persist holds in PostgreSQL. A local file store is used otherwise.",
    },
    armoriq: {
      mode: armoriqKey ? "LIVE_ARMORIQ_IAP" : "OFFLINE_YAML_STANDIN",
      configured: Boolean(armoriqKey),
    },
    audit: {
      signing: algo.mnemonic ? "ALGORAND_ED25519" : "HMAC_SHA256",
      signer: algo.mnemonic ? "<registrar-account>" : "hmac-sha256",
      secretIsDefault: !auditSecret,
    },
    contract: {
      artifactsPresent: fs.existsSync(contractPath),
      source: "contracts/CredentialRegistry.algo.ts",
    },
  };
}
