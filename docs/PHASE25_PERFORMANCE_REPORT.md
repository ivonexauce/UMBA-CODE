# Phase 25 — Performance Report

**Date:** 17 December 2026
**Branch:** `umba-rebrand`
**Baseline:** `00093f11b113d8c4c23d2a9d5c0aa014f762069d` (Phase 24 final)
**Classification:** Internal local measurement of synthetic scenarios; not a production benchmark.

---

## 1. Measurement method

- Source: `packages/core/src/workflow/pilot.ts` wraps every workflow call in
  `performance.now()` timing, recorded per step name (`calls`, `totalMs`,
  `maxMs`) and per scenario (`durationMs`).
- Scenario runner: `packages/core/script/pilot.ts` on a temporary local
  file-backed SQLite database; sequential scenarios; synthetic fixtures; no
  network requests.
- Environment for the sample run: macOS arm64 (Darwin 25.6.0), Bun 1.4.5,
  local SSD, single process.
- Test-suite timing: `bun test test/phase25-workflow.test.ts` additionally
  measures in-memory test execution time for the 22-test qualification suite.

Caveats: no warmup control, no repetition across machines, no load or soak
testing, and no latency SLO is asserted by Phase 25. Timings vary run to run;
treat the values below as one sampled local observation.

## 2. Sample pilot run — aggregate step metrics

From the sample run recorded on 17 December 2026 (6/6 scenarios passed,
total wall-clock 93.000 ms; sum of scenario durations 92.475 ms; 79 timed
workflow calls totaling 83.405 ms):

| Step | Calls | Total (ms) | Max (ms) |
| --- | ---: | ---: | ---: |
| `workflow.createProject` | 6 | 3.671 | 1.397 |
| `workflow.startRun` | 6 | 5.539 | 3.435 |
| `workflow.plan` | 7 | 11.400 | 4.728 |
| `workflow.implement` | 8 | 11.699 | 3.744 |
| `workflow.recordTests` | 8 | 4.306 | 1.089 |
| `workflow.requestReview` | 8 | 15.972 | 6.754 |
| `workflow.review` | 8 | 7.510 | 1.950 |
| `workflow.approve` | 7 | 7.674 | 1.868 |
| `workflow.humanDecision` | 9 | 8.909 | 2.463 |
| `workflow.humanQueue` | 2 | 1.244 | 1.170 |
| `workflow.progress` | 9 | 5.195 | 1.465 |
| `workflow.listTests` | 1 | 0.286 | 0.286 |

Call counts include expected denied calls exercised by the scenarios: the
human-decision count includes the rejected-run retry denial and the premature
human decision; review calls include the revision-required decision; plan
calls include the wrong-actor and role-gap denials.

### Scenario durations (same sample run)

| Scenario | Duration (ms) |
| --- | ---: |
| `happy-path-single-role` | 29.675 |
| `multi-role-docs-security` | 24.986 |
| `rework-loop` | 14.379 |
| `human-rejection-terminal` | 12.021 |
| `authorization-denials-and-recovery` | 9.370 |
| `decomposition-role-gap-denied` | 2.044 |

## 3. Observations

- Every individual workflow step in this sample had a maximum latency below
  7 ms; the highest total was `workflow.requestReview` (15.972 ms over 8
  calls, max 6.754 ms), which performs QC evidence submission, delegation
  review submission, item update, and audit write.
- The complete six-scenario pilot finished in under 0.1 s wall-clock in this
  local run, including file-backed SQLite bootstrap for the first scenario.
- The 22-test qualification suite runs in roughly 0.6–0.8 s in memory
  (observed 645 ms, 678 ms, 797 ms across runs during development).
- Repeated pilot runs on the same machine varied on the order of a few
  milliseconds to tens of milliseconds per scenario; no statistical
  distribution is claimed.

## 4. What is not measured

- Production throughput, multi-user concurrency load, or sustained/soak
  performance (concurrency is tested for correctness, not latency).
- Postgres/Redis or multi-instance storage performance (Phase 25 tests SQLite).
- Browser UI rendering, interaction latency, or network latency.
- Memory consumption, database growth, or file-backed storage limits under
  large numbers of projects/runs/items/tests.
- Deployment, container, TLS, backup/restore, or CI/CD performance.

These belong to Phase 26 infrastructure qualification and subsequent
operational readiness gates. No production performance claim is made.
