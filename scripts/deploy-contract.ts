import fs from "fs";
import path from "path";
import algosdk from "algosdk";

/**
 * Deploy contracts/artifacts/CredentialRegistry to Algorand TestNet.
 *
 * Usage:
 *   npm run contract:deploy
 *
 * Requires ALGORAND_MNEMONIC (25 words) in .env.local or the environment.
 * The registrar account must hold TestNet ALGO:
 *   https://bank.testnet.algorand.network/
 */

function loadEnvLocal(): void {
  const envPath = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match) continue;
    const key = match[1];
    let value = match[2];
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

async function main(): Promise<void> {
  loadEnvLocal();

  const network = process.env.ALGORAND_NETWORK?.trim() || "testnet";
  const algodServer =
    process.env.ALGORAND_ALGOD_SERVER?.trim() ||
    (network === "mainnet"
      ? "https://mainnet-api.algonode.cloud"
      : "https://testnet-api.algonode.cloud");
  const algodPort =
    process.env.ALGORAND_ALGOD_PORT?.trim() ||
    (network === "localnet" ? "4001" : "443");
  const algodToken = process.env.ALGORAND_ALGOD_TOKEN?.trim() || "";

  const mnemonic = process.env.ALGORAND_MNEMONIC?.trim();
  if (!mnemonic) {
    const generated = algosdk.generateAccount();
    const generatedMnemonic = algosdk.secretKeyToMnemonic(generated.sk);
    console.log(`
No ALGORAND_MNEMONIC configured.

A fresh TestNet account was generated for you:

  address   : ${generated.addr}
  mnemonic  : ${generatedMnemonic}

Next steps:
  1. Fund it using the TestNet dispenser:
     https://bank.testnet.algorand.network/
  2. Add both lines to .env.local:
     ALGORAND_NETWORK=${network}
     ALGORAND_MNEMONIC=${generatedMnemonic}
  3. Re-run: npm run contract:deploy
`);
    return;
  }

  let account: ReturnType<typeof algosdk.mnemonicToSecretKey>;
  try {
    account = algosdk.mnemonicToSecretKey(mnemonic);
  } catch {
    throw new Error("ALGORAND_MNEMONIC is not a valid 25-word mnemonic.");
  }

  const artifactDir = path.join(process.cwd(), "contracts", "artifacts");
  const approvalPath = path.join(artifactDir, "CredentialRegistry.approval.teal");
  const clearPath = path.join(artifactDir, "CredentialRegistry.clear.teal");
  if (!fs.existsSync(approvalPath) || !fs.existsSync(clearPath)) {
    throw new Error(
      "Contract artifacts missing. Run `npm run contract:build` first."
    );
  }

  const algod = new algosdk.Algodv2(algodToken, algodServer, algodPort);
  console.log(`Network  : ${network}`);
  console.log(`Algod    : ${algodServer}`);
  console.log(`Registrar: ${account.addr}`);

  const accountInfo = await algod.accountInformation(account.addr.toString()).do();
  const balance = Number((accountInfo as unknown as { amount: number | bigint }).amount);
  console.log(`Balance  : ${(balance / 1_000_000).toFixed(3)} ALGO`);
  if (balance < 2_000_000) {
    throw new Error(
      `Registrar needs at least 2 TestNet ALGO (has ${(balance / 1e6).toFixed(
        3
      )}). Fund ${account.addr} at https://bank.testnet.algorand.network/`
    );
  }

  const approvalCompiled = await algod
    .compile(fs.readFileSync(approvalPath, "utf8"))
    .do();
  const clearCompiled = await algod
    .compile(fs.readFileSync(clearPath, "utf8"))
    .do();

  const createSelector = new algosdk.ABIMethod({
    name: "createApplication",
    args: [],
    returns: { type: "void" },
  }).getSelector();

  const suggestedParams = await algod.getTransactionParams().do();
  const appCreateTxn = algosdk.makeApplicationCreateTxnFromObject({
    sender: account.addr.toString(),
    suggestedParams,
    onComplete: algosdk.OnApplicationComplete.NoOpOC,
    approvalProgram: new Uint8Array(
      Buffer.from(approvalCompiled.result, "base64")
    ),
    clearProgram: new Uint8Array(Buffer.from(clearCompiled.result, "base64")),
    numGlobalInts: 1,
    numGlobalByteSlices: 1,
    numLocalInts: 0,
    numLocalByteSlices: 0,
    appArgs: [new Uint8Array(createSelector)],
    note: new Uint8Array(
      Buffer.from("CertiChain CredentialRegistry v1")
    ),
  });

  const signedCreate = appCreateTxn.signTxn(account.sk);
  const { txid } = await algod.sendRawTransaction(signedCreate).do();
  console.log(`\nApp create submitted: ${txid}`);
  const confirmed = await algosdk.waitForConfirmation(algod, txid, 8);
  const appId = Number(
    (confirmed as unknown as { applicationIndex?: number | bigint })
      .applicationIndex
  );
  if (!appId) throw new Error("App creation confirmed but no application ID was returned.");

  const appAddress = algosdk.getApplicationAddress(appId).toString();
  console.log(`App ID   : ${appId}`);
  console.log(`App addr : ${appAddress}`);

  // Fund the app so it can pay box + ASA minimum balance on mint.
  const fundParams = await algod.getTransactionParams().do();
  const fundTxn = algosdk.makePaymentTxnWithSuggestedParamsFromObject({
    sender: account.addr.toString(),
    receiver: appAddress,
    amount: 1_500_000,
    suggestedParams: fundParams,
    note: new Uint8Array(Buffer.from("CertiChain app working balance")),
  });
  const signedFund = fundTxn.signTxn(account.sk);
  const fundResult = await algod.sendRawTransaction(signedFund).do();
  await algosdk.waitForConfirmation(algod, fundResult.txid, 8);
  console.log(`Funded app with 1.5 ALGO (${fundResult.txid})`);

  const deployment = {
    network,
    appId,
    appAddress,
    creator: account.addr.toString(),
    appCreateTxId: txid,
    fundingTxId: fundResult.txid,
    approvalSha256: approvalCompiled.hash,
    clearSha256: clearCompiled.hash,
    deployedAt: new Date().toISOString(),
    algod: algodServer,
    explorer: `${process.env.ALGORAND_EXPLORER_BASE ?? "https://lora.algokit.io/testnet"}/application/${appId}`,
  };
  const deploymentPath = path.join(
    process.cwd(),
    "contracts",
    `deployment.${network}.json`
  );
  fs.writeFileSync(deploymentPath, JSON.stringify(deployment, null, 2));
  console.log(`\nSaved deployment receipt: ${deploymentPath}`);

  console.log(`
Add these to .env.local:

ALGORAND_NETWORK=${network}
ALGORAND_APP_ID=${appId}
ALGORAND_APP_ADDRESS=${appAddress}
ALGORAND_MNEMONIC=<your 25-word mnemonic>
ALGORAND_RECIPIENT=<optional credential holder address>

Restart \`npm run dev\`, then approve a HOLD request to mint a real ASA.
`);
}

main().catch((err) => {
  console.error(`\nDeployment failed: ${err instanceof Error ? err.message : err}`);
  process.exitCode = 1;
});
