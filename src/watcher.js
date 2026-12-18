import { execFile } from "node:child_process";
import { makeFinding } from "./findings.js";

export function parseSonarIssues(json) {
  return (json.issues ?? []).map((i) =>
    makeFinding("sonar", i.key ?? i.rule, i.severity ?? "MAJOR", `${i.rule}: ${i.message} (${i.component})`),
  );
}

export function parseOutdated(json) {
  return Object.entries(json ?? {}).map(([name, v]) =>
    makeFinding("outdated", name, "MINOR", `${name} ${v.current} -> ${v.latest} (wanted ${v.wanted})`),
  );
}

export function parseAudit(json) {
  const vulns = json?.metadata?.vulnerabilities ?? {};
  return Object.entries(vulns)
    .filter(([level, count]) => count > 0 && level !== "total" && level !== "info")
    .map(([level, count]) => makeFinding("audit", level, level.toUpperCase(), `${count} ${level} vulnerabilities`));
}

export function defaultExec(cmd, args, cwd) {
  return new Promise((resolve) => {
    execFile(cmd, args, { cwd, timeout: 120_000, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ code: err?.code ?? 0, stdout: stdout ?? "", stderr: stderr ?? "" });
    });
  });
}

const tryJson = (s) => { try { return JSON.parse(s); } catch { return null; } };

// One deterministic Watcher sweep. Every external dependency is injectable
// so the whole sweep is unit-testable without network or subprocesses.
export async function collectFindings({
  cwd = process.cwd(),
  env = process.env,
  exec = defaultExec,
  fetchFn = fetch,
  testCmd = env.NW_TEST_CMD ?? "npm test --silent",
} = {}) {
  const findings = [];
  const notes = [];

  if (env.SONAR_PROJECT_KEY) {
    try {
      const url = `https://sonarcloud.io/api/issues/search?componentKeys=${encodeURIComponent(env.SONAR_PROJECT_KEY)}&resolved=false&ps=50`;
      const res = await fetchFn(url);
      if (res.ok) findings.push(...parseSonarIssues(await res.json()));
      else notes.push(`sonar: HTTP ${res.status}`);
    } catch (e) { notes.push(`sonar: ${e.message}`); }
  } else notes.push("sonar: skipped (SONAR_PROJECT_KEY unset)");

  const outdated = await exec("npm", ["outdated", "--json"], cwd);
  const outdatedJson = tryJson(outdated.stdout);
  if (outdatedJson) findings.push(...parseOutdated(outdatedJson));
  else notes.push("outdated: no JSON output");

  const audit = await exec("npm", ["audit", "--json"], cwd);
  const auditJson = tryJson(audit.stdout);
  if (auditJson) findings.push(...parseAudit(auditJson));
  else notes.push("audit: no JSON output");

  const [cmd, ...args] = testCmd.split(" ");
  const tests = await exec(cmd, args, cwd);
  if (tests.code !== 0) {
    findings.push(makeFinding("tests", "test-suite", "CRITICAL", `test command failed (exit ${tests.code})`));
  } else notes.push("tests: passing");

  return { findings, notes };
}
