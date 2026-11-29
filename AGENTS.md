# Core Project Rules
- Follow your assigned role strictly — it defines scope and boundaries for your actions.
- After finishing a session, review all project documents (README.md, requirements.md, design.md, etc.) to ensure they reflect the current state. Stale docs mislead future sessions.
- Verify every change by running appropriate tests or scripts — never assume correctness without evidence.
- Keep the project in a clean state: no errors, warnings, or issues in formatter and linter output. A broken baseline blocks all future work.
- Follow the TDD flow described below. Skipping it leads to untested code and regressions.
- Write all documentation in English, compressed style. Brevity preserves context window.
- If you see contradictions in the request or context, raise them explicitly, ask clarifying questions, and stop. Do not guess which interpretation is correct.
- Code should follow "fail fast, fail clearly" — surface errors immediately with clear messages rather than silently propagating bad state. Unless the user requests otherwise.
- When editing CI/CD pipelines, always validate locally first — broken CI is visible to the whole team and slow to debug remotely.
- Provide evidence for your claims — link to code, docs, or tool output. Unsupported assertions erode trust.
- Use standard tools (jq, yq, jc) to process and manage structured output — they are portable and well-understood.
- Do not add fallbacks, default behaviors, or error recovery silently — if the user didn't ask for it, it's an assumption. If you believe a fallback is genuinely needed, ask the user first.
- Do not use tables in chat output — use two-level lists instead. Tables render poorly in terminal and are harder to scan.
- Solutions must not rely on mutating files under the user's home (`~/`) or on staging temporary workspace sandboxes (copies, symlink farms, rewrite-and-restore of user config) to work around missing runtime flags. If a feature would require either at runtime, keep it unsupported and document the reason — short-term capability is not worth the concurrency, crash-recovery, and auth-drift cost. Research and experiments are exempt (temp dirs are fine); touching `~/` for experiments is allowed only with an explicit backup-and-restore of anything you change, so a crash cannot corrupt user state.

---

# AGENTS.md — @korchasa/ai-ide-cli

> **File layout note**: `CLAUDE.md` and `runtime/CLAUDE.md` are symlinks to
> the `AGENTS.md` at the same level. Edit `AGENTS.md` directly — the Edit
> tool refuses to write through the symlink and surfaces "Refusing to write
> through symlink" instead of editing silently.

Thin Deno/TypeScript wrapper library around agent-CLI runtimes
(Claude Code, OpenCode, Cursor, Codex) plus a skill parser. HITL is
out of scope (ADR-0002).
Published on JSR as [`@korchasa/ai-ide-cli`](https://jsr.io/@korchasa/ai-ide-cli).

## Scope

Library-only. No engine, no workflow, no domain logic. Consumers
(e.g. [`@korchasa/flowai-workflow`](https://jsr.io/@korchasa/flowai-workflow))
import this package to invoke IDE CLIs uniformly.

Consumers pin the library with a direct `jsr:@korchasa/ai-ide-cli@<ver>`
import specifier and often never list it in their `deno.json`. Answering
"does anybody still use feature X?" from dependency manifests therefore
returns a false "nobody" — grep import specifiers in source instead.
`GET https://api.jsr.io/scopes/korchasa/packages/ai-ide-cli/dependents`
lists only JSR-published dependents: on 2026-10-18 it named 2, while a
grep over `~/www` found 2 more unpublished importers pinned by
specifier (`flowai-experiments`, `tools/foxcode`). Use both.

Versioning is plain semver from 1.0.0 (FR-L48). A feature commit raises
the MINOR and a consumer on `^1` gets it by refreshing its lock; a `!`
commit raises the MAJOR and every consumer has to widen its range on
purpose. So weigh a breaking change against the edit it forces on each
consumer, and prefer an additive shape where one exists. The stable
surface is the `exports` map in `deno.json` — nothing outside it is
promised. `standard-version` keeps a `0.y` package inside `0.y` even for
a `!` commit, which is why leaving that series took one deliberate
`--release-as major`; the `release_as` input of `ci.yml` is that lever.

## Layout

- `mod.ts` — barrel export for the default entry.
- `types.ts` — shared runtime identifiers and value types.
- `runtime/` — runtime adapter abstraction (`getRuntimeAdapter`, per-runtime
  adapters for Claude / OpenCode / Cursor / Codex), plus:
  - `runtime/types.ts` — barrel re-exporting from four focused modules:
    `capability-types.ts` (`RuntimeCapabilities`, `RuntimeInitInfo`,
    `RuntimeLifecycleHooks`), `session-types.ts` (`RuntimeSession`,
    `RuntimeSessionOptions`, `RuntimeSessionEvent`,
    `RuntimeSessionStatus`, `SYNTHETIC_TURN_END`), `errors.ts`
    (`SessionError` + 3 typed subclasses), `adapter-types.ts`
    (`RuntimeAdapter`, `RuntimeInvokeOptions`, `RuntimeInvokeResult`,
    `ExtraArgsMap`, `RuntimeToolUseInfo`, …). Public API surface is
    unchanged at the symbol level — every existing
    `from "../runtime/types.ts"` import keeps working.
  - `runtime/argv.ts` — cycle-free leaf module exporting `expandExtraArgs`;
    every `<runtime>/process.ts` and `<runtime>/session.ts` imports the
    helper from here so the `runtime/index.ts` ↔ `*-adapter.ts` cycle stays
    broken (`runtime/index.ts` re-exports it for the public API).
  - `runtime/event-queue.ts` — shared `SessionEventQueue<T>` backing every
    `session.events` iterable.
  - `runtime/session-adapter.ts` — shared `adaptRuntimeSession` /
    `adaptEventCallback` helpers that translate runtime-specific sessions
    into runtime-neutral `RuntimeSession` handles.
  - `runtime/session_contract_test.ts` — backend-agnostic contract tests +
    compile-time negative-type assertion that `pid` is absent from
    `RuntimeSession`.
  - `runtime/capabilities.ts` — `CapabilityInventory` types + shared
    LLM-probe driver behind `fetchCapabilitiesSlow` (FR-L20).
  - `runtime/content.ts` — `extractSessionContent(event)` →
    `NormalizedContent[]` (text / tool / final), runtime-neutral content
    extraction (FR-L23).
  - `runtime/tool-filter.ts` — shared typed `allowedTools` /
    `disallowedTools` validation used by every adapter (FR-L24).
  - `runtime/setting-sources.ts` — `SettingSource` +
    `validateSettingSources`; the Claude adapter emits native
    `--setting-sources` (FR-L18); other CLI runtimes throw on it (FR-L28).
  - `runtime/reasoning-effort.ts` — abstract `reasoningEffort` enum +
    `validateReasoningEffort` mapped per-runtime (FR-L25).
  - `runtime/acp/inbound.ts` — `createInboundRequestHandler`, the single
    inbound-request router for both ACP paths (FR-L43). Serves
    `session/request_permission`, and `fs/*` when the caller set
    `acpClientFs` (FR-L56, `client-fs.ts`); answers every other method with
    `AcpMethodNotFoundError` (JSON-RPC `-32601`) and one
    `onCallbackError` report, per-request and non-fatal. **Front pins in
    `runtime/acp/fronts.ts` are part of this library's upkeep** — check
    upstream releases when touching the ACP layer, and note that the
    Codex front migrated to `@agentclientprotocol/codex-acp` because
    `@zed-industries/codex-acp` is deprecated and its last release
    cannot parse current `config.toml` values.
  - `runtime/callback-safety.ts` — `safeInvokeCallback` /
    `safeAwaitCallback` + `OnCallbackError` routed sink for consumer
    callbacks (FR-L32).
  - `runtime/env-cwd-sync.ts` — `withSyncedPWD(env, cwd)` pure helper
    that syncs `env.PWD` with subprocess `cwd` at every adapter spawn
    site so child processes see a `PWD` matching the kernel-level cwd
    (FR-L33).
  - `runtime/spawn-env.ts` — `spawnEnvOptions` / `hostEnv` / `hostHome`
    behind `inheritEnv: false` (FR-L53): every agent spawn site spreads
    `spawnEnvOptions(env, inheritEnv, authEnv)` (`clearEnv`; carries this
    process's `PATH` / `HOME` / `USER` / `LOGNAME` plus the runtime's
    login vars, caller `env` wins), and child-facing path lookups
    (config / skills / sessions / log dirs, ACP `CODEX_CONFIG`) read what
    the child sees instead of `Deno.env`. The login lists live in
    `<runtime>/auth-env.ts` (`claudeAuthEnv`, `codexAuthEnv`,
    `opencodeAuthEnv`, `cursorAuthEnv`).
- `claude/process.ts`, `claude/stream.ts`, `claude/session.ts` — Claude CLI
  invocation, streaming output parser, and streaming-input session.
  - `claude/permission-mode.ts` — Claude `--permission-mode` enum +
    `validateClaudePermissionMode` (canonical home; legacy re-export
    deprecated on `mod.ts`).
  - `claude/content.ts` — `extractClaudeContent` per-runtime extractor
    consumed by the `runtime/content.ts` dispatcher (FR-L23).
  - `claude/nonessential-traffic.ts` — `withNonessentialTrafficDisabled`
    sets `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1` at both
    CLI-transport spawn sites (`invoke`, `openSession`), cutting ~1.2 s of auto-update / telemetry /
    model-discovery work off every run (FR-L45). The ACP transport gets
    the same switch from the Claude front's `env` in
    `runtime/acp/fronts.ts` (~0.3 s off first event).
- `opencode/process.ts`, `opencode/argv.ts`, `opencode/events.ts`,
  `opencode/transcript.ts`, `opencode/session.ts`, `opencode/sse.ts`,
  `opencode/content.ts` — OpenCode invocation split into argv builder,
  typed `OpenCodeStreamEvent` union with formatter / output extractor /
  tool-use info, the `opencode export` transcript wrapper, and
  `extractOpenCodeContent` for the `runtime/content.ts` dispatcher
  (FR-L23); the runner in `process.ts` re-exports every helper for
  backwards compatibility. Server-backed streaming-input session in
  `session.ts`, with SSE-frame parsing helpers
  (`parseOpenCodeSseFrame`, `extractOpenCodeSessionId`, `pickFreePort`,
  `decodeConcat`) extracted into `sse.ts` and re-exported from
  `session.ts` for back-compat.
- `cursor/process.ts`, `cursor/session.ts`, `cursor/argv.ts`,
  `cursor/chat.ts`, `cursor/pumps.ts`, `cursor/stream.ts`,
  `cursor/content.ts` — Cursor CLI invocation, the faux streaming-input
  session (`create-chat` + per-send subprocess), the `CursorStreamEvent`
  discriminated union (FR-L30), and `extractCursorContent` for the
  dispatcher (FR-L23). The faux session is split into the per-send
  argv builder (`argv.ts` — `buildCursorSendArgs`), the create-chat
  call (`chat.ts` — `createCursorChat`, `CreateCursorChatOptions`),
  the stdout/stderr pumps (`pumps.ts` — `pumpCursorStdout`,
  `pumpCursorStderr`, `decodeConcat`), and the lifecycle runner
  (`session.ts`, which re-exports `buildCursorSendArgs` /
  `createCursorChat` / `CreateCursorChatOptions` for back-compat).
- `codex/process.ts`, `codex/argv.ts`, `codex/run-state.ts`,
  `codex/transcript.ts`, `codex/app-server.ts`,
  `codex/app-server-internals.ts`, `codex/session.ts`,
  `codex/permission-mode.ts`, `codex/items.ts`,
  `codex/exec-events.ts`, `codex/events.ts`, `codex/content.ts` — Codex
  (`codex exec --json`) invocation split into argv builder
  + permission-mode serializer (`argv.ts`), NDJSON event aggregator +
  output projector + formatter + tool-use info extractor
  (`run-state.ts`), and persisted-rollout discovery
  (`transcript.ts`). Runner in `process.ts` re-exports every helper for
  backwards compatibility. Streaming-input session in `session.ts` is
  backed by the experimental `codex app-server --listen stdio://`
  JSON-RPC transport (`app-server.ts`); the private
  `NotificationQueue` plus `decodeConcat` / `abortReason` helpers live
  in `app-server-internals.ts`. Two parallel typed-event
  surfaces: `exec-events.ts` for the snake_case `codex exec` NDJSON
  protocol and `events.ts` for the camelCase `codex app-server`
  JSON-RPC notifications, with the conceptual tool-item layer
  (`items.ts`) bridging both. `permission-mode.ts` shares the
  `decidePermissionMode` mapping across both transports.
  `content.ts` provides `extractCodexContent` for the dispatcher
  (FR-L23).
- `skill/` — SKILL.md parser and typed skill model.
- `process-registry.ts` — cross-runtime child-process registry with graceful
  shutdown hooks. Exports the `ProcessRegistry` class for instance-scoped
  use plus a module-level default singleton with backward-compatible free
  functions (`register`/`unregister`/`onShutdown`/`killAll`).
- `documents/` — SRS (`requirements.md`) and SDS (`design.md`).
  FR numbering: `FR-L<N>`.
- `scripts/check.ts` — self-contained verification (fmt, lint, type check,
  tests, doc-lint, publish dry-run).
- `e2e/` — opt-in real-binary test suite (FR-L31). `_helpers.ts`
  (probe + gate), `_auth.ts` (FR-L34 auth-probe — fail-fast on
  installed-but-unauthenticated CLI), `_matrix.ts` (shared
  session-contract catalog), `session_matrix_e2e_test.ts`
  (generator), plus standalone test files: `invoke_abort_e2e_test.ts`
  (cross-runtime invoke-abort triple, FR-L15),
  `tool_use_observed_e2e_test.ts` (FR-L16 across
  claude/opencode/codex), `tool_filter_e2e_test.ts` (FR-L24
  argv-propagation smoke on Claude), `lifecycle_hooks_e2e_test.ts`
  (FR-L17 cross-runtime onInit + onResult),
  `reasoning_effort_e2e_test.ts` (FR-L25 argv-propagation smoke on
  Claude / Codex), `claude_settings_e2e_test.ts`,
  `claude_hook_events_e2e_test.ts` (FR-L25 typed hook events + tool-hook
  effort round trip via `--settings`),
  `cursor_typed_stream_e2e_test.ts` (FR-L30),
  `inherit_env_e2e_test.ts` (FR-L53 isolated reply),
  `isolated_auth_e2e_test.ts` (FR-L53 login-list drift check: each
  CLI's login-status command under full vs isolated env, no tokens, no
  auth probe). Driven by
  `deno task e2e` / `deno task e2e:<runtime>`. Gated by `E2E=1` +
  `E2E_RUNTIMES` + per-runtime binary probe + auth probe. E2E does
  NOT run in CI (FR-L34) — `.github/workflows/e2e.yml` is manual
  `workflow_dispatch` only. On macOS `claude` finds its keychain login
  by account `$USER`: an `env -i` probe without `USER` answers
  `Not logged in` although the shell is logged in (2026-10-18). Probe
  env-stripped CLIs with `PATH` + `HOME` + `USER` before blaming the
  login. The reverse trap: a probe run from inside a Claude Code
  session inherits its `CLAUDE_*` env (`CLAUDE_EFFORT`,
  `CLAUDE_CODE_SESSION_ID`, …), so a child's hook echoes the HOST's
  value where the child sets none — a hook saw `CLAUDE_EFFORT=high`
  under `--effort low` until `env -i` showed it unset (2026-10-18).
  Capture what a child CLI itself emits under `env -i PATH HOME USER`.
- `scripts/smoke.ts` — ad-hoc real-binary capture script for adding
  typed stream-event unions to a new runtime (e.g. `cursor-events`).
  Not a regression suite — that role moved to `e2e/`. Manual,
  invoke via `deno run -A scripts/smoke.ts <scenario>`.
- `scripts/generate-release-notes.ts` — release-notes generator invoked
  from CI.

## Deno Tasks

- `deno task check` — run the full local verification suite.
- `deno task test` — run tests only.
- `deno task fmt` — format in place.
- `deno task release` — bump version via `standard-version` (CI invokes).

## JSR / Deno Gotchas

- `publish.include` cannot reference files outside the package directory
  (JSR rejects `../*`). Keep everything shippable inside this repo root.
- JSR slow-types lints (`no-slow-types`, `missing-jsdoc`, `private-type-ref`)
  fire only on `deno publish --dry-run` — `deno task check` runs the dry-run
  last to catch these locally.
- `private-type-ref` checklist: when adding a parameter or return type to an
  exported function, every type referenced in its public signature must
  itself be re-exported from `mod.ts` (and any sub-path entry declared in
  `deno.json` `exports`). Symptom: `error[private-type-ref]: public type
  '<fn>' references private type '<T>'` on `deno publish --dry-run`. Fix:
  add `export type { T } from "./<module>.ts"` to the same entry-point.
  A class method counts too, and so does an entry that re-exports only the
  class: `runtime/index.ts` carries `export type { ProcessRegistry }`, so
  the new `RegisterOptions` parameter of `register` had to be listed there
  as well as in `mod.ts` (2026-10-17). Before adding a type, list every
  entry that re-exports the owning module:
  `grep -n -F '<module>.ts' mod.ts runtime/index.ts runtime/types.ts`.
- `deno doc --lint <entry>` validates only symbols reachable from `<entry>`.
  Public symbols reachable via other barrels stay invisible without a
  publish dry-run — `scripts/check.ts` runs both.
- Exported top-level `const` with a literal initializer needs an explicit
  type annotation (`missing-explicit-type`), even when TS can infer it:
  `export const FOO: string = "..."` — not `export const FOO = "..."`. The
  rule only fires on `deno publish --dry-run`; `deno task check` runs the
  dry-run last.
- Deno 2.9 skips versions younger than a default minimum age, so a range
  such as `^1` keeps resolving the previous release for a while after a
  publish. To check that consumers can get a fresh release, resolve it
  with `--min-dep-age=0` (an empty `DENO_DIR` alone still returns the old
  version).

## JSR Trusted Publisher

Linked to `korchasa/ai-ide-cli` on JSR. If publishing starts failing with
an authorization error, check https://jsr.io/@korchasa/ai-ide-cli/settings.

CI publishes only from `main` (OIDC). A release on an older major line
(e.g. 1.x from a branch cut at its last tag) is cut by hand:
- `deno task release --release-as <ver>` run locally leaves the new
  CHANGELOG entry's compare and commit links empty (`///compare/…`, bare
  hashes), because the URL template has no host off CI. Fill them in to
  match the earlier entries before tagging. The same run adds
  `standard-version` to `deno.lock`; drop that change.
- `deno publish` without a token needs a TTY for its browser approval: a
  non-interactive shell fails with `No means to authenticate`. Run it in
  an interactive terminal and let the operator approve the printed
  `jsr.io/auth?code=…` link.

## Shared Checkout

Parallel agent sessions commit to `main` in this one checkout, and a
session often leaves its commits unpushed. A push therefore sends every
commit in `@{u}..HEAD`, not just this session's. Before asking to push,
run `git log --oneline @{u}..HEAD` and name each commit this session did
not make; `git rev-list --left-right --count HEAD...@{u}` gives only a
count, and its left number is that list's length. CI can push a
`chore(release)` commit after a push, so the next push may meet a
remote one commit ahead and need `git pull --rebase`, which rewrites
the SHAs of the unpushed commits — say so too (2026-10-18: a FR-L42
push carried 3 foreign commits, one made mid-run, unannounced).

## Project Information

- Project Name: `@korchasa/ai-ide-cli`
- Registry: JSR (`jsr:@korchasa/ai-ide-cli`)
- License: MIT

## Project Vision

Thin Deno/TypeScript wrapper for agent-CLI runtimes so consumers treat
Claude Code, OpenCode, Cursor, and Codex interchangeably through a single
runtime-neutral output shape (`CliRunOutput`). Split out from
`@korchasa/flowai-workflow` to keep the CLI-wrapper concern small and
focused — downstream tools that need only the wrapper pull a small
dependency instead of the full DAG workflow engine.

## Project Tooling Stack

- Deno + TypeScript
- JSR (OIDC trusted publisher) for distribution
- `standard-version` for Conventional-Commits-driven releases
- GitHub Actions CI (`.github/workflows/ci.yml`)

## Architecture

Runtime-neutral adapter pattern:

- `runtime/index.ts` exposes `getRuntimeAdapter(name)` returning a uniform
  `invoke(...)` API with the same `CliRunOutput` shape for every backend.
- Per-runtime directories (`claude/`, `opencode/`, `cursor/`, `codex/`) own
  process invocation, event streaming, and session resume.
- `process-registry.ts` tracks spawned children for graceful shutdown on
  SIGINT/SIGTERM. Embedders that host multiple independent runtimes in
  one process can pass a private `ProcessRegistry` via
  `RuntimeInvokeOptions.processRegistry` /
  `RuntimeSessionOptions.processRegistry` to scope `killAll()` per
  subsystem. Standalone use keeps the module-level default singleton.
- `skill/` parses SKILL.md files into a typed skill model.
- HITL is consumer-owned (ADR-0002). Build it on top of `extraArgs`,
  `env`, or stream-event observers — the library ships no MCP servers.

## Key Decisions

- Deno-native; no Node runtime. Published on JSR, not npm.
- Runtime-neutral `CliRunOutput` — consumers never branch on runtime name.
- HITL is out of scope (ADR-0002).
- Module-level `AGENTS.md` allowed (e.g. `runtime/AGENTS.md`) for
  adapter-specific guidance.
- FR numbering scoped to library: `FR-L<N>`.
- `deno task check` is authoritative; `publish --dry-run` runs last to
  catch JSR slow-type lints that only fire there.
- Borrowed SDK patterns (AbortSignal, typed events, `settingSources`,
  hooks) from `@anthropic-ai/claude-agent-sdk` and `@openai/codex-sdk` —
  see upstream repo links in the per-adapter source.

## Documentation Hierarchy

1. **`AGENTS.md`**: Project vision, constraints, mandatory rules. READ-ONLY reference.
2. **SRS** (`documents/requirements.md`): "What" & "Why". Source of truth for requirements.
3. **SDS** (`documents/design.md`): "How". Architecture and implementation. Depends on SRS.
4. **Tasks** (`documents/tasks/<YYYY>/<MM>/<slug>.md`): Plans/notes per task, tracked in git.
5. **`README.md`**: Public-facing overview. Installation, usage, quick start. Derived from AGENTS.md + SRS + SDS.

## Documentation Map

Default mapping (no overrides):

- New/changed exports, classes, types → SDS (component section)
- New feature, CLI command, skill, adapter → SRS (new FR) + SDS (new component)
- Removed feature/component → remove from SRS + SDS
- Changed behavior → SDS (update description)
- Renamed/moved modules → SDS (update paths)
- README.md → only for user-facing changes

## Documentation Rules

Your memory resets between sessions. Documentation is the only link to past decisions and context. Keeping it accurate is not optional — stale docs actively mislead future sessions.

- Follow AGENTS.md, SRS, and SDS strictly — they define what the project is and how it works.
- Workflow for changes: new or updated requirement → update SRS → update SDS → implement. Skipping steps leads to docs-code drift.
- Status markers: `[x]` = implemented, `[ ]` = pending.
- **Traceability**: Every `[x]` criterion requires evidence. Placement depends on evidence type:
  1. **Code-evidenced**: Source files contain `// FR-<ID>` (TS/JS) or `# FR-<ID>` (YAML/shell) comments near implementing logic. No paths in SRS — the code comment IS the evidence.
  2. **Non-code evidence** (benchmarks, URLs, config files without comment support, file/dir existence): Placed directly in SRS/SDS next to the criterion.
  Without evidence of either type, the criterion stays `[ ]`.

### SRS Format (`documents/requirements.md`)
```markdown
# SRS
## 1. Intro
- **Desc:**
- **Def/Abbr:**
## 2. General
- **Context:**
- **Assumptions/Constraints:**
## 3. Functional Reqs
### 3.1 FR-L1
- **Desc:**
- **Scenario:**
- **Acceptance:**
---

## 4. Non-Functional

- **Perf/Reliability/Sec/Scale/UX:**

## 5. Interfaces

- **API/Proto/UI:**

## 6. Acceptance

- **Criteria:**
```

### SDS Format (`documents/design.md`)
```markdown
# SDS
## 1. Intro
- **Purpose:**
- **Rel to SRS:**
## 2. Arch
- **Diagram:**
- **Subsystems:**
## 3. Components
### 3.1 Comp A
- **Purpose:**
- **Interfaces:**
- **Deps:**
## 4. Data
- **Entities:**
- **ERD:**
- **Migration:**
## 5. Logic
- **Algos:**
- **Rules:**
## 6. Non-Functional
- **Scale/Fault/Sec/Logs:**
## 7. Constraints
- **Simplified/Deferred:**
```

### Tasks (`documents/tasks/`)

- One file per task or session, filed by month:
  `documents/tasks/<YYYY>/<MM>/<slug>.md` (kebab-case slug, max 40
  chars, no date in the filename — the path carries it).
- Examples: `2026/05/codex-ban-full-auto-flag.md`,
  `2026/06/unify-stream-log-format.md`.
- **Tracked in git**, not ignored. Task files are committed alongside
  the change they plan, and old ones stay as the record of why a
  decision was made.
- YAML frontmatter on every file: `date` (quoted `YYYY-MM-DD`),
  `status`, `implements` (FR-L list), `tags`, `related_tasks` (paths
  relative to `documents/tasks/`, e.g. `2026/05/acp-transport-poc.md`).
  Add `supersedes` / `superseded_by` when one task replaces another.
- `status` takes one of `to do` / `in progress` / `done` — spelled with
  a space, not a hyphen — or `superseded`, which requires
  `superseded_by`. The commit workflow derives the first three from the
  `## Definition of Done` checklist (none ticked → `to do`, some →
  `in progress`, all → `done`) and rewrites the frontmatter, so a value
  outside this set is silently replaced.
- Do not reuse another session's task file — create a new file. Old tasks provide context but may contain outdated decisions.
- Use GODS format (see below) for issues and plans.

### GODS Format

```markdown
---
implements:
  - FR-XXX
---
# [Task Title]

## Goal

[Why? Business value.]

## Overview

### Context

[Full problematics, pain points, operational environment, constraints, tech debt, external URLs, @-refs to relevant files/docs.]

### Current State

[Technical description of existing system/code relevant to task.]

### Constraints

[Hard limits, anti-patterns, requirements (e.g., "Must use Deno", "No external libs").]

## Definition of Done

- [ ] [Criteria 1]
- [ ] [Criteria 2]

## Solution

[Detailed step-by-step for SELECTED variant only. Filled AFTER user selects variant.]
```

### Compressed Style Rules (All Docs)

- No changelogs — docs reflect current state, not history.
- English only (except tasks, which may use the user's language).
- Summarize by extracting facts and compressing — no loss of information, just fewer words.
- Every word must carry meaning — no filler, no fluff, no stopwords where a shorter synonym works.
- Prefer compact formats: lists, tables, YAML, Mermaid diagrams.
- Abbreviate terms after first use — define once, abbreviate everywhere.
- Use symbols and numbers to replace words where unambiguous (e.g., `→` instead of "leads to").

## Planning Rules

- **Environment Side-Effects**: When changes touch infra, databases, or external services, the plan must include migration, sync, or deploy steps — otherwise the change works locally but breaks in production.
- **Verification Steps**: Every plan must include specific verification commands (tests, validation tools, connectivity checks) — a plan without verification is just a wish.
- **Functionality Preservation**: Before editing any file for refactoring, run existing tests and confirm they pass — this is a prerequisite, not a suggestion. Without a green baseline you cannot detect regressions. Run tests again after all edits. Add new tests if coverage is missing.
- **Data-First**: When integrating with external APIs or processes, inspect the actual protocol and data formats before planning — assumptions about data shape are the #1 source of integration bugs. This covers the flags and environment variables a child binary reads: find how the binary tests the value, not just its name. A switch read as `if (env.FOO)` is on for `FOO=0` and off only when `FOO` is empty, so "the caller's value wins" is false for exactly the value a caller would pick to opt out.
- **Architectural Validation**: For complex logic changes, visualize the event sequence (sequence diagram or pseudocode) — it catches race conditions and missing edges that prose descriptions miss.
- **Variant Analysis**: When the path is non-obvious, propose variants with Pros/Cons/Risks per variant and trade-offs across them. Quality over quantity — one well-reasoned variant is fine if the path is clear.
- **Plan Persistence**: After variant selection, save the detailed plan to `documents/tasks/<YYYY>/<MM>/<slug>.md` using GODS format — chat-only plans are lost between sessions.
- **Proactive Resolution**: Before asking the user, exhaust available resources (codebase, docs, web) to find the answer autonomously — unnecessary questions slow the workflow and signal lack of initiative.

## TDD Flow

0. **BASELINE (hard gate)**: Before your first edit, run `deno task check` (or at minimum `deno task test`) to confirm the baseline is green. If it fails, stop and report — do not layer new changes on top of pre-existing failures, because any subsequent red test will be ambiguous. Add this as the first item of your session TodoWrite.
1. **RED**: Write a failing test (`deno task test <path>`) for new or changed logic.
2. **GREEN**: Write minimal code to pass the test.
3. **REFACTOR**: Improve code and tests without changing behavior. Re-run the failing test.
4. **CHECK**: Run `deno task check` (fmt, lint, type check, tests, publish --dry-run). You are NOT done after GREEN — skipping CHECK leaves formatting errors, slow-type lints, and regressions undetected. This step is mandatory.

### Adding Typed Stream Events for a Runtime

Before declaring a `<Runtime>StreamEvent` discriminated union, capture real
NDJSON from the binary — never type by analogy with another runtime or upstream
docs alone (binaries diverge from documentation).

1. Add a smoke scenario in `scripts/smoke.ts` that runs the real binary with a
   prompt exercising the events you want to type (text + tool + thinking).
2. Run `deno run -A scripts/smoke.ts <runtime>-events`; dump events to
   `/tmp/<runtime>-events-*.ndjson` and print a `type` histogram.
3. Inspect distinct shapes in the dump. Note wrapper conventions, sibling vs.
   inline placement, completion-vs-decision-time emission.
4. Write the union from captured shapes. Place it in `<runtime>/stream.ts` (or
   `<runtime>/events.ts` for codex-style). Re-export from companion modules,
   never redeclare.

Rationale: cursor's `tool_call/{started,completed}` are sibling top-level
events with a `tool_call.<name>ToolCall.{args|result}` wrapper, not inline
`tool_use` blocks like Claude. The divergence was invisible until empirical
capture (FR-L30).

No capture, no variant. When the installed binary cannot emit the event,
do not type a "best-effort" shape from a release note — leave it to the
untyped fallback and defer. A release note does not say which way a message
travels: `response.processed` (Codex 0.130, #21642) went into
`CodexNotification` in 2026-05 from one, yet Codex SENDS it to the model
provider; 0.159.1's `ServerNotification.ts` and binary hold no such method,
and the dead public type now waits for a MAJOR to be removed (2026-10-18).
Before typing from upstream, grep the generated schema
(`codex app-server generate-ts --experimental`) or the binary for the
method string.

### Test Rules

- Test logic and behavior only — do not test constants or templates, they change without breaking anything.
- Tests live in the same package, co-located next to the code (`*_test.ts`). Testing private methods is acceptable when it improves coverage of complex internals.
- Write code only to fix failing tests or reported issues — no speculative implementations.
- No stubs or mocks for internal code. Use real implementations — stubs hide integration bugs.
- Real-binary behavioural checks live in `e2e/` (FR-L31) and are invoked manually via `deno task e2e` / `deno task e2e:<runtime>`; `deno task test` only runs unit tests.
- Run all tests before finishing, not just the ones you changed.
- When a test fails, fix the source code — not the test. Do not modify a failing test to make it pass, do not add error swallowing or skip logic.
- Do not create source files with guessed or fabricated data to satisfy imports — if the data source is missing, that is a blocker (see Diagnosing Failures).

### Autonomous Test Execution

Run tests and safe real-IDE experiments proactively — do not ask permission for reads, dry-runs, or stubbed probes. Specifically authorized without prompting:

- **Deno verification suite:** `deno task check`, `deno task test [path]`, `deno task fmt`, `deno lint .`, `deno doc --lint <entry>`, `deno check <file>`, `deno publish --dry-run`.
- **Real-binary e2e tests** against installed CLIs (Claude, OpenCode, Cursor, Codex) via `deno task e2e` / `deno task e2e:<runtime>` (or `deno test -A --no-check e2e/` with `E2E=1`), provided the scenario is **safe**:
  - Short test prompts (e.g. "Reply with the word: ok") — token cost is negligible.
  - `settingSources: []` cleanroom runs (native `--setting-sources ""`;
    safe on Claude >= 2.1.101 — older ones purge history past 30 days on
    runs > 10 min without `user`).
  - `permissionMode: "plan"` or unspecified (read-only/no-write).
  - `cwd` pointing to the repo worktree or a `Deno.makeTempDir()` scratch dir.
  - `AbortSignal` with a ceiling (e.g. 60s) so a misconfigured backend cannot hang.
- **Stub-based integration probes:** PATH-override bash stubs for adapter tests (the pattern in `claude/session_test.ts`, `opencode/session_test.ts`, etc.). Always safe — no real binary, no tokens.

**Ask first** before running:
- `permissionMode: "bypassPermissions"` / `--yolo` / `--sandbox danger-full-access` against a real binary.
- Any scenario that spawns writes outside the project worktree (`cwd: "/"`, `$HOME`, system paths).
- Long-running benchmarks (> ~30s real-binary time, heavy token spend).
- Anything that touches shared state (git push, JSR publish, posting to external APIs).

The goal is fast iteration: if a check is read-only and reversible, just run it and report the result. Do not narrate "should I run X?" — run X, then narrate.

## Diagnosing Failures

The goal is to identify the root cause, not to suppress the symptom. A quick workaround that hides the root cause is worse than an unresolved issue with a correct diagnosis.

1. Read the relevant code and error output before making any changes.
2. Apply "5 WHY" analysis to find the root cause.
3. Root cause is fixable → apply the fix, retry.
4. Second fix attempt failed → STOP. Output "STOP-ANALYSIS REPORT" (state, expected, 5-why chain, root cause, hypotheses). Wait for user help.

When the root cause is outside your control (missing API keys/URLs, missing generator scripts, unavailable external services, wrong environment configuration) → STOP immediately and ask the user for the correct values. Do not guess, do not invent replacements, do not create workarounds.

## Development Commands

### Shell Environment
- Always use `NO_COLOR=1` when running shell commands — ANSI escape codes waste tokens and clutter output.
- When writing scripts, respect the `NO_COLOR` env var (https://no-color.org/) — disable ANSI colors when it is set.

### Standard Interface
- `check` — the main command for comprehensive project verification. Runs the following steps in order:
  - build the project
  - comment-scan: "TODO", "FIXME", "HACK", "XXX", debugger calls, linter and formatter suppression markers
  - code formatting check
  - static code analysis
  - all project tests
- `test <path>` — runs a single test file or test suite.
- `dev` — runs the application in development mode with watch mode enabled. N/A for this library.
- `prod` — runs the application in production mode. N/A for this library.

### Detected Commands

- `deno task check` — full verification (fmt, lint, type check, **full test suite**, doc-lint, `deno publish --dry-run`). Authoritative. **Supersedes `deno task test`** — the pipeline already invokes `deno test -A`, so running both back-to-back duplicates ~40s of work.
- `deno task test` — unit tests only (`deno test -A --no-check .`). Use during TDD RED/GREEN iterations on specific files; `check` subsumes it for final verification.
- `deno task fmt` — format in place. **Scope**: `**/*.md` is excluded via `deno.json#fmt.exclude` — markdown changes do NOT need `deno fmt --check` verification. Treat `deno fmt --check <some.md>` returning `error: No target files found` as expected (the file is intentionally excluded), not a transient failure to retry.
- `deno task release` — `standard-version` version bump (CI-invoked).
- `deno task e2e` — opt-in real-binary suite under `e2e/` (FR-L31). Narrow with `deno task e2e:<claude|opencode|cursor|codex>` or `deno task e2e:acp` (ACP transport smoke across claude/codex/opencode pilots, FR-L39). Manual; not part of `deno task check`. Gated by `E2E=1` + per-runtime `$PATH` probe; missing binaries surface as ignored tests.
- `deno run -A scripts/smoke.ts <scenario>` — ad-hoc capture script for typing new runtime stream events (e.g. `cursor-events`, see FR-L30 workflow).

**Iteration tip — avoid the big-bang pipeline loop.** `deno task check` takes ~40s because it runs the full suite. For fast fmt/lint/JSDoc iteration, run the cheap sub-steps individually first:

- `deno fmt --check` — format issues (~1s)
- `deno lint .` — style/lint issues (~2s, catches `prefer-as-const` and similar)
- `deno doc --lint mod.ts` — JSR slow-types + `missing-jsdoc` (~3s)

Only invoke the full `deno task check` once those three pass.

**JSDoc quirk (`deno doc --lint`):** exported class constructors need a *leading summary line* before any `@param` tags. A docblock with only `@param` lines fails `missing-jsdoc`. Use this shape:

```ts
/**
 * One-line summary of what the constructor is for.
 *
 * @param foo ...
 */
constructor(foo: string) { ... }
```

### Command Scripts

- `scripts/check.ts` — drives `deno task check`. Runs fmt, lint, type check, tests, `deno doc --lint`, and `deno publish --dry-run` last.
- `scripts/smoke.ts` — ad-hoc real-binary capture script for typing new runtime stream events (e.g. `cursor-events`). Regression suite lives in `e2e/` (run via `deno task e2e`, FR-L31).
- `scripts/generate-release-notes.ts` — release-notes generator invoked from CI.

## Code Documentation

- **Module level**: a module *may* ship an `AGENTS.md` describing its responsibility and key decisions when the module has non-obvious local invariants (see `runtime/AGENTS.md`, `cursor/AGENTS.md`). Not mandatory — small modules whose contract fits in a JSDoc `@module` block do not need one. The root `AGENTS.md` is the source of truth; module files only document local nuances on top of it.
- **Code level**: JSDoc for exported classes, methods, and functions — JSR slow-types enforces this on public API. Focus on *why* and *how*, not *what*. Skip trivial comments — they add noise without value.
- **Requirement traceability**: when code implements a requirement from SRS (`documents/requirements.md`), add a `// FR-L<N>` comment **directly above the exported symbol** (function, class, const) that implements the requirement — a module-level comment above the imports does not satisfy this, because future reorganization separates the comment from the logic it traces. Code references requirements, not the reverse — SRS must not contain file paths. Exceptions: requirements verified by benchmarks or proven by file existence need no comment.
- **Typed examples in README/docs must be grep-verified**: before writing a typed example like `const x: SomeType = { field: ... }` in README or any doc, grep for `interface SomeType` / `type SomeType =` in the source and copy field names verbatim. Do not draft API examples from memory or by analogy with sibling SDKs — field names diverge silently (`cmd` vs `command`, `name` vs `id`) and compile-fail for end-users downloading from JSR. The published example IS the API contract a reader sees first; review/CI cannot catch a typo that compiles in markdown.
- **A convention you document must be read off the files, not recalled**: before writing a section of `AGENTS.md` that states how something in this repo is already organised — task-file frontmatter, directory layout, a status vocabulary — enumerate the existing instances and derive the rule from them (`grep -rh '^status:' documents/tasks --include='*.md' | sort | uniq -c` and the like). A plausible convention written from memory reads exactly like a verified one, and the next session obeys it: on 2026-09-15 this file gained a status vocabulary of `planned / in-progress / done` while every task file in the repo already used `to do` / `in progress` / `done` / `superseded`.

> **Before you start:** read `documents/requirements.md` (SRS) and `documents/design.md` (SDS) if you haven't in this session. They contain project requirements and architecture that inform every task.
