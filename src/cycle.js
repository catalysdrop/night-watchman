import { join } from "node:path";
import { writeFile } from "node:fs/promises";
import { appendLog, loadState, saveState } from "./state.js";
import { partitionNew } from "./findings.js";
import { collectFindings } from "./watcher.js";
import { attemptFix } from "./fixer.js";
import { morningReport } from "./report.js";
import { summarize } from "./agents.js";

// One full Watcher -> Fixer/Reporter cycle with checkpointing before and
// after every step, so killing the process at any point resumes cleanly.
export async function runCycle({ runsDir = "runs", cwd, env = process.env, deps = {} } = {}) {
  const collect = deps.collect ?? (() => collectFindings({ cwd, env }));
  const fix = deps.fix ?? ((f) => attemptFix(f, { cwd, env }));
  const sum = deps.summarize ?? ((s) => summarize(s, { env }));

  const state = await loadState(runsDir);
  if (!state.startedAt) state.startedAt = new Date().toISOString();
  else if (state.cycles > 0 && deps.resumed) state.restarts += 1;
  state.cycles += 1;
  await saveState(runsDir, state);
  await appendLog(runsDir, { event: "cycle-start", cycle: state.cycles });

  const { findings, notes } = await collect();
  const { fresh, duplicates } = partitionNew(findings, state.processedKeys);
  await appendLog(runsDir, { event: "collected", fresh: fresh.length, duplicates: duplicates.length, notes });

  for (const finding of fresh) {
    const outcome = await fix(finding);
    state.findings.push(finding);
    state.fixes.push(outcome);
    state.processedKeys.push(finding.key);
    await saveState(runsDir, state); // checkpoint after every finding
    await appendLog(runsDir, { event: "finding-processed", key: finding.key, action: outcome.action });
  }

  const summary = await sum(state);
  await writeFile(join(runsDir, "MORNING-REPORT.md"), morningReport(state, summary));
  await appendLog(runsDir, { event: "cycle-end", cycle: state.cycles, summary });
  return { state, fresh: fresh.length, duplicates: duplicates.length, summary };
}
