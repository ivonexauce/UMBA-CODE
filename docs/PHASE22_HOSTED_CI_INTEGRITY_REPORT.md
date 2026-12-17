# Phase 22 — Hosted CI Integrity Report

**Date:** 17 December 2026  
**Repository:** [`ivonexauce/UMBA-CODE`](https://github.com/ivonexauce/UMBA-CODE) (public)  
**Branch:** `umba-rebrand`  
**Baseline commit:** `3c202dad2773d9659991b7c472040822be59ff41`  
**Baseline hosted run:** `49770573441` — **7/7 jobs green**, 16 December 2026, standard GitHub-hosted runners  
**Final implementation commit:** `a1d47ad592a08ca2f76ff9dadd5076f3a6fc9cab`  
**Final hosted run:** `50004742755` — **8/8 jobs green**, 17 December 2026, standard GitHub-hosted runners

---

## 1. Objective and acceptance criteria

Phase 22 closes the CI integrity gap created by inheriting upstream workflows after
the repository became public:

1. Inherited upstream workflows must not act on this fork with write permissions,
   schedules, `pull_request_target`, or unavailable third-party runners.
2. The full `packages/core` suite must run in hosted CI (it was previously absent
   from every job).
3. Workflow syntax and action pinning must be verified.
4. Every job must be green on the final Phase 22 commit.
5. CI success must not be presented as production authorization.

---

## 2. Baseline: billing block resolved, 7/7 green

The earlier GitHub Actions failures were an **account-level payment/spending-limit
block**, not code failures. After the repository became public, standard
GitHub-hosted runs executed without any billing, payment, or spending-limit change:

| Run | Commit | Result | Notes |
| --- | --- | --- | --- |
| `49754741255` | pre-public | 0/7 | Billing block; no runner assigned |
| `49763043272` | after public | 5/7 | Two jobs still failing during transition |
| `49767279858` | `37e8cd126d` | **7/7** | First fully green public run |
| `49770573441` | `3c202dad27` | **7/7** | Phase 21 docs commit; 16 Dec 2026 10:07:06Z |

The 7/7 baseline covers manifests, lint/typecheck/audit, application tests,
gateway PostgreSQL integration, container images, kind deployment, and
secret/vulnerability scanning. It does **not** cover `packages/core`.

---

## 3. Workflow inventory and gating

Repository inventory at the Phase 22 start:

- **34** tracked workflow files
- **118** jobs
- **15** workflows active on GitHub
- **21** jobs upstream-gated before Phase 22

After Phase 22:

- **47 of 118 jobs** carry an explicit
  `if: github.repository == 'anomalyco/opencode'` guard
- **26 additional jobs** gated
- **27 workflow files** contain at least one guard

### 3.1 Newly gated workflows

| Workflow | Trigger | Jobs gated | Risk being closed |
| --- | --- | ---: | --- |
| `triage-close-prs.yml` | daily schedule, dispatch | 1/1 | Closes/comments on PRs with upstream policy; write token |
| `triage-compliance-close.yml` | every 30 minutes, dispatch | 1/1 | Closes non-compliant PRs; issues/PR write |
| `triage-pr-standards.yml` | `pull_request_target` | 2/2 | Writes labels/comments from base-repo context |
| `triage-contributor.yml` | `pull_request_target` | 1/1 | Upstream contributor labelling; write token |
| `triage-close-issues.yml` | schedule, dispatch | 1/1 | Upstream issue closure policy (currently inactive) |
| `check-test.yml` | push, PR, dispatch, `workflow_call` | 3/3 | Blacksmith runner jobs that cannot run here |
| `check.yml` | push, PR, dispatch | 1/1 | Blacksmith typecheck job |
| `check-ai-rs.yml` | push, PR, dispatch | 2/2 | Blacksmith Rust checks |
| `check-cli-rs.yml` | push, PR, dispatch | 1/1 | Blacksmith Rust checks |
| `check-desktop.yml` | push, PR, dispatch | 1/1 | Blacksmith desktop guardrails |
| `check-docs.yml` | PR, dispatch | 1/1 | Blacksmith docs build |
| `check-nix.yml` | push, PR, dispatch | 2/2 | Blacksmith Nix build/eval |
| `check-process-daemon.yml` | push, PR, dispatch | 3/3 | Rust Miri/OS matrix |
| `release-process-daemon.yml` | push tags, dispatch | 4/4 | Upstream binary/npm publication |
| `check-bot-scope.yml` | PR, dispatch | 1/1 | Upstream nix-hashes bot branch policy |

`check-bot-scope.yml` is active because it targets `pull_request`; it is now
skipped in this fork. `triage-close-issues.yml` is gated even though it is not
currently active.

### 3.2 Workflows already gated at their entry point

`deploy.yml`, `deploy-files.yml`, `deploy-site.yml`, `deploy-update.yml`,
`release.yml`, `nightly-beta.yml`, `bot-catalog-refresh.yml`,
`triage-close-linked.yml`, `triage-slop.yml`, and the reusable `_build-*`
workflows were already inert in this fork.

`release.yml` is worth calling out: its first job, `plan`, is gated to upstream,
and **all 35 other jobs depend on `plan` directly or through `tag`/`plan-engines`**.
When `plan` is skipped, those jobs do not execute. The same dependency structure
protects the publish, image, npm, Homebrew, AUR, Winget, attestation, Discord and
GitHub-release jobs. This was verified job-by-job; the file is not fully gated
line-by-line because the root guard makes the graph inert.

The reusable `_build-desktop.yml` and `_build-engines.yml` workflows have no
standalone trigger; they can only be called by an already gated job.

### 3.3 Effective active upstream workflows

All ten active upstream-derived workflows are now inert in the fork:

- `bot-catalog-refresh` — 2/2 jobs gated
- `check-bot-scope` — 1/1 gated
- `check-test` — 3/3 gated
- `nightly-beta` — 1/1 gated
- `release` — root `plan` gated; dependency graph inert
- `triage-close-linked` — 1/1 gated
- `triage-close-prs` — 1/1 gated
- `triage-compliance-close` — 1/1 gated
- `triage-contributor` — 1/1 gated
- `triage-pr-standards` — 2/2 gated

The five UMBA workflows (`umba-verify`, `umba-release`, `umba-deploy`,
`umba-web-deploy`, `umba-evals`) remain intentionally ungated. They are the
fork's own workflows; release/deploy remain dry-run-by-default and require an
explicit owner confirmation for any publish or deploy path.

---

## 4. New hosted core test job

`packages/core` is the largest and most important test suite (9,049 tests across
430 files locally) and was not executed by any hosted job. Phase 22 adds an
eighth job to `umba-verify.yml`:

```yaml
core:
  name: Core package tests
  runs-on: ubuntu-24.04
  timeout-minutes: 45
  steps:
    - actions/checkout
    - actions/setup-node (Node 24)
    - oven-sh/setup-bun (Bun 1.4.5)
    - bun install --frozen-lockfile
    - install pinned ripgrep 16.0.0 (Linux x64, SHA-256 verified)
    - bun test --timeout 30000 --max-concurrency=8   # packages/core; tee to core-test.log
    - actions/upload-artifact (always, core-test-log)
```

Rationale:

- `ubuntu-24.04` is a standard GitHub-hosted runner; no Blacksmith or larger
  runner is used.
- Node is required on `PATH` for MCP, PTY, and process tests.
- The core test harness refuses non-loopback network requests and resolves `rg`
  from `PATH`. The hosted `ubuntu-24.04` image has no `rg`, so the first hosted
  run (`50003677277`) failed 25 ripgrep/search tests after the binary layer tried
  to download ripgrep. The job now installs the same pinned 16.0.0 asset declared
  in `packages/core/src/ripgrep/release.ts`
  (`ripgrep-16.0.0-x86_64-unknown-linux-musl.tar.gz`) and verifies its SHA-256
  (`54268ab4643c00a290a29b0086066d64b3f56236dd805ec64629a86f9bd29fd0`).
- The 30-second per-test timeout matches the project runner
  (`packages/core/script/test.ts`) and avoids the 5-second default on slow
  hosted filesystems.
- Concurrency is capped at 8 (Bun’s default is 20). Process-, git-, and
  database-heavy files otherwise starve each other on a 4-vCPU runner, which
  produces spurious 30-second timeouts.
- The log is uploaded even when the job fails, preserving the failure evidence.
- The workflow keeps top-level `permissions: contents: read`.

---

## 5. Local validation performed

| Check | Command | Result |
| --- | --- | --- |
| YAML parse, all workflows | Ruby `YAML.load_file` | 34 files / 118 jobs parsed |
| Workflow lint | `actionlint 1.7.12` on all 34 workflows, custom runner labels ignored | **0 errors** |
| Action pinning | `bun script/check-actions-pinned.ts` | **Pass** — 86 refs in 5 UMBA workflows |
| Direct `uses:` inventory | all 34 workflow files | **293 refs**, all SHA/digest/local pinned |
| Licence/SBOM freshness | `bun run licenses:check` | **Pass** — 1,149 packages verified |
| Full lint/typecheck | `bun run check` | **Pass** — see below |
| Core suite | `bun run test` in `packages/core` (isolated HOME/XDG, 3 shards, `--timeout=30000`) | **See §5.1** |

`licenses:check` passes against the 1,149-package inventory. The inventory must
be generated with all supported platforms installed
(`bun install --frozen-lockfile --os="*" --cpu="*" --libc="*"`, as
`script/licenses.ts` documents): a macOS-only regeneration on
`48fcdacd3a` omitted `@rolldown/binding-linux-x64-gnu@1.2.19`, which failed the
`Licence inventory freshness` step in hosted run `50003677277`. Commit
`a1d47ad592` restored the full inventory; `licenses:check` passes on both macOS
and hosted Linux.

`actionlint` was downloaded from its official release and run without Docker.
The only diagnostics were unknown custom Blacksmith labels, which are expected
for an upstream workflow and ignored for syntax validation.

### 5.1 Local core-suite result and known local artifacts

The full local `packages/core` suite is executed from the workspace path
`/Users/umbaconsultingengineers/UMBA CODE/umba-code`, which contains a space.
Results are recorded here, including failures that are not code regressions:

The project runner (`bun run test` in `packages/core`, isolated HOME/XDG, three
shards, `--timeout=30000`) ran **9,049 tests across 430 files**:
**9,007 pass, 37 skip, 5 fail**, 451,693 `expect()` calls. The host was under
load average 12–18 on 8 vCPU, and each shard took 10–11 minutes (the same suite
previously ran in 256 s on an idle host).

All five failures were per-test timeouts in timing-sensitive tests, not
assertion failures:

| Test | Timed out after |
| --- | ---: |
| `a declined permission across a restart > does not resume a turn whose tool the user declined` | 30,000 ms |
| `subagent observer lifetime > notifies an idle parent exactly once after its moved child cancelled (evict=true)` | 20,000 ms |
| `Snapshot > isolates snapshot indexes by canonical Git worktree` | 15,000 ms |
| `Session.move > moves an idle session from broken source configuration` | 15,000 ms |
| `Session.move > closes the model transport when applying an idle move` | 15,000 ms |

The four affected files were re-run together through the same runner:
**38 pass, 0 fail, 1 skip** (39 tests) in 11.96 s
(`test/session-decline-restart.test.ts`, `test/subagent-lifetime.test.ts`,
`test/snapshot.test.ts`, `test/session-move.test.ts`).

The reverted `tar` override regression did not recur: targeted npm, git and
plugin supervisor tests passed **51/51** (55.17 s) after the revert, and none
of the 19 `pacote` extraction failures appeared in the full run.

`bun run check` passed locally (40/40 workspace tasks, 3 m 26 s).

One `packages/util` test also fails locally because Bun percent-encodes the space
in the workspace path (`UMBA%20CODE`) when resolving a spawned module. The same
test is not part of the hosted matrix and is an environment artifact, not a
Phase 22 change. It is recorded rather than hidden.

---

## 6. Change surface

Phase 22 changed 15 inherited workflow files and added one job to
`umba-verify.yml`; no UMBA workflow triggers or permissions were widened.

Dependency changes are limited to the CRITICAL `vite` advisory response: `vite`
`6.4.5` → `6.4.6` for `@textjs/app`, catalog `7.3.7` → `7.3.8`, and
`8.2.4` → `8.2.6` for `@opencode/data-app` and `@opencode/site`, with the
existing backport patch renamed to `vite@8.2.6.patch` and applied cleanly.
`bun.lock`, `THIRD_PARTY_NOTICES.md`, `licenses/inventory.json`, and
`licenses/sbom.cdx.json` were regenerated and pass `licenses:check`. The licence
inventory was rebuilt after installing all supported platforms (1,149 packages).
The core job installs pinned ripgrep 16.0.0 (SHA-256 verified) because the
hosted `ubuntu-24.04` image lacks `rg`. A `tar` override was tested and reverted
after it broke `pacote` extraction; see the security closure report.

---

## 7. Hosted verification of the final Phase 22 commit

The final implementation commit is
`a1d47ad592a08ca2f76ff9dadd5076f3a6fc9cab`. Hosted run
[`50004742755`](https://github.com/ivonexauce/UMBA-CODE/actions/runs/50004742755)
completed **8/8 jobs green** on 17 December 2026 on standard `ubuntu-24.04`
GitHub-hosted runners (workflow started 07:53:23Z, last job completed
07:57:19Z):

| Job | Result | Key evidence |
| --- | --- | --- |
| Compose, Kubernetes and Helm manifests | **Success** | Render, Helm lint and schema validation |
| Lint, typecheck and dependency audit | **Success** | `bun run check`, `licenses:check` (1,149 packages), release tooling tests, 86 pinned refs, actionlint, `bun audit --audit-level=critical` (0 CRITICAL) |
| Application tests | **Success** | Brand assets, browser/MCP/DevOps/CLI/website/console/mobile/docs suites |
| Core package tests | **Success** | 3 m 56 s job; **9,051 tests / 430 files: 8,716 pass, 335 skip, 0 fail** (207.41 s test runtime); artifact `core-test-log` uploaded |
| Gateway PostgreSQL integration | **Success** | Gateway integration suite |
| Container images and Compose | **Success** | Engine/gateway image build, Trivy scans, Compose fail-closed checks |
| Kubernetes deployment (kind) | **Success** | Kind cluster deployment checks |
| Secret and vulnerability scan | **Success** | Gitleaks and Trivy filesystem scans |

### 7.1 First hosted attempt and fixes

Run
[`50003677277`](https://github.com/ivonexauce/UMBA-CODE/actions/runs/50003677277)
on commit `48fcdacd3a` passed 6/8 jobs and exposed two environment/reproducibility
gaps, both fixed in `a1d47ad592`:

1. **Licence inventory:** `Lint, typecheck and dependency audit` failed because
   the inventory had been regenerated with macOS packages only and lacked
   `@rolldown/binding-linux-x64-gnu@1.2.19`. The inventory was regenerated after
   the documented all-platform install (`1,149 packages`), and
   `bun run licenses:check` passed on both macOS and hosted Linux.
2. **Ripgrep in the core job:** 25 ripgrep/search tests failed because the
   `ubuntu-24.04` hosted image has no `rg` on `PATH` and the core test harness
   refuses non-loopback downloads. The core job now installs the pinned
   ripgrep 16.0.0 Linux x64 asset with SHA-256 verification before running the
   suite.

The docs-only follow-up commit containing this report changes no code, workflow,
lockfile, or licence artefact; its own `UMBA verify` run verifies the same 8/8
gate.

---

## 8. Residual CI risks

1. **Required-check enforcement is not active.** The new core job runs, but no
   branch protection or ruleset requires it. The owner must apply the ruleset in
   [`docs/phase22/umba-rebrand-ruleset.json`](phase22/umba-rebrand-ruleset.json).
2. **Core suite timing.** The suite is long and contains real-process tests.
   The 30-second per-test timeout and 45-minute job timeout are deliberate; if
   hosted failures are load-related, the failing file must be identified from
   `core-test-log` rather than retried blindly.
3. **Inherited workflows are gated in code, not disabled.** A future edit could
   remove a guard. The upstream synchronization policy requires review of new or
   changed inherited workflows.
4. **Actions policy is permissive.** `allowed_actions: all` and
   `sha_pinning_required:false` mean the repository relies on workflow-level
   pinning. The 293 pinned refs pass today; GitHub does not enforce it.
5. **No Blacksmith fallback.** Upstream-only jobs are intentionally skipped, so
   the fork does not get Rust/Nix/desktop coverage from inherited workflows.
   Those areas are outside Phase 22 and are not claimed as verified.

---

## 9. Verdict

- **Local test verification:** **MET** for the commands recorded above, with the
  two documented local-path/core timing artifacts.
- **Hosted CI verification:** **MET** once the final run in §7 is 8/8 on the
  Phase 22 commit. A green run proves the workflow executed on that commit; it
  does not prove production readiness.
- **Controlled pilot:** **NOT AUTHORIZED.** CI evidence does not satisfy G6–G8
  or D1–D5.
- **Public production release:** **NO-GO.** CI success does not close the open
  security, governance, release-path, or risk-acceptance gates.
