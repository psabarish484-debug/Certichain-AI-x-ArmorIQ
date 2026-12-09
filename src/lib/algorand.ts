import crypto from "crypto";
import { getAlgorandSettings } from "./config";
import type { MintReceipt } from "./store/types";

export class AlgorandMintError extends Error {
  readonly code: string;
  constructor(message: string, code = "MINT_FAILED") {
    super(message);
    this.name = "AlgorandMintError";
    this.code = code;
  }
}

function getSdk(): typeof import("algosdk") {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  return require("algosdk");
}

export function isValidAddress(address: string): boolean {
  try {
    return getSdk().isValidAddress(address);
  } catch {
    return false;
  }
}

export function buildMintMethod(): import("algosdk").ABIMethod {
  const algosdk = getSdk();
  return new algosdk.ABIMethod({
    name: "mintCredential",
    args: [
      { name: "certId", type: "string" },
      { name: "certHash", type: "byte[32]" },
      { name: "recipient", type: "address" },
    ],
    returns: { type: "uint64" },
  });
}

export function credentialBoxName(certHashHex: string): Uint8Array {
  const hash = Buffer.from(certHashHex, "hex");
  if (hash.length !== 32) {
    throw new AlgorandMintError(
      `Credential hash must be 32 bytes (64 hex chars); got ${hash.length} bytes`,
      "INVALID_HASH"
    );
  }
  return new Uint8Array(Buffer.concat([Buffer.from("cred", "utf8"), hash]));
}

async function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label: string
): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${label} timed out after ${ms}ms`)),
      ms
    );
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer!);
  }
}

function simulatedReceipt(params: {
  certId: string;
  certHashHex: string;
  recipient: string;
  reason: string;
}): MintReceipt {
  const digest = crypto
    .createHash("sha256")
    .update(`${params.certId}:${params.certHashHex}:${params.recipient}`)
    .digest();
  const simulatedTxId = `SIM-${digest
    .toString("base64url")
    .replace(/[^A-Za-z0-9]/g, "")
    .slice(0, 48)
    .toUpperCase()}`;
  return {
    mode: "SIMULATED",
    network: getAlgorandSettings().network,
    appId: null,
    appAddress: null,
    txId: simulatedTxId,
    assetId: null,
    explorerUrl: null,
    confirmedRound: null,
    verified: false,
    verification: {
      note: "No on-chain transaction was submitted. This is a deterministic placeholder.",
      simulated: true,
    },
    note: params.reason,
    createdAt: new Date().toISOString(),
  };
}

function decodeBoxValue(value: unknown): Buffer | null {
  if (!value) return null;
  if (value instanceof Uint8Array) return Buffer.from(value);
  if (typeof value === "string") {
    try {
      return Buffer.from(value, "base64");
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Real Algorand TestNet mint.
 *
 * Calls CredentialRegistry.mintCredential(certId, certHash, recipient) which
 * creates a 1-of-1 ASA from the application account and stores the
 * certHash -> assetId receipt in box storage. The transaction is confirmed and
 * then independently re-verified via algod (asset params + box contents).
 */
export async function mintCredentialOnChain(params: {
  certId: string;
  certHashHex: string;
  studentName: string;
  degree: string;
  recipient?: string | null;
}): Promise<MintReceipt> {
  const algo = getAlgorandSettings();
  const algoSdk = getSdk();

  if (!algo.mnemonic || !algo.appId) {
    return simulatedReceipt({
      certId: params.certId,
      certHashHex: params.certHashHex,
      recipient: params.recipient ?? "unconfigured",
      reason:
        "SIMULATED: set ALGORAND_MNEMONIC and ALGORAND_APP_ID (npm run contract:deploy) to mint a real TestNet ASA.",
    });
  }

  const hashBytes = Buffer.from(params.certHashHex, "hex");
  if (hashBytes.length !== 32) {
    throw new AlgorandMintError(
      "Credential hash must be a 32-byte SHA-256 value.",
      "INVALID_HASH"
    );
  }

  let account: ReturnType<typeof algoSdk.mnemonicToSecretKey>;
  try {
    account = algoSdk.mnemonicToSecretKey(algo.mnemonic);
  } catch {
    throw new AlgorandMintError(
      "ALGORAND_MNEMONIC is not a valid 25-word Algorand mnemonic.",
      "INVALID_MNEMONIC"
    );
  }

  const recipient = params.recipient?.trim() || algo.recipient || account.addr.toString();
  if (!isValidAddress(recipient)) {
    throw new AlgorandMintError(
      `ALGORAND_RECIPIENT is not a valid Algorand address: ${recipient}`,
      "INVALID_RECIPIENT"
    );
  }

  if (params.certId.length > 32) {
    throw new AlgorandMintError(
      "certId must be <= 32 bytes because it is used as the ASA name.",
      "INVALID_CERT_ID"
    );
  }

  const algod = new algoSdk.Algodv2(
    algo.algodToken,
    algo.algodServer,
    algo.algodPort
  );
  const method = buildMintMethod();
  const boxName = credentialBoxName(params.certHashHex);

  // Idempotency: the registry rejects duplicate mints for the same credential
  // hash (the box already exists). Return the existing ASA receipt instead.
  try {
    const existingBox = await withTimeout(
      algod.getApplicationBoxByName(algo.appId, boxName).do(),
      15_000,
      "Checking registry box"
    );
    const existingValue = decodeBoxValue(
      (existingBox as unknown as { value?: unknown }).value
    );
    const existingAssetId =
      existingValue && existingValue.length >= 8
        ? Number(existingValue.readBigUInt64BE(0))
        : null;
    if (existingAssetId) {
      const asset = await withTimeout(
        algod.getAssetByID(existingAssetId).do(),
        15_000,
        "Fetching existing ASA"
      );
      const assetParams =
        (asset as unknown as { params?: Record<string, unknown> }).params ?? {};
      return {
        mode: algo.network === "mainnet" ? "LIVE_MAINNET" : "LIVE_TESTNET",
        network: algo.network,
        appId: algo.appId,
        appAddress: algo.appAddress,
        txId: `EXISTING-${existingAssetId}`,
        assetId: existingAssetId,
        explorerUrl: `${algo.explorerBase}/asset/${existingAssetId}`,
        confirmedRound: null,
        verified:
          Boolean(algo.appAddress) &&
          String(assetParams.creator ?? "") === algo.appAddress,
        verification: {
          alreadyMinted: true,
          assetId: existingAssetId,
          creator: assetParams.creator ?? null,
          note: "Credential hash already has a receipt in registry box storage. No new transaction was submitted.",
        },
        note: "This credential was already minted on-chain; returning the existing ASA receipt.",
        createdAt: new Date().toISOString(),
      };
    }
  } catch {
    // Box not found (or a transient algod error): continue with a fresh mint.
  }

  let suggestedParams;
  try {
    suggestedParams = await withTimeout(
      algod.getTransactionParams().do(),
      15_000,
      "Fetching suggested transaction params"
    );
    // The app call also pays for the inner ASA-creation transaction.
    suggestedParams.fee = BigInt(2_000);
    suggestedParams.flatFee = true;
  } catch (err) {
    throw new AlgorandMintError(
      `Could not reach Algorand algod (${algo.algodServer}): ${
        err instanceof Error ? err.message : String(err)
      }`,
      "ALGOD_UNREACHABLE"
    );
  }

  const atc = new algoSdk.AtomicTransactionComposer();
  atc.addMethodCall({
    appID: algo.appId,
    method,
    sender: account.addr.toString(),
    signer: algoSdk.makeBasicAccountTransactionSigner(account as never),
    suggestedParams,
    methodArgs: [params.certId, new Uint8Array(hashBytes), recipient],
    boxes: [{ appIndex: algo.appId, name: boxName }],
    note: new Uint8Array(
      Buffer.from(
        JSON.stringify({
          app: "certichain",
          certId: params.certId,
          certHash: params.certHashHex,
          student: params.studentName,
          degree: params.degree,
        })
      )
    ),
  });

  let txId: string;
  let confirmedRound: number;
  let assetId: number;
  try {
    const result = await withTimeout(
      atc.execute(algod, 6),
      60_000,
      "Algorand transaction confirmation"
    );
    txId = result.txIDs[0];
    confirmedRound = Number(result.confirmedRound);
    const returnValue = result.methodResults[0]?.returnValue;
    assetId = Number(returnValue);
    if (!assetId || Number.isNaN(assetId)) {
      throw new Error(`Unexpected ABI return value: ${String(returnValue)}`);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (/overspend|balance|fund/i.test(message)) {
      throw new AlgorandMintError(
        `Registrar or app account is unfunded. Fund ${
          algo.appAddress ?? "the app"
        } with TestNet ALGO. Details: ${message}`,
        "INSUFFICIENT_FUNDS"
      );
    }
    if (/box|nonexistent|not found/i.test(message)) {
      throw new AlgorandMintError(
        `The registry app or box is unavailable. Did you deploy the contract and set ALGORAND_APP_ID? Details: ${message}`,
        "BOX_OR_APP_MISSING"
      );
    }
    if (/assert failed/i.test(message)) {
      throw new AlgorandMintError(
        `The registry contract rejected this mint (assert failed). This usually means the credential hash was already minted, or the signer is not the registrar admin. Details: ${message}`,
        "ALREADY_MINTED"
      );
    }
    throw new AlgorandMintError(message, "TRANSACTION_FAILED");
  }

  // Independent post-mint verification directly from algod.
  let verified = false;
  const verification: Record<string, unknown> = {
    txId,
    assetId,
    confirmedRound,
    checks: {} as Record<string, boolean>,
  };

  try {
    const asset = await withTimeout(
      algod.getAssetByID(assetId).do(),
      15_000,
      "Fetching ASA"
    );
    const assetParams = (asset as unknown as { params?: Record<string, unknown> }).params ?? {};
    const creator = String(assetParams.creator ?? "");
    const total = Number(assetParams.total ?? -1);
    const decimals = Number(assetParams.decimals ?? -1);
    const name = String(assetParams.name ?? "");

    const box = await withTimeout(
      algod.getApplicationBoxByName(algo.appId, boxName).do(),
      15_000,
      "Fetching registry box"
    );
    const boxValue = decodeBoxValue((box as unknown as { value?: unknown }).value);
    const boxAssetId = boxValue && boxValue.length >= 8 ? boxValue.readBigUInt64BE(0) : null;

    const checks = {
      creatorIsRegistry:
        Boolean(algo.appAddress) && creator === algo.appAddress,
      totalSupplyIsOne: total === 1,
      decimalsIsZero: decimals === 0,
      assetNameMatches: name === params.certId,
      boxReceiptMatches: boxAssetId !== null && Number(boxAssetId) === assetId,
    };
    verified = Object.values(checks).every(Boolean);
    Object.assign(verification, {
      checks,
      creator,
      totalSupply: total,
      decimals,
      assetName: name,
      appAddress: algo.appAddress,
      boxKey: Buffer.from(boxName).toString("hex"),
      boxAssetId: boxAssetId !== null ? Number(boxAssetId) : null,
    });
  } catch (err) {
    verification.verificationError =
      err instanceof Error ? err.message : String(err);
  }

  return {
    mode: algo.network === "mainnet" ? "LIVE_MAINNET" : "LIVE_TESTNET",
    network: algo.network,
    appId: algo.appId,
    appAddress: algo.appAddress,
    txId,
    assetId,
    explorerUrl: `${algo.explorerBase}/transaction/${txId}`,
    confirmedRound,
    verified,
    verification,
    note: verified
      ? "Confirmed on-chain and independently verified: 1-of-1 ASA created by the registry, receipt box matches."
      : "Transaction confirmed, but post-mint verification found a mismatch. Inspect verification details.",
    createdAt: new Date().toISOString(),
  };
}

export async function probeAlgorand(): Promise<Record<string, unknown>> {
  const algo = getAlgorandSettings();
  if (!algo.configured) {
    return {
      mode: "SIMULATED",
      configured: false,
      network: algo.network,
      reason: "Set ALGORAND_MNEMONIC and ALGORAND_APP_ID for live minting.",
    };
  }

  const algosdk = getSdk();
  const algod = new algosdk.Algodv2(algo.algodToken, algo.algodServer, algo.algodPort);

  try {
    const account = algosdk.mnemonicToSecretKey(algo.mnemonic!);
    const [app, accountInfo] = await Promise.all([
      withTimeout(algod.getApplicationByID(algo.appId!).do(), 15_000, "Fetching app"),
      withTimeout(
        algod.accountInformation(account.addr.toString()).do(),
        15_000,
        "Fetching account"
      ),
    ]);
    return {
      mode: "LIVE",
      configured: true,
      network: algo.network,
      appId: algo.appId,
      appAddress: algo.appAddress,
      registrar: account.addr.toString(),
      accountBalanceMicroAlgos: Number(
        (accountInfo as unknown as { amount?: number | bigint }).amount ?? 0
      ),
      appCreator: String(
        (app as unknown as { params?: { creator?: string } }).params?.creator ?? ""
      ),
      algod: algo.algodServer,
    };
  } catch (err) {
    return {
      mode: "LIVE",
      configured: true,
      network: algo.network,
      appId: algo.appId,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
