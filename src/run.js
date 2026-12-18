#!/usr/bin/env node
import { runCycle } from "./cycle.js";

const args = process.argv.slice(2);
const get = (name, dflt) => {
  const i = args.indexOf(name);
  return i >= 0 ? Number(args[i + 1]) : dflt;
};
const cycles = get("--cycles", Infinity);
const intervalMs = get("--interval-ms", 30 * 60 * 1000);
const runsDir = process.env.NW_RUNS_DIR ?? "runs";

let stopping = false;
process.on("SIGTERM", () => { stopping = true; });
process.on("SIGINT", () => { stopping = true; });

let resumed = true; // first cycle of a process may be a resume; state decides
for (let i = 0; i < cycles && !stopping; i++) {
  const { fresh, duplicates, summary } = await runCycle({ runsDir, deps: { resumed } });
  resumed = false;
  console.log(`[${new Date().toISOString()}] cycle done: ${fresh} new, ${duplicates} duplicates. ${summary}`);
  if (i + 1 < cycles && !stopping) await new Promise((r) => setTimeout(r, intervalMs));
}
console.log(`[${new Date().toISOString()}] Night Watchman stopping cleanly.`);
