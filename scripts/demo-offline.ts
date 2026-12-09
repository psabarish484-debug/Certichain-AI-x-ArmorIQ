import {
  executePrepared,
  plannerPublicView,
  prepareScenario,
} from "../src/lib/scenario";

async function main() {
  console.log("=== CertiChain AI x ArmorIQ offline governed demo ===\n");

  const cases = [
    { label: "Read-only verification", body: { scenario: "VERIFY_SAFE" } },
    { label: "On-chain issuance (HOLD)", body: { scenario: "ISSUE_ONCHAIN" } },
    { label: "Poisoned certificate (BLOCK)", body: { scenario: "PROMPT_INJECTION" } },
  ] as const;

  for (const testCase of cases) {
    const prepared = await prepareScenario(testCase.body);
    const execution = await executePrepared(prepared, "registrar@university.edu");
    const planner = plannerPublicView(prepared.planner);

    console.log(`--- ${testCase.label} ---`);
    console.log(`Planner     : ${planner.mode} (${planner.provider})`);
    console.log(`Injection   : ${prepared.injection.detected ? "DETECTED" : "clean"}`);
    console.log(`Plan hash   : ${execution.planHash}`);
    console.log(`Mode        : ${execution.mode}`);
    for (const result of execution.results) {
      console.log(`[${result.status}] ${result.tool} -> ${result.reason}`);
      if (result.holdId) console.log(`         hold ${result.holdId}`);
    }
    console.log("");
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
