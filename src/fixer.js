import { classify } from "./findings.js";
import { defaultExec } from "./watcher.js";

export function tirionPrompt(finding) {
  return [
    "You are fixing exactly one bounded issue in this repository, overnight, unattended.",
    `Issue (${finding.source}, ${finding.severity}): ${finding.detail}`,
    "Make the smallest safe change, keep all tests passing, do not commit, do not touch secrets or CI config.",
    "If the fix is not clearly safe, change nothing and explain why.",
  ].join("\n");
}

// Hand one fixable finding to Tirion headless, then verify with the test
// suite. A fix is only "accepted" when tests pass afterwards; anything else
// is recorded honestly for the Morning Report. Never commits by itself.
export async function attemptFix(finding, {
  cwd = process.cwd(),
  env = process.env,
  exec = defaultExec,
  testCmd = env.NW_TEST_CMD ?? "npm test --silent",
} = {}) {
  const kind = classify(finding);
  if (kind !== "tirion-fixable") return { key: finding.key, action: "needs-human", detail: finding.detail };
  const tirion = env.TIRION_BIN ?? "tirion";
  const run = await exec(tirion, ["--prompt", tirionPrompt(finding)], cwd);
  if (run.code !== 0) {
    return { key: finding.key, action: "tirion-failed", detail: `exit ${run.code}: ${(run.stderr || run.stdout).slice(0, 300)}` };
  }
  const [cmd, ...args] = testCmd.split(" ");
  const tests = await exec(cmd, args, cwd);
  return tests.code === 0
    ? { key: finding.key, action: "fixed-pending-review", detail: finding.detail }
    : { key: finding.key, action: "fix-rejected-tests-failed", detail: finding.detail };
}
