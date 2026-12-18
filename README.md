# Night Watchman

Two [Omega](https://github.com/future-agi/omega) agents that watch a repository
overnight so you can sleep: they collect facts, hand bounded fixes to
[Tirion](https://www.tirioncode.com) headless, accept only what passes tests,
and leave an honest Morning Report. Built for the WeMakeDevs **Night Shift**
hackathon (Sonar × Future AGI), primarily with Tirion as the coding agent and
Omega as the agent runtime.

## The shift

- **Watcher** (deterministic first): every cycle it sweeps SonarQube Cloud
  issues (public API), `npm outdated`, `npm audit`, and the test suite.
  Every finding gets an idempotency key; progress is checkpointed to
  `runs/state.json` (atomic rename) and journaled to `runs/log.jsonl` with
  timestamps.
- **Fixer/Reporter**: classifies findings. Bounded code-quality and
  dependency issues go to Tirion headless (`tirion --prompt ...`) with a
  smallest-safe-change prompt; the fix is only *accepted* if the test suite
  passes afterwards, and it is never committed automatically — it waits for
  human review. Security advisories, failing tests, and BLOCKER issues are
  routed to "needs a human", never auto-fixed. Each cycle rewrites
  `runs/MORNING-REPORT.md`.

## Pull-the-plug

Kill the process at any point — mid-cycle, mid-fix. On restart it loads the
checkpoint, counts the restart, and idempotency keys guarantee finished
findings are never reworked. Try it:

```bash
npm start -- --cycles 10 --interval-ms 60000   # then Ctrl-C / kill -9
npm start -- --cycles 10 --interval-ms 60000   # resumes, duplicates skipped
```

## Run it

Requires Node.js ≥ 22.18.

```bash
npm install
npm test            # 14 tests
npm run coverage    # c8, lcov for SonarQube
npm run once        # one cycle
npm start           # cycles every 30 min until stopped (the 6-hour shift)
```

Configuration is environment-only (see `.env.example`); no keys in code:

| Variable | Purpose |
|---|---|
| `GEMINI_API_KEY` | Optional Gemini free-tier key for LLM summaries. Without it the shift runs fully deterministically on Omega's keyless `echo` backend — quota exhaustion at 3am falls back to a template summary instead of dying. |
| `NW_MODEL` | Override the Omega model string, e.g. `google:gemini-2.5-flash`. |
| `SONAR_PROJECT_KEY` | SonarQube Cloud project to read issues from. |
| `TIRION_BIN` | Path to the Tirion CLI. |
| `NW_TEST_CMD` | Test command used to verify fixes. |
| `NW_RUNS_DIR` | Where checkpoints/logs/report live (default `runs/`). |

## SonarQube

`sonar-project.properties` + `.github/workflows/sonar.yml` run tests with
coverage and scan on every push to `main` (needs a `SONAR_TOKEN` repo secret
from SonarQube Cloud). Quality gate target: coverage ≥ 80% on new code —
currently ~97% lines.

## Layout

```
src/escrow.js    sample escrow state machine (the kind of code being guarded)
src/watcher.js   deterministic sweep + API parsers (injectable deps)
src/fixer.js     classification hand-off to Tirion headless + test verify
src/agents.js    Omega Watcher + Fixer/Reporter agents, model picking
src/cycle.js     one checkpointed cycle
src/state.js     atomic checkpoint + journal + idempotency keys
src/report.js    Morning Report
src/run.js       CLI loop (SIGTERM/SIGINT clean stop)
tests/           node:test suites, no network needed
runs/            state.json, log.jsonl, MORNING-REPORT.md (runtime output)
```
