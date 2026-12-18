import { createHash } from "node:crypto";
import { appendFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const findingKey = (f) =>
  createHash("sha256").update(`${f.source}|${f.id}|${f.detail}`).digest("hex").slice(0, 16);

export function emptyState() {
  return { startedAt: null, cycles: 0, processedKeys: [], findings: [], fixes: [], restarts: 0 };
}

export async function loadState(dir) {
  try {
    return { ...emptyState(), ...JSON.parse(await readFile(join(dir, "state.json"), "utf8")) };
  } catch {
    return emptyState();
  }
}

// Atomic checkpoint: write to a temp file, then rename over state.json so a
// kill mid-write can never leave a torn checkpoint behind.
export async function saveState(dir, state) {
  await mkdir(dir, { recursive: true });
  const tmp = join(dir, `state.json.tmp-${process.pid}`);
  await writeFile(tmp, JSON.stringify(state, null, 2));
  await rename(tmp, join(dir, "state.json"));
}

export async function appendLog(dir, entry) {
  await mkdir(dir, { recursive: true });
  const line = JSON.stringify({ ts: new Date().toISOString(), ...entry });
  await appendFile(join(dir, "log.jsonl"), line + "\n");
  return line;
}
