# SRS: AI IDE CLI

Functional requirements for `@korchasa/ai-ide-cli` — thin wrapper around
agent-CLI binaries. FR-IDs use `FR-L<N>` prefix (L = library). IDs are
stable — never renumber on move.

## 0. Resolved Design Decisions

- **Scope boundary:** Library owns CLI subprocess management only. No DAG,
  workflow, config parsing, git, or domain logic.
- **One-way dependency:** Library has zero imports from engine
  (`@korchasa/flowai-workflow`). Engine depends on library, not vice versa.
- **No shipped binary:** Library exposes functions and types. Consumers
  (engine, standalone tools) own the binary entry point.
- **claude_args removed:** Single universal `runtime_args` field for all
  runtimes. No runtime-specific arg fields.
- **HITL out of scope** (ADR-0002): the library does not own
  human-in-the-loop. No `HitlConfig`, no `hitl_request` output field,
  no `hitl` capability flag, no MCP servers. Consumers (e.g.
  `@korchasa/flowai-workflow`) own the orchestration loop and inject
  any HITL transport via `extraArgs`, `env`, or stream-event observers.
- **Interactive TUI out of scope** (FR-L12): the library launches no
  terminal session for a human. No `launchInteractive`, no
  `interactive` capability flag, no skill injection into a runtime's
  discovery dirs. Consumers spawn the IDE binary themselves.

## 1. Introduction

- **Purpose:** Normalize invocation of agent-CLI binaries (Claude Code,
  OpenCode, Cursor) behind a uniform interface. Parse NDJSON event streams,
  handle retry/backoff, session resume.
- **Scope:** Subprocess spawning, stream parsing, output normalization,
  process lifecycle tracking. No workflow orchestration.
- **Audience:** Engine developers, standalone CLI tool authors, MCP proxy
  builders.
- **Abbreviations:**
  - **NDJSON:** Newline-delimited JSON event stream.
  - **MCP:** Model Context Protocol — tool interface for agent runtimes.

## 2. General Description

- **Context:** Published as `@korchasa/ai-ide-cli` on JSR. Deno workspace
  member alongside `@korchasa/flowai-workflow`. Consumers import via sub-path
  specifiers (`/runtime`, `/claude/process`, `/cursor/process`, etc.).
- **Assumptions:**
  - Agent CLI binaries (`claude`, `opencode`, `cursor`, `codex`) installed and on PATH.
  - Deno runtime available (library uses `Deno.Command` for subprocess spawn).
  - Consumers handle signal installation; library exposes `killAll()` but
    does not wire OS signals.
  - Library is safe to embed in a host process that runs several
    independent runtimes side-by-side: every spawn point honours a
    caller-supplied `ProcessRegistry` (FR-L3) so the host can scope
    subprocess cleanup per subsystem.

## 3. Functional Requirements

### 3.1 FR-L1: Runtime Adapter Abstraction

- **Description:** Uniform `RuntimeAdapter` interface for dispatching agent
  invocations across runtimes. `getRuntimeAdapter(id)` returns the adapter;
  `resolveRuntimeConfig({defaults, node, parent})` resolves effective runtime,
  args, model, permissionMode using node > parent > defaults precedence.
  `RuntimeConfigSource` is a structural type — consumer types (`NodeConfig`,
  `WorkflowDefaults`) satisfy it without library depending on workflow types.
- **Motivation:** Engine code stays runtime-agnostic. Adding a new runtime
  requires only a new adapter + registration.
- **Acceptance:**
  - [x] `RuntimeAdapter` interface with `id`, `capabilities`, `invoke()`,
        optional `openSession()` (see FR-L19). Evidence:
        `ai-ide-cli/runtime/types.ts`.
  - [x] `RuntimeCapabilities` flags: `permissionMode`, `transcript`,
        `toolUseObservation`, `session`,
        `sessionFidelity?: "native" | "emulated"` (omitted ⇒ `"native"`;
        Cursor advertises `"emulated"`, every other adapter `"native"`).
        Evidence: `ai-ide-cli/runtime/types.ts`.
  - [x] `getRuntimeAdapter(id)` returns adapter from registry.
        Evidence: `ai-ide-cli/runtime/index.ts:18-20`.
  - [x] `resolveRuntimeConfig()` merges map-shape `runtime_args` across
        cascade levels last-writer-wins; `null` survives to suppress the flag
        at expansion time. Evidence: `ai-ide-cli/runtime/index.ts`,
        `ai-ide-cli/runtime/index_test.ts`.
  - [x] `RuntimeConfigSource` structural type — no workflow imports.
        Evidence: `ai-ide-cli/runtime/types.ts:112-121`.
  - [x] Four adapters registered: `claude`, `opencode`, `cursor`, `codex`.
        Evidence: `ai-ide-cli/runtime/index.ts:11-17`.

### 3.2 FR-L2: Normalized Output Shape (`CliRunOutput`)

- **Description:** All runtimes normalize their output into `CliRunOutput`:
  `result`, `session_id`, `total_cost_usd`, `duration_ms`, `duration_api_ms`,
  `num_turns`, `is_error`, optional `permission_denials`, `runtime`.
  Downstream code (engine state, logging, continuation) consumes this
  shape without runtime branching.
- **Motivation:** Runtime-neutral output enables uniform state persistence,
  cost aggregation, and log formatting.
- **Acceptance:**
  - [x] `CliRunOutput` interface with all listed fields.
        Evidence: `ai-ide-cli/types.ts:89-110`.
  - [x] Claude `extractClaudeOutput()` returns `CliRunOutput` with
        `runtime: "claude"`. Evidence: `ai-ide-cli/claude/stream.ts:115-130`.
  - [x] OpenCode `extractOpenCodeOutput()` returns `CliRunOutput` with
        `runtime: "opencode"`. Evidence: `ai-ide-cli/opencode/process.ts:90-145`.
  - [x] Cursor `extractCursorOutput()` returns `CliRunOutput` with
        `runtime: "cursor"`. Evidence: `ai-ide-cli/cursor/process.ts:62-74`.
  - [x] Codex `extractCodexOutput()` returns `CliRunOutput` with
        `runtime: "codex"`. Evidence: `ai-ide-cli/codex/process.ts`.

### 3.3 FR-L3: Process Registry

- **Description:** Pure child-process tracker exposed in two flavors:
  (a) the `ProcessRegistry` class for instance-scoped use — one registry
  per logical scope (e.g. one per active session in an embedder that hosts
  multiple independent runtimes in one process), and (b) a module-level
  default singleton plus `register`/`unregister`/`onShutdown`/`killAll`
  free functions that wrap it for backward compatibility. Both flavors
  expose `register(p)` / `unregister(p)` to track spawned processes,
  `killAll()` (SIGTERM, wait 5s, SIGKILL, then run callbacks), and
  `onShutdown(cb)` returning a disposer that removes the callback. No OS
  signal wiring — consumers own that.
- **Motivation:** Centralized process lifecycle enables graceful shutdown
  across all runtimes without each adapter managing its own cleanup. The
  instance-scoped flavor lets embedders (e.g. flowai-center) host several
  independent runtimes in one Deno process and reap their subprocesses
  without disturbing one another.
- **Acceptance:**
  - [x] `ProcessRegistry` class + free-function wrappers + default
        singleton exported. Evidence: `ai-ide-cli/process-registry.ts`.
  - [x] `killAll()` SIGTERM → 5s wait → SIGKILL → callbacks. Test:
        `ai-ide-cli/process-registry_test.ts::ProcessRegistry SIGKILL
        escalation`.
  - [x] All runtime runners route subprocess lifecycle through the
        caller-supplied registry — no implicit fallback to the default
        singleton. Evidence: `ai-ide-cli/claude/process.ts`,
        `ai-ide-cli/claude/session.ts`, `ai-ide-cli/opencode/process.ts`,
        `ai-ide-cli/opencode/session.ts`, `ai-ide-cli/cursor/process.ts`,
        `ai-ide-cli/cursor/session.ts`, `ai-ide-cli/codex/process.ts`,
        `ai-ide-cli/codex/app-server.ts`.
  - [x] `RuntimeInvokeOptions` and `RuntimeSessionOptions` (and every
        per-runtime invoke/session options type) carry a **required**
        `processRegistry` field that scopes the spawned subprocess to
        that registry. Standalone callers pass the module-level
        `defaultRegistry`; embedders pass per-scope instances. Test:
        `ai-ide-cli/runtime/process-registry-routing_test.ts::processRegistry
        routing — createCursorChat tracks subprocess on supplied registry,
        not default`.

### 3.4 FR-L4: Claude CLI Wrapper

- **Description:** `invokeClaudeCli(opts)` spawns `claude` with stream-json
  output, processes NDJSON events in real-time, extracts `CliRunOutput` from
  the `result` event. Retry with exponential backoff. `buildClaudeArgs(opts)`
  constructs CLI argv. Supports `--permission-mode`, `--agent`,
  `--append-system-prompt`, `--append-system-prompt-file`, `--model`,
  `--resume`.
  Upstream reference — use this when porting additional flags or when the
  `stream-json` event shape evolves: Anthropic's Claude Agent SDK for
  TypeScript — https://github.com/anthropics/claude-agent-sdk-typescript
- **Acceptance:**
  - [x] `buildClaudeArgs()` emits correct flags for fresh and resume modes.
        Evidence: `ai-ide-cli/claude/process.ts:94-127`.
  - [x] `systemPromptFile` emits Claude's
        `--append-system-prompt-file <path>`, is mutually exclusive with
        `systemPrompt`, is skipped on resume, and collides with legacy
        `claudeArgs["--append-system-prompt-file"]` only when the typed
        field is set. Test:
        `claude/process_test.ts::buildClaudeArgs — systemPromptFile emits --append-system-prompt-file`;
        `claude/process_test.ts::buildClaudeArgs — systemPrompt and systemPromptFile are mutually exclusive`;
        `claude/process_test.ts::buildClaudeArgs — systemPromptFile collision with extraArgs throws`;
        `claude/process_test.ts::buildClaudeArgs — resume path suppresses systemPromptFile`.
  - [x] `invokeClaudeCli()` with retry loop + exponential backoff.
        Evidence: `ai-ide-cli/claude/process.ts:52-91`.
  - [x] Real-time NDJSON processing via `processStreamEvent()`.
        Evidence: `ai-ide-cli/claude/stream.ts:63-112`.
  - [x] `CLAUDECODE=""` env override for nested invocations.
        Evidence: `ai-ide-cli/claude/process.ts:148`.

### 3.5 FR-L5: OpenCode CLI Wrapper

- **Description:** `invokeOpenCodeCli(opts)` spawns `opencode run --format json`,
  parses NDJSON events, normalizes to `CliRunOutput`. System prompt prepended
  to task prompt (no dedicated flag). Surfaces a typed event union
  `OpenCodeStreamEvent` for consumers narrowing
  `RuntimeInvokeOptions.onEvent`. Observes tool invocations via FR-L16.
  Post-run transcript exported with `opencode export <sessionId>` and
  written to a temp file, path returned as `CliRunOutput.transcript_path`.
- **Acceptance:**
  - [x] `buildOpenCodeArgs()` emits `run`, `--format json`, `--session`,
        `--model`, `--agent`, `--dangerously-skip-permissions`, and a `--`
        separator immediately before the positional prompt so yargs does
        not misinterpret a `-`-prefixed prompt (typical when a system
        prompt begins with YAML frontmatter `---`) as an unknown flag.
        Evidence: `ai-ide-cli/opencode/process.ts:buildOpenCodeArgs`.
  - [x] `OpenCodeStreamEvent` union exported
        (`OpenCodeStepStartEvent | OpenCodeTextEvent | OpenCodeToolUseEvent
        | OpenCodeStepFinishEvent | OpenCodeErrorEvent`).
        Evidence: `ai-ide-cli/opencode/process.ts` discriminated union.
  - [x] `exportOpenCodeTranscript(sessionId, opts?)` spawns `opencode export`
        and writes stdout to a temp file; failures return `undefined`.
        Evidence: `ai-ide-cli/opencode/process.ts:exportOpenCodeTranscript`,
        `ai-ide-cli/opencode/process_test.ts` transcript-export cases.
  - [x] Tests: args, output extraction, tool-use abort, transcript export.
        Evidence: `ai-ide-cli/opencode/process_test.ts`.

### 3.6 FR-L6: Cursor CLI Wrapper

- **Description:** `invokeCursorCli(opts)` spawns `cursor agent -p` with
  `--output-format stream-json`, processes NDJSON events, extracts
  `CliRunOutput`. System prompt prepended to task prompt. Session resume via
  `--resume <chatId>`. Permissions bypass via `--yolo`. `--trust` for headless
  workspace trust.
- **Acceptance:**
  - [x] `buildCursorArgs()` emits `agent`, `-p`, `--output-format stream-json`,
        `--trust`, `--resume`, `--model`, `--yolo`.
        Evidence: `ai-ide-cli/cursor/process.ts:30-54`.
  - [x] `extractCursorOutput()` normalizes result event to `CliRunOutput`.
        Evidence: `ai-ide-cli/cursor/process.ts:60-74`.
  - [x] `formatCursorEventForOutput()` formats events with semi-verbose
        filtering. Evidence: `ai-ide-cli/cursor/process.ts:83-113`.
  - [x] Tests: args, output extraction, event formatting.
        Evidence: `ai-ide-cli/cursor/process_test.ts`.

### 3.7 FR-L7: Stream Event Formatting

- **Description:** Each runtime provides a `format*EventForOutput(event,
  verbosity?)` function producing one-line summaries for terminal output.
  Semi-verbose mode suppresses `tool_use` blocks, emitting only text.
  Claude additionally provides `formatFooter()` for run summary. The
  timestamp wrapper (`stampLines()` / `tsPrefix()`) is shared across
  every adapter under FR-L40.
- **Acceptance:**
  - [x] Claude: `formatEventForOutput()`, `formatFooter()`. Evidence:
        `ai-ide-cli/claude/stream.ts`.
  - [x] Shared timestamp wrapper: `stampLines()` / `tsPrefix()` in
        `ai-ide-cli/runtime/log-format.ts` (see FR-L40).
  - [x] OpenCode: `formatOpenCodeEventForOutput()`.
        Evidence: `ai-ide-cli/opencode/process.ts:56-87`.
  - [x] Cursor: `formatCursorEventForOutput()`.
        Evidence: `ai-ide-cli/cursor/process.ts:83-113`.
  - [x] Semi-verbose filtering skips `tool_use` blocks.
        Evidence: tests in `process_test.ts` files.

### 3.8 FR-L8: Repeated File Read Warning

- **Description:** `FileReadTracker` class tracks per-path file read counts
  within a single agent invocation. Returns warning string when count exceeds
  threshold (default 2). Warning written to log file only (not terminal).
  Pure-logic class, unit-testable without I/O.
- **Acceptance:**
  - [x] `FileReadTracker` with `track(path)`, `reset()`, configurable
        threshold. Evidence: `ai-ide-cli/claude/stream.ts:16-38`.
  - [x] `processStreamEvent()` calls tracker on `Read` tool_use blocks.
        Evidence: `ai-ide-cli/claude/stream.ts:80-89`.
  - [x] Tests: threshold boundary, per-path independence, custom threshold,
        integration with log file.
        Evidence: `ai-ide-cli/claude/stream.ts` tests (in engine test suite).

### 3.9 FR-L9: Custom Subprocess Environment

- **Description:** `RuntimeInvokeOptions.env` and `ClaudeInvokeOptions.env`
  accept `Record<string, string>` merged into the subprocess environment.
  Enables isolation scenarios (e.g. `CLAUDE_CONFIG_DIR=<dir>` for another
  Claude config root; dropping `~/.claude/CLAUDE.md` is FR-L18). Claude merges with
  `{ CLAUDECODE: "", ...env }`, Cursor passes env directly, OpenCode merges
  with `OPENCODE_CONFIG_CONTENT` when present.
- **Motivation:** Experiments and benchmarks require isolated agent configs
  without polluting or depending on the host's global state.
- **Acceptance:**
  - [x] `env?: Record<string, string>` on `RuntimeInvokeOptions`.
        Evidence: `ai-ide-cli/runtime/types.ts`.
  - [x] `env?: Record<string, string>` on `ClaudeInvokeOptions`.
        Evidence: `ai-ide-cli/claude/process.ts`.
  - [x] Claude: merged as `{ CLAUDECODE: "", ...env }`.
        Evidence: `ai-ide-cli/claude/process.ts` `executeClaudeProcess`.
  - [x] Cursor: passed to `Deno.Command` when present.
        Evidence: `ai-ide-cli/cursor/process.ts` `executeCursorProcess`.
  - [x] OpenCode: merged with `OPENCODE_CONFIG_CONTENT`.
        Evidence: `ai-ide-cli/opencode/process.ts` `executeOpenCodeProcess`.
  - [x] Claude adapter forwards `env` field.
        Evidence: `ai-ide-cli/runtime/claude-adapter.ts`.
  - [x] Type-level test: env accepted without affecting CLI args.
        Evidence: `ai-ide-cli/claude/process_test.ts`.

### 3.10 FR-L10: Raw NDJSON Event Callback

- **Description:** `RuntimeInvokeOptions.onEvent` and
  `ClaudeInvokeOptions.onEvent` accept
  `(event: Record<string, unknown>) => void`. Invoked with every raw NDJSON
  event object **before** any filtering or extraction. Consumer decides what
  to keep (init metadata, cache token stats, tool lists, etc.).
- **Motivation:** Enables experiments like `context-anatomy` to extract
  `init` event metadata (tools, skills, agents, MCP servers) and `result`
  event cache token counts without modifying `CliRunOutput`.
- **Acceptance:**
  - [x] `onEvent` on `RuntimeInvokeOptions`.
        Evidence: `ai-ide-cli/runtime/types.ts`.
  - [x] `onEvent` on `ClaudeInvokeOptions`.
        Evidence: `ai-ide-cli/claude/process.ts`.
  - [x] `onEvent` on `StreamProcessorState`, called at top of
        `processStreamEvent()` before any filtering.
        Evidence: `ai-ide-cli/claude/stream.ts`.
  - [x] Cursor: `onEvent` called on each parsed event.
        Evidence: `ai-ide-cli/cursor/process.ts`.
  - [x] OpenCode: `onEvent` called in `processOpenCodeLine()`.
        Evidence: `ai-ide-cli/opencode/process.ts`.
  - [x] Claude adapter forwards `onEvent` field.
        Evidence: `ai-ide-cli/runtime/claude-adapter.ts`.
  - [x] Test: onEvent receives all events in order.
        Evidence: `ai-ide-cli/claude/stream_test.ts`.
  - [x] Backward-compat: omitting onEvent causes no errors.
        Evidence: `ai-ide-cli/claude/stream_test.ts`.

### 3.11 FR-L11: Skill Model

- **Description:** Typed representation of SKILL.md files — the de facto skill
  standard across AI IDEs. `SkillFrontmatter` is a union of known fields across
  Claude Code, OpenCode, and Cursor. `SkillDef` holds parsed frontmatter, body,
  rootPath, and additional files list. `parseSkill(dir)` reads `SKILL.md`,
  extracts YAML frontmatter, scans for additional files.
- **Motivation:** Skills must be first-class objects (not plain text) for
  consumers that bundle or inspect them. Parser enables bundled and
  project-level skills. The library itself injects none (FR-L12).
- **Acceptance:**
  - [x] `SkillFrontmatter` with required `name`, `description` and optional
        IDE-specific fields. Evidence: `ai-ide-cli/skill/types.ts:8-57`.
  - [x] `SkillDef` with `frontmatter`, `body`, `rootPath`, `files`.
        Evidence: `ai-ide-cli/skill/types.ts:63-72`.
  - [x] `parseSkill(dir)` reads SKILL.md, extracts frontmatter, scans files.
        Evidence: `ai-ide-cli/skill/parser.ts:28-57`.
  - [x] Error cases: missing SKILL.md, invalid YAML, missing name/description.
        Evidence: `ai-ide-cli/skill/parser_test.ts`.
  - [x] Sub-path export `@korchasa/ai-ide-cli/skill`.
        Evidence: `ai-ide-cli/deno.json` exports.

### 3.12 FR-L12: No Interactive Mode

- **Description:** The library launches no interactive TUI.
  `RuntimeAdapter` has no `launchInteractive`, `RuntimeCapabilities` has
  no `interactive` flag, and no adapter copies skills into a runtime's
  discovery dir (`~/.claude/skills`, `~/.agents/skills`).
- **Tasks:** [launch-interactive-audit](tasks/2026/09/launch-interactive-audit.md)
- **Motivation:** The launcher had no caller (2 JSR dependents, both
  stubs only). With inherited stdio it observed nothing beyond the exit
  code, so it added nothing over spawning the binary directly. Its skill
  injection wrote into the user's home and could leave foreign skills
  behind on a crash, against the no-`~/`-mutation rule. Claude
  (`--plugin-dir`) and OpenCode (`skills.paths`) can load skills per
  session; Codex's TUI cannot (checked 2026-10-18).
- **Scenario:** A consumer that needs a terminal session spawns
  `claude` / `codex` / `opencode` itself and passes per-session skill
  flags if the runtime has them.
- **Acceptance:**
  - [x] `RuntimeAdapter` has no `launchInteractive` member and
        `RuntimeCapabilities` has no `interactive` member; a regression
        fails the compile. Evidence: `// FR-L12` type assertions in
        `runtime/transport_capabilities_test.ts`, run by
        `deno check runtime/transport_capabilities_test.ts`.
  - [x] No adapter writes skills under `~/`. Evidence:
        `grep -rn -E "injectSkills|SkillsDir|copy\(" runtime/*-adapter.ts`
        → no hits.

### 3.13 FR-L13: Codex CLI Wrapper

- **Description:** `invokeCodexCli(opts)` spawns `codex exec
  --json`, writes the merged `systemPrompt`+`taskPrompt` to the
  child's stdin (codex does not accept the prompt as argv), processes NDJSON
  events in real-time, and returns normalized `CliRunOutput`. Session resume
  via the positional subcommand `resume <threadId>`. Permission bypass via
  `--sandbox danger-full-access` plus `--config approval_policy="never"` when
  `permissionMode === "bypassPermissions"`. `buildCodexArgs(opts)` constructs
  CLI argv (no prompt); `applyCodexEvent()` folds each event into a
  `CodexRunState` accumulator; `extractCodexOutput()` finalizes the
  accumulator into `CliRunOutput`. `formatCodexEventForOutput()` produces
  one-line summaries with `semi-verbose` filtering that suppresses reasoning,
  tool, and patch items. Modeled after `@openai/codex-sdk` but implemented as
  a direct subprocess wrapper to keep the package dependency-free for Deno.
  Upstream reference — use this when porting additional features (images,
  `--output-schema`, `--add-dir`, reasoning effort, web search, `AbortSignal`,
  etc.): https://github.com/openai/codex/tree/main/sdk/typescript (see
  `src/exec.ts` for argv/env wiring, `src/thread.ts` for event aggregation,
  `src/events.ts` and `src/items.ts` for the event/item type union).
- **Tasks:** [codex-ban-full-auto-flag](tasks/2026/05/codex-ban-full-auto-flag.md), [codex-flag-placement-audit](tasks/2026/05/codex-flag-placement-audit.md), [codex-reasoning-token-usage](tasks/2026/05/codex-reasoning-token-usage.md), [codex-app-server-0.122-0.130-hardening](tasks/2026/05/codex-app-server-0.122-0.130-hardening.md)
- **Motivation:** Add OpenAI's Codex CLI as a first-class runtime alongside
  Claude Code / OpenCode / Cursor, without bundling an npm SDK.
- **Acceptance:**
  - [x] `buildCodexArgs()` emits `exec`, `--json`, `--model`,
        `--cd`, `--sandbox`, `--config`, `resume <id>`; prompt is NOT in argv.
        Evidence: `ai-ide-cli/codex/process.ts`,
        `ai-ide-cli/codex/process_test.ts`.
  - [x] JSONL output via the documented `--json`, never the hidden
        `--experimental-json`: upstream `codex-rs/exec/src/cli.rs`
        declares one field `long = "json", alias = "experimental-json"`
        from the `codex-cli 0.121.0` floor through 0.159.1, so the event
        stream is identical; `codex-cli 0.159.1` lists only `--json` in
        `codex exec --help`. Both spellings are reserved in `extraArgs`
        (FR-L14), because a repeat in either spelling makes Codex exit 2
        (`the argument '--json' cannot be used multiple times`).
        Evidence: `ai-ide-cli/codex/argv_test.ts`,
        `ai-ide-cli/codex/process_test.ts`.
  - [x] `invokeCodexCli()` writes prompt to stdin, closes stdin, then reads
        NDJSON from stdout. Evidence: `ai-ide-cli/codex/process.ts`.
  - [x] Event aggregation: `thread.started` → `session_id`,
        `item.completed`/`agent_message` → `result`, `turn.completed` →
        `num_turns` + token counts, `turn.failed`/`error` → `is_error`.
        Evidence: `ai-ide-cli/codex/process.ts`,
        `ai-ide-cli/codex/process_test.ts`.
  - [x] Retry loop with exponential backoff (same policy as other runtimes).
        Evidence: `ai-ide-cli/codex/process.ts`.
  - [x] Adapter registered with capabilities
        `{ permissionMode: true, transcript: true, toolUseObservation: true }`.
        Evidence:
        `ai-ide-cli/runtime/codex-adapter.ts`, `ai-ide-cli/runtime/index.ts`.
  - [x] `permissionMode` mapping covers `default` / `plan` / `acceptEdits` /
        `bypassPermissions` (mapped to `--sandbox` + `approval_policy`) and
        Codex-native pass-through values. Evidence:
        `ai-ide-cli/codex/process.ts:permissionModeToCodexArgs`,
        `ai-ide-cli/codex/process_test.ts`.
  - [x] Transcript path resolved post-run from
        `~/.codex/sessions/YYYY/MM/DD/rollout-*-<thread_id>.jsonl` and
        surfaced as `CliRunOutput.transcript_path`. Evidence:
        `ai-ide-cli/codex/process.ts:findCodexSessionFile`.
  - [x] `onToolUseObserved` fires for `command_execution`, `file_change`,
        `mcp_tool_call`, `web_search` items; `"abort"` SIGTERMs Codex and
        synthesizes `permission_denials[]`. Evidence:
        `ai-ide-cli/codex/process.ts:codexItemToToolUseInfo` and
        `executeCodexProcess`.
  - [x] Sub-path export `@korchasa/ai-ide-cli/codex/process`. Evidence:
        `ai-ide-cli/deno.json` exports.
  - [x] `buildCodexArgs()` never emits the `--full-auto` flag (deprecated
        in Codex `rust-v0.128.0`; `codex-cli 0.159.1` rejects it with
        `unexpected argument`, exit 2; explicit permission profiles are
        the supported replacement). Evidence:
        `ai-ide-cli/codex/argv_test.ts`.
  - [x] `buildCodexArgs()` enforces canonical no-duplicate placement —
        every flag emits at subcommand position only (Codex
        `rust-v0.123.0` root-inheritance is N/A; the adapter never
        writes flags before `exec`; `exec` is always `argv[0]` and
        `resume <id>` always closes argv), singleton flags
        (`--json`, `--experimental-json`, `--model`, `--cd`, `--sandbox`,
        `--output-schema`, `--ephemeral`) appear at most once, and no two
        adapter-emitted `--config <key>=...` pairs share a key. Evidence:
        `ai-ide-cli/codex/argv_test.ts`.
  - [x] `turn.completed.usage.reasoning_output_tokens` (Codex
        `rust-v0.128.0`+) is typed on `CodexExecUsage`, summed across
        turns in `CodexRunState`, and projected onto
        `CliRunUsage.reasoning_tokens` by `extractCodexUsage`. A
        reported `0` stays `0` (codex-cli 0.159.1 sends the field on
        every turn, `0` on a turn without reasoning); older binaries
        omit the field and downstream `reasoning_tokens` stays
        `undefined` — the `not-reported`-vs-`real-zero` contract on
        `CliRunUsage`.
        Evidence: `ai-ide-cli/codex/exec-events_test.ts`,
        `ai-ide-cli/codex/run-state_test.ts`,
        `ai-ide-cli/e2e/codex_reasoning_usage_e2e_test.ts`.

### 3.14 FR-L14: Map-shaped `extraArgs` / `runtime_args`

- **Description:** Extra CLI arguments are expressed as
  `Record<string, string | null>`. An empty string emits a bare flag; a
  non-empty string emits `--key value`; `null` suppresses the flag (used
  by downstream cascade levels to override a parent-supplied value).
  `expandExtraArgs(map, reserved?)` flattens the map into argv and throws
  synchronously if any reserved key is present. Each runtime declares its
  reserved-flag list (`CLAUDE_RESERVED_FLAGS`, `OPENCODE_RESERVED_FLAGS`,
  `CURSOR_RESERVED_FLAGS`, `CODEX_RESERVED_FLAGS`).
- **Tasks:** [codex-flag-placement-audit](tasks/2026/05/codex-flag-placement-audit.md)
- **Motivation:** Map shape makes cascading overrides trivial (`{flag:
  null}` suppresses a parent value) and matches the shape of Anthropic's
  Claude Agent SDK `extraArgs` option.
- **Acceptance:**
  - [x] `ExtraArgsMap` type exported from `runtime/types.ts`.
        Evidence: `ai-ide-cli/runtime/types.ts`.
  - [x] `expandExtraArgs` helper with empty/null/reserved semantics.
        Evidence: `ai-ide-cli/runtime/index.ts`,
        `ai-ide-cli/runtime/index_test.ts`.
  - [x] Each `build*Args` expands `extraArgs` via `expandExtraArgs` with
        its reserved list. Evidence: `ai-ide-cli/claude/process.ts`,
        `ai-ide-cli/opencode/process.ts`, `ai-ide-cli/cursor/process.ts`,
        `ai-ide-cli/codex/process.ts`.
  - [x] Cascade merge preserves `null` for flag suppression. Evidence:
        `ai-ide-cli/runtime/index_test.ts`.

### 3.15 FR-L15: `AbortSignal` Cancellation

- **Description:** `RuntimeInvokeOptions.signal` and
  `ClaudeInvokeOptions.signal` accept an external `AbortSignal`. Each
  runtime composes the caller's signal with its internal timeout via
  `AbortSignal.any`; on abort the subprocess receives `SIGTERM` and the
  retry loop exits immediately with
  `{ error: "Aborted: <reason>" }` (no further attempts). A signal that
  is already aborted on entry returns `Aborted before start` without
  spawning the subprocess. The retry sleep is abortable — it rejects
  with `DOMException("Aborted", "AbortError")` when the signal fires.
- **Motivation:** Composable cancellation for callers that coordinate
  multiple long-running runtimes (e.g. workflow engines, benchmarks,
  orchestrators).
- **Acceptance:**
  - [x] `signal?: AbortSignal` on `RuntimeInvokeOptions` and
        `ClaudeInvokeOptions`. Evidence: `ai-ide-cli/runtime/types.ts`,
        `ai-ide-cli/claude/process.ts`.
  - [x] Aborted-before-start returns `"Aborted before start"` without
        spawning. Evidence: `ai-ide-cli/claude/process_test.ts`.
  - [x] AbortSignal composed with timeout via `AbortSignal.any`.
        Evidence: `ai-ide-cli/claude/process.ts`,
        `ai-ide-cli/opencode/process.ts`, `ai-ide-cli/cursor/process.ts`,
        `ai-ide-cli/codex/process.ts`.
  - [x] Retry loop treats abort as terminal. Evidence:
        `ai-ide-cli/claude/process.ts` retry loop error-mapping.

### 3.16 FR-L16: Observed-Tool-Use Hook

- **Description:** `RuntimeInvokeOptions.onToolUseObserved(info)` (and the
  Claude-specific `ClaudeInvokeOptions.onToolUseObserved(info)`) fire for
  every tool invocation surfaced by the runtime's event stream. The hook
  runs **post-dispatch but pre-next-turn** — by the time it fires, the
  CLI has already invoked the tool, so returning `"abort"` terminates
  the run but cannot un-execute the tool. Hook-driven aborts synthesize
  a `CliRunOutput` with `is_error: true`, `result: "Aborted by
  onToolUseObserved callback"`, and a single `permission_denials[]`
  entry `{tool_name, tool_input: {id, reason}}`. Supported on Claude,
  Codex, and OpenCode; Cursor's CLI does not surface tool events, so
  the hook is a no-op there. Per-runtime trigger:
  - **Claude** — fires for every `tool_use` block inside an `assistant` event.
  - **Codex** — fires for `item.completed` items of kind
    `command_execution` / `file_change` / `mcp_tool_call` / `web_search`.
    For `mcp_tool_call`, `info.input` is the direct tool arguments object,
    not the Codex wire wrapper.
  - **OpenCode** — fires for every `tool_use` event once the tool
    reaches a terminal `state.status` (`completed` or `failed`).
  Capability advertised via `RuntimeCapabilities.toolUseObservation`.
- **Tasks:** [Codex MCP Arguments Unwrapped](tasks/2026/05/codex-mcp-arguments-unwrapped.md), [codex-mcp-hitl-input-contract](tasks/2026/05/codex-mcp-hitl-input-contract.md).
- **Motivation:** First-class audit / pre-hook that the SDK inspired.
- **Acceptance:**
  - [x] `onToolUseObserved` callback receives `{id, name, input, turn}`.
        Evidence: `ai-ide-cli/claude/stream.ts`,
        `ai-ide-cli/claude/stream_test.ts`,
        `ai-ide-cli/codex/process.ts:codexItemToToolUseInfo`,
        `ai-ide-cli/opencode/process.ts:openCodeToolUseInfo`.
  - [x] Codex MCP observations expose direct tool arguments in
        `RuntimeToolUseInfo.input`, not `{arguments, status}`. Evidence:
        `codex/items_test.ts::parseExecItem — mcp_tool_call unwraps
        arguments for runtime-neutral input`,
        `codex/process_test.ts::invokeCodexCli — onToolUseObserved aborts
        Codex MCP HITL request`.
  - [x] Sync `"abort"` synthesizes `permission_denials[]` and terminates
        the run. Evidence: `ai-ide-cli/claude/stream_test.ts`,
        `ai-ide-cli/opencode/process_test.ts`
        (`invokeOpenCodeCli — onToolUseObserved abort synthesizes …`).
  - [x] Async `"abort"` (awaited decision) also aborts cleanly.
        Evidence: `ai-ide-cli/claude/stream_test.ts`.
  - [x] `"allow"` is a no-op (run continues). Evidence:
        `ai-ide-cli/claude/stream_test.ts`,
        `ai-ide-cli/opencode/process_test.ts`
        (`invokeOpenCodeCli — onToolUseObserved allow does not abort`).
  - [x] `RuntimeCapabilities.toolUseObservation` advertises support
        (Claude `true`, Codex `true`, OpenCode `true`, Cursor `false`).
        Evidence: `ai-ide-cli/runtime/claude-adapter.ts`,
        `ai-ide-cli/runtime/opencode-adapter.ts`,
        `ai-ide-cli/runtime/cursor-adapter.ts`,
        `ai-ide-cli/runtime/codex-adapter.ts`.

### 3.17 FR-L17: Typed Lifecycle Hooks

- **Description:** Claude exposes `ClaudeLifecycleHooks` with
  `onInit(ClaudeSystemEvent)`, `onAssistant(ClaudeAssistantEvent)`,
  `onResult(ClaudeResultEvent)` — each fires with the narrowed event
  _before_ internal state mutations (turn counter, file-read tracker, log
  writes). Runtime-neutral `RuntimeLifecycleHooks` exposes `onInit(info)`
  and `onResult(output)` honored by all four adapters, which translate
  their native init events into the minimal `RuntimeInitInfo` shape.
  Dispatch order is fixed: `onEvent(raw)` → typed hook →
  `onToolUseObserved` (for `tool_use` blocks) → internal mutations.
- **Tasks:** [acp-parity-closeouts](tasks/2026/06/acp-parity-closeouts.md)
- **Motivation:** Typed hooks remove casts in consumer code and give
  callers a predictable observation point without subscribing to every
  raw event.
- **Acceptance:**
  - [x] `ClaudeLifecycleHooks` on `StreamProcessorState` and
        `ClaudeInvokeOptions`. Evidence: `ai-ide-cli/claude/stream.ts`,
        `ai-ide-cli/claude/process.ts`.
  - [x] `RuntimeLifecycleHooks` on `RuntimeInvokeOptions`. Evidence:
        `ai-ide-cli/runtime/types.ts`.
  - [x] Dispatch order onEvent → typed hook → internal mutation.
        Evidence: `ai-ide-cli/claude/stream_test.ts`.
  - [x] Typed hook sees pre-increment `turnCount`. Evidence:
        `ai-ide-cli/claude/stream_test.ts`.
  - [x] Real-binary verification: `onInit` fires with the correct
        `info.runtime` and `onResult` fires exactly once with a defined
        `CliRunOutput` for every adapter. Evidence:
        `ai-ide-cli/e2e/lifecycle_hooks_e2e_test.ts`.
  - [x] ACP path populates `info.model` from `opts.model` when set; the
        field stays absent otherwise (mirrors CLI when the runtime
        discloses no model). Evidence:
        `ai-ide-cli/runtime/acp/adapter_test.ts::"onInit fires with model from opts on ACP path"`.

### 3.18 FR-L18: Setting-Source Isolation (Claude)

- **Description:** `ClaudeInvokeOptions.settingSources` /
  `ClaudeSessionOptions.settingSources` (and the runtime-neutral
  `RuntimeInvokeOptions` / `RuntimeSessionOptions` field) select which
  Claude config sources (`'user'` / `'project'` / `'local'`) apply. The
  Claude CLI adapter emits native `--setting-sources <comma-joined>` on
  invoke and session argv, resume included; `[]` → `""` (nothing loaded);
  unset → no flag, Claude loads all three. No config dir is redirected:
  the login and the run's session files stay in the host config root,
  and a caller `env.CLAUDE_CONFIG_DIR` passes through unchanged. Other CLI
  runtimes throw `RuntimeUnsupportedOptionError` (FR-L28); the ACP
  transport reports it as degraded.
- **Tasks:** [claude-native-setting-sources](tasks/2026/10/claude-native-setting-sources.md)
- **Per-source gating (claude 2.1.302, probed 2026-10-18):** `user` →
  `~/.claude` settings (model, plugins, hooks), user `CLAUDE.md`, user
  agents / skills; `project` → `<cwd>/.claude/settings.json`, project
  `CLAUDE.md`, `.claude/agents`, `.claude/skills`, `.mcp.json`; `local` →
  `<cwd>/.claude/settings.local.json`. `--settings` (via `claudeArgs`)
  and managed settings still apply. A typed `agent` defined only in an
  excluded source fails fast: `--agent '<name>' not found`.
- **Version floor:** Claude Code >= 2.1.101. The flag exists by 2.0.24;
  before 2.1.101 a run without `user` that lives > 10 min ran history
  cleanup with the default 30-day `cleanupPeriodDays`, deleting older
  transcripts of a user who raised it. No runtime version gate.
- **Legacy flag:** `claudeArgs["--setting-sources"]` stays valid while the
  typed field is unset (`CLAUDE_INTENTIONALLY_OPEN_FLAGS`); both at once
  throw.
- **Removed:** `prepareSettingSourcesDir`, `PrepareSettingSourcesResult`,
  `defaultClaudeConfigDir` — the retired temp-`CLAUDE_CONFIG_DIR`
  implementation (isolated only `user`, dropped a keychain login).
  `./runtime/setting-sources` keeps `SettingSource`, `SETTING_SOURCES`,
  `validateSettingSources`.
- **Motivation:** Reproducible cleanroom runs for benchmarks and
  experiments — pairs naturally with FR-L9 `env` isolation.
- **Acceptance:**
  - [x] `settingSources?: SettingSource[]` on `RuntimeInvokeOptions`,
        `RuntimeSessionOptions`, `ClaudeInvokeOptions`,
        `ClaudeSessionOptions`.
  - [x] Argv: comma-joined, `[]` → `""`, unset → absent, emitted on
        resume, session builder too. Tests:
        `claude/process_test.ts::FR-L18 *`,
        `claude/session_test.ts::FR-L18 *`.
  - [x] Unknown source throws before spawn; typed field + legacy flag
        throws; legacy flag alone passes. Tests:
        `runtime/setting-sources_test.ts::FR-L18 *`,
        `claude/process_test.ts::FR-L18 *`.
  - [x] `CLAUDE_CONFIG_DIR` from the caller reaches the child unchanged.
        Test: `claude/process_test.ts::FR-L18 settingSources leaves
        CLAUDE_CONFIG_DIR untouched`.
  - [x] Real binary: `[]` stays logged in; `['local']` loads only local
        settings. Tests: `e2e/claude_settings_e2e_test.ts` (manual,
        `deno task e2e:claude`).
  - [x] ACP reports `settingSources` as degraded, `[]` included. Test:
        `runtime/acp/mapping_test.ts::collectDegradedOptions flags
        settingSources [] too`.

### 3.19 FR-L19: Streaming-Input Session

- **Description:** Long-lived agent session with push-based user input:
  caller opens a session, streams zero or more user messages into the
  running subprocess, consumes normalized events, and closes the session
  gracefully (`endInput`) or forcefully (`abort`).

  **Uniform contract (all four runtimes):**
  - `send(content)` resolves once the runtime has **accepted** the input.
    It never waits for turn completion. Transport/runtime errors during
    turn processing surface via `events` and `done`, not via the `send`
    promise. `send` rejects with a typed `SessionError` subclass:
    `SessionInputClosedError` (after `endInput`), `SessionAbortedError`
    (after `abort`), or `SessionDeliveryError` (HTTP non-2xx for
    OpenCode, closed stdin for Claude, JSON-RPC failure for Codex — the
    underlying transport error is attached as `cause`).
  - `endInput()` signals "no more sends will come" and returns
    **promptly**. Full-shutdown observation is `await session.done`.
  - `abort(reason?)` is a best-effort forceful stop. Idempotent.
  - `events` is a single-consumer async iterator
    (`AsyncIterableIterator<RuntimeSessionEvent>`, one-shot at the type
    layer); the runtime guard in `SessionEventQueue` throws on a second
    `[Symbol.asyncIterator]()` call as a belt-and-suspenders fallback.
    Completes when the underlying transport terminates. Emits exactly
    one {@link SYNTHETIC_TURN_END} synthetic event per completed turn,
    immediately after the runtime's native terminator (see FR-L21).
  - `done` always resolves (never rejects) with `RuntimeSessionStatus`
    once the backing transport has fully terminated.
  - `sessionId: string` is part of the neutral contract (suitable as
    `resumeSessionId` on a later `openSession`). Populated synchronously
    for OpenCode/Cursor/Codex; for Claude, returns `""` until the first
    `system/init` event is parsed, then updates in place.
  - `RuntimeSession` does NOT expose `pid`. Runtime-specific handles
    (`ClaudeSession`, `CursorSession`, `OpenCodeSession`, `CodexSession`)
    may expose `pid` / native id aliases (`chatId`, `threadId`) as their
    own fields.

  **Out of scope (by design):** `RuntimeSessionOptions` omits
  `timeoutSeconds`/`maxRetries`/`retryDelaySeconds` — a session is a
  caller-owned stream. Implement per-turn timeouts and retries via
  `AbortSignal` + reopen with `resumeSessionId`. Mid-session model /
  permissionMode / extraArgs changes likewise require reopening: the
  flags are bound to the subprocess at spawn time.

  Five layers:
  - **Claude-specific.** `openClaudeSession(opts)` spawns `claude -p
    --input-format stream-json --output-format stream-json --verbose` with
    piped stdin. Returns `ClaudeSession { pid, send, events, endInput,
    abort, done }`. `send` accepts a string or a `ClaudeSessionUserInput`
    object and writes `{"type":"user","message":{"role":"user","content":…}}`
    + newline to stdin. `events` is a one-shot async iterator
    (`AsyncIterableIterator<ClaudeStreamEvent>`). `buildClaudeSessionArgs(opts)` is exported
    for testing. `--input-format` is reserved in `CLAUDE_RESERVED_FLAGS`.
    `settingSources` isolation (FR-L18) is honored.
  - **OpenCode-specific.** `openOpenCodeSession(opts)` spawns a dedicated
    `opencode serve --hostname 127.0.0.1 --port <free>` subprocess, parses
    the `listening on …` line from stdout, creates (or resumes) a session
    via `POST /session`, subscribes to `GET /event` (SSE), and forwards
    `send(content)` to `POST /session/:id/prompt_async` with body
    `{ parts: [{type:"text", text}], agent?, model?, system? }`. `model` of
    shape `"<providerID>/<modelID>"` is split into
    `{ providerID, modelID }`; any other string passes through.
    `endInput()` waits for the next session-scoped `session.idle` event and
    SIGTERMs the server; `abort()` issues a best-effort
    `POST /session/:id/abort` then SIGTERMs. Returns `OpenCodeSession` with
    the same `{ pid, send, events, endInput, abort, done }` shape plus
    `sessionId` and `baseUrl`. Each call spawns its own server — sessions
    do not share subprocesses.
  - **Cursor-specific (faux).** Cursor CLI has no streaming-input transport,
    so `openCursorSession(opts)` emulates a session by obtaining a chat ID
    via `cursor agent create-chat` once (or accepting `resumeSessionId`)
    and then spawning one short-lived `cursor agent -p --resume <chatId>
    <message> --output-format stream-json --trust` subprocess per queued
    send. Sends are serialized through an internal worker queue;
    `send(content)` **enqueues and returns immediately** — it does not
    wait for the subprocess to spawn or complete. A synthetic
    `{type:"system",subtype:"init",synthetic:true,session_id:<chatId>}`
    event is pushed at open time so consumers see the chat ID before the
    first turn; per-turn subprocess failures emit a synthetic
    `{type:"error",subtype:"send_failed"}` event instead of rejecting the
    send promise. Returns `CursorSession { runtime, pid, chatId, send,
    events, endInput, abort, done }`; `pid` is a getter reflecting the
    currently-active subprocess (or `0` while idle). `systemPrompt` is
    merged into the first user message of newly created chats and
    suppressed on resume. Model selection is silently dropped (Cursor's
    `--resume` rejects `--model`). `createCursorChat()` and
    `buildCursorSendArgs()` are exported for advanced callers and tests.
  - **Codex-specific.** `openCodexSession(opts)` spawns `codex app-server
    --listen stdio://` (the **experimental** bidirectional JSON-RPC
    transport — NOT `codex exec`, which closes stdin after the first
    prompt). Performs `initialize`/`initialized` handshake, then
    `thread/start` (fresh) or `thread/resume` (on `resumeSessionId`).
    Returns `CodexSession { pid, threadId, send, events, endInput, abort,
    done }`. First `send` maps to `turn/start`; subsequent `send` calls
    while a turn is active map to `turn/steer` with `expectedTurnId` set
    to `activeTurnId`. `activeTurnId` is set synchronously from the RPC
    response (`TurnStartResponse.turn.id` /
    `TurnSteerResponse.turnId`) the moment `client.request()` resolves,
    and reconciled asynchronously from `turn/started` notifications;
    `turn/completed` clears it. Setting from the response closes the
    race where two back-to-back `send()` calls would both route through
    `turn/start` while the notification is still queued. The wire
    payload only includes fields present in the upstream-generated
    schemas (`v2/{ThreadStartParams,ThreadResumeParams,TurnStartParams,
    TurnSteerParams,UserInput}.ts`); orphan fields
    (`experimentalRawEvents`) and no-op duplicates of server defaults
    (`persistExtendedHistory: false`) are not emitted. The underlying
    `CodexAppServerClient` is transport-only; thread/turn semantics
    live in `codex/session.ts`. Targets `codex-cli >= 0.121.0`.
  - **Runtime-neutral.** `RuntimeAdapter.openSession?(opts):
    Promise<RuntimeSession>` is optional; callers check
    `capabilities.session` before invoking. Claude, OpenCode, Cursor, and
    Codex adapters all implement it by delegating to their runtime-specific
    opener and translating native events into `RuntimeSessionEvent
    { runtime, type, raw }` (raw payload preserved for consumers that need
    runtime-specific typing). Event conversion and `onEvent` wrapping go
    through `runtime/session-adapter.ts` (`adaptRuntimeSession` +
    `adaptEventCallback`) so every adapter emits the same shape with no
    duplicated boilerplate. All four `events` iterables share a single
    `runtime/event-queue.ts` (`SessionEventQueue<T>`) implementation.
- **Tasks:** [acp-parity-closeouts](tasks/2026/06/acp-parity-closeouts.md), [acp-resume-via-session-load](tasks/2026/06/acp-resume-via-session-load.md)
- **Motivation:** SDK-parity bidirectional sessions — callers can push
  follow-up messages without respawning the CLI from scratch or losing
  context; fits interactive use cases (`/compact`-style flows, human
  correction loops, multi-turn orchestrators). The Cursor faux path gives
  consumers a uniform `openSession` API despite the CLI's lack of a real
  streaming-input transport; Codex adds mid-turn steering, which the
  one-shot `codex exec` transport cannot express.
- **Acceptance:**
  - [x] `openClaudeSession()`, `ClaudeSession`, `ClaudeSessionOptions`,
        `ClaudeSessionStatus`, `ClaudeSessionUserInput`,
        `buildClaudeSessionArgs()` exported. Evidence:
        `ai-ide-cli/claude/session.ts`, `ai-ide-cli/mod.ts`,
        `ai-ide-cli/deno.json` (`./claude/session` sub-path).
  - [x] Claude transport flags: `-p --input-format stream-json
    --output-format stream-json --verbose`; empirically verified against
    real binary. Evidence:
    `ai-ide-cli/claude/session.ts:buildClaudeSessionArgs`,
    `ai-ide-cli/e2e/_matrix.ts:scenarioTwoTurns` (FR-L31).
  - [x] Claude `send()` emits JSONL user-message shape; `endInput()`
    closes stdin gracefully and returns promptly (signal-only);
    `abort()` SIGTERMs and is idempotent; `done` resolves with exit code +
    signal + stderr. Evidence: `ai-ide-cli/claude/session_test.ts`.
  - [x] Uniform `RuntimeSession` contract: `send` resolves on input
    acceptance (never blocks for turn completion); `endInput` is
    signal-only (full-shutdown observable via `done`); `events` is
    single-consumer; `done` always resolves; `pid` is NOT on the neutral
    interface. Evidence: `ai-ide-cli/runtime/session_contract_test.ts`.
  - [x] Shared `SessionEventQueue<T>` and adapter wrappers
    (`adaptRuntimeSession`, `adaptEventCallback`) — no per-adapter
    EventQueue copy-paste. Evidence: `ai-ide-cli/runtime/event-queue.ts`,
    `ai-ide-cli/runtime/session-adapter.ts`.
  - [x] `capabilities.session: true` on Claude, OpenCode, Cursor, and
    Codex; `openSession?` implemented on every adapter;
    `RuntimeSession`, `RuntimeSessionOptions`, `RuntimeSessionEvent`,
    `RuntimeSessionStatus` exported from `mod.ts`. Evidence:
    `ai-ide-cli/runtime/types.ts`,
    `ai-ide-cli/runtime/{claude,opencode,cursor,codex}-adapter.ts`,
    `ai-ide-cli/mod.ts`.
  - [x] `openOpenCodeSession()`, `OpenCodeSession`, `OpenCodeSessionOptions`,
    `OpenCodeSessionStatus`, `OpenCodeSessionEvent` exported. Evidence:
    `ai-ide-cli/opencode/session.ts`, `ai-ide-cli/mod.ts`,
    `ai-ide-cli/deno.json` (`./opencode/session` sub-path).
  - [x] OpenCode transport: spawns `opencode serve`, creates a session via
    `POST /session`, consumes `GET /event` SSE, forwards `send()` to
    `POST /session/:id/prompt_async`, `abort()` to
    `POST /session/:id/abort`. `endInput()` is signal-only — schedules
    the wait-idle-then-SIGTERM in a background task; `done` is the source
    of truth for full shutdown. Evidence:
    `ai-ide-cli/opencode/session.ts:openOpenCodeSession`.
  - [x] `openCursorSession()`, `createCursorChat()`, `buildCursorSendArgs()`,
    `CursorSession`, `CursorSessionOptions`, `CursorSessionStatus`,
    `CursorStreamEvent` exported. Faux session obtains a chat ID via
    `cursor agent create-chat` when `resumeSessionId` is omitted, then
    spawns `cursor agent -p --resume <id> <msg>` once per queued send;
    `send()` enqueues and returns immediately; `endInput()` is
    signal-only; serialized worker queue; synthetic `system.init` emits
    chat ID; per-turn failures surface as synthetic
    `{type:"error",subtype:"send_failed"}` events. Evidence:
    `ai-ide-cli/cursor/session.ts`,
    `ai-ide-cli/cursor/session_test.ts`, `ai-ide-cli/mod.ts`.
  - [x] `openCodexSession()`, `CodexSession`,
    `permissionModeToThreadStartFields()`, `expandCodexSessionExtraArgs()`,
    `updateActiveTurnId()`, `CODEX_SESSION_CLIENT_VERSION` exported.
    Evidence: `ai-ide-cli/codex/session.ts`, `ai-ide-cli/mod.ts`,
    `ai-ide-cli/deno.json` (`./codex/session` sub-path).
  - [x] `CodexAppServerClient`, `CodexAppServerError`,
    `CODEX_APP_SERVER_RESERVED_FLAGS` exported. Transport reserves
    `app-server` and `--listen` flags. Evidence:
    `ai-ide-cli/codex/app-server.ts`, `ai-ide-cli/mod.ts`,
    `ai-ide-cli/deno.json` (`./codex/app-server` sub-path).
  - [x] Codex session `send()` routes first call → `turn/start`,
    subsequent calls during an active turn → `turn/steer`;
    `endInput()` closes the JSON-RPC stdin (signal-only — returns after
    the EOF is flushed, does not wait for subprocess exit);
    `abort()` SIGTERMs and is idempotent; post-`endInput` `send` throws.
    Evidence: `ai-ide-cli/codex/session_test.ts` (stub-binary integration
    tests), `ai-ide-cli/codex/app-server.ts:CodexAppServerClient.closeStdin`.
  - [x] Adapter-level tests for all four runtimes use a PATH-stubbed
    binary: Claude stub emits NDJSON on stdout; OpenCode stub execs a Deno
    fake HTTP+SSE server; Cursor stub dispatches on `create-chat`/`-p` and
    `exec`s the send script so SIGTERM propagates; Codex stub speaks
    JSON-RPC (app-server protocol) on stdio. Claude additionally has a
    smoke test running two live turns + mid-session abort against the
    real binary. Evidence:
    `ai-ide-cli/runtime/claude-adapter_test.ts`,
    `ai-ide-cli/runtime/opencode-adapter_test.ts`,
    `ai-ide-cli/opencode/session_test.ts`,
    `ai-ide-cli/cursor/session_test.ts`,
    `ai-ide-cli/codex/session_test.ts`,
    `ai-ide-cli/e2e/` (real-binary matrix, FR-L31).
  - [x] ACP resume is capability-gated (FR-L19 + FR-L39): `resumeSessionId`
    on `transport: "acp"` routes `session/load` only on fronts advertising
    `agentCapabilities.loadSession` (Claude today), read fail-closed
    (`=== true`); fronts omitting it (Codex / OpenCode) throw
    `AcpUnsupportedOptionError`. The gate is post-`initialize` (the
    capability is unknowable before it) — `resumeSessionId` is therefore
    NOT in `ACP_UNSUPPORTED_{INVOKE,SESSION}_OPTIONS`; the throw moves from
    adapter entry to inside `handshake`, surfaced as the same thrown error
    class (invoke re-throws it without retry; the session factory disposes
    the spawned front first). Evidence:
    `ai-ide-cli/runtime/acp/handshake.ts`,
    `ai-ide-cli/runtime/acp/adapter_test.ts`,
    `ai-ide-cli/e2e/acp_resume_e2e_test.ts` (history-survives-reopen,
    `E2E=1` Claude).

### 3.20 FR-L20: Capability Inventory (LLM-probed)

- **Description:** Enumerate every skill and slash command the runtime
  currently exposes in a given `cwd`, without scanning the filesystem.
  Implementation is uniform across all four adapters: issue one LLM turn
  via `adapter.invoke` with a fixed system + task prompt, then parse the
  JSON reply into a {runtime, skills, commands} shape. Method is
  advertised as **expensive** (full LLM turn per call, seconds-to-minutes,
  model-priced) via the `Slow` suffix, and callers should cache results.
  - **Runtime-neutral.** `RuntimeAdapter.fetchCapabilitiesSlow?(opts):
    Promise<CapabilityInventory>` is optional; callers check
    `capabilities.capabilityInventory` before invoking.
    `CapabilityInventory = { runtime, skills: CapabilityRef[], commands:
    CapabilityRef[] }`. `CapabilityRef = { name: string; plugin?: string }`.
    Skills and slash commands are kept as separate arrays even where a
    runtime (Claude) conceptually conflates them.
  - **Schema enforcement.** Claude passes
    `--json-schema <inline-json>` + `--max-turns 1`; Codex writes
    `CAPABILITY_INVENTORY_SCHEMA` to a temp file and passes
    `--output-schema <path>`; OpenCode and Cursor have no schema flag and
    rely on the prompt alone (parser tolerates pure JSON, markdown-fenced
    JSON, and prose-embedded JSON via first/last-brace slice).
- **Tasks:** [acp-parity-closeouts](tasks/2026/06/acp-parity-closeouts.md)
- **Motivation:** Consumers (dashboards, IDE selectors, workflow planners)
  need to know what is actually available in a given project without
  replicating per-IDE filesystem/plugin discovery logic (skills may live
  on disk, in plugin caches, or in cloud-hosted plugin scopes). Probing
  the agent itself keeps the library OS- and storage-agnostic.
- **Acceptance:**
  - [x] `fetchCapabilitiesSlow?` implemented on all four adapters; each
    advertises `capabilities.capabilityInventory: true`. Evidence:
    `ai-ide-cli/runtime/{claude,codex,cursor,opencode}-adapter.ts`.
  - [x] Shared driver `fetchInventoryViaInvoke(runtime, invoke, opts,
    extraArgs?)` routes the fixed prompt through the adapter's own
    `invoke` and parses `CliRunOutput.result`. Evidence:
    `ai-ide-cli/runtime/capabilities.ts:fetchInventoryViaInvoke`.
  - [x] Tolerant JSON parser `parseCapabilityInventoryResponse(text,
    runtime)` accepts pure JSON, markdown-fenced JSON, and prose-embedded
    JSON; throws a descriptive error with truncated raw payload when no
    shape matches. Evidence:
    `ai-ide-cli/runtime/capabilities_test.ts` (8 unit tests).
  - [x] `CapabilityInventory`, `CapabilityRef`, `FetchCapabilitiesOptions`,
    `CAPABILITY_INVENTORY_{SYSTEM_PROMPT, PROMPT, SCHEMA}`,
    `parseCapabilityInventoryResponse`, `fetchInventoryViaInvoke`
    exported from `mod.ts`. Evidence: `ai-ide-cli/mod.ts`.
  - [x] ACP transport: pilots (claude / codex / opencode) advertise
    `capabilityInventory: true` on `capabilitiesFor("acp")`;
    `FetchCapabilitiesOptions.transport` threads into the captured `invoke`
    (routing through `invokeViaAcp`) and the CLI schema flags
    (`--json-schema` / `--output-schema` / `--max-turns`) are suppressed on
    ACP (no wire home). Evidence:
    `ai-ide-cli/runtime/transport_capabilities_test.ts`,
    `ai-ide-cli/runtime/capabilities_test.ts::"fetchInventoryViaInvoke threads transport and drops schema extraArgs on ACP"`,
    `ai-ide-cli/e2e/acp_capabilities_e2e_test.ts`.

### 3.21 FR-L21: Neutral Turn-End Signal

- **Description:** Every session adapter emits exactly one synthetic
  `RuntimeSessionEvent` with `type === SYNTHETIC_TURN_END` (value
  `"turn-end"`) and `synthetic: true` per completed assistant turn,
  immediately **after** the runtime's native turn-terminator. `raw`
  carries the native payload so consumers who need per-runtime detail
  (success/error subtype, cost, error fields) can reach through. Per-
  runtime source signal:
  - **Claude** — native `event.type === "result"`.
  - **OpenCode** — edge-triggered busy → idle transition in the session
    dispatcher (covers `session.idle` and `session.status { status:
    idle }` uniformly, emits one event per transition).
  - **Cursor** — per-turn subprocess's native `result` event (one
    subprocess per `send`, so one turn-end per send).
  - **Codex** — `turn/completed` JSON-RPC notification.
  Honesty note: turn-end marks "runtime is ready for the next input",
  not a success verdict. Detecting failure still requires inspecting
  prior events or the `raw` payload per runtime (OpenCode's idle does
  not carry a success/error flag, only Claude/Cursor/Codex do).
- **Motivation:** Give downstream session-consumers (e.g. Telegram
  bridges, TUI renderers, live-edit UIs) a single cross-runtime hook for
  "finalize the current turn UI" instead of four per-runtime branches.
- **Acceptance:**
  - [x] `SYNTHETIC_TURN_END` exported from `runtime/types.ts` (and
    re-exported via `mod.ts`). Evidence: `ai-ide-cli/runtime/types.ts`,
    `ai-ide-cli/mod.ts`.
  - [x] `RuntimeSessionEvent.synthetic?: true` documented; present on
    adapter-injected events only. Evidence: `ai-ide-cli/runtime/types.ts`.
  - [x] Claude / Cursor adapters drive turn-end via an `isTurnEnd`
    predicate threaded through `adaptRuntimeSession` +
    `adaptEventCallback`. Evidence:
    `ai-ide-cli/runtime/{claude,cursor}-adapter.ts`,
    `ai-ide-cli/runtime/session-adapter.ts`.
  - [x] OpenCode adapter emits turn-end from an edge-triggered transition
    inside `opencode/session.ts` dispatch (one event per busy → idle).
    Evidence: `ai-ide-cli/opencode/session.ts` `dispatch` function.
  - [x] Codex adapter emits turn-end inside `notificationPump` after each
    `turn/completed` notification. Evidence:
    `ai-ide-cli/codex/session.ts:notificationPump`.
  - [x] Contract test asserts exactly one turn-end per turn, ordered
    after the native terminator, with `synthetic: true` and native
    `raw`. Evidence: `ai-ide-cli/runtime/session_contract_test.ts`
    (`synthetic turn-end is emitted after native result`).

### 3.22 FR-L22: Typed Session Errors

- **Description:** `RuntimeSession.send` rejects with a `SessionError`
  subclass rather than a plain `Error` with a prefixed message. Three
  concrete classes distinguish recoverable states for consumers:
  - `SessionInputClosedError` — `send` called after `endInput`.
    Consumer should reopen the session if it needs to keep sending.
  - `SessionAbortedError` — `send` called after `abort` or an external
    `AbortSignal` tore the session down. Consumer should reopen with
    the preserved `sessionId` as `resumeSessionId` to continue the
    conversation.
  - `SessionDeliveryError` — transport failure (HTTP non-2xx, broken
    stdin, JSON-RPC failure). The underlying error is attached as
    `cause`. Consumer should inspect `cause` to decide whether to retry
    on the same handle or reopen.
  All three descend from `SessionError` so consumers can catch one
  class for generic session failures. `runtime: RuntimeId` is exposed
  on the base class for attribution.
- **Motivation:** Consumers currently match `err.message.startsWith("…
  aborted")` — brittle across runtime-specific wording and future
  refactors. Typed classes give a stable contract with `instanceof`.
- **Acceptance:**
  - [x] `SessionError`, `SessionInputClosedError`,
    `SessionAbortedError`, `SessionDeliveryError` exported from
    `runtime/types.ts` (and `mod.ts`). Evidence:
    `ai-ide-cli/runtime/types.ts`, `ai-ide-cli/mod.ts`.
  - [x] All four session implementations throw the typed classes in
    their `send()` methods (input-closed / aborted / delivery). Evidence:
    `ai-ide-cli/claude/session.ts`, `ai-ide-cli/opencode/session.ts`,
    `ai-ide-cli/cursor/session.ts`, `ai-ide-cli/codex/session.ts`.
  - [x] Codex wraps `CodexAppServerError` from `turn/start`/`turn/steer`
    failures as `SessionDeliveryError` with the original error attached
    as `cause`. Evidence: `ai-ide-cli/codex/session.ts` `send`.
  - [x] Contract tests assert `instanceof` for
    `SessionInputClosedError` and `SessionAbortedError`. Evidence:
    `ai-ide-cli/runtime/session_contract_test.ts`.


### 3.23 FR-L23: Normalized Session Event Content

- **Description:** Pure runtime-neutral helper
  `extractSessionContent(event)` returns
  `NormalizedContent[]` from a `RuntimeSessionEvent`. Union covers
  three shapes: `NormalizedTextContent` (streaming assistant text,
  with `cumulative` flag), `NormalizedToolContent` (tool/command
  invocation — id, name, optional input map), `NormalizedFinalContent`
  (complete assistant reply for the just-ended turn). Envelope
  (`RuntimeSessionEvent`) unchanged; `raw` untouched. Extractor never
  throws — malformed or unrecognized events return `[]`. Synthetic
  events (including `SYNTHETIC_TURN_END`, Cursor's open-time init /
  `send_failed`) return `[]` so consumers observe turn boundaries via
  the existing synthetic-event flag, not via content.
- **Tasks:** [codex-mcp-hitl-input-contract](tasks/2026/05/codex-mcp-hitl-input-contract.md), [acp-surface-parity](tasks/2026/06/acp-surface-parity.md), [acp-followups](tasks/2026/06/acp-followups.md).
- **Per-runtime source mapping** (keep in sync with the upstream
  protocols — the Codex session path uses app-server v2 camelCase
  types, NOT the snake_case NDJSON types used by `codex exec`):
  - **Claude / Cursor** (stream-json, same shape): `assistant` event
    fans out `raw.message.content[]` (one entry per text or tool_use
    block, order preserved; `thinking` skipped); `result` event
    emits `{kind:"final", text:raw.result}` (empty string included).
  - **Codex** (app-server JSON-RPC notifications):
    `item/agentMessage/delta` → `{kind:"text", cumulative:false}`;
    `item/completed` with `item.type === "agentMessage"` →
    `{kind:"final", text:item.text}`; `commandExecution` / `fileChange`
    / `webSearch` / `mcpToolCall` / `dynamicToolCall` →
    `{kind:"tool", …}` with name mapping documented in
    `runtime/CLAUDE.md`; `mcpToolCall.input` is the direct
    `arguments` object.
  - **OpenCode** (SSE): `message.part.updated` with text part →
    `{kind:"text", cumulative:true}`; with tool part at terminal
    state (`completed`/`failed`) → `{kind:"tool", …}` (mirrors
    `openCodeToolUseInfo`'s filtering rule, FR-L16).
- **Documented gaps:**
  - OpenCode has no native final-text event — consumers build `final`
    by keeping the last `cumulative:true` text and flushing on
    `SYNTHETIC_TURN_END`.
  - Claude `thinking` blocks are skipped (reserved for a future
    `kind` variant).
  - Claude `user` events carrying tool results are skipped (reserved
    for a future `kind:"tool-result"` variant).
  - Timing asymmetry: Claude / Cursor emit tool content at
    assistant-decision time (before execution); OpenCode / Codex emit
    at completion time. Documented in `runtime/CLAUDE.md`.
- **Motivation:** Consumers (Telegram bridges, TUI renderers, live-edit
  UIs) need a single rendering path for assistant text chunks, tool
  invocations, and final replies without writing N-way `raw.*`
  branches that break silently on every upstream CLI bump. Extends the
  envelope-level normalization (`SYNTHETIC_TURN_END`, FR-L21) one
  layer deeper into event content.
- **Acceptance:**
  - [x] `NormalizedContent`, `NormalizedTextContent`,
        `NormalizedToolContent`, `NormalizedFinalContent` exported
        from `mod.ts` and `./runtime/content` sub-path. Evidence:
        `ai-ide-cli/runtime/content.ts`, `ai-ide-cli/mod.ts`,
        `ai-ide-cli/deno.json` (`./runtime/content` export).
  - [x] `extractSessionContent(event)` exported with explicit
        `NormalizedContent[]` return type. Evidence:
        `ai-ide-cli/runtime/content.ts:extractSessionContent`.
  - [x] Dispatcher handles all four runtimes (Claude, OpenCode,
        Cursor, Codex) exhaustively via `switch` on `event.runtime`.
        Evidence: `ai-ide-cli/runtime/content.ts`.
  - [x] Pure: no I/O, no state, never throws on malformed payloads.
        Evidence: `ai-ide-cli/runtime/content_dispatch_test.ts`
        (`malformed raw never throws` case).
  - [x] Synthetic events return `[]`. Evidence:
        `ai-ide-cli/runtime/content_dispatch_test.ts`
        (`synthetic turn-end` case);
        `ai-ide-cli/cursor/content_test.ts`
        (`cursor synthetic init`, `cursor synthetic send_failed` cases).
  - [x] Unit tests cover each runtime × each content kind, including
        edge cases (empty final, mixed blocks, non-terminal OpenCode
        tool states, Codex item types without ids). Evidence:
        `ai-ide-cli/claude/content_test.ts`,
        `ai-ide-cli/cursor/content_test.ts`,
        `ai-ide-cli/codex/content_test.ts`,
        `ai-ide-cli/opencode/content_test.ts`.
  - [x] Codex app-server `mcpToolCall` content exposes direct tool
        arguments in `input`. Evidence:
        `codex/content_test.ts::extractSessionContent — codex mcpToolCall
        unwraps arguments`.
  - [x] Contract test asserts the normalized stream on a scripted
        event sequence through the Claude stub adapter. Evidence:
        `ai-ide-cli/runtime/session_contract_test.ts`
        (`extractSessionContent surfaces normalized stream` test).
  - [x] Real-binary cross-runtime uniformity: `extractSessionContent`
        applied to every event in a live single-word-reply turn on
        each of the four adapters yields a non-empty
        `NormalizedContent[]` whose joined text/final entries contain
        the reply word, without ever throwing. Evidence:
        `ai-ide-cli/e2e/_matrix.ts:scenarioContentNormalization`
        (FR-L31 matrix entry).
  - [x] `// FR-L23` traceability comment on the
        `extractSessionContent` dispatcher. Evidence:
        `ai-ide-cli/runtime/content.ts`.
  - [x] ACP transport (FR-L39) `session/update` notifications normalize
        to delta text (`agent_message_chunk` → `cumulative: false`) and
        tool content (`tool_call_update`) for every pilot runtime. The
        dispatcher routes ACP-shaped events through
        `runtime/acp/content.ts:extractAcpContent` ahead of the per-CLI
        switch, detected by `event.type === "session/update"` or
        nested `raw.update.sessionUpdate` string (defensive fallback).
        Evidence: `ai-ide-cli/runtime/acp/content_test.ts`,
        `ai-ide-cli/runtime/acp/session_contract_test.ts`
        (`extractSessionContent normalizes session/update content`).

### 3.24 FR-L24: Typed Tool Filter on Runtime Options

- **Description:** `RuntimeInvokeOptions` and `RuntimeSessionOptions`
  expose `allowedTools?: string[]` and `disallowedTools?: string[]` as
  first-class typed fields. Each adapter translates them into its
  runtime-native CLI flag (Claude: `--allowedTools` /
  `--disallowedTools`, emitted as exactly two argv tokens with the
  array comma-joined into a single value). Adapters without native
  tool filtering advertise `capabilities.toolFilter === false`, run
  the shared validator (so malformed input throws uniformly across
  runtimes), and emit one `console.warn` on first set-value use per
  process; subsequent calls stay silent. `RuntimeCapabilities.toolFilter`
  is a new boolean capability — Claude `true`, OpenCode / Cursor /
  Codex `false`.
- **Validation contract** (runs on every adapter):
  - Setting both typed fields on the same call → synchronous throw
    (`mutually exclusive`).
  - Empty array or empty-string members → synchronous throw
    (`non-empty`).
  - Typed field set AND any of `--allowedTools`, `--allowed-tools`,
    `--disallowedTools`, `--disallowed-tools`, `--tools` in
    `extraArgs` → synchronous throw (`extraArgs key "..." collides`).
  - Legacy path preserved: `extraArgs` carrying the raw flags
    without a typed field still works (backwards compatible).
- **Motivation:** Downstream consumer
  [`@korchasa/flowai-workflow`](https://github.com/korchasa/flowai-workflow/issues/188)
  needs engine-level YAML `allowed_tools` / `disallowed_tools`
  without reinventing per-runtime `extraArgs` mapping, without
  bypassing the reserved-key guard, and without branching on runtime
  name. Mirrors the existing `permissionMode` pattern.
- **Acceptance:**
  - [x] `RuntimeInvokeOptions.allowedTools` / `.disallowedTools`
    accept non-empty string arrays. Evidence:
    `ai-ide-cli/runtime/types.ts`.
  - [x] `RuntimeSessionOptions.allowedTools` / `.disallowedTools`
    accept non-empty string arrays. Evidence:
    `ai-ide-cli/runtime/types.ts`.
  - [x] `RuntimeCapabilities.toolFilter: boolean` — Claude `true`,
    others `false`. Evidence: all four adapters in
    `ai-ide-cli/runtime/*-adapter.ts`.
  - [x] Claude `invoke` and `openSession` emit
    `--allowedTools <comma-joined>` OR
    `--disallowedTools <comma-joined>` (at most one) when the typed
    field is set, on both initial and `--resume` paths. Evidence:
    `ai-ide-cli/claude/process.ts:buildClaudeArgs`,
    `ai-ide-cli/claude/session.ts:buildClaudeSessionArgs`.
  - [x] Mutual exclusion, empty-array / empty-string rejection, and
    `extraArgs` reserved-key collision enforced synchronously via
    the shared `validateToolFilter` helper. Evidence:
    `ai-ide-cli/runtime/tool-filter.ts`,
    `ai-ide-cli/runtime/tool-filter_test.ts`.
  - [x] Non-Claude adapters run the validator and emit exactly one
    `console.warn` on first set-value occurrence per process.
    Evidence: `ai-ide-cli/runtime/opencode-adapter.ts`,
    `ai-ide-cli/runtime/cursor-adapter.ts`,
    `ai-ide-cli/runtime/codex-adapter.ts` (module-level
    `warnedToolFilter` latch + `_resetToolFilterWarning` test
    helper); `ai-ide-cli/runtime/opencode-adapter_test.ts`
    (warn-once + reset coverage).
  - [x] `// FR-L24` traceability comments at the argv-emission
    sites. Evidence: `ai-ide-cli/claude/process.ts:buildClaudeArgs`,
    `ai-ide-cli/claude/session.ts:buildClaudeSessionArgs`.

### 3.25 FR-L25: Abstract Reasoning-Effort on Runtime Options

- **Description:** `RuntimeInvokeOptions` and `RuntimeSessionOptions`
  expose `reasoningEffort?: "minimal" | "low" | "medium" | "high"` as a
  first-class typed field. The value is a runtime-neutral dial; each
  adapter maps it to its closest native control (Claude `--effort`,
  Codex `--config model_reasoning_effort=…`, OpenCode `--variant` /
  `body.variant`). Cursor has no native control and accepts the field
  with a one-time `console.warn`. Every adapter also emits a one-time
  warn when the mapping is lossy (Claude's `"minimal"` degrades to
  `"low"`; OpenCode's `--variant` is provider-specific and may or may
  not honour the requested depth). `RuntimeCapabilities.reasoningEffort`
  is a new boolean capability — Claude / Codex / OpenCode `true`,
  Cursor `false`.
- **Tasks:** [claude-stream-hook-events](tasks/2026/05/claude-stream-hook-events.md)
- **Validation contract** (runs on every adapter via shared
  `validateReasoningEffort` in `runtime/reasoning-effort.ts`):
  - Value outside the 4-level enum → synchronous throw
    (`reasoningEffort must be one of …`).
  - Typed field set AND either `--effort` or `--variant` present in
    `extraArgs` → synchronous throw (`extraArgs key "..." collides`).
  - Legacy path preserved: `extraArgs: {"--effort": …}` or
    `{"--variant": …}` without the typed field still works
    (backwards-compatible — reserved flag lists are **not** extended).
- **Scenario:** A consumer iterates the same config against all four
  runtimes and wants the model to "think harder" for a hard task
  without branching on runtime name. Setting
  `reasoningEffort: "high"` produces `--effort high` on Claude,
  `--config model_reasoning_effort="high"` on Codex, and
  `--variant high` (plus `body.variant = "high"` on the session
  transport) on OpenCode; Cursor logs one warning and runs unchanged.
- **Acceptance:**
  - [x] `RuntimeInvokeOptions.reasoningEffort` accepts the 4-level
    enum. Evidence: `ai-ide-cli/runtime/types.ts`.
  - [x] `RuntimeSessionOptions.reasoningEffort` accepts the 4-level
    enum. Evidence: `ai-ide-cli/runtime/types.ts`.
  - [x] `RuntimeCapabilities.reasoningEffort: boolean` — Claude /
    Codex / OpenCode `true`, Cursor `false`. Evidence: all four
    adapters in `ai-ide-cli/runtime/*-adapter.ts`.
  - [x] Claude `invoke` and `openSession` emit `--effort <value>`
    with `"minimal"` degraded to `"low"` plus a one-time console
    warning. Evidence: `ai-ide-cli/claude/process.ts:buildClaudeArgs`,
    `ai-ide-cli/claude/session.ts:buildClaudeSessionArgs`,
    `mapReasoningEffortToClaude`.
  - [x] Codex `invoke` emits `--config model_reasoning_effort="<value>"`
    and `openSession` prepends the same `--config` override to the
    `codex app-server` argv. Evidence:
    `ai-ide-cli/codex/process.ts:buildCodexArgs`,
    `ai-ide-cli/codex/session.ts:openCodexSession`.
  - [x] OpenCode `invoke` emits `--variant <value>` and `openSession`
    sets `body.variant = <value>` on every `POST /session/:id/prompt_async`.
    Evidence: `ai-ide-cli/opencode/process.ts:buildOpenCodeArgs`,
    `ai-ide-cli/opencode/session.ts`.
  - [x] Non-exact mappings trigger exactly one `console.warn` per
    process (Claude `"minimal"` → `"low"`; OpenCode any value —
    provider-specific). Cursor warns once on any value. Evidence:
    `_resetClaudeReasoningEffortWarning` in
    `ai-ide-cli/claude/process.ts`;
    `_resetReasoningEffortWarning` in
    `ai-ide-cli/runtime/{opencode,cursor}-adapter.ts`; tests in
    `ai-ide-cli/runtime/cursor-adapter_test.ts`,
    `ai-ide-cli/runtime/opencode-adapter_test.ts`,
    `ai-ide-cli/claude/process_test.ts`.
  - [x] Out-of-enum values and `--effort`/`--variant` collisions in
    `extraArgs` throw synchronously through `validateReasoningEffort`.
    Evidence: `ai-ide-cli/runtime/reasoning-effort.ts`,
    `ai-ide-cli/runtime/reasoning-effort_test.ts`.
  - [x] `// FR-L25` traceability comments at the argv / body
    emission sites. Evidence:
    `ai-ide-cli/claude/process.ts:buildClaudeArgs`,
    `ai-ide-cli/claude/session.ts:buildClaudeSessionArgs`,
    `ai-ide-cli/codex/process.ts:buildCodexArgs`,
    `ai-ide-cli/codex/session.ts:openCodexSession`,
    `ai-ide-cli/opencode/process.ts:buildOpenCodeArgs`,
    `ai-ide-cli/opencode/session.ts`.
  - [x] `RuntimeConfigSource.effort?: ReasoningEffort` cascades through
    `resolveRuntimeConfig` (`node` → `parent` → `defaults`) and is exposed
    on `ResolvedRuntimeConfig.reasoningEffort`. Mirrors the `model`
    precedence rule on `runtime/index.ts:97`. Evidence:
    `ai-ide-cli/runtime/index.ts:resolveRuntimeConfig`,
    `ai-ide-cli/runtime/types.ts:RuntimeConfigSource,ResolvedRuntimeConfig`,
    `ai-ide-cli/runtime/index_test.ts` (4 tests under
    "reasoning effort cascade").
  - [x] Claude `buildClaudeArgs` suppresses `--effort` emission when
    `resumeSessionId` is set, mirroring `--model` semantics on
    `claude/process.ts:290`. The session inherits its original
    reasoning-effort level on resume. Evidence:
    `ai-ide-cli/claude/process.ts:buildClaudeArgs`,
    `ai-ide-cli/claude/process_test.ts`
    ("buildClaudeArgs — resume path suppresses --effort").
  - [x] Real-binary verification: `reasoningEffort: "low"` produces
    `--effort low` (Claude) / `--config model_reasoning_effort="low"`
    (Codex) that the binary accepts without flag-parse / unknown-config
    error. OpenCode is excluded (provider-specific `--variant` may not
    have `low` configured on a fresh install — argv propagation is
    unit-tested instead); Cursor is excluded (capability is `false`).
    Evidence: `ai-ide-cli/e2e/reasoning_effort_e2e_test.ts`.
  - [x] `claude/stream.ts` types `ClaudeHookStartedEvent` and
    `ClaudeHookResponseEvent` (subtype `hook_started` / `hook_response`)
    in the `ClaudeStreamEvent` discriminated union;
    `ClaudeLifecycleHooks.onHookStarted` / `onHookResponse` fire
    before state mutation in `processStreamEvent`. Backward-compat
    invariant: `onInit` still fires for every `type:"system"` event
    regardless of subtype. Evidence:
    `ai-ide-cli/claude/stream.ts`, `ai-ide-cli/claude/stream_test.ts`.
  - [x] **Hook-event emission (v2.1.302):** `SessionStart` hook
    events stream by default; all other hook events (`PreToolUse`,
    `PostToolUse`, `UserPromptSubmit`, `Stop`, …) need
    `--include-hook-events`, passed via `claudeArgs` (not reserved).
    `outcome` ∈ `"success"` (exit 0) / `"error"`. Evidence:
    `ai-ide-cli/e2e/claude_hook_events_e2e_test.ts`.
  - [x] **Sidecar `effort.level` / `$CLAUDE_EFFORT` channel
    (Claude Code v2.1.133+):** Claude Code passes the active effort
    to TOOL hooks only (`PreToolUse` / `PostToolUse`): stdin JSON
    `effort.level` + env `$CLAUDE_EFFORT`. `SessionStart` /
    `UserPromptSubmit` hooks get neither, and inherit a parent
    process's `CLAUDE_EFFORT` (e.g. a host Claude Code session).
    Neither channel lives in `--output-format stream-json`. Strict
    round-trip recipe: tool hook echoing its stdin, loaded via
    `claudeArgs["--settings"]`, surfaced via
    `claudeArgs["--include-hook-events"]`; read
    `ClaudeHookResponseEvent.stdout`. The library's contract stops
    at emitting `--effort <value>`. Evidence:
    `ai-ide-cli/e2e/claude_hook_events_e2e_test.ts` (asserts
    `effort.level === "low"` for `reasoningEffort: "low"`).

### 3.26 FR-L26: Typed Codex App-Server Notifications

- **Description:** Library exposes a sharp discriminated union over the
  Codex `app-server` JSON-RPC notification stream so consumers narrow
  `note.params` to a typed payload instead of casting `Record<string,
  unknown>`. Hand-mirrored from `codex app-server generate-ts
  --experimental` output (variants the library actively narrows on);
  unrecognized methods remain accessible through the raw
  `CodexUntypedNotification` shape preserved by the transport client.
- **Tasks:** [codex-reasoning-token-usage](tasks/2026/05/codex-reasoning-token-usage.md), [codex-app-server-0.122-0.130-hardening](tasks/2026/05/codex-app-server-0.122-0.130-hardening.md)
- **Scenario:** Embedding application iterates
  `CodexAppServerClient.notifications` to render a turn's lifecycle.
  Without typed events, every consumer rewrites the same `(note.params as
  any).turn.id` casts. With FR-L26, `isCodexNotification(note,
  "turn/started")` narrows the variable to `CodexTurnStartedNotification`
  and `note.params.turn` is typed as `CodexTurn`.
- **Acceptance:**
  - [x] `codex/events.ts` exposes the typed union `CodexNotification`
    covering `thread/started`, `turn/started`, `turn/completed`,
    `item/started`, `item/completed`, `item/agentMessage/delta`,
    `item/reasoning/textDelta`, `item/reasoning/summaryTextDelta`,
    `item/commandExecution/outputDelta`, `response.processed`,
    `error`. `response.processed` is `@deprecated`: upstream #21642
    makes Codex send it to the model provider over the Responses
    websocket, so it never reaches app-server clients (absent from
    the codex-cli 0.159.1 `ServerNotification.ts` schema and binary).
    The variant stays exported until the next major release.
    Evidence: `ai-ide-cli/codex/events.ts`,
    `ai-ide-cli/codex/events_test.ts`.
  - [x] `CodexThreadItem` discriminated union over `item.type` covers
    `userMessage`, `agentMessage`, `reasoning`, `plan`,
    `commandExecution`, `fileChange`, `mcpToolCall`, `dynamicToolCall`,
    `webSearch`, `contextCompaction`. Evidence:
    `ai-ide-cli/codex/events.ts`.
  - [x] `isCodexNotification(note, method)` is a working type guard:
    after the check, `note.params` narrows to the variant's typed shape
    without explicit casts. Evidence:
    `ai-ide-cli/codex/events_test.ts` (6 tests covering `turn/started`,
    `turn/completed`, `item/agentMessage/delta`, `item/completed` →
    `commandExecution`, `item/started` → `mcpToolCall`, unknown method
    fallthrough).
  - [x] `CodexAppServerNotification` continues to type the
    `client.notifications` iterator as the runtime shape
    (`CodexUntypedNotification`) — no breaking change at the transport
    layer; consumers still iterate the raw form and apply the type
    guard to narrow. Evidence:
    `ai-ide-cli/codex/app-server.ts:CodexAppServerNotification`.
  - [x] `updateActiveTurnId` uses `isCodexNotification` instead of
    manual casts. Evidence:
    `ai-ide-cli/codex/session.ts:updateActiveTurnId`.
  - [x] All public types are barrel-exported from `mod.ts`. Evidence:
    `ai-ide-cli/mod.ts` (codex events block).
  - [x] `// FR-L26` traceability comments at the narrowing sites.
    Evidence: `ai-ide-cli/codex/session.ts:updateActiveTurnId`,
    `ai-ide-cli/codex/events.ts` (module JSDoc).
  - [x] Real-binary verification: live `codex app-server` notification
    stream surfaces `turn/started` and `turn/completed` notifications
    that narrow via `isCodexNotification` to `CodexTurnStartedNotification`
    / `CodexTurnCompletedNotification`; field access uses
    `note.params.turn.id` / `note.params.turn.status` directly without
    casts (a schema rename breaks the access). Evidence:
    `ai-ide-cli/e2e/_matrix.ts:scenarioCodexTypedNotifications`
    (FR-L31 matrix entry `codex-typed-notification-narrowing`).
  - [x] Unknown notification methods land on `CodexUntypedNotification`
    — `isCodexNotification` returns `false` for every known method
    literal, raw `method` + `params` stay readable, no exception
    thrown. Evidence: `ai-ide-cli/codex/events_test.ts::"unknown
    variant produces fallback event"`.
  - [x] Multi-env / sticky-env optional fields typed on `CodexTurn`,
    `CodexThreadStartedParams`, `CodexTurnStartedParams` (Codex
    0.122/0.124). Schema mirrored from upstream release notes; absent
    fields stay `undefined`. Evidence:
    `ai-ide-cli/codex/events_test.ts::"multi-env fields parsed on
    turn"`, `ai-ide-cli/codex/events_test.ts::"sticky-env field
    parsed on thread"`.
  - [x] `NotificationQueue` round-trips Codex 0.122+ ThreadStore-
    backed `thread/started` payloads (no `rolloutPath` field) without
    exception. Evidence: `ai-ide-cli/codex/app-server_test.ts::
    "thread without rollout path"`.

### 3.27 FR-L27: Typed OpenCode SSE Events The Library Reads

- **Description:** Internal (non-exported) types for the `/event` SSE
  variants the library itself reads; the session dispatcher and the
  content extractor narrow on them without `Record<string, unknown>`
  casts. Scope = today's reads:
  - `session.status` — `properties.sessionID`, `properties.status.type`
    (`busy` / `idle`): `opencode/session.ts` dispatcher and
    `waitForIdleAndTeardown`.
  - `session.idle` — `properties.sessionID`.
  - `message.part.updated` — `properties.part`: `sessionID`, `type`;
    `text` part → `text`; `tool` part → `id` / `callID`, `tool`,
    `state.status`, `state.input` (`opencode/content.ts`).
  - `message.updated` — `properties.info.sessionID` only
    (`extractOpenCodeSessionId`).
  Every other variant stays the public untyped `OpenCodeSessionEvent`.
  `OpenCodeStreamEvent` (`opencode run --format json`) keeps its name: a
  rename is a MAJOR (FR-L48) with no behaviour gain.
- **Shapes:** captured from the real `opencode` binary per AGENTS.md
  "Adding Typed Stream Events" (smoke scenario, NDJSON dump, `type`
  histogram), not copied from `@opencode-ai/sdk`. The capture settles
  the terminal tool-state literal: `opencode/content.ts` tests
  `completed` / `failed`; no capture, no variant.
- **Motivation:** a server-side field rename breaks the busy/idle
  tracking and content extraction silently today; typed reads plus
  captured fixtures turn it into a type or test failure. Public export
  is a separate decision — the neutral `extractSessionContent` (FR-L23)
  stays the consumer path.
- **Acceptance:**
  - [ ] Types + a narrowing guard over the four variants; unknown types
        fall back to `OpenCodeSessionEvent`. Tests replay captured
        payloads.
  - [ ] `opencode/session.ts` and `opencode/content.ts` read through the
        types — no `Record<string, unknown>` casts on these paths;
        existing session / content tests stay green.
  - [ ] No new public symbol; `deno publish --dry-run` green.
  - [ ] `// FR-L27` at the narrowing sites.

### 3.28 FR-L28: Non-Claude Runtimes Reject `settingSources`

- **Description:** `settingSources` on `RuntimeInvokeOptions` /
  `RuntimeSessionOptions` names Claude config sources (`user` /
  `project` / `local`, FR-L18). Codex, OpenCode and Cursor CLI
  transports throw `RuntimeUnsupportedOptionError` synchronously, before
  any spawn, when the field is set; `[]` counts as set
  (`rejectUnsupportedRunOptions`, FR-L50 pattern). No warning path. ACP
  transport keeps its FR-L39 degraded-option report — out of scope.
- **Motivation:** today these adapters drop the field silently: a caller
  asking for a cleanroom (`[]`) runs on the user's full config with no
  signal (fail-fast rule). Earlier design — temp `CODEX_HOME` populated
  from the sources — dropped: it stages a sandbox copy of user config
  (forbidden by AGENTS.md core rules), and `CODEX_HOME` also holds the
  Codex login, so a redirect breaks auth. Codex config layers
  (`config.toml`, profiles, `.rules`) do not map onto `user` / `project`
  / `local`.
- **Later, not this FR:** `codex-cli 0.159.1` `codex exec` has native
  isolation — `--ignore-user-config` (skips `$CODEX_HOME/config.toml`,
  auth kept), `--ignore-rules` (skips execpolicy `.rules`),
  `-p/--profile`. `codex app-server` has none of them (checked
  2026-10-18), so a typed option would cover invoke only; reachable
  today through `extraArgs`.
- **Breaking:** a caller passing `settingSources` to Codex / OpenCode /
  Cursor gets no error today → implementation ships as a `!` commit
  (MAJOR, FR-L48). No known consumer passes it to a non-Claude runtime
  (grep over `~/www`, 2026-10-18).
- **Acceptance:**
  - [x] Codex, OpenCode and Cursor invoke and session paths throw
        `RuntimeUnsupportedOptionError` with `fields` holding
        `settingSources` for any array, `[]` included; `undefined`
        passes. Tests named `FR-L28 *`.
  - [x] `settingSources` JSDoc in `runtime/adapter-types.ts` and
        `runtime/session-types.ts`, and the FR-L18 Description, say
        "Claude only; other CLI runtimes throw" instead of "ignore".
        Evidence: `grep -n -F 'Claude only' runtime/adapter-types.ts
        runtime/session-types.ts documents/requirements.md`.
  - [x] `// FR-L28` at each rejection site.

### 3.29 FR-L29: No Codex-Only Per-Turn Hook

- **Description:** The library ships no Codex-specific per-turn hook
  (`onCodexTurnCompleted` or similar). A turn end is observed through
  the runtime-neutral layer: the `turn-end` session event (FR-L21, `raw`
  carries the native `turn/completed` payload), `extractSessionContent`
  final content (FR-L23), and `onResult` for one-shot invoke (FR-L17).
- **Motivation:** the hook would duplicate FR-L21 for one runtime and
  make consumers branch on runtime name, against the project vision.
  The existing `onAssistant` hooks (Claude, Cursor) fire per assistant
  message, a granularity the neutral layer has no single event for; the
  per-turn signal already has one. Consumer evidence:
  `tg-ide-bridge/engine/ide_session.ts` finalizes turns on
  `SYNTHETIC_TURN_END` + `extractSessionContent`.
- **Acceptance:**
  - [x] No Codex-only turn hook exists. Evidence:
        `grep -rn onCodexTurnCompleted --include='*.ts' .` → no hits.

### 3.30 FR-L30: Typed Cursor Stream-JSON Event Union & Tool-Call Lifecycle

- **Description:** Cursor adapter emits a discriminated union
  `CursorStreamEvent` over `cursor agent -p --output-format stream-json`,
  parses tool-call events as a separate event class (Cursor wraps tool
  calls in `tool_call.<name>ToolCall.{args|result}`, distinct from
  Claude's inline `tool_use` blocks), surfaces them through the
  cross-runtime `onToolUseObserved` callback, exposes a typed
  per-assistant-turn lifecycle hook, and forks the
  `extractSessionContent` cursor branch from the shared Claude branch so
  tool invocations stop being silently dropped.
- **Scenario:** Empirical capture of `cursor agent -p` stream-json
  output (`scripts/smoke.ts cursor-events`, dump
  `/tmp/cursor-events-*.ndjson`) revealed six distinct event types
  (`system/init`, `user`, `thinking/{delta,completed}`, `assistant`,
  `tool_call/{started,completed}`, `result/success`). The previous
  shared Claude/Cursor extractor in `runtime/content.ts` only handled
  `assistant` and `result`, so every Cursor `tool_call/*` event
  collapsed to `[]`, producing the false matrix entry "no
  toolUseObservation" — the bug was on the consumer side, not Cursor.
  Consumers using `extractSessionContent` saw zero tool blocks for
  Cursor sessions while the runtime emitted them on every read / grep /
  edit. After this FR, consumers receive
  `NormalizedToolContent` for Cursor tool calls, and adapters hosting an
  `onToolUseObserved` hook receive `RuntimeToolUseInfo` for each
  Cursor tool dispatch.
- **Acceptance:**
  - [x] `cursor/stream.ts` exports a discriminated union
    `CursorStreamEvent` covering `system`, `user`, `thinking`,
    `assistant`, `tool_call`, `result`, and a forward-compat
    `CursorUnknownEvent` fallback. Includes `parseCursorStreamEvent`
    NDJSON parser (mirrors `parseClaudeStreamEvent`). Evidence:
    `// FR-L30` comments at the union and parser definitions; tests
    `ai-ide-cli/cursor/stream_test.ts`.
  - [x] Tool-call events typed as
    `CursorToolCallStartedEvent | CursorToolCallCompletedEvent` with
    `subtype` discriminator, `call_id`, and a `tool_call` wrapper
    payload. Helper `unwrapCursorToolCall(raw)` flattens the
    `<name>ToolCall` wrapper into `{name, args, result?,
    errorMessage?}` so consumers do not enumerate per-tool keys
    themselves. Evidence: `// FR-L30` traceability at the helper.
  - [x] `runtime/content.ts` forks the cursor extractor from the shared
    Claude path: `extractCursorContent` handles `assistant` (text
    blocks only — Cursor never inlines tool blocks), `tool_call` with
    `subtype === "started"` → `NormalizedToolContent` (via
    `unwrapCursorToolCall`), and `result` → `NormalizedFinalContent`.
    Tests cover at least one `tool_call/started` event yielding a
    tool entry. Evidence: `// FR-L30` comments at the cursor case;
    tests in `ai-ide-cli/runtime/content_test.ts`.
  - [x] `cursor/process.ts` fires `onToolUseObserved` on every
    `tool_call/started` event with a flattened `RuntimeToolUseInfo`
    (`runtime: "cursor"`, `id: call_id`, `name: <unwrapped>`,
    `input: <args>`, `turn: <turn count>`). Returning `"abort"`
    triggers SIGTERM and the adapter synthesizes a `CliRunOutput`
    with `is_error: true` and a `permission_denials[]` entry
    describing the observed tool — symmetric with Claude's behaviour.
    Evidence: stub-based unit tests in
    `ai-ide-cli/cursor/process_test.ts` plus `// FR-L30`
    traceability.
  - [x] `runtime/cursor-adapter.ts` flips
    `capabilities.toolUseObservation` from `false` to `true` and
    propagates `opts.onToolUseObserved` into the cursor invocation,
    translating the Cursor-specific info shape into
    `RuntimeToolUseInfo` (mirrors the Claude-adapter wiring).
  - [x] `cursor/stream.ts` exports `CursorLifecycleHooks` with
    `onInit` / `onAssistant` / `onResult`; `onAssistant` fires once
    per `assistant` event with the typed `CursorAssistantEvent`.
    Surfaced through `cursor/process.ts` to close the
    "per-assistant-turn lifecycle hook: cursor: no" matrix row.
  - [x] README feature matrix flips for Cursor: `toolUseObservation`,
    `typed event union`, `typed assistant content blocks` (partial —
    text-only blocks; tool calls are sibling events not inline
    blocks), and `per-assistant-turn lifecycle hook`. Evidence:
    `README.md` matrix section.
  - [x] Real-binary smoke verification: `deno run -A scripts/smoke.ts
    cursor-events` against installed `cursor agent -p` captures NDJSON
    histogram (system/user/thinking/assistant/tool_call/result), confirms
    typed parser handles the actual wire format. Evidence:
    `scripts/smoke.ts:cursor-events` scenario.
  - [x] Real-binary e2e regression: `invokeCursorCli` against installed
    `cursor agent -p --yolo` with a Read-tool prompt surfaces a typed
    `tool_call/started` event via `parseCursorStreamEvent`, that
    `unwrapCursorToolCall` flattens into a non-empty `{name, args?}`,
    and that `onToolUseObserved` fires with `runtime: "cursor"` plus
    non-empty `id`/`name`. Evidence:
    `ai-ide-cli/e2e/cursor_typed_stream_e2e_test.ts` (FR-L31 standalone).

### 3.31 FR-L31: Real-Binary E2E Suite

- **Description:** Opt-in `deno test`–based suite under `e2e/` that
  exercises the four runtime adapters against their real CLI binaries
  (Claude Code, OpenCode, Cursor, Codex). Driven by a shared
  session-contract matrix (`e2e/_matrix.ts` — `SESSION_CONTRACT_MATRIX`)
  so every session-capable adapter is asserted against the same
  invariants (`sessionId` population, `SYNTHETIC_TURN_END` cardinality,
  `SessionInputClosedError` / `SessionAbortedError` typing, mid-turn
  `abort()`, two-turn flow, content normalization across all four
  runtimes, codex-typed JSON-RPC notification narrowing). Adapter-specific
  non-matrix scenarios (Claude `invokeClaudeCli` AbortSignal, Claude
  `settingSources: []` cleanroom, Cursor typed stream-json + tool-call
  observation under `--yolo`) live next to the matrix generator as
  standalone `*_e2e_test.ts` files. All tests guard with `ignore: !enabled[runtime]`
  where `enabled` is pre-resolved at test-file load time via
  `e2eEnabled(runtime)` — gate requires `E2E=1` and (optionally) a
  comma-separated `E2E_RUNTIMES` allow-list, plus the runtime's CLI
  binary on PATH. Missing binaries surface as ignored tests, never
  ENOENT.
- **Motivation:** Unit tests use PATH-stub binaries (e.g.
  `claude/session_test.ts`) which catch logic regressions but not
  upstream CLI drift (argv renames, event-shape changes, protocol bumps).
  Before FR-L31 only Claude had real-binary coverage via the bespoke
  `scripts/smoke.ts` runner. FR-L31 turns that coverage into a uniform,
  Deno-native, opt-in suite with enforced per-runtime symmetry.
  `scripts/smoke.ts` retains its role as an ad-hoc capture script for
  typing new runtime stream events (FR-L30 cursor-events workflow).
- **Acceptance:**
  - [x] `e2e/` directory with `_helpers.ts`, `_matrix.ts`,
        `session_matrix_e2e_test.ts`, `invoke_abort_e2e_test.ts`,
        `claude_settings_e2e_test.ts`,
        `cursor_typed_stream_e2e_test.ts`. Evidence:
        `ai-ide-cli/e2e/`.
  - [x] `e2eEnabled(runtime)` gate combines `E2E=1`, optional
        `E2E_RUNTIMES` allow-list, and `detectBinary(runtime)` probe
        (cached per runtime). Evidence:
        `ai-ide-cli/e2e/_helpers.ts`.
  - [x] `Deno.test#ignore` receives a synchronous boolean — gate is
        pre-resolved via top-level `await resolveEnabledMap()`.
        Evidence: `ai-ide-cli/e2e/session_matrix_e2e_test.ts`,
        `ai-ide-cli/e2e/invoke_abort_e2e_test.ts`,
        `ai-ide-cli/e2e/claude_settings_e2e_test.ts`.
  - [x] Session-contract matrix covers 9 scenarios: `sessionId-sync`
        (opencode/cursor/codex), `sessionId-after-first-event`
        (claude), `synthetic-turn-end-once-per-turn`,
        `send-after-endInput-throws-SessionInputClosedError`,
        `send-after-abort-throws-SessionAbortedError`,
        `abort-mid-turn-terminates`, `two-turns`,
        `content-normalization` (FR-L23 cross-runtime),
        `codex-typed-notification-narrowing` (FR-L26 codex-only).
        Evidence: `ai-ide-cli/e2e/_matrix.ts:SESSION_CONTRACT_MATRIX`.
  - [x] `content-normalization` scenario — `extractSessionContent`
        applied to every event in a live single-word-reply turn:
        never throws, synthetic events return `[]`, non-synthetic
        events yield ≥1 `NormalizedContent`, joined `text`/`final`
        entries contain the reply word (case-insensitive). Evidence:
        `ai-ide-cli/e2e/_matrix.ts:scenarioContentNormalization`.
  - [x] `MatrixScenario.ceilingMs` per-runtime override; Cursor
        receives 90 s, others 60 s. Evidence:
        `ai-ide-cli/e2e/_matrix.ts`.
  - [x] `// FR-L31` traceability comment next to the matrix
        definition. Evidence: `ai-ide-cli/e2e/_matrix.ts`.
  - [x] `deno.json` tasks `e2e`, `e2e:claude`, `e2e:opencode`,
        `e2e:cursor`, `e2e:codex`. Evidence:
        `ai-ide-cli/deno.json` tasks section.
  - [x] `deno.json` `publish.exclude` covers `e2e` and `e2e/**`.
        Evidence: `ai-ide-cli/deno.json` publish section.
  - [x] `.github/workflows/e2e.yml` with `workflow_dispatch` trigger,
        installs Claude / OpenCode / Codex on Ubuntu, runs
        `deno test -A --no-check e2e/` with `E2E=1`. Cursor is
        Linux-headless-unsupported and is expected to skip. Evidence:
        `ai-ide-cli/.github/workflows/e2e.yml`.
  - [x] E2E does not run in CI (FR-L34). The
        `.github/workflows/ci-e2e.yml` soak workflow was removed —
        running the suite without authenticated CLI sessions
        produced spurious failures (`"Not logged in"` masquerading
        as session output) that hid real regressions instead of
        surfacing them. Manual `workflow_dispatch` trigger via
        `.github/workflows/e2e.yml` remains for ad-hoc runs from a
        repo with the appropriate API key secrets configured.
        Evidence: `ai-ide-cli/.github/workflows/` (no `ci-e2e.yml`).
  - [x] Cross-runtime `invoke()` abort symmetry (FR-L15): one
        triple of `pre-start abort` / `mid-run abort` /
        `timeout-without-signal` per runtime drives
        `getRuntimeAdapter(runtime).invoke(...)` against every
        binary, so the `"Aborted before start"` /
        `"Aborted: <reason>"` contract is asserted on Claude,
        OpenCode, Cursor, and Codex live binaries — not just
        Claude. Evidence:
        `ai-ide-cli/e2e/invoke_abort_e2e_test.ts`.
  - [x] Cross-runtime `onToolUseObserved` symmetry (FR-L16): one
        scenario per runtime in the Claude / OpenCode / Codex
        triple invokes a tool-emitting prompt under
        `permissionMode: "bypassPermissions"` in a
        `Deno.makeTempDir()` cwd and asserts the observer fires
        with non-empty `id`, `name`, and a `runtime` field
        matching the dispatching adapter. Cursor is excluded —
        covered by the dedicated FR-L30 test
        (`cursor_typed_stream_e2e_test.ts`). Evidence:
        `ai-ide-cli/e2e/tool_use_observed_e2e_test.ts`.
  - [x] `allowedTools` / `disallowedTools` argv-propagation
        smoke on Claude (FR-L24): `allowedTools: ["Read"]` +
        `disallowedTools: ["WebSearch"]` plus a one-word prompt
        complete without a flag-parse error from the binary,
        confirming the typed fields reach `--allowedTools` /
        `--disallowedTools` argv intact. Behavioural blocking
        depends on `--permission-mode` and Claude's internal
        policy and is deliberately NOT asserted (Claude-CLI
        concern, not an adapter concern; covered in unit tests
        of `runtime/tool-filter.ts`). Evidence:
        `ai-ide-cli/e2e/tool_filter_e2e_test.ts`.
  - [x] Runtime-neutral lifecycle hooks (FR-L17) on the live
        binary of every adapter: one short prompt per runtime
        with `hooks: { onInit, onResult }` asserts that
        `onInit` fires with the correct `info.runtime` and
        `onResult` fires exactly once with a defined
        `CliRunOutput`. Evidence:
        `ai-ide-cli/e2e/lifecycle_hooks_e2e_test.ts`.
  - [x] Typed `reasoningEffort` argv-propagation smoke
        (FR-L25) on Claude / Codex: `reasoningEffort: "low"`
        produces `--effort low` (Claude) /
        `--config model_reasoning_effort="low"` (Codex) that
        the binary accepts without flag-parse / unknown-config
        error. OpenCode is excluded (provider-specific
        `--variant` may lack a `low` configuration on a fresh
        install — argv propagation is unit-tested instead);
        Cursor is excluded (capability is `false`). Evidence:
        `ai-ide-cli/e2e/reasoning_effort_e2e_test.ts`.

### 3.32 FR-L33: Sync `PWD` Env Var With Subprocess `cwd`

- **Description:** Every adapter spawn site that accepts `cwd` routes
  the subprocess `env` through `withSyncedPWD(env, cwd)` from
  `runtime/env-cwd-sync.ts`. The helper returns a new env with
  `PWD = resolve(cwd)` whenever `cwd` is supplied and the caller did
  not pre-populate `env.PWD`. When `cwd` is absent, `env` is returned
  unchanged (inherited `PWD` is correct by definition). When the
  caller explicitly passed `env.PWD`, caller intent wins. Pure: never
  mutates the input env, never throws.
- **Motivation:** `Deno.Command({cwd, env})` updates the kernel-level
  cwd via `chdir(2)` but leaves `env.PWD` inherited from the parent
  process. Tools inside spawned IDE binaries that resolve relative
  paths against `$PWD` (instead of `getcwd(2)`) then operate on the
  wrong directory. In `@korchasa/flowai-workflow` runs this surfaces
  as cross-worktree file leaks: the engine spawns opencode with
  `cwd = <per-run worktree>` while `PWD = <consumer repo root>` flows
  in from the user shell. opencode's file-write tools resolve against
  `$PWD` and write into the consumer repo; `git add && git commit`
  (which uses `getcwd(2)`) operates on the worktree. The FR-E50 leak
  guardrail then fires on diverged state. POSIX leaves `$PWD` ↔
  kernel-cwd consistency to the shell — anyone calling `posix_spawn`
  must keep them in sync explicitly.
- **Scenario:** A consumer invokes any adapter with
  `opts.cwd = "/some/worktree"` and no `opts.env.PWD`. The spawned
  child process observes `PWD=/some/worktree` (absolute, even if
  `opts.cwd` was relative). If the consumer instead passes
  `opts.env.PWD = "/explicit/override"`, the child observes that
  exact value. If the consumer passes no `cwd`, no `PWD` is injected.
- **Acceptance:**
  - [x] `runtime/env-cwd-sync.ts` exports
        `withSyncedPWD(env, cwd): env` with the four documented
        branches (cwd undefined → no-op; env.PWD set → no-op;
        env undefined + cwd set → `{PWD}`; env set + cwd set →
        merged). Evidence: `// FR-L33` traceability comment above
        the export.
  - [x] Every `new Deno.Command(...)` site that takes `cwd` in the
        adapter dirs (`claude/`, `opencode/`, `codex/`, `cursor/`)
        and the runtime dispatchers (`runtime/claude-adapter.ts`,
        `runtime/opencode-adapter.ts`, `runtime/codex-adapter.ts`)
        routes `env` through `withSyncedPWD`. Evidence: `// FR-L33`
        traceability comments at every call site.
  - [x] `runtime/env-cwd-sync_test.ts` covers all four branches
        plus a relative-cwd → absolute-PWD case, an integration
        smoke that spawns `bash -c 'echo "$PWD"'` and asserts the
        child observes the resolved tmpDir. Evidence:
        `ai-ide-cli/runtime/env-cwd-sync_test.ts`.

### 3.33 FR-L34: Auth-Probe Gate For E2E Suite

- **Description:** `e2eEnabled(runtime)` runs an authentication probe
  after the binary-presence check. The probe issues a one-shot
  `adapter.invoke({ taskPrompt: "Reply with exactly the word: ok",
  timeoutSeconds: 25, ... })` and scans the JSON-serialized
  `CliRunOutput` for known auth-failure substrings (`"not logged in"`,
  `"please run /login"`, `"invalid api key"`, `"401 unauthorized"`,
  …). On match the probe **throws** a loud `Error` carrying the
  runtime, matched pattern, and a 400-byte truncated payload. The
  throw propagates through `e2eEnabled` (and therefore
  `resolveEnabledMap`), failing every test file at top-level await
  time. Probe result is cached per runtime for the lifetime of the
  Deno process so the four-runtime fan-out in
  `resolveEnabledMap` pays the cost at most once per runtime.
- **Motivation:** Before FR-L34 the e2e gate proved only that the
  binary existed on PATH. An installed-but-unauthenticated CLI (no
  OAuth login, no API key) returned an error message inside the
  normal `CliRunOutput.result` envelope (e.g. Claude
  `"Not logged in · Please run /login"`); session-contract tests
  treated it as a valid response, so 9 of 11 scenarios passed
  spuriously while only the two that asserted on assistant text
  failed — a textbook false-positive layout that hid real
  regressions. The auth-probe makes "not logged in" a single,
  loud, actionable error per runtime instead of a noisy mix.
- **Scope:** E2E does not run in CI (the soak workflow
  `.github/workflows/ci-e2e.yml` was removed in the same change).
  Manual `workflow_dispatch` via `.github/workflows/e2e.yml`
  remains for ad-hoc runs from a repo with API key secrets
  configured. Locally, every `deno task e2e` / `deno task
  e2e:<runtime>` invocation depends on a logged-in CLI on the
  developer machine.
- **Acceptance:**
  - [x] `e2e/_auth.ts` exports `assertAuthenticated(runtime)` —
        cached per runtime via `Map<RuntimeId, Promise<void>>`,
        runs a one-shot `adapter.invoke("Reply with: ok")` with a
        25 s `timeoutSeconds` plus a 30 s belt-and-suspenders
        `AbortSignal.timeout`, then JSON-stringifies and
        lowercases the result for substring scan against
        `AUTH_FAIL_PATTERNS`. Evidence: `// FR-L34` traceability
        comment above the `assertAuthenticated` export.
  - [x] `AUTH_FAIL_PATTERNS` covers Claude / OpenCode / Codex
        common auth-failure phrasings (`"not logged in"`,
        `"please run /login"`, `"please run \`<cli> login\`"`,
        `"invalid api key"`, `"missing api key"`,
        `"no api key"`, `"authentication failed"`,
        `"401 unauthorized"`, `"unauthorized"`,
        `"api key not found"`). Evidence:
        `ai-ide-cli/e2e/_auth.ts`.
  - [x] `e2eEnabled(runtime)` invokes `assertAuthenticated` after
        the binary probe passes; on auth failure the throw
        propagates through `resolveEnabledMap` (top-level await
        in every `*_e2e_test.ts` test file), so a missing login
        fails the suite at load time instead of producing dozens
        of spurious assertion failures. Evidence:
        `ai-ide-cli/e2e/_helpers.ts`.
  - [x] `_resetAuthProbeCache()` exported for unit-test
        isolation. Evidence: `ai-ide-cli/e2e/_auth.ts`.
  - [x] `.github/workflows/ci-e2e.yml` removed (CI no longer
        runs e2e on PR/push). Evidence:
        `ai-ide-cli/.github/workflows/` listing.

### 3.34 FR-L35: Generic Per-Invocation MCP-Server Registration

- **Description:** Typed `mcpServers?: McpServers` field on
  `RuntimeInvokeOptions` and `RuntimeSessionOptions` that registers a
  custom MCP server for the duration of a single `invoke()` /
  `openSession()` call. Consumers describe servers in a
  runtime-neutral discriminated union (`stdio` / `http`); each
  adapter renders the spec into its native plumbing —
  `--mcp-config <tmp.json>` (Claude), `OPENCODE_CONFIG_CONTENT` env
  var (OpenCode), repeated `-c mcp_servers.<name>.*` overrides
  (Codex), warn-and-ignore (Cursor). Mirrors the
  permissionMode / allowedTools / reasoningEffort / settingSources
  pattern (one shared validator, one capability flag, one warn-once
  on unsupported runtimes). Restores the transport layer ADR-0002
  anticipated when it pushed HITL **semantics** out of scope while
  leaving the transport for a follow-up.
- **Motivation:** Today consumers must hand-craft argv / env per
  runtime to register an MCP server, duplicating wire knowledge the
  library already owns. Codex has no path at all because
  `ExtraArgsMap = Record<string, string|null>` is single-valued and
  cannot express N×2 repeated `--config` keys for N servers. The
  HITL migration in ADR-0002 explicitly listed `mcpServers` as the
  required transport for non-Claude runtimes; this FR delivers it.
- **Scenario:** A consumer of `@korchasa/flowai-workflow` ships its
  own MCP server (e.g. a HITL question-answering server) and wants
  every adapter to register that server for one invocation only,
  without leaking MCP plumbing into the consumer code path. The
  consumer passes `mcpServers: { "hitl": { type: "stdio", command:
  "deno", args: ["run", "-A", "./hitl-mcp.ts"] } }` and the library
  routes the config to the right native mechanism, cleans up any
  tmp file in `finally`, and rejects HTTP servers on Codex
  synchronously rather than silently dropping them.
- **Acceptance:**
  - [x] `runtime/mcp-injection.ts` exports `McpServerSpec`
        discriminated union (`McpStdioServer | McpHttpServer`),
        `McpServers = Record<string, McpServerSpec>`,
        `validateMcpServers(runtime, opts)` synchronous validator
        (rejects empty record, blank server name, empty
        `command` / `url`, unknown `type`, and
        `extraArgs` / `env` collision per runtime), and
        `renderClaudeMcpServers(servers)` /
        `buildOpenCodeConfigContent(servers)` /
        `buildCodexMcpServersArgs(servers)` per-runtime renderers
        (each handles both stdio and http transports). Evidence:
        `// FR-L35` traceability comment above each public symbol.
  - [x] `RuntimeCapabilities.mcpInjection: boolean` declared on every
        adapter — Claude / OpenCode / Codex `true`; Cursor
        `false`. Evidence: `// FR-L35` comment on every adapter's
        `capabilities` literal.
  - [x] `RuntimeInvokeOptions.mcpServers?: McpServers` and
        `RuntimeSessionOptions.mcpServers?: McpServers` accepted on
        every adapter. Evidence: `// FR-L35` comment on the field
        JSDoc in `runtime/adapter-types.ts` and
        `runtime/session-types.ts`.
  - [x] Claude `invoke` and `openSession` write the spec to a
        temp file under
        `Deno.makeTempDir({prefix:"claude-mcp-"})`, emit
        `--mcp-config <path>` exactly once, and delete the temp
        file in `finally` on success / retry / abort / crash
        paths. Optional `strictMcpConfig: true` additionally emits
        `--strict-mcp-config` so the CLI ignores `~/.claude.json`
        and the project's `.mcp.json`. Both `--mcp-config` and
        `--strict-mcp-config` are added to
        `CLAUDE_INTENTIONALLY_OPEN_FLAGS` (NOT extended into
        `CLAUDE_RESERVED_FLAGS` — same pattern as FR-L24 /
        FR-L25); legacy
        `extraArgs: { "--mcp-config": "..." }` keeps working when
        `mcpServers` is unset; collision throws synchronously via
        the shared validator. Evidence: `// FR-L35` comment at
        every emission site (`claude/process.ts`,
        `claude/session.ts`, `claude/mcp.ts`).
  - [x] OpenCode `invoke` and `openSession` serialize the spec into
        the `OPENCODE_CONFIG_CONTENT` env var using OpenCode's
        native shape:
        - stdio: `{mcp:{<name>:{type:"local", command:[…],
          environment?, enabled:true}}}` (field name is
          `environment`, not `env`; `command` is an array, not a
          single string)
        - http: `{mcp:{<name>:{type:"remote", url, headers?,
          enabled:true}}}`
        Per-upstream merge semantics apply — the env var is one
        layer in OpenCode's config-precedence chain (global →
        project → `OPENCODE_CONFIG_CONTENT` → `OPENCODE_CONFIG`),
        same-named entries override on conflict but siblings
        survive. Collision with non-empty caller-provided
        `env.OPENCODE_CONFIG_CONTENT` throws synchronously
        (empty-string is treated as "not set" and overwritten).
        Evidence: `// FR-L35` comment at every emission site
        (`opencode/process.ts`, `opencode/session.ts`).
  - [x] Codex `invoke` and `openSession` emit `--config
        mcp_servers.<name>.*` overrides for both transports
        (codex-cli ≥ 0.124):
        - stdio: `mcp_servers.<name>.command="<cmd>"`,
          `.args=[…]`, and `.env={…}` when `env` set
        - http: `mcp_servers.<name>.url="<url>"`,
          `.http_headers={…}` when `headers` set
        TOML inline-table escaping handles env values containing
        newlines, equals signs, double quotes, and backslashes
        via `JSON.stringify`. Evidence: `// FR-L35` comment at
        every emission site (`codex/argv.ts`, `codex/session.ts`).
  - [x] Cursor accepts the field, validates it, and emits exactly
        one `console.warn` on first set-value occurrence per
        process; subsequent calls stay silent. Test reset via
        exported `_resetMcpInjectionWarning`. Evidence:
        `// FR-L35` comment at the warn-once site
        (`runtime/cursor-adapter.ts`).
  - [x] All public types (`McpServerSpec`, `McpStdioServer`,
        `McpHttpServer`, `McpServers`) re-exported from `mod.ts`.
        Evidence: `deno publish --dry-run` passes the
        `private-type-ref` and `missing-jsdoc` checks against
        the new surface (`deno task check` runs the dry-run last).

### 3.35 FR-L36: Stream-Stall Detector For OpenCode

- **Description:** Per-invocation watchdog inside
  `invokeOpenCodeCli` that kills the OpenCode subprocess and
  surfaces a typed error when the `--format json` event stream
  stays silent for longer than a configured idle threshold while
  the process is still alive. Complements the existing
  upstream-fatal detector (FR-L34's sibling, `process_upstream_fatal_test.ts`):
  the upstream-fatal path covers explicit HTTP 4xx codes the CLI
  logs internally; the stall path covers the silent-hang case
  where the upstream provider holds an HTTPS connection open with
  no data flowing and OpenCode emits no JSON events to stdout. New
  options: `streamStallTimeoutSeconds?: number` on
  `RuntimeInvokeOptions` (default `120`); `0` disables the
  watchdog. Surfaced as
  `error: "OpenCode aborted on stream stall: no events for <N>s"`
  with `error_category: "stream_stall"` propagated through the
  agent layer.
- **Motivation:** Observed 2026-05-10 in production: opencode
  pid 21302 held an `ESTABLISHED` TCP socket to `api.z.ai:443`
  for 11+ minutes with no data flowing, no `--format json`
  event emitted, no log line written. The flowai-workflow loop
  appeared frozen until the 30-minute `timeout_seconds`
  wall-clock SIGTERM fired. With node-level retries and
  multi-stage pipelines, a single stall costs the operator hours
  of wall-clock idle. The existing upstream-fatal detector does
  not fire because no HTTP 4xx is logged — the upstream simply
  refuses to send the response body. The wall-clock timeout is
  too coarse (designed for whole-turn budget, not stream
  health) and is silenced as `cli_crash` rather than a typed
  signal that consumers can branch on.
- **Scenario:** A consumer invokes `invokeOpenCodeCli` with
  `streamStallTimeoutSeconds: 90`. OpenCode emits one
  `step_start` event at `t=2s`, then the upstream provider
  stalls. At `t=92s` the watchdog observes 90 seconds of
  inactivity, sends `SIGTERM`, captures whatever partial output
  was buffered, and returns `{ error: "OpenCode aborted on
  stream stall: no events for 90s", error_category:
  "stream_stall" }`. The consumer (e.g. `flowai-workflow`)
  inspects `error_category`, decides retries are pointless
  while the upstream is unresponsive, and surfaces the failure
  to the user instead of silently retrying.
- **Acceptance:**
  - [x] `RuntimeInvokeOptions.streamStallTimeoutSeconds?: number`
        with default `120` (must be a positive integer or
        explicit `0` to disable). `validateRuntimeOptions` (or
        equivalent shared validator) rejects negative / NaN /
        non-integer with a synchronous error. Evidence:
        `// FR-L36` comment on the field JSDoc in
        `runtime/adapter-types.ts`.
  - [x] `invokeOpenCodeCli` runs a per-invocation watchdog
        timer alongside the `detectorTask` upstream-fatal log
        tailer. The timer resets on every **successfully parsed
        NDJSON line** delivered to `handleEvent` (raw bytes,
        whitespace, and JSON-parse failures do NOT reset — they
        cannot prove the upstream is alive). Timer expiry sends
        `SIGTERM` to the OpenCode subprocess via the same path
        used by the upstream-fatal detector and the wall-clock
        timeout, then returns
        `{ error: "OpenCode aborted on stream stall: no events
        for <N>s", error_category: "stream_stall" }` from the
        catch branch in `process.ts`. Evidence: `// FR-L36`
        comment at the timer initialisation, the reset point,
        and the SIGTERM site (`opencode/process.ts`).
  - [x] The stall path takes precedence over the wall-clock
        `timeoutSeconds` only when `streamStallTimeoutSeconds <
        timeoutSeconds`. With default values
        (`streamStallTimeoutSeconds: 120`, `timeoutSeconds:
        1800`) the stall path always wins for genuinely stuck
        upstreams. With `streamStallTimeoutSeconds >= timeoutSeconds`
        the wall-clock timeout fires first and surfaces as
        `OpenCode timed out` (no `error_category` set). With
        `streamStallTimeoutSeconds: 0` the watchdog is disabled
        and behaviour matches FR-L36 absence. Evidence:
        in-source comment + dedicated precedence test.
  - [x] The watchdog timer is cleared in a `finally` block
        regardless of exit path (success, error, abort, denial)
        so successful invocations do not leak `setTimeout`
        handles. Evidence: `Deno.test` op-leak sanitizer does
        not flag the unit tests.
  - [x] `error_category: "stream_stall"` is a typed string
        literal exported from a shared module (e.g.
        `runtime/error-types.ts`) and re-exported from `mod.ts`,
        so downstream consumers (`flowai-workflow`'s
        `agent.ts`) can branch on it without string
        comparison. Evidence: `// FR-L36` traceability comment.
  - [x] Tests in `opencode/process_stream_stall_test.ts`
        following the `process_upstream_fatal_test.ts` pattern
        cover:
        (a) stall fires after the configured threshold and
        surfaces the typed error with elapsed wall-clock time
        no earlier than `threshold` and no later than
        `threshold + 5s`;
        (b) `maxRetries > 1` does not retry after a stall
        (single spawn, fast failure — consumer-side decision,
        but the adapter MUST surface the typed category so the
        consumer can decide);
        (c) `streamStallTimeoutSeconds: 0` disables the
        watchdog (process runs until `timeoutSeconds`);
        (d) genuine activity (a `step_start` event every 30s
        of a 5-minute spawn with `streamStallTimeoutSeconds:
        90`) does NOT trigger the stall — every event resets
        the timer.
  - [x] No retroactive change to existing call sites: callers
        that don't pass `streamStallTimeoutSeconds` get the
        `120s` default; the field is optional everywhere.
        Evidence: `process_test.ts` and
        `process_upstream_fatal_test.ts` continue to pass
        without modification.

### 3.36 FR-L37: Runtime Error Analysis

- **Description:** Pure runtime-neutral analyzer for captured CLI runtime
  failure signals. It classifies stdout / stderr / event / log /
  error-string fragments into conservative kinds (`quota`, `rate_limit`,
  `context_window`, `token_budget`, `auth`, `policy`, `plan_limit`,
  `runtime_error`) with optional HTTP status, provider code, reset timestamp,
  retry-after seconds, message, source, runtime, and confidence.
  `RuntimeInvokeResult.runtime_error?: RuntimeErrorAnalysis` surfaces
  analyzer output only where an adapter has reliable runtime-failure
  evidence. Known subtypes are precise; otherwise adapters may return
  `kind: "runtime_error"` after they already know the failure came from the
  runtime.
- **Tasks:** [runtime-error-handling](tasks/2026/05/runtime-error-handling.md), [acp-reliability-parity](tasks/2026/06/acp-reliability-parity.md), [acp-followups](tasks/2026/06/acp-followups.md)
- **Motivation:** Runtime CLIs surface quota, rate, context-window, and
  provider-plan states through incompatible channels. OpenCode logs upstream
  HTTP 401 / 402 / 403 / 429 internally; Cursor emits Free-plan named-model
  failures on stderr before a terminal `result` event. Consumers need a
  tested classifier before adapter wiring can safely expose structured
  runtime-error data without brittle string matching.
- **Scenario:** A capture harness feeds an OpenCode log line containing
  `statusCode:429` and `Usage limit reached ... reset at ...` into
  `analyzeRuntimeErrorSignal({runtime:"opencode", source:"log", text})`.
  The analyzer returns `{kind:"quota", statusCode:429, resetAt:..., ...}`.
  A non-error line such as watchdog configuration prose returns `undefined`.
  When OpenCode's upstream-fatal detector observes the same provider failure
  during `invokeOpenCodeCli`, the adapter preserves its existing
  human-readable `error` string and also returns `runtime_error` with the
  structured facts. Cursor Free-plan named-model stderr returns
  `{kind:"plan_limit", runtime:"cursor", source:"stderr", ...}`; unknown
  Cursor process stderr returns `{kind:"runtime_error", confidence:"low",
  ...}`.
- **Acceptance:**
  - [x] `runtime/runtime-error-analysis.ts` exports
        `analyzeRuntimeErrorSignal`, `RuntimeErrorAnalysis`,
        `RuntimeErrorAnalysisInput`, `RuntimeErrorKind`,
        `RuntimeErrorSource`, and `RuntimeErrorConfidence`.
        Evidence: `// FR-L37` comments above exported symbols.
  - [x] Analyzer is pure: no subprocess spawn, file reads/writes, environment
        mutation, or adapter invocation. Malformed events and ambiguous
        non-error text return `undefined` instead of throwing. When an adapter
        sets `assumeRuntimeError`, unclassified text returns
        `kind:"runtime_error"`. Tests:
        `runtime/runtime-error-analysis_test.ts::runtime error analyzer
        tolerates malformed event payloads`,
        `runtime/runtime-error-analysis_test.ts::runtime error analyzer
        returns generic error when adapter confirms failure`.
  - [x] Fixtures classify OpenCode HTTP 401 / 402 / 403 / 429 log lines,
        reset hints, generic context-window messages, token-budget messages,
        auth / policy / rate cases, Cursor Free-plan named-model stderr,
        generic runtime-error fallback, and non-error false positives. Tests:
        `runtime/runtime-error-analysis_test.ts::known runtime error fixtures
        classify deterministically`,
        `runtime/runtime-error-analysis_test.ts::non-error text is not
        classified without adapter confirmation`.
  - [x] `RuntimeInvokeResult.runtime_error?: RuntimeErrorAnalysis` is an
        additive public field. OpenCode upstream-fatal HTTP 401 / 402 / 403 /
        429 log detections populate it without changing the existing
        human-readable `error` string. Tests:
        `opencode/process_upstream_fatal_test.ts::invokeOpenCodeCli —
        detects upstream 429 in opencode log and surfaces verbatim message`,
        `opencode/process_upstream_fatal_test.ts::invokeOpenCodeCli —
        upstream 401 surfaces auth runtime_error`,
        `opencode/process_upstream_fatal_test.ts::invokeOpenCodeCli —
        upstream-fatal error short-circuits the maxRetries loop`.
  - [x] Cursor stderr failures populate `runtime_error`: Free-plan
        named-model restriction maps to `plan_limit`; unrecognized stderr
        maps to generic `runtime_error`. Tests:
        `cursor/process_test.ts::invokeCursorCli — plan-limited named models
        surface typed runtime_error`,
        `cursor/process_test.ts::invokeCursorCli — unknown process failures
        surface generic runtime_error`.
  - [x] OpenCode upstream-fatal detector preserves provider code when present
        while keeping the existing `{statusCode, message}` shape compatible
        through an optional `providerCode` field. Test:
        `opencode/upstream-error-detector_test.ts::detectUpstreamFatalInLine
        — 429 with usage-limit message`.
  - [x] Adapter integration remains deliberately narrow: stream stalls keep
        `error_category: "stream_stall"` with no `runtime_error`, non-fatal
        HTTP 503 log lines stay unclassified, and Claude / Cursor / Codex
        plain success-path text is not classified without adapter-confirmed
        failure evidence. Evidence: SDS "Runtime Error Analysis".
  - [x] Opt-in e2e capture harness is gated by `E2E=1`, uses temp `HOME` /
        log dirs, and never tries to exhaust quotas or rate limits. Test:
        `e2e/runtime_error_analysis_e2e_test.ts::runtime error analysis
        probes are gated`.
  - [x] Root public API and runtime sub-path entries re-export analyzer
        function / types needed by `RuntimeInvokeResult.runtime_error`.
        Evidence: `deno doc --lint mod.ts`,
        `deno doc --lint runtime/index.ts`,
        `deno doc --lint runtime/types.ts`; `deno task check` publish
        dry-run passes `missing-jsdoc` / `private-type-ref`.
  - [x] Adapter integration boundary — ACP transport: `invokeViaAcp`
        funnels three distinct failure surfaces through
        `analyzeRuntimeErrorSignal`: (a) `AcpRpcError` envelope message
        (source `"error_string"`, `assumeRuntimeError: true`); (b)
        `PromptResponse.stopReason` mapped to `{max_tokens →
        token_budget, max_turn_requests → runtime_error (medium),
        refusal → policy (high), end_turn → none, cancelled → none,
        unknown → runtime_error (low)}`; (c) stderr tail (source
        `"stderr"`) as fallback. Precedence: RPC analysis wins unless
        its kind is generic `runtime_error` AND the stderr classifier
        produces a narrower kind. Tests:
        `runtime/acp/error_analysis_test.ts::AcpRpcError surfaces
        runtime_error.kind on rpc failure path — rate_limit`,
        `runtime/acp/error_analysis_test.ts::stopReason maps to
        runtime_error.kind table — max_tokens → token_budget`,
        `runtime/acp/error_analysis_test.ts::stderr tail used as
        fallback runtime_error source when RPC has no classifiable
        text`,
        `runtime/acp/error_analysis_test.ts::RPC analysis wins over
        stderr when both are classifiable (precedence)`.
  - [x] `AcpRpcError.message` carries the envelope's `error.data`
        (`data.details` when present, else the string / JSON form), so a
        front's generic `-32603 Internal error` still names the cause.
        Test: `runtime/acp/client_test.ts::AcpRpcError message carries
        the error data details`.

### 3.37 FR-L39: ACP Transport (Claude + Codex + OpenCode pilots)

- **Description:** Opt-in alternate transport that routes
  `RuntimeAdapter.invoke` / `openSession` through the Agent Client
  Protocol (https://agentclientprotocol.com) JSON-RPC stdio interface
  instead of the per-runtime CLI subprocess wrapper. Three pilots
  validated end-to-end against real binaries: Claude
  (`@agentclientprotocol/claude-agent-acp`), Codex
  (`@agentclientprotocol/codex-acp`), and OpenCode (`opencode acp`
  subcommand of the locally-installed binary). Cursor entry
  (`cursor-agent acp`) is pinned in `runtime/acp/fronts.ts` but
  flagged `pilot: false` until its local IDE binary becomes part
  of the validation matrix.
- **Tasks:** [acp-transport-poc](tasks/2026/05/acp-transport-poc.md), [acp-surface-parity](tasks/2026/06/acp-surface-parity.md), [acp-reliability-parity](tasks/2026/06/acp-reliability-parity.md), [acp-followups](tasks/2026/06/acp-followups.md), [acp-parity-closeouts](tasks/2026/06/acp-parity-closeouts.md), [acp-unsupported-option-error](tasks/2026/06/acp-unsupported-option-error.md), [acp-available-commands-discovery](tasks/2026/06/acp-available-commands-discovery.md)
- **Motivation:** Quantify whether one universal transport can replace
  four hand-rolled subprocess wrappers (PoC tracked under
  `documents/tasks/2026/05/acp-transport-poc.md`). Public contract
  stays unchanged; default `transport` is still CLI.
- **Acceptance:**
  - [x] `transport?: "cli" | "acp"` lives on `RuntimeInvokeOptions` and
        `RuntimeSessionOptions`; default behaviour is unchanged when
        unset.
        Test: `runtime/transport_option_test.ts::transport: 'acp' dispatches Claude through the ACP adapter`.
  - [x] Per-runtime adapters dispatch to `runtime/acp/adapter.ts` when
        `transport === "acp"`. Non-piloted runtimes surface
        `{error: "acp(<runtime>): … not piloted yet …"}` instead of
        spawning a front.
        Test: `runtime/transport_option_test.ts::transport: 'acp' rejects non-pilot runtimes (cursor — needs local IDE)`.
  - [x] Hand-rolled JSON-RPC 2.0 stdio client in
        `runtime/acp/client.ts` — no `npm:@agentclientprotocol/sdk`
        dependency; routes responses by id, surfaces notifications via
        an async iterable, answers inbound requests via a supplied
        handler.
        Test: `runtime/acp/client_test.ts::AcpStdioClient routes responses by id`.
  - [x] Launcher registry `runtime/acp/fronts.ts` wires Claude to
        `@agentclientprotocol/claude-agent-acp` and Codex to
        `@agentclientprotocol/codex-acp` (FR-L46 versions; both
        `pilot: true`, no `npx`: Claude via `deno run --no-config` on the
        adapter's package bin, Codex via `deno run` on a bundled entry
        module); OpenCode
        delegates to the locally-installed
        `opencode acp` binary (`pilot: true`); Cursor entry
        (`cursor-agent acp`) stays `pilot: false`.
        Test: `runtime/acp/fronts_test.ts::Claude front runs the adapter package bin outside any deno.json`.
  - [x] The Claude front starts as a JSR consumer runs it — without this
        repository's lock, whatever the adapter's `exports` map holds
        (0.103.0+ dropped `./*`, which broke the former deep import of
        `dist/index.js` with `ERR_PACKAGE_PATH_NOT_EXPORTED`).
        Test: `e2e/acp_claude_front_start_e2e_test.ts::e2e acp/claude front starts without this repository's lock`.
  - [x] The Deno CLI that runs the npm fronts is `Deno.execPath()` only
        when that path IS a Deno CLI (`deno`, `deno.exe`); inside a
        `deno compile` consumer it is the bare `deno`, resolved on PATH
        by the spawner (`resolveDenoCli`). A missing `deno` fails
        `spawnClient` with an error naming the runtime, the executable
        and the remedy instead of `os error 2`.
        Tests: `runtime/acp/fronts_test.ts::resolveDenoCli falls back to the bare \`deno\` for a compiled consumer`,
        `runtime/acp/handshake_test.ts::spawnClient names the missing executable instead of \`os error 2\``.
  - [x] Pure mappers in `runtime/acp/mapping.ts` translate
        `cwd` / `mcpServers` / `permissionMode` / `reasoningEffort` /
        `model` into `initialize` / `session/new` /
        `session/set_mode` / `session/set_config_option` calls. ACP-lossy
        fields (`allowedTools`, `disallowedTools`, `settingSources`,
        `systemPrompt`) surfaced as structured `degradedOptions`
        diagnostics routed through `onCallbackError` (FR-L32).
        Test: `runtime/acp/mapping_test.ts::buildSessionNewParams renders stdio mcpServers as name/env array`.
  - [x] `clientCapabilities.fs = {readTextFile: false, writeTextFile: false}`
        and `clientCapabilities.terminal = false`. Inbound
        `session/request_permission` answered with the first
        `reject_once` / `reject_always` option by default, or routed
        through `OnRuntimeToolUseObservedCallback` with allow/deny
        collapse when supplied (ADR-0002 preserved).
        Test: `runtime/acp/permissions_test.ts::request_permission denies by default when no callback supplied`.
  - [x] Adapter implementation `runtime/acp/adapter.ts` exposes
        `invokeViaAcp` + `openSessionViaAcp`; registers the spawned
        front with the caller-supplied `ProcessRegistry` so `killAll()`
        reaps it on shutdown.
        Test: `runtime/acp/adapter_test.ts::invokeViaAcp drives initialize → session/new → session/prompt to a result`.
  - [x] Real-binary smoke against
        `@agentclientprotocol/claude-agent-acp` (gated by `E2E=1` +
        claude auth probe, FR-L31 / FR-L34): one trivial prompt
        completes with `is_error === false` and reply contains `"ok"`.
        Evidence: `e2e/acp_claude_smoke_e2e_test.ts::e2e acp/claude/transport=acp returns ok`.
  - [x] Real-binary smoke against `@agentclientprotocol/codex-acp` (gated
        on `E2E=1` + `OPENAI_API_KEY` OR codex auth probe;
        `model: "gpt-5.6-luna"` + `reasoningEffort: "low"` pinned via
        `session/set_config_option` to fit the e2e ceiling): one
        trivial prompt completes with `is_error === false` and reply
        contains `"ok"`.
        Evidence: `e2e/acp_codex_smoke_e2e_test.ts::e2e acp/codex/transport=acp returns ok`.
  - [x] Real-binary smoke against `opencode acp` (gated on `E2E=1` +
        `opencode` on PATH + opencode auth probe; `model:
        "openai/gpt-5.6-luna-fast"` pinned via
        `session/set_config_option` because opencode's default model
        is user-configurable and may suppress
        `agent_message_chunk` for trivial prompts): one trivial
        prompt completes with `is_error === false` and reply
        contains `"ok"`.
        Evidence: `e2e/acp_opencode_smoke_e2e_test.ts::e2e acp/opencode/transport=acp returns ok`.
  - [x] `deno publish --dry-run` keeps passing — no ACP JSON-RPC types
        leak into `mod.ts` / sub-path entries.
        Evidence: `deno task check`.
  - [x] `RuntimeAdapter.capabilitiesFor?(transport): RuntimeCapabilities`
        scopes capability advertisement to the selected transport:
        every pilot (claude, codex, opencode) downgrades `transcript`,
        `toolFilter`, and `capabilityInventory` to
        `false` on `"acp"` while preserving `permissionMode`,
        `toolUseObservation`, `session`, `reasoningEffort`,
        `mcpInjection`, and `sessionFidelity: "native"`. `"cli"`
        delegates to the static `capabilities` baseline byte-for-byte.
        Cursor stays `pilot: false` and throws on `"acp"` with a
        "not piloted yet" message symmetric to
        `invoke`/`openSession`.
        Test: `runtime/transport_capabilities_test.ts`.
  - [x] `TransportOption` type alias (`"cli" | "acp"`) is the single
        canonical home for the transport literal and is re-exported
        from `mod.ts` so `RuntimeAdapter.capabilitiesFor` is JSR
        slow-types clean. Evidence: `deno publish --dry-run`.
  - [x] `invokeViaAcp` honours `maxRetries` / `retryDelaySeconds` with
        exponential backoff (multiplier 2.0) symmetric to the CLI
        invokers. Retries iff (`runtime_error.kind ∈ {rate_limit,
        quota, runtime_error}`) OR (JSON-RPC -32603 wire code
        normalised to generic `runtime_error`) OR (unclassified
        spawn / drain exception). `auth` / `policy` /
        `context_window` / `token_budget` / `plan_limit` are
        terminal. Each retry spawns a fresh `AcpStdioClient` and
        disposes the previous one before the next iteration —
        registry size returns to zero after the loop exits.
        `maxRetries: 0` (default) preserves single-shot semantics
        and the legacy error-string shape. Retry sleep is abortable
        via `opts.signal`; abort during sleep returns
        `error: "Aborted: <reason>"` with no further attempts
        (mirrors FR-L15).
        Tests:
        `runtime/acp/retry_test.ts::invokeViaAcp retries on
        rate_limit and succeeds on second attempt`,
        `runtime/acp/retry_test.ts::invokeViaAcp does NOT retry on
        auth — terminal classifier output`,
        `runtime/acp/retry_test.ts::invokeViaAcp retries on JSON-RPC
        -32603 internal error`,
        `runtime/acp/retry_test.ts::maxRetries 0 produces
        single-attempt error string identical to PoC shape`,
        `runtime/acp/retry_test.ts::retry sleep is abortable via
        external signal`.
  - [x] `transport: "acp"` adapters throw `AcpUnsupportedOptionError`
        synchronously at entry (before any front spawns) when the
        caller sets any field from `ACP_UNSUPPORTED_INVOKE_OPTIONS` /
        `ACP_UNSUPPORTED_SESSION_OPTIONS` — silent-drop options the
        wire cannot carry (`resumeSessionId`, `strictMcpConfig`,
        `extraArgs`, `agent`, `systemPromptFile`,
        `streamStallTimeoutSeconds`, `streamLogPath`, `verbosity`,
        `onOutput`). The error carries `runtime` + `fields[]`; the
        throw precedes the lossy `collectDegradedOptions` warn path,
        which stays unchanged for `allowedTools` / `disallowedTools` /
        `settingSources` / `systemPrompt`.
        Test: `runtime/acp/adapter_test.ts::invokeViaAcp throws AcpUnsupportedOptionError when resumeSessionId is set`.

### 3.38 FR-L40: Unified `stream.log` Format Across Runtimes

- **Description:** Every runtime adapter (Claude, OpenCode, Cursor, Codex)
  writes `stream.log` lines as `[HH:MM:SS] ` followed by the adapter's own
  one-line formatted summary. OpenCode previously dumped raw NDJSON;
  Codex and Cursor previously emitted formatted summaries without
  timestamps. Runtime-specific event-shape knowledge stays in each
  adapter's `format<Runtime>EventForOutput`; only the timestamp wrapper
  is shared.
- **Scenario:** A consumer (e.g. `@korchasa/flowai-workflow`) reads
  `stream.log` for any of the four runtimes as a human-readable trail
  without runtime-specific parsing or per-runtime divergence in time
  reasoning.
- **Acceptance:**
  - [x] Shared `stampLines(text)` helper in `runtime/log-format.ts`
        prepends `[HH:MM:SS] ` to each non-empty line. Tests:
        `runtime/log-format_test.ts::stampLines — single non-empty line
        gets prefix`,
        `runtime/log-format_test.ts::stampLines — multi-line input stamps
        each non-empty line`,
        `runtime/log-format_test.ts::stampLines — empty lines pass
        through unchanged`.
  - [x] Claude adapter wraps every `stream.log` write with `stampLines`
        (pre-existing behaviour preserved through the move).
  - [x] Codex adapter `stream.log` lines start with `[HH:MM:SS] `. Test:
        `codex/process_test.ts::invokeCodexCli — stream.log lines are
        stamped with [HH:MM:SS] prefix`.
  - [x] Cursor adapter `stream.log` lines start with `[HH:MM:SS] `. Test:
        `cursor/process_test.ts::invokeCursorCli — stream.log lines are
        stamped with [HH:MM:SS] prefix`.
  - [x] OpenCode adapter `stream.log` contains stamped formatted
        summaries and no raw `{"type":` JSON lines. Test:
        `opencode/process_test.ts::invokeOpenCodeCli — stream.log lines
        are stamped summaries, not raw JSON`.
  - [x] Claude turn markers (`--- turn N ---`), end marker
        (`--- end ---`), and `formatFooter` summary remain claude-only
        and depend on Claude-specific event shape (`event.type ===
        "assistant"`, `usage`, `total_cost_usd`). Documented as
        intentional runtime-specific divergence in SDS §7.

## 4. Non-Functional Requirements

- **Zero engine dependency:** `rg "from.*@korchasa/flowai-workflow" ai-ide-cli/`
  must return 0 matches.
- **Publish independently:** `deno publish --dry-run` from `ai-ide-cli/`
  must pass without engine co-publication.
- **No slow types:** All public API exports have explicit types (JSR
  `no-slow-types` rule).

## 5. Interfaces

### CLI Invocation Contracts

Each runtime adapter spawns a CLI binary with specific flags. Contracts:

- **`claude`:**
  - Binary: `claude`
  - `--output-format stream-json` — NDJSON event stream
  - `--resume <session-id>` — session continuation
  - `-p "<prompt>"` — task prompt
  - `--model <model>` — model selection (fresh only)
  - `--permission-mode <mode>` — permission control
  - `--agent <name>` — agent selection (fresh only)
  - `--append-system-prompt <text>` — system context (fresh only)
  - `--verbose` — full streaming
  - `runtime_args` forwarded as extra CLI flags
  - Env override: `CLAUDECODE=""` (allow nested invocations)

- **`opencode`:**
  - Binary: `opencode`
  - `run --format json` — NDJSON event stream
  - `run --session <id>` — session resume
  - `run --model <provider/model>` — model (fresh only)
  - `run --agent <name>` — agent (fresh only)
  - `--dangerously-skip-permissions` — bypass (when `bypassPermissions`)
  - No system-prompt flag; prepended to task prompt
  - `runtime_args` forwarded as extra flags
  - Env: `OPENCODE_CONFIG_CONTENT` for per-invocation MCP injection

- **`cursor`:**
  - Binary: `cursor`
  - `agent -p` — headless mode (subcommand + flag)
  - `--output-format stream-json` — NDJSON event stream
  - `--resume <chatId>` — session resume
  - `--model <model>` — model (fresh only)
  - `--yolo` — bypass permissions (when `bypassPermissions`)
  - `--trust` — skip workspace trust prompt
  - No system-prompt flag; prepended to task prompt
  - `runtime_args` forwarded as extra flags

### Event Mapping Contracts

The four adapters speak four different wire protocols (Claude & Cursor
`stream-json` NDJSON, OpenCode SSE, Codex JSON-RPC camelCase). This
subsection is the normative mapping from each native event shape to
the runtime-neutral primitives consumers actually program against:
`RuntimeSessionEvent` (FR-L19), `SYNTHETIC_TURN_END` (FR-L21), and
`NormalizedContent` (FR-L23). If any cell drifts from the code, the
code is authoritative and the SRS row is a bug; the e2e scenarios
`synthetic-turn-end-once-per-turn` and `content-normalization`
(FR-L31) assert the invariants against the live binaries.

#### Envelope: native event → `RuntimeSessionEvent`

Every adapter yields `{ runtime, type, raw, synthetic? }` where
`raw` preserves the full native payload for consumers who need
runtime-specific typed access.

| Runtime  | Wire protocol                      | `type` source                             | `raw` shape                               |
|----------|------------------------------------|-------------------------------------------|-------------------------------------------|
| claude   | `stream-json` NDJSON over stdout   | native `event.type` string (falls back to `"unknown"`) | top-level stream-json object verbatim |
| cursor   | `stream-json` NDJSON (per-turn)    | native `event.type` string (falls back to `"unknown"`) | top-level stream-json object verbatim |
| opencode | SSE frames from `GET /event`       | SSE frame's `type` field (falls back to `"unknown"`)   | `{ type, properties?, raw }` of the SSE frame |
| codex    | JSON-RPC 2.0 notifications         | last `/`-separated segment of `method`    | `{ method, params }`                      |

Codex note: the last-segment mapping collapses `thread/started`,
`turn/started`, and `item/started` to the same `type === "started"`;
consumers that need to distinguish must read `raw.method`.

#### Synthetic event catalogue

Adapter-injected events — never originate from the CLI. All carry
`synthetic: true`.

| Runtime | Synthetic event                                                    | Trigger                                                                 | Rationale                                                                                        |
|---------|--------------------------------------------------------------------|-------------------------------------------------------------------------|--------------------------------------------------------------------------------------------------|
| all     | `{ type: SYNTHETIC_TURN_END, raw: <native terminator>, synthetic: true }` | emitted once per completed turn, immediately after the native terminator (FR-L21) | single cross-runtime turn-boundary hook                                                          |
| cursor  | `{ type: "system", subtype: "init", session_id: <chatId>, synthetic: true }` | emitted at `openSession()` time                                         | surfaces the `chatId` before the first per-turn subprocess runs (Cursor has no open-time native init) |
| cursor  | `{ type: "error", subtype: "send_failed", error, synthetic: true }`  | a per-turn subprocess fails to spawn or exits non-zero before streaming | per-send failures surface as events instead of rejecting the `send()` promise (`send()` enqueues) |

#### Turn-end source (`SYNTHETIC_TURN_END` trigger)

Per-runtime native signal that drives the synthetic turn-end emission
and the `raw` payload carried on it.

| Runtime  | Native terminator                                         | `raw.type` / `raw.method` carried on the synthetic | Honesty note                                                |
|----------|-----------------------------------------------------------|----------------------------------------------------|-------------------------------------------------------------|
| claude   | stream-json event with `type === "result"`                | `"result"`                                         | carries per-run cost / error fields for consumers           |
| cursor   | per-turn subprocess's `type === "result"` event           | `"result"`                                         | one subprocess per send → one turn-end per send             |
| opencode | edge-triggered busy → idle dispatcher transition          | `"session.idle"` or `"session.status"`              | native signal can be either; both are valid                 |
| codex    | JSON-RPC notification `method === "turn/completed"`       | `raw.method === "turn/completed"` (type segment: `"completed"`) | notification path is authoritative, not the `turn/start` RPC reply |

Turn-end marks "runtime is ready for the next input", not "turn
succeeded". Failure detection still requires inspecting `raw` or
prior events.

#### Content extraction (`extractSessionContent` — FR-L23)

Native events are mapped to a `NormalizedContent[]` union:
`{kind:"text", text, cumulative}` (streaming text),
`{kind:"tool", id, name, input?}` (tool invocation),
`{kind:"final", text}` (complete reply for the just-ended turn).
Synthetic events and unrecognised types return `[]`. The extractor
never throws on malformed payloads.

| Runtime        | Native event (→ sub-shape)                                | NormalizedContent output                                     | Notes                                                                     |
|----------------|-----------------------------------------------------------|--------------------------------------------------------------|---------------------------------------------------------------------------|
| claude, cursor | `assistant` → `raw.message.content[i].type === "text"`    | `{kind:"text", text, cumulative: true}`                      | order preserved; whole running message per event                           |
| claude, cursor | `assistant` → `raw.message.content[i].type === "tool_use"` | `{kind:"tool", id, name, input?}`                            | fires at assistant-decision time (before execution)                        |
| claude, cursor | `assistant` → `raw.message.content[i].type === "thinking"` | — (skipped)                                                 | reserved for a future `kind:"reasoning"` variant                           |
| claude, cursor | `user` events carrying tool results                       | — (skipped)                                                 | reserved for a future `kind:"tool-result"` variant                         |
| claude, cursor | `result`                                                  | `{kind:"final", text: raw.result}`                           | empty string included                                                     |
| codex          | `item/agentMessage/delta` notification                    | `{kind:"text", text: <delta>, cumulative: false}`            | Codex emits deltas, not cumulative snapshots                               |
| codex          | `item/completed` with `item.type === "agentMessage"`       | `{kind:"final", text: item.text}`                            | text taken directly from `item.text`, not from `content[]`                 |
| codex          | `item/completed` with `item.type ∈ {commandExecution, fileChange, webSearch}` | `{kind:"tool", name: item.type, input: item \ {id,type}}` | fires at completion time (after execution)                               |
| codex          | `item/completed` with `item.type === "mcpToolCall"`        | `{kind:"tool", name: "<server>.<tool>", input}`              | `server.tool` composed from `item.server`/`item.tool`                      |
| codex          | `item/completed` with `item.type === "dynamicToolCall"`    | `{kind:"tool", name: item.tool, input}`                      | dynamic tool name comes from `item.tool`                                   |
| opencode       | `message.part.updated` with `part.type === "text"`         | `{kind:"text", text: part.text, cumulative: true}`            | OpenCode has no native `final` — consumer flushes last cumulative text on `SYNTHETIC_TURN_END` |
| opencode       | `message.part.updated` with `part.type === "tool"` at terminal `state.status` (`completed`/`failed`) | `{kind:"tool", id, name, input?}` | mirrors FR-L16 terminal-state rule; id falls back `part.id → part.callID` |
| opencode       | non-terminal tool states (`part.type === "tool"` mid-run)  | — (skipped)                                                 | only terminal states surface to `kind:"tool"`                             |
| acp (FR-L39)   | `session/update` with `update.sessionUpdate === "agent_message_chunk"` (or top-level form) | `{kind:"text", text, cumulative: false}` | ACP emits deltas, not running totals; every pilot (claude/codex/opencode) shares the projection |
| acp (FR-L39)   | `session/update` with `update.sessionUpdate === "tool_call_update"` | `{kind:"tool", id, name, input?}` | `name` falls back from `update.title` to `update.kind`; `input` threads through `rawInput` |
| acp (FR-L39)   | any other `sessionUpdate` variant (`plan`, `current_mode_update`, future kinds) | `[]` | additive — future kinds gain dedicated branches |
| all            | any synthetic event (`synthetic: true`)                   | `[]`                                                         | consumers observe turn boundaries via the envelope flag, not content      |
| all            | unrecognised `type` / malformed `raw`                     | `[]`                                                         | extractor is stateless and never throws                                   |

Timing asymmetry (documented in code as well): Claude and Cursor
dispatch tool content at assistant-decision time (before the tool
runs); OpenCode and Codex dispatch at completion time.



### 3.39 FR-L41: Codex Permanent-Error Classification (`invalid_request`)

- **Description:** The Codex adapter classifies permanent upstream
  API rejections into a new typed `RuntimeErrorCategory`
  literal — `ERROR_CATEGORY_INVALID_REQUEST = "invalid_request"`
  (`runtime/error-types.ts`) — and surfaces it via
  `RuntimeInvokeResult.error_category` so consumers branch on the
  typed category without substring-matching the human-readable
  message.

  **Wire decoding.** `codex exec --json` ships the
  upstream OpenAI/ChatGPT failure body verbatim inside the `message`
  field of `type: "error"` and inside `error.message` of
  `type: "turn.failed"`. The envelope is the standard
  ```
  {"type":"error","status":<int>,"error":{"type":"<openai_err_type>","message":"..."}}
  ```
  `classifyCodexErrorText(msg)` (exported from
  `codex/run-state.ts`) tries to JSON-parse `msg` first: returns
  `"invalid_request"` when `error.type === "invalid_request_error"`
  OR `status === 400`. When the envelope is missing it falls back to
  a substring test on `"invalid_request_error"`. Transient or
  unrecognised payloads return `undefined` so the legacy retry
  semantics keep applying.

  **State surface.** `CodexRunState.errorCategory` accumulates the
  first classifier hit from `applyCodexEvent` (priority: earliest
  `turn.failed` / `error` event wins). The runner
  (`codex/process.ts:executeCodexProcess`) returns
  `{ output, errorCategory? }` instead of bare `output`, and
  `invokeCodexCli` honours the category:
  - On `ERROR_CATEGORY_INVALID_REQUEST`: skip the remaining
    `maxRetries` attempts and return immediately with
    `{ output, error, error_category }`.
  - On any other `is_error: true`: keep the legacy
    exponential-backoff retry; on exhaustion propagate the category
    when one was detected.

  **Public re-exports.** `ERROR_CATEGORY_INVALID_REQUEST` is exported
  from both `mod.ts` and `runtime/index.ts` so consumers can branch
  on the literal without importing through an internal path. JSR
  slow-types lint (`private-type-ref`) requires both because
  `RuntimeErrorCategory` references the value-typed literal.

- **Motivation:** A flowai-workflow run against `lumatale.com`
  configured `model: gpt-5.3-codex` (typo, no such model). The Codex
  CLI returned HTTP 400 `invalid_request_error` on every invocation,
  but the engine treated the resulting `is_error: true` as a
  validation-failure signal and drove the continuation loop —
  22 identical bad-model invocations across one node before the
  budget caught up. The runtime adapter is the only layer with
  enough context to tell a permanent 400 apart from a transient 5xx;
  surfacing that fact through the existing typed-category channel
  lets BOTH the adapter (skip retry) AND the consumer (skip
  continuation) short-circuit without coupling to error-message
  strings.
- **Dep:** FR-L2, FR-L36, FR-L37.
- **Acceptance criteria:**
  - **Tests:** `codex/run-state_test.ts`, `codex/process_test.ts`
    (FR-L41; regression-locked; envelope classification, flat-string
    substring, 503 transient skip, malformed-input safety,
    `applyCodexEvent` propagation for both `error` and
    `turn.failed`, `invokeCodexCli` performs exactly one upstream
    invocation on a permanent 400 and surfaces
    `error_category: "invalid_request"`).

---

### 3.40 FR-L42: Commands Fast-Channel Discovery

- **Description:** A uniform `RuntimeAdapter.fetchCommands(opts)`
  fast-channel surfaces the live slash-command list a runtime
  advertises — zero LLM cost, no hardcoded per-front tables. The
  neutral surface (`runtime/commands.ts`) ships `Command`
  (`{ name, description, input?: { hint? } }`), `CommandsSnapshot`
  (`{ runtime, sessionId?, commands }`), `FetchCommandsOptions`, and the
  typed `CommandsUnavailableError`
  (`reason: "no_fast_channel" | "timeout" | "front_not_piloted"`).

  **Backing transport (ACP pilots).** The first piloted backing is the
  ACP `session/update` notification with
  `sessionUpdate === "available_commands_update"`, carrying an
  `availableCommands[]` array. `runtime/acp/commands.ts:fetchAcpCommands`
  reuses `spawnClient` + `handshake` (`runtime/acp/handshake.ts`,
  `skipModeAndConfig: true`), awaits the first push bounded by
  `timeoutMs` (default 10 000 ms) and the caller's `AbortSignal`,
  disposes the front, and returns the snapshot. The pure
  `parseAvailableCommands` projector defensively skips entries missing a
  string `name`/`description`. The helper does NOT auto-send a prompt —
  a front that gates the variant on the first `session/prompt` times out.

  **Transport-scoped capability.** `RuntimeCapabilities.commandsFastChannel`
  is read through `adapter.capabilitiesFor(transport)`: `false` on
  `"cli"` for every runtime; `true` on `"acp"` for the piloted
  runtimes (`claude` / `codex` / `opencode`), `false` for `cursor`
  (front not piloted). `adapter.fetchCommands` is implemented only by
  the three pilots; `transport: "cli"` rejects with
  `CommandsUnavailableError(reason: "no_fast_channel")` before any I/O,
  and Cursor leaves the method `undefined`. The fast-channel does NOT
  shadow or auto-fallback into the slow `fetchCapabilitiesSlow` (FR-L20)
  — consumers pick explicitly. Commands only — skills stay on the slow
  path.

  **Content surface.** `extractSessionContent` (FR-L23) emits a new
  additive `NormalizedCommandsContent` (`kind: "commands"`) for
  `available_commands_update` events; `invokeViaAcp`'s `collectedText`
  filter intentionally excludes the `commands` kind from
  `output.result` (commands are metadata, not assistant output).

- **Motivation:** Consumers building UIs (REPL pickers, IDE selectors,
  dashboards) need the live command list without spawning an LLM turn
  (`fetchCapabilitiesSlow` is seconds-to-minutes and model-priced) or
  hardcoding per-front tables that drift. The ACP fronts already push
  the data — the library was silently dropping it.
- **Dep:** FR-L20, FR-L23, FR-L39.
- **Acceptance criteria:**
  - **Neutral surface** compiles + re-exports via `mod.ts` and the
    `./runtime/commands` sub-path. Test:
    `runtime/commands_test.ts`. Evidence: `deno publish --dry-run`.
  - **`commandsFastChannel`** is `false` on CLI for every adapter and
    `true` on ACP for the three pilots. Test:
    `runtime/transport_capabilities_test.ts::commandsFastChannel is
    false on CLI for every adapter and true on ACP for pilots`.
  - **`NormalizedCommandsContent`** is exhaustive in the union and the
    ACP extractor surfaces / skips entries correctly. Tests:
    `runtime/content_dispatch_test.ts`, `runtime/acp/content_test.ts`.
  - **`fetchAcpCommands`** captures the first `available_commands_update`
    and disposes, throws `CommandsUnavailableError(timeout)` on timeout,
    aborts on signal, and throws `front_not_piloted` for cursor before
    spawn. Test: `runtime/acp/commands_test.ts`.
  - **`adapter.fetchCommands`** delegates to the ACP helper on the
    pilots and rejects `CommandsUnavailableError(no_fast_channel)` on
    `cli`; cursor leaves the method undefined. Test:
    `runtime/index_test.ts` (FR-L42 cases).
  - **Real-binary e2e** (claude hard, codex/opencode soft). Test:
    `e2e/acp_commands_e2e_test.ts`. Evidence: `E2E=1 deno test -A
    --no-check e2e/acp_commands_e2e_test.ts` (`e2e:acp` omits this file).
- **Tasks:** [acp-available-commands-discovery](tasks/2026/06/acp-available-commands-discovery.md)

### 3.41 FR-L43: Inbound-Method Routing & Front-Pin Currency

- **Description:** One shared router (`runtime/acp/inbound.ts`,
  `createInboundRequestHandler`) answers every inbound ACP request on
  both the invoke and session paths. `session/request_permission` is
  delegated to `createPermissionHandler` (FR-L39 / ADR-0002); every
  other method is rejected with the typed `AcpMethodNotFoundError`
  carrying `code: -32601` and reported once through the
  `OnCallbackError` sink (`source: "onEvent"`, matching the
  degraded-options warn path).

  **Error-code fidelity.** `AcpStdioClient` reads a numeric `code` off
  the value thrown by the handler and sends it as the JSON-RPC error
  code, falling back to `-32000` for a codeless throw. A front that
  asks for an unimplemented method therefore reads `-32601`
  ("the client does not implement this") instead of `-32000`
  ("the client broke"), which is the difference between degrading and
  retrying. Rejection is scoped to the single request — the turn keeps
  streaming, so a front that grows a new client-side call cannot end a
  run.

  **Front currency.** Fronts wired in `runtime/acp/fronts.ts` are kept
  current with upstream, and since FR-L46 they are declared as ranges, so
  currency no longer needs a release of this library. The Codex entry is a
  package MIGRATION: `@zed-industries/codex-acp` is deprecated upstream
  ("replaced by @agentclientprotocol/codex-acp") and its final release
  (0.16.0) embeds a codex-core that aborts before the handshake on
  current `config.toml` values — `model_reasoning_effort = "ultra"`
  fails with `unknown variant`. The successor accepts it. Both new
  fronts negotiate `protocolVersion: 1` and advertise
  `agentCapabilities.loadSession`, so FR-L19 resume stays live.

- **Motivation:** The two inline `onRequest` closures answered anything
  but `session/request_permission` with a bare `Error`, which the client
  translated to `-32000`, and the rejection was invisible to consumers
  (the invoke path passes `onStderr: undefined`). Fronts keep adding
  client-side calls — elicitation (claude-agent-acp 0.43.0+), refusal
  consent (0.55.0), logout (0.53.0) — so an unimplemented method is a
  routine event that needs a correct code and a diagnostic, not a
  generic failure. The stale pins compounded it: the Codex front on the
  old pin could not start at all against a current Codex config.
- **Dep:** FR-L32, FR-L39.
- **Acceptance criteria:**
  - **Router** delegates `session/request_permission`, rejects any other
    method with `AcpMethodNotFoundError` (`code: -32601`, method + runtime
    on the error), reports it once through `onCallbackError`, and keeps
    serving subsequent requests. Test: `runtime/acp/inbound_test.ts`
    (FR-L43 cases).
  - **Client** answers an inbound request with the code carried by the
    handler's throw and falls back to `-32000` without one. Test:
    `runtime/acp/client_test.ts` (FR-L43 cases).
  - **Both adapter paths** route through the shared handler — no inline
    `onRequest` closure remains in `runtime/acp/adapter.ts`. Evidence:
    `runtime/acp/adapter.ts` `createInboundRequestHandler` call sites in
    `attemptInvocation` and `openSessionViaAcp`.
  - **Front pins** name the successor Codex package and the current
    Claude release; the deprecated `@zed-industries/codex-acp` does not
    come back. Test: `runtime/acp/fronts_test.ts::codex front is piloted
    (npm self-contained, no local IDE required)`.
  - **Real-binary ACP suite** passes on the new pins across smoke,
    resume, capabilities, commands, content, and retry. Evidence:
    `E2E=1 deno task e2e --filter acp` — 10 passed, including
    `e2e acp/codex/transport=acp returns ok` (previously blocked by the
    deprecated front) and `e2e acp/claude resume via session/load
    preserves history`.


### 3.42 FR-L44: Codex ACP Permission-Mode Presets

- **Description:** `pickModeForPermissionMode` resolves a Codex
  `permissionMode` to a preset `@agentclientprotocol/codex-acp` declares,
  by routing the value through `decidePermissionMode`
  (`codex/permission-mode.ts`) and keying the resulting `sandbox` literal
  into `CODEX_SANDBOX_TO_MODES`. Both Codex CLI transports already share
  that decision module; ACP joins them instead of carrying a parallel
  table.

  Each sandbox names a LIST of preset ids, most faithful first, and the
  pick takes the first one the session declared. The front's preset set is
  not closed — 1.1.7 through 2.0.1 declare `read-only`, `agent` and
  `agent-full-access`, 2.x adds `workspace-write`, and FR-L46 lets a
  consumer resolve a front that declares more still — so a list is what
  lets one library honour the faithful preset where it exists and still
  answer an older front.

  **Resolved pairs.** `bypassPermissions` / `danger-full-access` →
  `agent-full-access`; `acceptEdits` / `workspace-write` →
  `workspace-write` where the front declares it, else `agent`;
  `plan` / `read-only` → `read-only`. Approval-only pass-throughs
  (`never`, `on-request`, `on-failure`, `untrusted`) carry no sandbox
  decision and stay unmapped, as does `default` — the front's own
  default preset (`agent`) already answers it.

  **Lossy on approval policy.** Each preset binds its own
  `approvalPolicy` (`on-request` for `read-only` / `agent`, `never` for
  `agent-full-access`), so a neutral mode whose decision asks for a
  different policy — `plan` and `acceptEdits` both decide `never` — gets
  the sandbox it asked for and the preset's policy. ACP declares no way
  to set the two independently.

- **Motivation:** Only Claude had a mapping table, so every Codex
  `permissionMode` failed both the table lookup and the direct-id
  fallback: `session/set_mode` was skipped and the session silently kept
  the front's default `agent` preset (workspace-write). Inside a Docker
  container that preset is unusable — Codex cannot create its nested
  bubblewrap sandbox, asks for permission to run outside it, and the
  ADR-0002 handler denies by default with no callback supplied. The
  visible symptom was an agent that returned a normal successful turn
  having read and written nothing, with `bypassPermissions` set and
  ignored. Silence was the defect: an unhonoured permission mode looked
  identical to an honoured one.
- **Dep:** FR-L13, FR-L39.
- **Acceptance criteria:**
  - [x] `bypassPermissions` resolves to `agent-full-access` when the
        front declares it. Test:
        `runtime/acp/mapping_test.ts::pickModeForPermissionMode maps codex
        bypassPermissions to agent-full-access`.
  - [x] Neutral `plan` / `acceptEdits` resolve to `read-only` / `agent`.
        Test: `runtime/acp/mapping_test.ts::pickModeForPermissionMode maps
        codex neutral modes onto declared presets`.
  - [x] Codex-native sandbox literals pass through to the matching
        preset. Test: `runtime/acp/mapping_test.ts::pickModeForPermissionMode
        maps codex-native sandbox modes onto declared presets`.
  - [x] A `workspace-write` sandbox takes the same-named preset when the
        front declares it and falls back to `agent` when it does not.
        `agent` grants more than the request: measured on codex-acp 2.0.1
        through `session/new` on 2026-10-03, `workspace-write` is "Edit
        workspace files; ask before writing outside the workspace or
        accessing the network" while `agent` is "Only ask for actions
        detected as potentially unsafe". Test:
        `runtime/acp/mapping_test.ts::pickModeForPermissionMode prefers the
        workspace-write preset where the front declares it`; the fallback
        is the `workspace-write` case of the native-literals test above.
  - [x] Approval-only modes stay unmapped — no `session/set_mode` is
        issued for them. Test:
        `runtime/acp/mapping_test.ts::pickModeForPermissionMode leaves codex
        approval-only modes unmapped`.
  - [x] The mapping reads `decidePermissionMode` rather than a private
        table, so the CLI and ACP transports cannot drift. Evidence:
        `runtime/acp/mapping.ts` imports
        `codex/permission-mode.ts`.

### 3.43 FR-L45: Disable Claude Non-Essential Startup Traffic

- **Description:** Every Claude spawn path sets
  `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1` for the child process.
  The two subprocess sites — one-shot `invokeClaudeCli` and
  streaming-input `openClaudeSession` — route
  their env through `withNonessentialTrafficDisabled(env)`; the ACP
  transport carries the variable on the Claude front launcher, which
  `handshake.ts` merges under the caller's `env`. Either way the caller's own value for that
  variable wins. The helper is pure: never mutates the input env, never
  throws.

  **Truthiness caveat.** Claude Code tests the variable for truthiness
  (`if (process.env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC)`), so
  `"0"` still *enables* the strip. Only an empty value (or no value)
  restores the traffic. The library's "caller wins" contract is about
  what reaches the child env, not about how Claude reads it.
- **Motivation:** The switch bundles `DISABLE_AUTOUPDATER`,
  `DISABLE_BUG_COMMAND`, `DISABLE_ERROR_REPORTING`,
  `DISABLE_TELEMETRY` and the gateway's model-discovery refresh. A
  library that spawns the CLI once per request pays for all of them on
  every invocation, before the model is asked anything. Measured on
  macOS (2026-09-15, short prompt, median of 5 runs): first token
  2.04 s → 1.31 s, process exit 3.08 s → 1.90 s. None of the disabled
  traffic serves a programmatic caller — the wrapper reads no bug
  reports, and an auto-updater must not swap the binary under a
  running consumer.
- **Scope:** Every path — one binary, one behaviour, so a consumer
  never has to reason about which entry point it came through. The
  binary does not update itself during a library run; keeping Claude
  current is the user's own job.

  The ACP front is in scope because it runs the same binary: the
  package depends on `@anthropic-ai/claude-agent-sdk`, whose bundled
  `claude` executable reads the variable. Measured through
  `adapter.invoke({ transport: "acp" })` on macOS, 2026-09-15, prompt
  "Reply with exactly the word: ok", 9 alternating pairs (5 with
  `off` first, 4 with `on` first) — first event 1278 ms → 958 ms
  median, full round-trip 4571 ms → 3095 ms median. The first-event
  figure separates cleanly: every `on` sample (897-1088 ms) is below
  every `off` sample (1227-1794 ms).
- **Scenario:** A consumer calls `invokeClaudeCli` or
  `openClaudeSession` with no `env`. The child observes
  `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`. A consumer that passes
  `env: { CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "0" }` gets that
  exact value through to the child.
- **Dep:** FR-L33 (same spawn-boundary env discipline).
- **Acceptance criteria:**
  - [x] `claude/nonessential-traffic.ts` exports
        `CLAUDE_DISABLE_NONESSENTIAL_TRAFFIC` and
        `withNonessentialTrafficDisabled(env)` with the three
        documented branches (var already set → reference-equal no-op;
        env undefined → `{ FLAG: "1" }`; otherwise merged). Evidence:
        `// FR-L45` traceability comment above the export. Test:
        `claude/nonessential-traffic_test.ts`.
  - [x] The one-shot invoke path spawns the child with the flag set.
        Test: `claude/process_test.ts::invokeClaudeCli — child sees
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`.
  - [x] The streaming-session path spawns the child with the flag set.
        Test: `claude/session_test.ts::openClaudeSession — child sees
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`.
  - [x] A caller-supplied value survives on both paths. Tests:
        `claude/process_test.ts::invokeClaudeCli — caller-supplied
        traffic switch is not overwritten`,
        `claude/session_test.ts::openClaudeSession — caller-supplied
        traffic switch is not overwritten`.
  - [x] The ACP Claude front launcher carries the variable, and no
        other front does. Tests:
        `runtime/acp/fronts_test.ts::claude front carries the
        non-essential-traffic switch`,
        `runtime/acp/fronts_test.ts::no other front carries the
        Claude-only traffic switch`. Caller override is structural —
        `runtime/acp/handshake.ts` spreads `opts.env` over `front.env`.

### 3.44 FR-L46: ACP Front Versions: Codex a Range, Claude a Minor Pin

- **Claude exception (2026-11-29).** The Claude adapter
  `@agentclientprotocol/claude-agent-acp` is `0.y`: every minor may
  break, and 0.103.0 did — it narrowed `exports` and broke every
  release of this library at once, because JSR consumers resolve the
  front without this repo's lock. Upstream ships a minor almost daily
  (0.103–0.113 in 16 days). So the Claude front pins the MINOR —
  `~0.N.P` in `runtime/acp/fronts.ts`, the only copy — and takes its
  patches only. A newer minor is a release here, after
  `deno task e2e:claude` passes on it. Everything below applies to the
  Codex front.
- **Description:** The Codex ACP front is declared in
  `deno.json` as a semver range — `@agentclientprotocol/codex-acp@^2.0.1` —
  never as an exact version.
  The declared version is a FLOOR: the lowest release whose ACP contract
  this library is verified against. There is no ceiling below the next
  major. A consumer therefore adopts a newer front, and the newer IDE core
  that front embeds, by refreshing its own lock; no release of
  `@korchasa/ai-ide-cli` is involved.

  **Grammar limit.** Deno's npm specifier accepts only `^`, `~`, `N.x` and
  `*`; a comparator range is rejected before resolution
  (`npm:pkg@>=1.11.0` → "Invalid specifier version requirement"). So
  "floor, no ceiling" is spelled `^<floor>` for a `1.0.0`-and-up package
  and `0.x` for a `0.y` one, and the next major is the ceiling by
  necessity, not by policy. Crossing a major stays a deliberate step: bump
  the floor after re-verifying the handshake contract against the new
  front.

  **Why the floor matters on Codex.** The Codex front answers
  `session/set_config_option` for `configId: "model"` only for ids returned
  by `model/list` of the `@openai/codex` it embeds
  (`applyModelChange` → `RequestError.invalidParams`). A front below the
  floor therefore rejects a current model id with JSON-RPC -32602 while the
  same id works in `codex exec` on PATH. Measured 2026-09-30: codex 0.153.4
  (embedded in front 1.11.0) lists 5 models; 0.158.0 (front 2.0.0) lists 7,
  adding `gpt-6-sol` and `gpt-6-luna`; 0.159.1 (front 2.0.1) lists 8,
  adding `gpt-6.1-sol`.

  **So the floor is a measured model set, not a major's first release.**
  The Codex floor is 2.0.1, not 2.0.0, because a consumer already runs a
  stage on `gpt-6.1-sol`, which 2.0.0's embedded core does not list. A
  front pins its own core only by range (2.0.0 declares
  `@openai/codex ^0.158.0`, 2.0.1 declares `^0.159.1`), so pinning a front
  exactly does NOT pin the model set either — the floor is what the lowest
  admissible front is VERIFIED to list, checked by asking that front.
- **Motivation:** An exact pin makes this library the bottleneck for
  something it does not own. Every upstream front release — and every IDE
  core bundled inside one — needed a release here and a version bump in
  every consumer, and a consumer that could not wait had no way through:
  a model its own account could use was rejected by the front this package
  pinned. The pin bought nothing in exchange, because the contract this
  library depends on is the ACP wire dialect, which is versioned
  separately (`protocolVersion: 1`) and negotiated at `initialize`.
- **Scope:** The two npm fronts. The three locally-installed fronts
  (`opencode acp`, `cursor-agent acp`, and any consumer-supplied
  `acpFront`) never had a version declared here and are unaffected.
  Version FLOORS are not enforced at runtime: `AcpFrontLauncher` carries no
  version field (dropped in 0.9.0) and nothing reads a front's version
  during a spawn. A consumer that holds an older front in its own lock gets
  the older front's behaviour — including the -32602 above — and the range
  is what lets it move forward.
- **Scenario:** Upstream ships a new front minor with a newer embedded IDE
  core. A consumer refreshes its lock and gets it, unchanged library. The
  handshake still negotiates `protocolVersion: 1`, the mode and
  config-option mappers still select over whatever the session declared,
  and a front that declares MORE (extra presets, extra models) is a
  superset, not a break.
- **Dep:** FR-L39 (ACP transport), FR-L43 (front currency).
- **Acceptance criteria:**
  - [x] `deno.json` declares the codex front as a range, and a regression
        test asserts the FORM of the specifier (so it carries no version
        number of its own). Test: `runtime/acp/fronts_test.ts::front
        specifiers are open ranges, not exact pins`.
  - [x] The Claude front pins the adapter minor (`~0.N.P`). Test:
        `runtime/acp/fronts_test.ts::Claude front pins the adapter minor`.
  - [x] Both fronts at the top of their ranges negotiate
        `protocolVersion: 1`, advertise `agentCapabilities.loadSession`,
        and declare the `mode`, `model` and `thought_level` config
        categories the mappers select over. Verified 2026-09-30 against
        codex-acp 2.0.0 and claude-agent-acp 0.84.0, and 2026-10-01
        against codex-acp 2.0.1, by driving `initialize` + `session/new` +
        `session/set_mode` + `session/set_config_option` directly. The
        2.0.1 front accepts `gpt-6.1-sol` and `gpt-6-luna`; 2.0.0 accepts
        `gpt-6-luna` only.
  - [x] The live ACP suite passes on those fronts: codex smoke, claude
        smoke, capabilities, content, commands (claude / codex / opencode),
        resume, retry — 9 tests, `E2E=1 deno test -A e2e/acp_*`,
        2026-09-30.
  - [x] The tool-call path is unchanged across the front major: the same
        `invoke` with a shell command returns the command's output and
        fires no `onToolUseObserved` on 1.11.0 and on 2.0.0 alike, so
        upstream's 2.0.0 "AIR tool call contract" change does not reach
        this library's mapping.

### 3.45 FR-L47: The Codex Thread Opens on the Requested Model

- **Description:** When a Codex ACP invocation or session names a `model`,
  `spawnClient` starts the front with that model in the `CODEX_CONFIG`
  env var (`codexThreadStartEnv`, `runtime/acp/mapping.ts`). The front
  merges that JSON object into the config of its `thread/start`, so the
  thread is created on the requested model, not on codex's default. Other
  keys of a `CODEX_CONFIG` the caller passes in `env`, or the process
  inherits, are kept; the requested model replaces theirs. A value that is
  not a JSON object is refused with an error naming `CODEX_CONFIG`. The
  `session/set_config_option` for `model` is still sent and stays the
  front's validation of the id.
- **Motivation:** `@agentclientprotocol/codex-acp` 2.0.1 sends
  `thread/start` with no model. `set_config_option` only records the
  requested id in the front's session state, the first turn carries it, and
  codex treats that as a model change: it prepends a `<model_switch>`
  developer message repeating its whole base instructions (22–31k
  characters), which every later request of the session re-reads. A
  consumer running some stages on another model than codex's default paid
  for it on every request of those stages. Measured 2026-10-03 against the
  real front, `gpt-6-luna` on a `gpt-6.1-sol` default: first request 29 882
  input tokens with the switch, 25 643 with the model in `CODEX_CONFIG`.
- **Scope:** runtime `codex` on the ACP transport, the default front or a
  consumer `acpFront` override. Other runtimes get no `CODEX_CONFIG`.
  `fetchCommands` passes no model and is unchanged.
- **Dep:** FR-L39 (ACP transport), FR-L46 (front versions).
- **Acceptance criteria:**
  - [x] The pure merge keeps foreign keys, lets the model win, reads the
        inherited value, leaves the env alone without a model and refuses
        a non-object. Tests: `runtime/acp/mapping_test.ts::codexThreadStartEnv *`.
  - [x] The Codex front is spawned with the model in `CODEX_CONFIG`; a
        Claude front is not given the key. Tests:
        `runtime/acp/adapter_test.ts::invokeViaAcp starts the codex front with CODEX_CONFIG naming the model`,
        `runtime/acp/adapter_test.ts::invokeViaAcp starts the claude front with CODEX_CONFIG untouched`.
  - [x] Against codex-acp 2.0.1 with codex 0.159.1, an `invoke` on
        `gpt-6-luna` and one on `gpt-6.1-sol` (local default) write a
        rollout whose `turn_context.model` is the requested one and which
        holds no `<model_switch>` message; before the change the luna one
        held it. Verified by hand 2026-10-03.

### 3.46 FR-L48: The Version Line Is Plain Semver From 1.0.0

- **Description:** The package leaves the `0.y` series at 1.0.0 and
  follows plain semver from there: a feature release raises the MINOR, a
  breaking change raises the MAJOR. The stable surface is the `exports`
  map in `deno.json` — 24 subpaths at 1.0.0 — and nothing outside it is
  promised, so an internal module may change in any release.

  The reason is how a consumer can express the dependency. For a `0.y`
  package `^0.10.0` admits only 0.10.x, and Deno's specifier grammar
  offers nothing wider that still carries a floor: `0.x` has no usable
  floor at all, because `deno publish` type-checks a `jsr:` dependency
  against the LOWEST version of its range and the oldest 0.y of this
  package does not have today's exports (measured 2026-09-30 on
  `@korchasa/flowai-workflow` 0.15.0, which failed to publish with
  "invalid 'jsr:' dependency subpath: '@korchasa/ai-ide-cli@0.x/skill',
  resolved to 0.1.11, has no export './skill'"). So every feature release
  forced an edit in every consumer. From 1.0.0 a consumer writes `^1` once
  and a feature release reaches it by refreshing its lock.

  A MAJOR still forces that edit, which is the point: it is the one case
  where a consumer should look before adopting. The history says the
  split is the right way round — 12 breaking commits in this repository,
  10 of them on or before 2026-05-03 while the shape was still being
  settled, and 2 in the five months since (2026-09-15 `drop versionPin`,
  2026-10-01 `fronts as ranges`). Of the 15 releases from 0.8.5 to
  0.10.1, those 2 were breaking; the other 13 would have reached a
  consumer on `^1` with no edit at all.

- **Motivation:** The front pin, the library pin and the engine pin formed
  a chain where changing the front took three releases (FR-L46). FR-L46
  opened the lowest link by declaring the fronts as ranges. The link above
  it stayed shut for a reason that is pure numbering: a `0.y` consumer
  range cannot admit a feature release. Leaving `0.y` is what opens it.
- **Dep:** FR-L46 (front ranges).
- **Acceptance criteria:**
  - [x] `deno.json` declares version 1.0.0 or above, and the `exports`
        map is the stated stable surface. The version itself is written by
        the release, not by this change: `standard-version` bumps
        `deno.json` when the `release_as: major` dispatch runs on `main`.
        Evidence: `deno.json` (`"version": "2.0.0"`; 1.0.0 cut by
        `9b33a98 chore(release): 1.0.0`, tag `v1.0.0`).
  - [x] CI can cut a bump the commit types cannot ask for.
        `standard-version` keeps a `0.y` package inside `0.y` even for a
        `!` commit, so 1.0.0 needs `--release-as major` named by hand:
        `ci.yml` takes a `release_as` input on `workflow_dispatch`,
        validates it against `major` / `minor` / `patch`, and lets it win
        over the commit-type detection. Evidence:
        `.github/workflows/ci.yml`.
  - [x] A breaking marker outranks the forced patch bump, so the promise
        is keepable. `ci.yml` forced `--release-as patch` for any
        `fix` / `perf` / `refactor` / `build` commit, and that argument
        outranks the `!` marker and the `BREAKING CHANGE:` footer
        standard-version reads — a `fix!` shipped as a patch. The
        detection now checks for either marker first and leaves the bump
        to standard-version. Evidence: `.github/workflows/ci.yml`; the
        subject and footer patterns were checked against `fix(acp)!:`,
        `feat!:`, `refactor(runtime)!:`, `fix(acp):`, `feat(a):`,
        `docs:`, `BREAKING CHANGE:` and `BREAKING-CHANGE:` on 2026-10-03.
  - [x] README and AGENTS.md state the rule where a reader meets the
        package: what `^1` buys, what a MAJOR costs a consumer, and that
        only `exports` is promised.
  - [ ] The consumer moves to the wide range: `@korchasa/flowai-workflow`
        declares `jsr:@korchasa/ai-ide-cli@^1` instead of `^0.10.0`. Done
        in that repository once 1.0.0 is published.

### 3.47 FR-L49: Token Usage On The ACP Transport

- **Description:** `invokeViaAcp` fills `CliRunOutput.usage` from the
  `usage` object of the `session/prompt` response, and the ACP session
  puts the same normalised figure on the synthetic turn-end event as
  `raw.usage`. Mapping: `inputTokens` → `input_tokens`, `outputTokens` →
  `output_tokens`, `cachedReadTokens` → `cached_tokens`,
  `cachedWriteTokens` → `cache_write_tokens`, `thoughtTokens` →
  `reasoning_tokens`. A field the front did not send stays `undefined`,
  and a response without `usage` leaves `usage` `undefined` — never `0`,
  because `PromptResponse.usage` is UNSTABLE in ACP v1.
  `CliRunUsage` gains `cache_write_tokens` (prompt-cache writes), and the
  Claude CLI path fills it from `cache_creation_input_tokens`.
- **Scope rule:** the figure covers one prompt turn — every request the
  model made inside it — on both fronts, so the library copies it without
  normalising. Verified 2026-10-17 at the locked fronts:
  `@agentclientprotocol/codex-acp` 2.2.2 with codex 0.159.1 reported
  124 898 total tokens for a turn of 4 model requests, equal to the
  turn's delta of `total_token_usage` in the rollout (30 995 → 155 893);
  `@agentclientprotocol/claude-agent-acp` resets `accumulatedUsage` on
  each turn activation (read in 0.77.0, 0.84.0 and 0.92.0). On ACP
  `input_tokens` excludes cache reads on both fronts (codex: 1 018 input
  + 123 776 cached = 124 794, the rollout's input delta). This differs
  from the Codex CLI path, where `input_tokens` includes cached input.
- **Motivation:** the flowai acceptance runner records per-scenario token
  cost; without usage on ACP it re-derives codex usage from rollout
  files.
- **Dep:** FR-L39.
- **Acceptance criteria:**
  - [x] The mapper copies every field, leaves absent ones `undefined` and
        returns `undefined` without `usage`. Tests:
        `runtime/acp/mapping_test.ts::FR-L49 *`.
  - [x] ACP invoke result and ACP session turn-end carry the usage. Tests:
        `runtime/acp/adapter_test.ts::FR-L49 *`,
        `runtime/acp/session_contract_test.ts::FR-L49 turn-end event carries usage`.
  - [x] Claude CLI maps `cache_creation_input_tokens`. Test:
        `claude/stream_test.ts::FR-L49 cache_creation_input_tokens maps to cache_write_tokens`.
  - Real-binary evidence (2026-10-17, codex-acp 2.2.2):
    `e2e/run_options_e2e_test.ts::FR-L49` two-turn session → turn 1
    `{input_tokens: 23804, output_tokens: 5, cached_tokens: 7168}`, turn 2
    `{input_tokens: 142, output_tokens: 5, cached_tokens: 30848}` — per
    turn, not cumulative.
  - Real-binary evidence (2026-10-17, claude-agent-acp 0.92.0, claude
    2.1.287): same test → turn 1 `{input_tokens: 2, output_tokens: 133,
    cached_tokens: 10329, cache_write_tokens: 37236}`, turn 2
    `{input_tokens: 2, output_tokens: 3, cached_tokens: 47565,
    cache_write_tokens: 4123}` — per turn (turn 2 output < turn 1); turn 2
    reads back turn 1's cache (10 329 + 37 236 = 47 565).

### 3.48 FR-L50: Schema-Constrained Replies (`outputSchema`)

- **Description:** `outputSchema?: Record<string, unknown>` on
  `RuntimeInvokeOptions` and `RuntimeSessionOptions` constrains the final
  reply to a JSON Schema. Mapping: Claude CLI invoke and session →
  `--json-schema <JSON>`; Codex exec → the schema written to a temp file,
  `--output-schema <path>`, the file removed after the attempt; Codex
  app-server session → `outputSchema` on every `turn/start` (`turn/steer`
  has no such field). OpenCode, Cursor → `RuntimeUnsupportedOptionError`;
  ACP → `AcpUnsupportedOptionError` (ACP has no wire field; the library
  does not embed the schema in the prompt). Setting the typed field and
  the same flag in `extraArgs` throws; the flags stay open in
  `extraArgs` when the typed field is unset (FR-L24 rule).
- **Result:** on invoke, `CliRunOutput.structured_output` holds the parsed
  object — Claude: the `structured_output` field of the `result` event;
  Codex: `JSON.parse` of the final message. A missing or unparsable reply
  on a run that did not already fail sets `is_error: true` and
  `structured_output_error` with the reason; `result` keeps the raw text.
  Sessions return no parsed object: the turn's native final event carries
  the reply.
- **Motivation:** the flowai LLM judge returns a checklist verdict as one
  JSON object.
- **Dep:** FR-L39, FR-L20 (`fetchCapabilitiesSlow` moves onto the option).
- **Acceptance criteria:**
  - [x] Each runtime maps the option or throws. Tests:
        `runtime/reserved-flag-coverage_test.ts::FR-L50 *`,
        `codex/session_test.ts::FR-L50 turn/start carries outputSchema`,
        `runtime/acp/adapter_test.ts::FR-L50 outputSchema on ACP throws AcpUnsupportedOptionError`.
  - [x] The parsed object reaches the result; a bad reply is an error.
        Tests: `claude/stream_test.ts::FR-L50 *`,
        `codex/process_test.ts::FR-L50 *`.

### 3.49 FR-L51: Runtime In Its Own Process Group (`processGroup`)

- **Description:** `processGroup: true` on `RuntimeInvokeOptions` or
  `RuntimeSessionOptions` spawns the agent process with `detached: true`,
  so it leads a new process group (`pgid == pid`). Every kill path then
  signals the whole group (`Deno.kill(-pid, sig)`): invoke timeout and
  abort, session `abort()`, ACP client dispose, and
  `ProcessRegistry.killAll`, which learns the flag from
  `register(p, {processGroup: true})` and escalates SIGTERM → SIGKILL on
  the group after `graceMs`. A consumer watchdog reads the pid from its
  own `ProcessRegistry` and uses it as the pgid.
- **Covered spawns:** Claude invoke and session, Codex exec and
  app-server, OpenCode run and serve, Cursor invoke and per-send
  subprocess, every ACP front. Not covered: the short helpers
  `cursor agent create-chat` and `opencode export`.
- **Platform:** Windows has no negative-pid signal in Deno; the option
  throws `RuntimeUnsupportedOptionError` there.
- **Motivation:** the flowai watchdog kills the agent with everything it
  forked on a fork loop or memory bloat; today it spawns through a Python
  `setsid` wrapper to get the group.
- **Acceptance criteria:**
  - [x] `killAll` signals the group. Test:
        `process-registry_test.ts::FR-L51 *`.
  - [x] A detached ACP front reports `pgid == pid`, and its dispose kills
        a grandchild. Tests: `runtime/acp/client_test.ts::FR-L51 *`.
  - [x] Every covered spawn site passes `detached`. Tests: `FR-L51` tests
        per runtime (`deno test -A --filter FR-L51`).

### 3.50 FR-L52: Runs Without Session Files On Disk (`ephemeral`)

- **Description:** `ephemeral: true` on `RuntimeInvokeOptions` or
  `RuntimeSessionOptions` keeps the run's session files off disk. Codex
  exec → `--ephemeral` (and no rollout lookup, so no `transcript_error`);
  Codex app-server → `thread/start {ephemeral: true}`, while with
  `resumeSessionId` it throws (`thread/resume` has no such field); Claude
  CLI invoke and session → `--no-session-persistence`. OpenCode, Cursor
  → `RuntimeUnsupportedOptionError`; ACP → `AcpUnsupportedOptionError`.
  Typed field plus the same flag in `extraArgs` throws.
- **Motivation:** the flowai codex judge must not leave rollouts in the
  agent's `CODEX_HOME`, where they pass for the agent's session.
- **Acceptance criteria:**
  - [x] Each runtime maps the option or throws. Tests:
        `runtime/reserved-flag-coverage_test.ts::FR-L52 *`,
        `codex/session_test.ts::FR-L52 thread/start carries ephemeral`.

### 3.51 FR-L53: Opt Out Of Env Inheritance (`inheritEnv`)

- **Description:** `inheritEnv: false` on `RuntimeInvokeOptions`,
  `RuntimeSessionOptions`,
  `FetchCapabilitiesOptions` or `FetchCommandsOptions` spawns the agent
  with `clearEnv: true`. Its env, later wins: this process's OS-user
  vars (`PATH`, `HOME`, `USER`, `LOGNAME`); this process's login vars of
  that runtime only (per-runtime list); the caller-passed `env`; the
  library's own variables (`PWD` FR-L33, FR-L45 switch,
  `CLAUDECODE=""`, ACP front `env`, FR-L47
  `CODEX_CONFIG`). Nothing else from this process. Default `true` keeps
  today's merge over the inherited env.
- **Login survives isolation:** a CLI logged in under this process's env
  stays logged in when isolated, with no caller `env`. Login lists:
  Claude — `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`,
  `CLAUDE_CODE_OAUTH_TOKEN`, `CLAUDE_CONFIG_DIR`, Bedrock
  (`CLAUDE_CODE_USE_BEDROCK`, `AWS_*` credentials / profile / region,
  `AWS_BEARER_TOKEN_BEDROCK`), Vertex (`CLAUDE_CODE_USE_VERTEX`,
  `ANTHROPIC_VERTEX_PROJECT_ID`, `CLOUD_ML_REGION`,
  `GOOGLE_APPLICATION_CREDENTIALS`); Codex — `OPENAI_API_KEY`,
  `CODEX_API_KEY`, `CODEX_HOME`; OpenCode — any `*_API_KEY`; Cursor —
  `CURSOR_API_KEY`. One runtime's list never reaches another runtime.
- **Tasks:** [isolated-child-env](tasks/2026/10/isolated-child-env.md)
- **Covered spawns:** all 11 agent spawn sites — Claude invoke,
  session; Codex exec, app-server; OpenCode run, serve, export; Cursor
  invoke, per-send, create-chat; every ACP front.
- **Library lookups:** in isolated mode the paths the library computes
  for the child read what the child sees (caller `env`, else a carried
  OS-user / login var), never the rest of this process: Codex sessions dir (transcript), OpenCode log dir (upstream-error
  detector), ACP `CODEX_CONFIG`.
- **Fail fast:** no `PATH` in `env` nor in this process → throw before
  the spawn (Deno would look the binary up through a `PATH` the child
  lacks). A lookup that needs `HOME` throws when neither `env` nor this
  process has it and the lookup's own override (`CODEX_HOME`) is unset; the Codex sessions dir resolves before the
  spawn, so no tokens are spent first.
- **Why OS-user vars are carried:** measured 2026-10-18 — `codex` with
  empty env exits 127 (`env: node: No such file or directory`), so npm
  shims need `PATH`; `codex` / `opencode` read their login under `HOME`;
  `claude` finds its macOS keychain login by account `$USER` and answers
  `Not logged in` without it.
- **Motivation:** an app built on this library that runs inside an agent
  session hands that session's variables (`CLAUDE_CODE_*`,
  `ANTHROPIC_*`, `CODEX_*`, `OTEL_*`, proxies) to every agent it spawns,
  so a run depends on where its caller happened to run.
- **Acceptance criteria:**
  - [x] Every spawn site hides this process's env when isolated; default
        still inherits. Tests: `runtime/inherit_env_test.ts::FR-L53 *`.
  - [x] Login vars and `USER` reach the isolated child per runtime and
        transport, another runtime's do not. Tests:
        `runtime/inherit_env_test.ts::FR-L53 * keeps the user and its
        login*`, `::FR-L53 isolated child does not get another runtime's
        login`.
  - [x] Helper truth table, `PATH` / `HOME` fail-fast. Tests:
        `runtime/spawn-env_test.ts::FR-L53 *`.
  - [x] Library lookups read only the passed env. Tests:
        `codex/process_test.ts::FR-L53 *`,
        `opencode/upstream-error-detector_test.ts::FR-L53 *`.
  - [x] Real binaries reply isolated with no caller `env`. Test:
        `e2e/inherit_env_e2e_test.ts` — claude CLI, claude ACP, codex CLI
        pass (2026-10-18).
  - [x] Login lists not stale: each installed CLI's login status matches
        under full and isolated env, no tokens. Test:
        `e2e/isolated_auth_e2e_test.ts` — claude, codex, opencode, cursor
        pass (2026-10-18).

### 3.52 FR-L54: ACP Permission Answer In The Protocol Shape

- **Description:** the answer to `session/request_permission` is
  `{ outcome: { outcome: "selected", optionId } }` or
  `{ outcome: { outcome: "cancelled" } }` — ACP `RequestPermissionOutcome`
  discriminates on `outcome`. The library used to key it on `type`, which
  no front accepts, so no tool call was ever allowed over ACP.
- **Tasks:** [acp-session-extensions](tasks/2026/10/acp-session-extensions.md)
- **Acceptance criteria:**
  - [x] Every answer carries `outcome`, never `type`. Tests:
        `runtime/acp/permissions_test.ts::FR-L54 answers in the protocol's outcome shape`,
        `runtime/acp/inbound_test.ts`.

### 3.53 FR-L55: Permission Callback For Sessions (`onToolUseObserved`)

- **Description:** `RuntimeSessionOptions.onToolUseObserved` answers the
  agent's permission requests in an ACP session, with the same
  allow / abort mapping as `invoke` (FR-L39). Without it every request is
  rejected, as before. Non-ACP session transports have no permission
  channel and throw `RuntimeUnsupportedOptionError` instead of ignoring it.
- **Tasks:** [acp-session-extensions](tasks/2026/10/acp-session-extensions.md)
- **Acceptance criteria:**
  - [x] A session request reaches the callback; no callback rejects. Tests:
        `runtime/acp/session_options_test.ts::FR-L55 *`.
  - [x] Claude, Codex, OpenCode and Cursor CLI sessions refuse
        `onToolUseObserved`, `acpClientFs` and `acpSessionMeta`. Test:
        `runtime/acp/session_options_test.ts::FR-L55 non-ACP session transports refuse the ACP-only options`.

### 3.54 FR-L56: ACP Client Filesystem (`acpClientFs`)

- **Description:** `acpClientFs: { writeRoot }` on session options (and on
  `openAcpConnection`) declares `fs.readTextFile` / `fs.writeTextFile` in
  `initialize` and serves `fs/read_text_file` (1-based `line`, `limit`)
  and `fs/write_text_file` (creates parent dirs). A relative path resolves
  against the session `cwd`, never this process's cwd. A write that does
  not resolve strictly inside `writeRoot` (the root itself included) is
  refused with an error. Containment is
  checked twice: lexically, then on real paths (`Deno.realPath` of
  `writeRoot` and of the target's deepest existing ancestor), so a
  symlink inside `writeRoot` that points outside cannot carry a write
  out. A target that is itself a symlink, dangling or not, is refused.
  The content goes to a fresh sibling temp file, created with exclusive
  create and its final mode (the old file's `0o777` bits, setuid/setgid/
  sticky dropped, narrowed by the umask), that is renamed over the target, so a hard
  link inside `writeRoot` to an outside file is replaced, not written
  through, and the final component cannot be swapped for a symlink
  after the check. Residual: an intermediate directory swapped for a
  symlink between the check and the write can still race it. Unset → the
  capability is declined and `fs/*` answer `-32601`, as before.
- **Why:** fronts delegate edits to a client that declares the capability;
  a sandboxing caller must decide where writes may land, and resolving a
  relative path against the caller's cwd writes into the caller's tree.
  ADR-0002 removes HITL and does not rule on fs.
- **Tasks:** [acp-session-extensions](tasks/2026/10/acp-session-extensions.md)
- **Acceptance criteria:**
  - [x] Declined by default; served when set; relative paths anchored;
        writes outside `writeRoot` refused, including through a symlinked
        directory inside it or a symlinked target; a hard link to an
        outside file is replaced, not written through; an overwrite keeps
        the permission bits and drops setuid/setgid/sticky; `writeRoot`
        itself is refused as a target; a `writeRoot` reached through a
        symlink still accepts writes. Tests:
        `runtime/acp/session_options_test.ts::FR-L56 *`,
        `runtime/acp/client-fs_test.ts::FR-L56 *`.

### 3.55 FR-L57: Session `_meta` (`acpSessionMeta`)

- **Description:** `acpSessionMeta` is sent verbatim as `_meta` on
  `session/new` and `session/load`, the protocol's extension point. The
  Claude front reads `_meta.claudeCode.options` there (tools, setting
  sources, system prompt, effort), which the neutral options cannot carry
  over ACP.
- **Tasks:** [acp-session-extensions](tasks/2026/10/acp-session-extensions.md)
- **Acceptance criteria:**
  - [x] The front sees exactly the object passed. Test:
        `runtime/acp/session_options_test.ts::FR-L57 session/new carries acpSessionMeta as _meta`.

### 3.56 FR-L58: One ACP Front, Many Sessions (`openAcpConnection`)

- **Description:** `openAcpConnection(runtime, opts)` spawns one front and
  runs `initialize` once; `connection.openSession(sessionOpts)` opens a
  session on it. Updates and inbound requests are routed by `sessionId`,
  so each session sees only its own stream and answers with its own
  permission callback and `_meta`. Ending a session leaves the process
  running and sends `session/close` when the front advertises
  `sessionCapabilities.close` — the Claude front otherwise keeps every
  finished session alive; `close()` ends the process and every open
  session. The runtime's own login variables (FR-L53) are carried into an
  isolated front env, as on every adapter path; the caller passes no
  matcher.
- **Why:** each `openSession` spawns a front, 0.36–1.23 s for the Claude
  front. A caller that opens many short sessions (an LLM judge) pays that
  per call; ACP already multiplexes sessions over one connection.
- **Tasks:** [acp-session-extensions](tasks/2026/10/acp-session-extensions.md)
- **Acceptance criteria:**
  - [x] Two sessions share one pid and see only their own updates;
        ending one keeps the other and closes it on the front; `close()`
        ends all; a login variable survives `inheritEnv: false`. Tests:
        `runtime/acp/connection_test.ts::FR-L58 *`.

### 3.57 FR-L59: ACP Turn-End After The Turn's Last Update

- **Description:** in an ACP session the synthetic turn-end is queued only
  after every notification the front wrote before its `session/prompt`
  response has been handled. The response used to resolve `send()` while
  the drain loop still held trailing chunks, so turn-end overtook them and
  a consumer that stops reading at turn-end lost the end of the reply.
  The session reads the client's received-notification count when the
  response lands and waits for the drain loop to reach it.
- **Tasks:** [acp-session-extensions](tasks/2026/10/acp-session-extensions.md)
- **Acceptance criteria:**
  - [x] A 300-chunk turn arrives whole before turn-end, five runs in a
        row. Test:
        `runtime/acp/session_options_test.ts::FR-L59 turn-end never overtakes the turn's last chunks`.

### 3.58 FR-L60: ACP Session Abort After The Front Died

- **Description:** `abort()` on an ACP session whose front has already
  exited (it crashed mid-turn) raises nothing. The `session/cancel` it
  sends then fails with a broken pipe; there is nothing left to cancel,
  so that rejection is dropped instead of escaping as an unhandled one,
  which fails the consumer's whole test module or process.
- **Tasks:** [acp-session-extensions](tasks/2026/10/acp-session-extensions.md)
- **Acceptance criteria:**
  - [x] A front that exits mid-turn: `send()` rejects, `abort()` and
        `done` settle, nothing surfaces uncaught. Test:
        `runtime/acp/session_options_test.ts::FR-L60 abort after the front died raises nothing uncaught`.

### 3.59 FR-L61: The ACP Front's Own Token Total

- **Description:** the ACP usage mapping (FR-L49) also copies
  `totalTokens` into `CliRunUsage.total_tokens`. The total is the
  provider's own count; recomputing it from the parts would report the
  consumer's arithmetic, and what each part nests differs per front.
  Other runtimes leave `total_tokens` `undefined`.
- **Why:** a consumer that reports cost (flowai's acceptance judge)
  quotes the source's total and never sums it; without the field it
  read `0`.
- **Tasks:** [acp-session-extensions](tasks/2026/10/acp-session-extensions.md)
- **Acceptance criteria:**
  - [x] `totalTokens` reaches `total_tokens` on the invoke result and on
        the session's turn-end. Tests:
        `runtime/acp/mapping_test.ts::FR-L61 usageFromPromptResponse maps every ACP usage field, the total included`,
        `runtime/acp/adapter_test.ts::FR-L49 maps PromptResponse usage to CliRunUsage`,
        `runtime/acp/session_contract_test.ts::FR-L49 turn-end event carries usage`.
