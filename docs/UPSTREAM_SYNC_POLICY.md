# Upstream Synchronization Policy

**Status:** Phase 22 policy  
**Applies to:** `umba-rebrand` and all UMBA CODE forks  
**Upstream:** [`anomalyco/opencode`](https://github.com/anomalyco/opencode)  
**Push target:** `umba` → [`ivonexauce/UMBA-CODE`](https://github.com/ivonexauce/UMBA-CODE)

## 1. Remotes are not interchangeable

This repository has two remotes:

| Remote | URL | Use |
| --- | --- | --- |
| `origin` | `https://github.com/anomalyco/opencode.git` | Fetch and compare upstream only. **Never push.** |
| `umba` | `https://github.com/ivonexauce/UMBA-CODE.git` | The only push target for UMBA CODE. |

A push to `origin` could modify the upstream project or fail noisily. Both are
unacceptable. Use `git push umba umba-rebrand` explicitly; do not rely on a
default remote.

## 2. How to synchronize upstream changes

1. Fetch upstream into a local remote-tracking ref:
   ```bash
   git fetch origin
   ```
2. Create a dedicated synchronization branch from `umba-rebrand`:
   ```bash
   git switch -c sync/upstream-YYYY-MM-DD umba-rebrand
   ```
3. Merge or rebase the desired upstream commit. Prefer a merge commit for
   shared-branch history; do not rewrite `umba-rebrand`.
4. Resolve conflicts in favour of UMBA behaviour where the fork intentionally
   differs (branding, gateway, deployment, workflows, release gates) and in
   favour of upstream where the change is a general engine fix.
5. Run the full local verification:
   ```bash
   bun install --frozen-lockfile
   bun run check
   bun run licenses:check
   bun script/check-actions-pinned.ts
   (cd packages/core && bun test --timeout 30000)
   (cd services/gateway && bun test)
   ```
6. Open a PR to `umba-rebrand` and wait for all `UMBA verify` jobs.
7. Merge only after review and green checks. Never force-push the shared branch.

## 3. Inherited workflow policy

Upstream brings its own GitHub Actions workflows. They are designed for
`anomalyco/opencode` infrastructure (Blacksmith runners, upstream release
secrets, upstream issue/PR triage). They must not operate with UMBA CODE
permissions by default.

Rules:

- A workflow inherited from upstream must be **gated** with
  `if: github.repository == 'anomalyco/opencode'` on every job that has write
  permissions, schedules, `pull_request_target`, or third-party runners.
- UMBA production CI lives in `umba-verify.yml` and must remain on standard
  GitHub-hosted `ubuntu-24.04` runners with read-only top-level permissions.
- Do not enable Blacksmith, self-hosted, larger, or paid runners without an
  explicit owner budget decision.
- Do not delete upstream workflows merely to make checks disappear; gate them
  so the upstream project can still use them when these files are contributed
  back.
- New upstream workflows that are not clearly safe must be reviewed in the sync
  PR and either gated or explicitly adopted in UMBA CI with documented
  ownership.

## 4. Security and secrets during a sync

- Never merge upstream `.env` files, credentials, signing keys, or deployment
  secrets. The public repository has no repository secrets or variables.
- Treat inherited history as public history. A clean working-tree scan does not
  clear an old commit that contained a credential; see the Phase 22 historical
  credential disposition.
- Re-run the hosted secret, dependency, filesystem, and image scans after every
  sync.
- Do not accept a vulnerability because a gate only blocks CRITICAL. Fix it,
  document a verified false positive, or obtain explicit owner risk acceptance.

## 5. Licensing and attribution

Every sync must preserve:

- the MIT [`LICENSE`](../LICENSE) text and upstream copyright;
- the [`NOTICE`](../NOTICE) file identifying the upstream project and UMBA
  additions;
- [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md) and the licence
  inventory/SBOM generated from the lockfile;
- the distinction between the upstream OpenCode project and UMBA CODE.

Do not remove or rewrite upstream attribution to simplify branding. UMBA
trademarks remain outside the MIT licence.

## 6. Release and publication boundary

Synchronization does not authorize a release. Tagging, package/image
publication, signing, deployment, DNS changes, and production rollout remain
separate, gated owner decisions. A green `UMBA verify` run on a synced commit is
CI evidence only.
