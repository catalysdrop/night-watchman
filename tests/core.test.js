import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadState, saveState, appendLog, findingKey } from "../src/state.js";
import { makeFinding, partitionNew, classify } from "../src/findings.js";
import { parseSonarIssues, parseOutdated, parseAudit, collectFindings } from "../src/watcher.js";
import { attemptFix, tirionPrompt } from "../src/fixer.js";
import { morningReport, templateSummary } from "../src/report.js";
import { pickModel, buildAgents, summarize } from "../src/agents.js";
import { runCycle } from "../src/cycle.js";

test("state checkpoint round-trips and log appends", async () => {
  const dir = await mkdtemp(join(tmpdir(), "nw-"));
  assert.equal((await loadState(dir)).cycles, 0);
  const s = await loadState(dir); s.cycles = 3;
  await saveState(dir, s);
  assert.equal((await loadState(dir)).cycles, 3);
  await appendLog(dir, { event: "x" });
  assert.match(await readFile(join(dir, "log.jsonl"), "utf8"), /"event":"x"/);
});

test("finding keys are stable and partition dedupes", () => {
  const f = makeFinding("sonar", "k1", "MAJOR", "rule: msg");
  assert.equal(f.key, findingKey(f));
  const { fresh, duplicates } = partitionNew([f, f], [f.key]);
  assert.equal(fresh.length, 0); assert.equal(duplicates.length, 2);
  assert.equal(partitionNew([f], []).fresh.length, 1);
});

test("classify routes safely", () => {
  assert.equal(classify(makeFinding("sonar", "a", "MAJOR", "d")), "tirion-fixable");
  assert.equal(classify(makeFinding("sonar", "a", "BLOCKER", "d")), "needs-human");
  assert.equal(classify(makeFinding("audit", "high", "HIGH", "d")), "needs-human");
  assert.equal(classify(makeFinding("tests", "t", "CRITICAL", "d")), "needs-human");
  assert.equal(classify(makeFinding("outdated", "x", "MINOR", "d")), "tirion-fixable");
});

test("parsers map API shapes to findings", () => {
  assert.equal(parseSonarIssues({ issues: [{ key: "k", rule: "r", severity: "MAJOR", message: "m", component: "c" }] }).length, 1);
  assert.equal(parseSonarIssues({}).length, 0);
  assert.equal(parseOutdated({ lodash: { current: "1", wanted: "2", latest: "3" } })[0].source, "outdated");
  assert.equal(parseAudit({ metadata: { vulnerabilities: { high: 2, total: 2, info: 0 } } }).length, 1);
  assert.equal(parseAudit({}).length, 0);
});

test("collectFindings with fakes: sonar + deps + failing tests", async () => {
  const exec = async (cmd, args) => {
    if (args[0] === "outdated") return { code: 1, stdout: JSON.stringify({ x: { current: "1", wanted: "2", latest: "2" } }), stderr: "" };
    if (args[0] === "audit") return { code: 0, stdout: JSON.stringify({ metadata: { vulnerabilities: { critical: 1 } } }), stderr: "" };
    return { code: 1, stdout: "", stderr: "boom" };
  };
  const fetchFn = async () => ({ ok: true, json: async () => ({ issues: [{ key: "k", rule: "r", severity: "MINOR", message: "m", component: "c" }] }) });
  const { findings } = await collectFindings({ env: { SONAR_PROJECT_KEY: "p" }, exec, fetchFn, testCmd: "npm test" });
  assert.deepEqual(findings.map((f) => f.source).sort(), ["audit", "outdated", "sonar", "tests"]);
});

test("collectFindings degrades honestly without sonar key", async () => {
  const exec = async () => ({ code: 0, stdout: "{}", stderr: "" });
  const { findings, notes } = await collectFindings({ env: {}, exec, testCmd: "npm test" });
  assert.equal(findings.length, 0);
  assert.ok(notes.some((n) => n.includes("skipped")));
});

test("attemptFix: human route, tirion failure, accepted, rejected", async () => {
  const human = await attemptFix(makeFinding("audit", "h", "HIGH", "d"), { env: {} });
  assert.equal(human.action, "needs-human");
  const f = makeFinding("sonar", "k", "MAJOR", "d");
  assert.match(tirionPrompt(f), /smallest safe change/);
  const fail = await attemptFix(f, { env: {}, exec: async () => ({ code: 1, stdout: "", stderr: "no auth" }) });
  assert.equal(fail.action, "tirion-failed");
  let n = 0;
  const ok = await attemptFix(f, { env: {}, exec: async () => ({ code: 0, stdout: "", stderr: "" }), testCmd: "npm test" });
  assert.equal(ok.action, "fixed-pending-review");
  const exec = async () => (++n === 1 ? { code: 0, stdout: "", stderr: "" } : { code: 1, stdout: "", stderr: "" });
  const rejected = await attemptFix(f, { env: {}, exec, testCmd: "npm test" });
  assert.equal(rejected.action, "fix-rejected-tests-failed");
});

test("report and template summary", () => {
  const state = { startedAt: "t", cycles: 2, restarts: 1, findings: [{}], fixes: [
    { action: "fixed-pending-review", detail: "a" }, { action: "needs-human", detail: "b" }] };
  const md = morningReport(state, templateSummary(state));
  assert.match(md, /Morning Report/); assert.match(md, /needs a human/i); assert.match(md, /- b/);
  assert.match(morningReport({ cycles: 0, restarts: 0, findings: [], fixes: [] }, "s"), /None\./);
});

test("model picking and agents build keyless", () => {
  assert.equal(pickModel({}), "echo");
  assert.equal(pickModel({ GEMINI_API_KEY: "x" }), "google:gemini-2.5-flash");
  assert.equal(pickModel({ NW_MODEL: "echo", GEMINI_API_KEY: "x" }), "echo");
  const { watcher, fixer } = buildAgents({});
  assert.ok(watcher && fixer);
});

test("summarize falls back to template in echo mode and on provider error", async () => {
  const state = { cycles: 1, findings: [], fixes: [] };
  assert.match(await summarize(state, { env: {} }), /Deterministic mode/);
  const boom = async () => { throw new Error("quota"); };
  assert.match(await summarize(state, { env: { GEMINI_API_KEY: "x" }, run: boom }), /template used/);
  const okRun = async () => ({ content: "All quiet." });
  assert.equal(await summarize(state, { env: { GEMINI_API_KEY: "x" }, run: okRun }), "All quiet.");
});

test("runCycle checkpoints, dedupes on resume (pull-the-plug)", async () => {
  const dir = await mkdtemp(join(tmpdir(), "nw-"));
  const finding = makeFinding("sonar", "k", "MAJOR", "d");
  const deps = {
    collect: async () => ({ findings: [finding], notes: [] }),
    fix: async (f) => ({ key: f.key, action: "needs-human", detail: f.detail }),
    summarize: async () => "s",
  };
  const first = await runCycle({ runsDir: dir, deps });
  assert.equal(first.fresh, 1);
  // Simulate crash + restart: same finding must be a duplicate, not reworked.
  const second = await runCycle({ runsDir: dir, deps: { ...deps, resumed: true } });
  assert.equal(second.fresh, 0); assert.equal(second.duplicates, 1);
  assert.equal(second.state.restarts, 1);
  assert.match(await readFile(join(dir, "MORNING-REPORT.md"), "utf8"), /Morning Report/);
});
