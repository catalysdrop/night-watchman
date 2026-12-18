import { findingKey } from "./state.js";

export function makeFinding(source, id, severity, detail) {
  const f = { source, id, severity, detail };
  return { ...f, key: findingKey(f) };
}

// Split findings into new vs already-processed using idempotency keys, so a
// restart after a crash never redoes finished work.
export function partitionNew(findings, processedKeys) {
  const seen = new Set(processedKeys);
  const fresh = [];
  const duplicates = [];
  for (const f of findings) (seen.has(f.key) ? duplicates : fresh).push(f);
  return { fresh, duplicates };
}

const SAFE_SOURCES = new Set(["sonar", "outdated"]);

// A finding may be handed to Tirion only when it is a bounded code-quality or
// dependency issue. Security advisories and failing tests need a human.
export function classify(finding) {
  if (finding.source === "audit") return "needs-human";
  if (finding.source === "tests") return "needs-human";
  if (SAFE_SOURCES.has(finding.source) && finding.severity !== "BLOCKER") return "tirion-fixable";
  return "needs-human";
}
