import { agent, runAgent, tool } from "@future-agi/omega-sdk";
import { collectFindings } from "./watcher.js";
import { attemptFix } from "./fixer.js";
import { templateSummary } from "./report.js";

// Model selection: explicit NW_MODEL wins; a Gemini free-tier key enables
// google:gemini-2.5-flash; otherwise Omega's keyless echo backend keeps the
// shift running deterministically for the full 6 hours.
export function pickModel(env = process.env) {
  if (env.NW_MODEL) return env.NW_MODEL;
  if (env.GEMINI_API_KEY || env.GOOGLE_API_KEY) return "google:gemini-2.5-flash";
  return "echo";
}

export const watcherTool = tool({
  name: "collect_findings",
  description: "Run one deterministic sweep: SonarQube issues, outdated deps, audit, tests.",
  inputSchema: {},
  execute: async () => {
    const { findings, notes } = await collectFindings();
    return { findings: findings.map((f) => `${f.source}:${f.id}`), notes };
  },
});

export const fixerTool = tool({
  name: "attempt_fix",
  description: "Hand one bounded finding to Tirion headless and verify with tests.",
  inputSchema: { detail: "string" },
  execute: async ({ detail }) => ({ detail, note: "see cycle journal for outcome" }),
});

export function buildAgents(env = process.env) {
  const model = pickModel(env);
  return {
    watcher: agent({
      name: "Watcher",
      instructions: "You watch a repository overnight. Collect facts with collect_findings, never guess, report exactly what the tools returned.",
      model,
      tools: [watcherTool],
    }),
    fixer: agent({
      name: "Fixer/Reporter",
      instructions: "You classify overnight findings, hand bounded fixes to Tirion, accept only what passes tests, and write an honest Morning Report.",
      model,
      tools: [fixerTool],
    }),
  };
}

// LLM summary when a real model is configured; honest template otherwise or
// on any provider failure (quota exhausted at 3am must not kill the shift).
export async function summarize(state, { env = process.env, run = runAgent } = {}) {
  const model = pickModel(env);
  if (model === "echo") return templateSummary(state);
  try {
    const { fixer } = buildAgents(env);
    const result = await run(fixer, `Summarize this overnight shift in 3 sentences: ${templateSummary(state)}`);
    return result.content?.trim() || templateSummary(state);
  } catch {
    return templateSummary(state) + " (LLM summary unavailable, template used.)";
  }
}

export { attemptFix };
