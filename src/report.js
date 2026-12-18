export function morningReport(state, summary) {
  const lines = [
    "# Morning Report — Night Watchman",
    "",
    `- Shift started: ${state.startedAt ?? "unknown"}`,
    `- Cycles completed: ${state.cycles}`,
    `- Restarts survived: ${state.restarts}`,
    `- Findings seen: ${state.findings.length}`,
    "",
    "## Summary",
    "",
    summary,
    "",
    "## Fixes attempted",
    "",
  ];
  if (!state.fixes.length) lines.push("None.");
  for (const f of state.fixes) lines.push(`- [${f.action}] ${f.detail}`);
  lines.push("", "## Needs a human", "");
  const human = state.fixes.filter((f) => f.action === "needs-human" || f.action.startsWith("fix-rejected"));
  if (!human.length) lines.push("Nothing.");
  for (const f of human) lines.push(`- ${f.detail}`);
  lines.push("");
  return lines.join("\n");
}

export function templateSummary(state) {
  const fixed = state.fixes.filter((f) => f.action === "fixed-pending-review").length;
  const human = state.fixes.filter((f) => f.action === "needs-human").length;
  return `Deterministic mode (no LLM key): ${state.cycles} cycles, ${state.findings.length} findings, ` +
    `${fixed} fixes pending review, ${human} items need a human.`;
}
