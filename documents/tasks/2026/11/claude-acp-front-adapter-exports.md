---
date: "2026-11-29"
status: done
implements: [FR-L39, FR-L46]
tags: [acp, claude, front, release]
related_tasks: []
# Manager's task file (another repository):
# /Users/korchasa/www/sandbox/ratatoskr/documents/tasks/2026/11/the-pipeline-runs-on-claude.md
---

# The Claude ACP front fails to load claude-agent-acp 0.103+

## Goal

The `claude` runtime over ACP starts again for every consumer of
`@korchasa/ai-ide-cli`, whatever the newest `claude-agent-acp` on npm is.
Unblocks ratatoskr's move from codex to Claude (manager task above): its
engine `flowai-workflow` 0.16.0 runs every agent through this front.

## Overview

### Context

- Symptom (ratatoskr bench, 2026-11-29, ai-ide-cli 1.0.0):
  `[ERR_PACKAGE_PATH_NOT_EXPORTED] Package subpath './dist/index.js' is not
  defined by "exports" in '.../@agentclientprotocol/claude-agent-acp/0.113.0/package.json'
  imported from 'https://jsr.io/@korchasa/ai-ide-cli/1.0.0/runtime/acp/fronts/claude.ts'`.
- Cause: `runtime/acp/fronts/claude.ts:17` imports
  `@agentclientprotocol/claude-agent-acp/dist/index.js` with range `0.x`.
  Adapter ≤0.102.0 exports `./*`; 0.103.0+ exports only `.` and
  `./package.json`. 0.113.0 (published 2026-11-26) is what resolves now.
- 0.113.0's root exports `serveAcp`; its `dist/index.js` also calls
  `applyManagedPolicyEnv`, `acpProtocolsFromEnv`, `claudeCliPath`.
  0.102.0 takes its CLI path from env `CLAUDE_CODE_EXECUTABLE` or its bundled CLI.
- The front is spawned as `deno run -A https://jsr.io/@korchasa/ai-ide-cli/<v>/runtime/acp/fronts/claude.ts`.
  Deno does not read the consumer's `deno.json`/`deno.lock` for a remote main
  module, so a consumer cannot pin the adapter itself (verified: a pin in
  ratatoskr's lock had no effect; it worked only with explicit
  `--config`/`--lock`).
- Affected releases: every JSR version checked (0.10.x, 1.0.0–1.2.1,
  2.0.0, 2.1.0, 3.0.0–3.0.3) has the same import.
- Release lines: CI publishes to JSR only on push to `main` (3.x). A 1.x patch
  (e.g. 1.2.2) needs a manual `deno publish` by the operator.
  `flowai-workflow` depends on `jsr:@korchasa/ai-ide-cli@^1`.

### Current State

- Branch `fix/claude-acp-front-exports` cut from `main` (3.0.3). A 1.x fix
  needs its own branch from tag `v1.2.1`; carry this task file over.
- `scripts/tasks-overview.py` in the main checkout is untracked and belongs
  to someone else.

### Findings (2026-11-29, this session)

- `deno run -A --no-config --no-lock npm:@agentclientprotocol/claude-agent-acp@0.113.0 --version`
  → `0.113.0`: the package `bin` (`dist/index.js`) is NOT subject to
  `exports`, so running the bin works on every release.
- `import "npm:…@~0.102.0/dist/index.js"` → `0.102.0`; `import "npm:…@0.x/dist/index.js"`
  → `ERR_PACKAGE_PATH_NOT_EXPORTED` (0.113.0).
- 0.113.0 root (`.`) exports only `serveAcp` + types. Its `dist/index.js`
  also redirects `console.*` to stderr, applies managed-policy env
  (`applyManagedPolicyEnv`, not exported), reads `CLAUDE_AGENT_ACP_PROTOCOL`,
  `CLAUDE_AGENT_LOGS`, shuts down on `closed`. 0.102.0 root has no `serveAcp`.
- The repo's own `deno.lock` pins 0.92.0 and Deno reads it for the local
  entry from any cwd, so local tests never saw the break; only
  `--no-lock` reproduces the consumer path.
- Embedded Claude Code: adapter 0.102.0 → SDK 0.3.321 → CLI 2.1.321;
  0.113.0 → 0.3.331 → 2.1.331 (`CLAUDE_CODE_EXECUTABLE` overrides it).
- Upstream cadence: 0.103.0–0.113.0 = 11 minors in 16 days (2026-11-10..26).
- `runtime/acp/fronts.ts` + `fronts/claude.ts` are identical at `v1.2.1`
  and HEAD, so one patch fits both lines.
- `@agentclientprotocol/codex-acp` 2.12.1 declares no `exports`; the codex
  front's deep import works today but has the same exposure.

### Constraints

- Variants first: study the front, the spawn path and both adapter
  versions, then present the variants to the operator (each with Суть,
  Плюсы, Минусы, Риски, Подходит, then trade-offs and a recommendation) and
  wait for the choice before writing code.
- Each fix keeps the claude front pinned to a behaviour the tests check; no
  open `0.x` range that a future npm release can break again.
- TDD; `deno task check` green before any commit.
- No JSR publish, no push to `main`, no tags: release steps go to the
  operator as ready commands.

## Definition of Done

- [x] Variants presented to the operator; the chosen one recorded under
      `Told directly by the operator`.
- [x] A test fails on the current front for the reason above and passes
      after the fix (name the test).
- [x] The front starts a real Claude session (`deno task e2e:claude` or the
      smoke script; state which, with output).
      Evidence (run by the manager session, 2026-11-29, with
      `CLAUDE_CODE_OAUTH_TOKEN` from ratatoskr/.env):
      `NO_COLOR=1 E2E=1 E2E_RUNTIMES=claude deno test -A --no-check e2e/acp_claude_front_start_e2e_test.ts e2e/acp_claude_smoke_e2e_test.ts`
      — on `claude/claude-acp-front-exports-4903e6` (afbd773): front start
      ok (277ms), `e2e acp/claude/transport=acp returns ok ... ok (5s)`,
      `ok | 2 passed | 0 failed (9s)`, exit 0; on
      `claude/claude-acp-front-exports-1x` (27c9fff): same two tests ok
      (307ms, 6s), `2 passed | 0 failed (9s)`, exit 0.
- [x] `deno task check` green on every branch the fix lands on.
- [x] Release steps for the operator written out: branch, version, exact
      `deno publish` / merge commands, which consumers pick it up
      (`flowai-workflow` `^1` lock).
- [x] Fix branch(es) pushed to `origin` (never `main`).
      Evidence: pushed by the operator 2026-11-29; `origin/claude/claude-acp-front-exports-4903e6` = 2718f47, `origin/claude/claude-acp-front-exports-1x` = 27c9fff (`git fetch` + `rev-parse`).

## Solution

Variant chosen: run the adapter's package `bin`, minor pinned `~0.113.0`.

1. `runtime/acp/fronts.ts`: claude launcher = `<deno> run -A --no-config
   npm:@agentclientprotocol/claude-agent-acp@~0.113.0` (`CLAUDE_ADAPTER`,
   the only copy of the version). `--no-config` → no caller / repo
   `deno.json` or `deno.lock` picks another adapter.
2. Delete `runtime/acp/fronts/claude.ts` and the `deno.json` import
   (lock prunes itself).
3. Tests: `e2e/acp_claude_front_start_e2e_test.ts::e2e acp/claude front
   starts without this repository's lock` (RED on the old front with
   `ERR_PACKAGE_PATH_NOT_EXPORTED`); `runtime/acp/fronts_test.ts::Claude
   front runs the adapter package bin outside any deno.json` and
   `::Claude front pins the adapter minor`. `e2e/_helpers.ts` gains
   `e2eRuntimeSelected` (shared by both gates). `acp_retry_e2e_test.ts`
   wraps `getAcpFront("claude")` instead of the deleted entry.
4. Docs: FR-L46 gets the Claude exception, FR-L39 criterion renamed,
   SDS `fronts.ts` entry, README, `runtime/AGENTS.md`.
5. Same change on 1.x: branch from `v1.2.1`, version 1.2.2.

## Release steps (for the operator)

Branches: `claude/claude-acp-front-exports-4903e6` (3.x, from `main`
3.0.3) and `claude/claude-acp-front-exports-1x` (from tag `v1.2.1`). Both
hold the same fix commit; `deno task check` green on both (826 / 799
passed).

1. Push both branches (refused to the session by the auto-mode guard):
   `git -C /Users/korchasa/www/flowai/ai-ide-cli push -u origin claude/claude-acp-front-exports-4903e6 claude/claude-acp-front-exports-1x`
2. 3.x: `main` is a shared checkout — first `git log --oneline @{u}..HEAD`
   there and name foreign commits. Then
   `git switch main && git pull --ff-only && git merge --ff-only claude/claude-acp-front-exports-4903e6 && git push origin main`.
   CI sees the `fix(acp)` commit, bumps to 3.0.4, tags, publishes to JSR.
3. 1.x (manual, CI publishes only from `main`):
   - `git -C /Users/korchasa/www/flowai/ai-ide-cli worktree add ../ai-ide-cli-1x claude/claude-acp-front-exports-1x && cd ../ai-ide-cli-1x`
   - `deno task release --release-as 1.2.2` → commit
     `chore(release): 1.2.2` (deno.json + CHANGELOG; dry-run verified).
     It also writes `standard-version` into `deno.lock`: drop that with
     `git checkout -- deno.lock`.
   - `deno task check`
   - `git tag -a v1.2.2 -m "Release v1.2.2" && git push origin claude/claude-acp-front-exports-1x v1.2.2`
   - `deno publish` (browser auth as a `@korchasa` scope member).
   - Check: `https://jsr.io/@korchasa/ai-ide-cli/1.2.2/runtime/acp/fronts.ts`
     contains `claude-agent-acp@~0.113.0`.
4. Consumers: `flowai-workflow` 0.16.0 depends on
   `jsr:@korchasa/ai-ide-cli@^1`, so no flowai-workflow release is
   needed. Each consumer lock pins the old 1.x (ratatoskr: 1.0.0) and must
   re-resolve it to 1.2.2 — e.g. drop the `jsr:@korchasa/ai-ide-cli@^1`
   specifier and `@korchasa/ai-ide-cli@1.0.0` package entries from its
   `deno.lock` and re-cache (unverified here: ratatoskr is not edited by
   this session). The front itself needs no lock: it runs with
   `--no-config` and resolves `~0.113.0` on first start.

## Told directly by the operator

- 2026-11-29: the claude front runs the adapter's package `bin` (`deno run -A --no-config npm:@agentclientprotocol/claude-agent-acp@…`), not a deep import and not `serveAcp`.
- 2026-11-29: adapter version is a minor pin `~0.113.0`; FR-L46's open `0.x` range is dropped for the Claude front.

## Follow-ups

- Codex front (`fronts/codex.ts`) deep-imports `codex-acp/dist/index.js` too; it breaks the same way the day upstream adds an `exports` map.

## Status

- State: done
- Needs from the operator: the release itself — merge the 3.x branch into `main` (CI publishes 3.0.4) and publish 1.2.2 by hand, per "Release steps"
- Not verified: the ratatoskr lock-refresh recipe; the other Claude ACP e2e files (content, resume, retry, capabilities, commands) under a real login
- Branch: claude/claude-acp-front-exports-4903e6 (3.x) and claude/claude-acp-front-exports-1x (1.x); committed; pushed (2718f47 / 27c9fff) — this status commit is local only; not merged. The 1.x copy of this task file shows an older status
- Told directly by the operator: variant = run the adapter bin; version = minor pin ~0.113.0
- Updated: 2026-11-29 19:13 EET
