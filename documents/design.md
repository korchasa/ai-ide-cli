# SDS: AI IDE CLI

Design specification for `@korchasa/ai-ide-cli`.

## 1. Introduction

- **Purpose:** Design of the `@korchasa/ai-ide-cli` library — thin wrapper
  around agent-CLI binaries providing normalized invocation, stream parsing,
  and retry. HITL is consumer-owned (ADR-0002).
- **Relation to SRS:** Implements FR-L1..FR-L37 from
  [requirements.md](requirements.md).
- **Embedding-friendly:** every spawned subprocess is tracked through a
  `ProcessRegistry` that the caller can supply per-call (FR-L3). Standalone
  CLI use keeps the module-level default singleton; embedders that host
  several independent runtimes in one Deno process pass private registries
  to scope `killAll` per subsystem.

## 2. Architecture

```
ai-ide-cli/
  types.ts              — shared types (RuntimeId, CliRunOutput, ...)
  process-registry.ts   — pure child-process tracker + shutdown callbacks
  mod.ts                — public API barrel (re-exports all sub-paths)
  runtime/
    types.ts            — barrel re-exporting from capability-types,
                          session-types, errors, adapter-types
    capability-types.ts — RuntimeCapabilities, RuntimeInitInfo,
                          RuntimeLifecycleHooks
    session-types.ts    — RuntimeSession, RuntimeSessionOptions,
                          RuntimeSessionEvent, RuntimeSessionStatus,
                          SYNTHETIC_TURN_END
    errors.ts           — SessionError + 3 typed subclasses
                          (InputClosed/Aborted/Delivery)
    adapter-types.ts    — RuntimeAdapter, RuntimeInvokeOptions,
                          RuntimeInvokeResult, ResolvedRuntimeConfig,
                          RuntimeConfigSource, ExtraArgsMap,
                          RuntimeToolUseInfo
    index.ts            — adapter registry + resolveRuntimeConfig()
    capabilities.ts     — CapabilityInventory types + shared LLM-probe driver
                          (fetchInventoryViaInvoke, parseCapabilityInventoryResponse)
    event-queue.ts      — SessionEventQueue<T>: shared one-shot
                          AsyncIterableIterator FIFO used by every runtime's
                          `session.events`
    session-adapter.ts  — adaptRuntimeSession, adaptEventCallback: shared
                          helpers that translate runtime-specific sessions
                          into runtime-neutral RuntimeSession handles
    content.ts          — extractSessionContent(event) dispatcher +
                          NormalizedContent union: runtime-neutral content
                          extraction from RuntimeSessionEvent (FR-L23).
                          Per-runtime extraction lives in
                          <runtime>/content.ts.
    tool-filter.ts      — validateToolFilter(runtime, opts): shared typed
                          tool-filter validation used by every adapter
                          (FR-L24)
    reasoning-effort.ts — validateReasoningEffort(runtime, opts): shared
                          typed reasoning-effort validation + enum
                          (FR-L25)
    env-cwd-sync.ts     — withSyncedPWD(env, cwd): pure helper that syncs
                          env.PWD with subprocess cwd at the spawn boundary
                          (FR-L33)
    runtime-error-analysis.ts — pure runtime-error analyzer over captured
                          stdout / stderr / event / log fragments (FR-L37)
    log-format.ts       — stampLines(text), tsPrefix(): shared
                          `[HH:MM:SS] ` log-line wrapper used by every
                          adapter so stream.log is uniform across
                          Claude / Codex / Cursor / OpenCode (FR-L40)
    claude-adapter.ts   — Claude RuntimeAdapter (delegates to claude/process)
    opencode-adapter.ts — OpenCode RuntimeAdapter (delegates to opencode/process)
    cursor-adapter.ts   — Cursor RuntimeAdapter (delegates to cursor/process)
    codex-adapter.ts    — Codex RuntimeAdapter (delegates to codex/process + codex/session)
  claude/
    process.ts          — buildClaudeArgs, invokeClaudeCli, executeClaudeProcess
    stream.ts           — processStreamEvent, extractClaudeOutput, FileReadTracker,
                          formatEventForOutput, formatFooter
                          (stampLines / tsPrefix re-exported from
                          runtime/log-format.ts for back-compat; FR-L40)
    session.ts          — openClaudeSession, buildClaudeSessionArgs, ClaudeSession
                          (streaming-input session with piped stdin)
    content.ts          — extractClaudeContent (per-runtime extractor; FR-L23)
    nonessential-traffic.ts — withNonessentialTrafficDisabled(env): pure
                          helper that sets
                          CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 at
                          the spawn boundary (FR-L45)
  opencode/
    process.ts          — invokeOpenCodeCli runner; re-exports helpers
                          from argv/events/transcript modules
    argv.ts             — buildOpenCodeArgs,
                          OPENCODE_RESERVED_FLAGS / POSITIONALS /
                          INTENTIONALLY_OPEN_FLAGS
    events.ts           — OpenCodeStreamEvent typed union (canonical
                          home), formatOpenCodeEventForOutput,
                          extractOpenCodeOutput, openCodeToolUseInfo
    transcript.ts       — exportOpenCodeTranscript,
                          OpenCodeTranscriptResult
    session.ts          — openOpenCodeSession, OpenCodeSession (streaming-input
                          session backed by `opencode serve` + HTTP + SSE);
                          re-exports parseOpenCodeSseFrame /
                          extractOpenCodeSessionId / OpenCodeSessionEvent
                          for back-compat
    sse.ts              — OpenCodeSessionEvent, parseOpenCodeSseFrame,
                          extractOpenCodeSessionId, pickFreePort,
                          decodeConcat (SSE-frame parsing helpers split out
                          of session.ts for focused unit tests)
    content.ts          — extractOpenCodeContent (per-runtime extractor; FR-L23)
  cursor/
    process.ts          — buildCursorArgs, invokeCursorCli, extractCursorOutput,
                          formatCursorEventForOutput
    session.ts          — openCursorSession, CursorSession (faux streaming
                          session: create-chat + resume-per-send); re-exports
                          buildCursorSendArgs / createCursorChat /
                          CreateCursorChatOptions for back-compat
    argv.ts             — buildCursorSendArgs (per-send `cursor agent -p
                          --resume` argv builder)
    chat.ts             — createCursorChat, CreateCursorChatOptions
                          (`cursor agent create-chat` invocation)
    pumps.ts            — pumpCursorStdout, pumpCursorStderr, decodeConcat
                          (per-send subprocess stdout/stderr pumps)
    content.ts          — extractCursorContent (per-runtime extractor; FR-L23/FR-L30)
  codex/
    process.ts          — invokeCodexCli runner; re-exports helpers from
                          argv/run-state/transcript modules
    argv.ts             — buildCodexArgs, permissionModeToCodexArgs,
                          CODEX_RESERVED_FLAGS,
                          CODEX_RESERVED_POSITIONALS,
                          CODEX_INTENTIONALLY_OPEN_FLAGS
    run-state.ts        — CodexRunState, applyCodexEvent,
                          extractCodexOutput,
                          codexItemToToolUseInfo,
                          formatCodexEventForOutput
    transcript.ts       — defaultCodexSessionsDir, findCodexSessionFile
    exec-events.ts      — CodexExecEvent / CodexExecItem typed unions +
                          parseCodexExecEvent (snake_case NDJSON protocol
                          for `codex exec --json`)
    app-server.ts       — CodexAppServerClient, CodexAppServerError,
                          CodexAppServerNotification (JSON-RPC transport for
                          `codex app-server --listen stdio://`)
    app-server-internals.ts — NotificationQueue (private async-iterable
                          queue backing CodexAppServerClient.notifications),
                          decodeConcat, abortReason
    session.ts          — openCodexSession, CodexSession,
                          permissionModeToThreadStartFields,
                          expandCodexSessionExtraArgs, updateActiveTurnId
                          (streaming-input session over app-server)
    content.ts          — extractCodexContent (per-runtime extractor; FR-L23)
  skill/
    types.ts            — SkillDef, SkillFrontmatter (union of all IDE fields)
    parser.ts           — parseSkill(dir) → SkillDef
    mod.ts              — barrel export for @korchasa/ai-ide-cli/skill
  e2e/                  — opt-in real-binary test suite (FR-L31)
    _helpers.ts         — detectBinary, e2eEnabled, resolveEnabledMap, ceiling,
                          ONE_WORD_OK/DONE, LONG_COUNT_PROMPT
    _matrix.ts          — SESSION_CONTRACT_MATRIX (9 scenarios incl.
                          codex-typed-notification-narrowing FR-L26),
                          RUNTIME_SPECS (per-runtime turn-end predicates),
                          DEFAULT_CEILING_MS, CURSOR_CEILING_MS
    session_matrix_e2e_test.ts — Deno.test generator: RuntimeId × matrix
    invoke_abort_e2e_test.ts   — Cross-runtime invoke abort triple (FR-L15)
    tool_use_observed_e2e_test.ts — Cross-runtime onToolUseObserved
                          (FR-L16) on Claude / OpenCode / Codex
    tool_filter_e2e_test.ts    — Claude argv-propagation smoke for
                          allowedTools / disallowedTools (FR-L24)
    lifecycle_hooks_e2e_test.ts — Cross-runtime RuntimeLifecycleHooks
                          (FR-L17) onInit + onResult check
    reasoning_effort_e2e_test.ts — Claude / Codex argv-propagation smoke
                          for typed reasoningEffort (FR-L25)
    claude_settings_e2e_test.ts — Claude settingSources (FR-L18): [] stays
                          logged in, ["local"] loads only local settings
    claude_hook_events_e2e_test.ts — Claude typed hook events + tool-hook
                          effort.level round trip via --settings (FR-L25)
    cursor_typed_stream_e2e_test.ts — Cursor --yolo + Read tool, asserts
                          parseCursorStreamEvent / unwrapCursorToolCall /
                          onToolUseObserved against live binary (FR-L30)
    runtime_error_analysis_e2e_test.ts — gated capture-harness smoke for
                          runtime-error analysis; temp HOME / log dirs only
                          and no quota exhaustion (FR-L37)
```

**Dependency rule:** All arrows point inward. Runtime-specific modules import
from `types.ts` and `process-registry.ts`. Adapters import from their
runtime's `process.ts`. `mod.ts` re-exports everything. Zero imports from
engine or any external workflow package.

## 3. Components

### 3.1 `types.ts` — Shared Types

`RuntimeId` union: `"claude" | "opencode" | "cursor" | "codex"`.
`VALID_RUNTIME_IDS` array for config validation.

`CliRunOutput` — runtime-neutral output shape:
`result`, `session_id`, `total_cost_usd`, `duration_ms`, `duration_api_ms`,
`num_turns`, `is_error`, optional `permission_denials`, `runtime`,
`transcript_path`, `transcript_error`, `usage`, `structured_output` +
`structured_output_error` (FR-L50). All runtime extractors produce this
shape. `CliRunUsage`: `input_tokens`, `output_tokens`, `cached_tokens`,
`cache_write_tokens` (FR-L49), `reasoning_tokens`, `total_tokens` (FR-L61,
ACP only), `cost_usd` — absent = not reported.

### 3.2 `process-registry.ts` — Process Tracker

Pure tracker. No signal wiring. Two flavors share one implementation:

- **`ProcessRegistry` class** — instance-scoped. Each instance owns a
  private `Set<Deno.ChildProcess>` and a private shutdown-callback array.
  `killAll()` is scoped to the instance. Constructor accepts
  `{ graceMs }` (default 5000). API: `register(p)`, `unregister(p)`,
  `onShutdown(cb)` (returns disposer), `killAll()`. Test helpers
  `_reset` / `_getProcesses` / `_getShutdownCallbacks` prefixed with `_`.
- **Default singleton + free functions.** Module-level `defaultRegistry`
  is a `ProcessRegistry` instance; `register`, `unregister`,
  `onShutdown`, `killAll`, `_reset`, `_getProcesses`,
  `_getShutdownCallbacks` are thin wrappers over it for backward
  compatibility and standalone CLI use.

`killAll()` sequence (both flavors): SIGTERM all →
`Promise.race([allSettled, graceMs timeout])` → SIGKILL survivors →
run shutdown callbacks. `register(p, {processGroup: true})` marks a group
leader (FR-L51); both signals then go to `-pid` via the exported
`signalChild(p, sig, processGroup)`, which every adapter kill path also
uses. The wait ends when leaders exit, so a member ignoring SIGTERM gets
SIGKILL then.

`processRegistry` is **required** on `RuntimeInvokeOptions` and
`RuntimeSessionOptions` (and on every per-runtime invoke/session options
type). Standalone callers explicitly pass the module-level
`defaultRegistry`; embedders hosting multiple runtimes in one process
pass per-scope `ProcessRegistry` instances so `killAll` is bounded.
Making the field required eliminates the silent fallback that previously
let multi-runtime embedders accidentally share the global registry —
shutdown is no longer ambiguous about which subprocesses are in scope.

### 3.3 `runtime/` — Adapter Layer

**`runtime/types.ts`:**

- `RuntimeCapabilities` — feature flags per adapter: `permissionMode`,
  `transcript`, `toolUseObservation`, `session`,
  `capabilityInventory`, `toolFilter`, `reasoningEffort`,
  `sessionFidelity?: "native" | "emulated"` (omitted ⇒ `"native"`).
  Cursor advertises `"emulated"` because `openCursorSession` spawns a
  fresh subprocess per send; every other adapter advertises `"native"`.
- `RuntimeInvokeOptions` — normalized invocation options: `taskPrompt`,
  `resumeSessionId`, `model`, `permissionMode`, `extraArgs`, `timeoutSeconds`,
  `maxRetries`, `retryDelaySeconds`, `onOutput`, `streamLogPath`, `verbosity`,
  `cwd`, `agent`, `systemPrompt`, `systemPromptFile` (one-shot Claude
  file-based system prompt; other runtimes reject), `env`, `onEvent`,
  `allowedTools`, `disallowedTools` (FR-L24), `processRegistry` (FR-L3 — **required**
  `ProcessRegistry` instance for scoping the spawned subprocess; standalone
  callers pass the module-level `defaultRegistry`).
- `RuntimeInvokeResult` — `{ output?: CliRunOutput; error?: string;
  error_category?: RuntimeErrorCategory; runtime_error?: RuntimeErrorAnalysis }`.
  `runtime_error` is additive and populated only from trusted adapter
  failure paths. Known subtypes are precise; otherwise adapters may return
  `kind: "runtime_error"` after they already know the failure came from the
  runtime.
- `RuntimeSessionOptions` — streaming-session options: `agent`, `systemPrompt`,
  `resumeSessionId`, `extraArgs`, `permissionMode`, `model`, `signal`, `cwd`,
  `env`, `settingSources`, `allowedTools`, `disallowedTools` (FR-L24),
  `onEvent`, `onStderr`, `processRegistry` (FR-L3 — same semantics as
  on `RuntimeInvokeOptions`). Omits one-shot-only fields
  (`taskPrompt`, retries, timeouts, hooks). **Out of scope by design:**
  per-turn `timeoutSeconds`/`maxRetries`/`retryDelaySeconds` — caller-owned
  via `AbortSignal` + reopen with `resumeSessionId`; mid-session model /
  permissionMode / extraArgs changes likewise require reopening (flags are
  bound to the subprocess at spawn time).
- `RuntimeSession` — live handle: `runtime`, `sessionId` (readonly string;
  `""` on Claude until first `system/init` event, synchronous for other
  three adapters), `send(content)`,
  `events: AsyncIterableIterator<RuntimeSessionEvent>` (one-shot — see
  FR-L21 / FR-L22), `endInput()`, `abort(reason?)`,
  `done: Promise<RuntimeSessionStatus>`. The neutral interface deliberately
  omits `pid` — it's a leaky implementation detail that cannot be stable
  across runtimes (Cursor has no long-lived backing process). Runtime-specific
  handles may expose `pid` and native id aliases (`chatId`, `threadId`).
- **Uniform session contract:** `send` resolves on input acceptance (never
  blocks for turn completion); rejects with a `SessionError` subclass
  (`SessionInputClosedError` / `SessionAbortedError` /
  `SessionDeliveryError` — see FR-L22). `endInput` is signal-only and
  returns promptly (full shutdown observed via `done`); `abort` is
  idempotent; `events` is single-consumer and includes one
  {@link SYNTHETIC_TURN_END} event per completed turn (FR-L21); `done`
  always resolves. Verified by `runtime/session_contract_test.ts`.
- `RuntimeSessionEvent` — `{ runtime, type, raw, synthetic? }`; raw payload
  preserved for runtime-specific typed access. `synthetic: true` marks
  adapter-injected events (the shipped synthetics are turn-end from every
  adapter and Cursor's open-time `system.init` / `send_failed` events).
- `SYNTHETIC_TURN_END` — `"turn-end"` constant; uniform turn-boundary
  marker emitted once per completed turn by every adapter.
- `SessionError` / `SessionInputClosedError` / `SessionAbortedError` /
  `SessionDeliveryError` — typed `send()` failures so consumers branch on
  `instanceof` rather than message prefixes. Transport-level causes
  attached via standard `Error.cause`.
- `RuntimeSessionStatus` — `{ exitCode, signal, stderr }`.
- `RuntimeAdapter` — interface: `id`, `capabilities`,
  optional `capabilitiesFor?(transport: TransportOption): RuntimeCapabilities`
  (FR-L39 — pilots override `"acp"` to reflect transport-bound
  downgrades; default delegates to `capabilities`), `invoke(opts)`,
  optional `openSession?(opts)` (only when
  `capabilities.session === true`), optional `fetchCapabilitiesSlow?(opts)`
  (only when `capabilities.capabilityInventory === true`).
- `CapabilityInventory` — `{ runtime, skills: CapabilityRef[], commands:
  CapabilityRef[] }`. `CapabilityRef` — `{ name: string; plugin?: string }`.
- `FetchCapabilitiesOptions` — `{ cwd?, signal?, timeoutSeconds?, env?,
  model? }`. See `capabilityInventory` specifics in §4 and FR-L20.
- `ResolvedRuntimeConfig` — effective config after cascade resolution.
- `RuntimeConfigSource` — structural shape for cascade input. No workflow
  type dependency.

**`runtime/index.ts`:**

- `ADAPTERS` record keyed by `RuntimeId`.
- `getRuntimeAdapter(id)` — lookup.
- `resolveRuntimeConfig({defaults, node, parent})` — merges map-shape
  `runtime_args` from all cascade levels last-writer-wins. `null` survives
  the merge and suppresses the flag at expansion time. Model and
  `permissionMode` use first-defined-wins (node > parent > defaults).
- Re-exports `expandExtraArgs` from `runtime/argv.ts` to preserve the
  long-standing public API surface in `mod.ts`.

**`runtime/argv.ts`:**

- `expandExtraArgs(map, reserved?)` — flattens `ExtraArgsMap` into argv.
  Value semantics: `""` → bare flag; any other string → `--key value`;
  `null` → drop. Throws synchronously on reserved keys.
- Cycle-free leaf module: imports only `ExtraArgsMap` from `./types.ts`,
  nothing from `<runtime>/*` or `*-adapter.ts`. Exists so adapter
  `process.ts` / `session.ts` modules can pull the helper without
  re-entering `runtime/index.ts` and tripping a TDZ on `ADAPTERS` when
  any `*-adapter.ts` is loaded as the direct entry point.

**`runtime/runtime-error-analysis.ts` — Runtime Error Analysis (FR-L37):**

Pure classifier for captured runtime failure signals. Public API:
`analyzeRuntimeErrorSignal(input)` plus `RuntimeErrorAnalysis`,
`RuntimeErrorAnalysisInput`, `RuntimeErrorKind`, `RuntimeErrorSource`,
`RuntimeErrorConfidence`.

Input accepts `{runtime?, source, text?, event?, assumeRuntimeError?}` where
source is one of `stdout | stderr | event | log | error_string`. The analyzer
extracts facts from the supplied text / event only; it never spawns a CLI,
reads files, writes files, mutates env, or calls adapters. Malformed event
payloads and ambiguous non-error prose return `undefined`. When an adapter
sets `assumeRuntimeError`, unclassified text returns
`kind: "runtime_error"` with low confidence.

Taxonomy:

- `quota` — usage-limit / insufficient-credit / billing-limit failures.
- `rate_limit` — retryable throttling (`rate limit`, `too many requests`,
  `retry after`, `retry in`).
- `context_window` — context length / maximum context window failures.
- `token_budget` — output-token / max-token budget failures.
- `auth` — invalid API key, unauthenticated, unauthorized.
- `policy` — permission / policy denials from upstream providers.
- `plan_limit` — subscription / entitlement limits, e.g. Cursor Free-plan
  named-model restriction.
- `runtime_error` — adapter-confirmed runtime failure with no safe subtype.

Classification is conservative: HTTP status + matching message yields
`confidence: "high"`; strong plain-text patterns yield `"medium"`; generic
fallbacks yield `"low"`. Optional fields preserve observed facts:
`statusCode`, `providerCode`, `resetAt`, `retryAfterSeconds`, `message`.
Reset timestamps are normalized only for `T` → space; timezone inference is
not attempted.

Capture protocol: OpenCode may create
`~/.local/share/opencode/repos` even for `--version`, so every real-binary
capture uses temp `HOME` and temp `OPENCODE_LOG_DIR`. The e2e harness proves
the capture environment is isolated and gates on `E2E=1`; it never attempts
to exhaust quota or rate limits.

Adapter integration boundary: OpenCode upstream-fatal HTTP 401 / 402 /
403 / 429 log detections are wired to
`RuntimeInvokeResult.runtime_error` while preserving the existing
human-readable `error` string byte-for-byte. Cursor stderr process failures
are wired too: Free-plan named-model errors map to `plan_limit`, unknown
stderr maps to generic `runtime_error`. Stream stalls remain
`error_category: "stream_stall"` with no `runtime_error`; non-fatal HTTP 503
log lines stay unclassified. Codex classifies permanent HTTP 400
`invalid_request_error` → `error_category: "invalid_request"` (FR-L41) via
`classifyCodexErrorText`, skipping the retry loop and propagating the category
so consumers short-circuit continuation; transient/unknown Codex payloads and
Claude plain error-strings stay deferred until runtime-specific evidence is
captured.

**`runtime/setting-sources.ts` (FR-L18):**

- `SettingSource` = `'user' | 'project' | 'local'`; `SETTING_SOURCES`
  lists them; `validateSettingSources(sources?)` throws on any other
  member.
- Consumed by `buildClaudeRunOptionArgs` (`claude/process.ts`, shared by
  `buildClaudeArgs` and `buildClaudeSessionArgs`): validate → reject a
  `claudeArgs["--setting-sources"]` collision → push
  `--setting-sources <join(",")>` when the field is set (resume too).
  `--setting-sources` sits in `CLAUDE_INTENTIONALLY_OPEN_FLAGS`. The spawn
  env is not touched, so login lookup (keychain by `$USER`, FR-L53) and
  the session files stay in the host config root.

**`runtime/content.ts` — Normalized Content Extraction (FR-L23):**

- `NormalizedContent` discriminated union: `NormalizedTextContent`
  (streaming text with `cumulative` flag), `NormalizedToolContent`
  (tool invocation — id, name, optional input), `NormalizedFinalContent`
  (complete assistant reply).
- `extractSessionContent(event): NormalizedContent[]` — pure
  dispatcher keyed on `event.runtime`, with an ACP-shape arm (FR-L39)
  checked before the per-runtime switch via `isAcpShapedEvent`
  (`event.type === "session/update"` or nested
  `raw.update.sessionUpdate` string). Synthetic events and
  unrecognized types return `[]`. Never throws on malformed payloads.
- Per-runtime extractor functions live in `<runtime>/content.ts`
  (`claude/content.ts:extractClaudeContent`,
  `cursor/content.ts:extractCursorContent`,
  `codex/content.ts:extractCodexContent`,
  `opencode/content.ts:extractOpenCodeContent`); the shared ACP-arm
  extractor lives in `runtime/acp/content.ts:extractAcpContent`. The
  dispatcher in `runtime/content.ts` is the only allowed `runtime/ →
  <runtime>/` and `runtime/ → runtime/acp/` consumer (mirrors the
  `runtime/index.ts` adapter aggregation).
- Per-runtime extractors:
  - **Claude / Cursor** (shared — stream-json): `assistant` event
    fans out `raw.message.content[]` preserving source order
    (`text` → text content, `tool_use` → tool content, `thinking`
    skipped); `result` event with string `result` → final content.
  - **Codex** (app-server v2 JSON-RPC, **camelCase**):
    `item/agentMessage/delta` → delta text;
    `item/completed` with `item.type === "agentMessage"` → final
    text (from `item.text` — direct, not `content[]`); tool items
    (`commandExecution` / `fileChange` / `webSearch` /
    `mcpToolCall` / `dynamicToolCall`) lift via
    `codex/items.ts:parseAppServerItem` (see §3.10.2) and render as
    `{kind:"tool", id, name, input}`. The parallel snake_case NDJSON
    parser `parseExecItem` is the exec-side counterpart (also in
    `codex/items.ts`); both lift into the shared `CodexConceptualItem`
    so adding a kind only touches the two parsers.
  - **OpenCode** (SSE): `message.part.updated` with text part → text
    content; with tool part at terminal state (`completed`/`failed`),
    with resolvable id → tool content. Mirrors `openCodeToolUseInfo`'s
    FR-L16 filtering rule.
  - **ACP transport** (FR-L39 pilots — claude / codex / opencode):
    `session/update` notifications with
    `update.sessionUpdate === "agent_message_chunk"` → delta text
    (`cumulative: false` — ACP emits deltas, not running totals);
    with `tool_call_update` → tool content (`name` falls back from
    `title` to `kind`; `input` threads through `rawInput`). Other
    variants (`plan`, `current_mode_update`, future kinds) return
    `[]`.
- **Documented gaps** (kept visible in `runtime/CLAUDE.md` too):
  - OpenCode has no native final-text event → consumers flush the
    last `cumulative:true` text on `SYNTHETIC_TURN_END`.
  - Claude `thinking` blocks → skipped; reserved for a future
    `kind:"reasoning"` variant.
  - Claude `user` events carrying tool results → skipped; reserved
    for a future `kind:"tool-result"` variant.
  - Timing asymmetry: Claude / Cursor dispatch tools at
    assistant-decision time; OpenCode / Codex at completion time.

### 3.4 `claude/process.ts` — Claude Runner

`buildClaudeArgs(opts: ClaudeInvokeOptions)`: constructs argv.
Order: `--permission-mode` → tool-filter flag (FR-L24, see below) →
`claudeArgs` → `--resume` → `-p` → `--agent` → `--append-system-prompt`
or `--append-system-prompt-file` → `--model` →
`--output-format stream-json --verbose`. `systemPromptFile` is
one-shot-only, mutually exclusive with `systemPrompt`, and collides with
legacy `claudeArgs["--append-system-prompt-file"]` only when the typed
field is set. Resume skips `--agent`, prompt injection, and `--model`
(session inherits) but **does** re-emit the tool-filter flag (filtering is not part of
session state).

**`PermissionMode` enum (canonical home: `claude/permission-mode.ts`).**
Narrowed Claude `--permission-mode` values: `"acceptEdits" |
"bypassPermissions" | "default" | "plan"`. Re-exported from `mod.ts` as
`@deprecated` for one release; consumers should switch to
`@korchasa/ai-ide-cli/claude/permission-mode`. `validateClaudePermissionMode`
runs in `buildClaudeArgs` and `buildClaudeSessionArgs` before the flag is
emitted; throws synchronously on unknown values, mirroring
`validateToolFilter` and `validateReasoningEffort`. Other runtimes
(`opencode`, `cursor`, `codex`) keep `permissionMode: string` and apply
their own per-adapter mappings (no shared enum).

**FR-L24 tool filter.** `buildClaudeArgs` (and
`buildClaudeSessionArgs`) calls the shared `validateToolFilter("claude",
opts)` from `runtime/tool-filter.ts` **before** `expandExtraArgs`. The
validator throws synchronously on (a) both `allowedTools` and
`disallowedTools` set, (b) empty array or empty-string members, or (c)
typed field set AND any of `--allowedTools` / `--allowed-tools` /
`--disallowedTools` / `--disallowed-tools` / `--tools` present in
`claudeArgs`. On success it returns `"allowed"` / `"disallowed"` /
`undefined`; the builder emits `--allowedTools <comma-joined>` OR
`--disallowedTools <comma-joined>` as exactly two argv tokens (comma
join matches the CLI's "comma or space-separated" grammar). The
legacy path — `extraArgs` carrying the raw flags without a typed
field — stays untouched, so `CLAUDE_RESERVED_FLAGS` is **not**
extended with the tool-filter keys.

`invokeClaudeCli(opts)`: retry loop with exponential backoff. On `is_error`
result → retry. On exception → retry. Returns `RuntimeInvokeResult`.

`executeClaudeProcess(args, ...)`: spawns `Deno.Command("claude")` with
`{ CLAUDECODE: "", ...env }` env override. Optional `env` param merged on
top. Reads stdout as NDJSON lines, delegates to `processStreamEvent()` from
`claude/stream.ts`. Optional `onEvent` threaded into `StreamProcessorState`.
Collects stderr. Timeout via `setTimeout` → `SIGTERM`. Registered/unregistered
in process registry.

### 3.5 `claude/stream.ts` — Stream Processing

Typed `ClaudeStreamEvent` discriminated union:
`ClaudeSystemEvent | ClaudeHookStartedEvent | ClaudeHookResponseEvent |
ClaudeAssistantEvent | ClaudeUserEvent | ClaudeResultEvent |
ClaudeUnknownEvent`. Assistant message content is a tagged union of
`ClaudeTextBlock | ClaudeToolUseBlock | ClaudeThinkingBlock`. Hook
events (`system.hook_started`, `system.hook_response`, Claude Code
2.1.133+) carry `hook_id` / `hook_name` / `hook_event` plus, on the
response variant, `output` / `stdout` / `stderr` / `exit_code` /
`outcome` (`"success"` / `"error"`); consumers narrow them off the
`subtype` string-literal discriminator. Emission: `SessionStart` hooks
by default, every hook with `--include-hook-events` (via `claudeArgs`;
v2.1.302). Index signatures `[key: string]: unknown` on every
event preserve forward-compat upstream fields without casts.

`parseClaudeStreamEvent(line)`: pure function returning
`ClaudeStreamEvent | null`. Returns `null` on empty input, invalid JSON,
non-object payloads, or a missing string `type`.

`processStreamEvent(event, state)`: mutable state bag
(`StreamProcessorState`). Fixed dispatch order:

1. `state.onEvent?.(event)` — raw escape hatch.
2. Typed lifecycle hook (`hooks.onInit` / `onAssistant` / `onResult` /
   `onHookStarted` / `onHookResponse`) with the narrowed event.
   `onInit` fires for every `type:"system"` event regardless of
   subtype (backward-compat); `onHookStarted` / `onHookResponse`
   additionally fire when subtype matches (FR-L25).
3. For each `tool_use` block inside `assistant`, `onToolUseObserved` is
   awaited; `"abort"` sets `state.denied` and calls
   `state.abortController?.abort()`.
4. Internal state mutations — `turnCount++`, `FileReadTracker`,
   `extractClaudeOutput()` on `result`, log writes, terminal forwarding.

`extractClaudeOutput(event: ClaudeResultEvent)`: maps result event fields
to `CliRunOutput` with `runtime: "claude"`.

`formatEventForOutput(event, verbosity?)`: one-line summaries.
`system/init` → model info. `assistant` → text preview + tool names.
Semi-verbose skips `tool_use` blocks.

`FileReadTracker`: per-path read counter with configurable threshold.
`track(path)` → warning string or null. Pure class.

`formatFooter(output)`: `status=<ok|error> duration=<X>s cost=$<Y>
turns=<N>`. Claude-specific (consumes `usage` / `total_cost_usd`).

`stampLines` and `tsPrefix` re-exported from `runtime/log-format.ts` for
backwards compatibility with `@korchasa/ai-ide-cli/claude/stream`
imports (FR-L40); canonical home is the runtime module.

### 3.6 `claude/session.ts` — Streaming-Input Session

`buildClaudeSessionArgs(opts)`: constructs argv.
Order: `--permission-mode` → expanded `claudeArgs` → `--resume` → `-p`
(bare, no value) → `--agent` → `--append-system-prompt` → `--model` →
`--output-format stream-json --verbose --input-format stream-json`.
Resume skips `--agent`, `--append-system-prompt`, `--model`. `--input-format`
is reserved (added to `CLAUDE_RESERVED_FLAGS`).

`openClaudeSession(opts)`: spawns `Deno.Command("claude")` with
`stdin: "piped"`, `stdout: "piped"`, `stderr: "piped"`. `settingSources`
reaches argv through the shared `buildClaudeRunOptionArgs` (FR-L18).
Returns `ClaudeSession`:

- `sessionId` — getter returning the latest `session_id` observed in
  stream events (`""` until the first `system/init`; then populated for
  the session's lifetime). `adaptRuntimeSession` re-exports it as
  `RuntimeSession.sessionId` through a pass-through getter so the neutral
  handle reflects late population without re-wrapping.
- `send(content)` — writes `{"type":"user","message":{"role":"user","content":…}}\n`
  to stdin. Accepts string or pre-built `ClaudeSessionUserInput`. Resolves
  as soon as the JSONL envelope is flushed (the CLI processes it
  asynchronously; turn completion is observable via `events`). Rejects
  with typed `SessionError` subclasses: `SessionAbortedError` /
  `SessionInputClosedError` / `SessionDeliveryError` (FR-L22).
- `events` — single-consumer async iterator (`AsyncIterableIterator<T>`,
  one-shot) backed by the shared `SessionEventQueue<T>` from
  `runtime/event-queue.ts`. Background stdout
  pump decodes NDJSON, parses via `parseClaudeStreamEvent`, enqueues events
  and fires `onEvent`. The neutral adapter layer injects one synthetic
  `{type: "turn-end", synthetic: true, raw: <native result>}` event after
  each `result` event via the shared `isTurnEnd` predicate threaded
  through `adaptRuntimeSession` / `adaptEventCallback` (FR-L21).
- `endInput()` — closes the stdin writer and returns promptly
  (signal-only). The CLI finishes the current turn and exits on its own;
  full shutdown is observable via `done`.
- `abort(reason?)` — idempotent SIGTERM; `forceCloseStdin()` in parallel.
- `done` — resolves with `ClaudeSessionStatus { exitCode, signal, stderr }`
  after stdout/stderr pumps drain and process exits. Always force-closes
  stdin in the finalizer to satisfy Deno's leak detector.

External `AbortSignal` composed via listener; process-registry
(`register`/`unregister`) wraps the subprocess lifecycle.

### 3.7 `opencode/process.ts` — OpenCode Runner

Module split: `argv.ts` owns the argv builder, `events.ts` owns the
typed `OpenCodeStreamEvent` union + formatter + output extractor +
tool-use info, `transcript.ts` owns `exportOpenCodeTranscript`. The
runner in `process.ts` re-exports every helper so existing imports keep
working.

`buildOpenCodeArgs(opts)` (`opencode/argv.ts`): `run` → `--session` →
`--model` → `--agent` → `--dangerously-skip-permissions` → `extraArgs` →
`--format json` → `--` → prompt. The `--` separator forces yargs to
treat the merged `systemPrompt + taskPrompt` as positional even when it
begins with `-` (e.g. YAML frontmatter `---` from an agent markdown
file); without it opencode prints usage and exits with code 1.

`extractOpenCodeOutput(lines)`: parses collected NDJSON lines. Event types:
`step_start` (increment steps), `text` (accumulate result), `tool_use`
(tool invocation), `step_finish` (cost), `error` (error message). Returns
`CliRunOutput` with `runtime: "opencode"`.

### 3.8 `opencode/session.ts` — OpenCode Streaming-Input Session

`openOpenCodeSession(opts)`: spawns `Deno.Command("opencode")` with
`["serve", "--hostname", <host>, "--port", <free>]`, `stdin: "null"`,
`stdout/stderr: "piped"`. `pickFreePort()` allocates via ephemeral
`Deno.listen({port:0})` then closes — accepts a small race window. Stdout
pump parses lines until `"listening on "` is seen, resolving a ready latch.
Stderr pump forwards decoded lines to `onStderr` and retains bytes for
terminal aggregation. If the subprocess exits before ready, the latch
rejects and the registry is cleaned up.

Once ready, either reuses `opts.resumeSessionId` or `POST /session → {id}`.
Returns `OpenCodeSession { pid, sessionId, baseUrl, send, events, endInput,
abort, done }`:
- `send(content)` — `POST /session/:id/prompt_async` with body
  `{ parts: [{type:"text", text:content}], agent?, model?, system? }`.
  `model` string of shape `"<providerID>/<modelID>"` is split into
  `{providerID, modelID}`; any other string passes through. Resolves on
  HTTP 204 (input accepted); turn completion is observable via `events`.
  Rejects with typed `SessionError` subclasses: `SessionAbortedError` /
  `SessionInputClosedError` / `SessionDeliveryError` — the last wraps the
  non-2xx response text and any network-level `fetch` failure (FR-L22).
- `events` — single-consumer async iterator (`AsyncIterableIterator<T>`,
  one-shot) backed by the shared `SessionEventQueue<T>` from
  `runtime/event-queue.ts`. SSE pump reads
  `GET /event`, splits on `\n\n`, delegates each frame to
  `parseOpenCodeSseFrame`, dispatches session-scoped events (by
  `extractOpenCodeSessionId`) onto the queue, fires `onEvent` for every
  frame (including global). Tracks `isIdle` from `session.status` and
  `session.idle` events for graceful-close gating. On every busy → idle
  transition (edge-triggered) the dispatcher injects a synthetic
  `{type: "turn-end", synthetic: true, raw: <native>}` event into the
  queue — works uniformly whether the server emitted `session.idle`, a
  `session.status { status: idle }` frame, or both (FR-L21).
- `endInput()` — signal-only: flips the `inputClosed` flag and returns
  promptly. A background task (`waitForIdleAndTeardown`) waits for the
  next session-scoped `session.idle` event (with a 500 ms grace for a
  just-issued send) and then aborts the SSE fetch and SIGTERMs the
  server. Full shutdown is observable via `done`. Idempotent.
- `abort(reason?)` — sets `aborted=true`, fires-and-forgets
  `POST /session/:id/abort`, aborts the SSE fetch, SIGTERMs the server.
  Idempotent.
- `done` — resolves with
  `OpenCodeSessionStatus { exitCode, signal, stderr }` after stdout/stderr/
  SSE pumps drain and process exits. External `AbortSignal` composed via
  listener; process-registry (`register`/`unregister`) wraps the
  subprocess lifecycle.

`parseOpenCodeSseFrame(frame)` and `extractOpenCodeSessionId(event)` are
exported for unit testing. `extractOpenCodeSessionId` checks
`properties.sessionID`, then nested `properties.part.sessionID` and
`properties.info.sessionID` where the server places it for
`message.part.*` / `message.updated` variants.


### 3.9 `cursor/process.ts` — Cursor Runner

`buildCursorArgs(opts)`: `agent` → `-p` → `--resume` → `--model` →
`--yolo` → `extraArgs` → `--output-format stream-json` → `--trust` →
prompt. Resume skips `--model`.

`extractCursorOutput(event)`: maps result event to `CliRunOutput` with
`runtime: "cursor"`. Cursor's stream-json shape is **NOT** identical to
Claude — see `cursor/stream.ts` (FR-L30) for the empirically captured
taxonomy.

`formatCursorEventForOutput(event, verbosity?)`: one-line summaries.
Handles `system/init`, `assistant` (text blocks only — Cursor does not
inline tool blocks; tool calls are sibling `tool_call/*` events) and
`result/success`.

`invokeCursorCli(opts)`: prepends system prompt to task prompt (no
dedicated flag). Retry loop with exponential backoff. Real-time NDJSON
processing with log file + terminal output forwarding. Fires
`onToolUseObserved` (FR-L30) on every `tool_call/started` event;
`"abort"` decision triggers SIGTERM and synthesizes a `CliRunOutput`
with `is_error: true` plus a single `permission_denials[]` entry —
symmetric with Claude. Cursor-specific lifecycle hooks (`cursorHooks`)
expose typed `onInit` / `onAssistant` / `onResult` callbacks.

Tool filter (FR-L24): `capabilities.toolFilter === false`.
`allowedTools` / `disallowedTools` are validated (same rules as Claude
via `validateToolFilter`) and ignored in argv; first set-value call
emits one `console.warn` per process.

### 3.10.0 `cursor/stream.ts` — Typed Stream-JSON Events (FR-L30)

Discriminated union `CursorStreamEvent` mirroring the empirically
captured taxonomy of `cursor agent -p --output-format stream-json`:

- `CursorSystemInitEvent` (`type: "system", subtype: "init"`) — carries
  `apiKeySource`, `cwd`, `session_id`, `model`, `permissionMode`.
- `CursorUserEvent` (`type: "user"`) — echoed user message.
- `CursorThinkingDeltaEvent` (`type: "thinking", subtype: "delta"`) —
  streaming reasoning chunk with `text`. **Very high volume** (~90% of
  events for a typical prompt).
- `CursorThinkingCompletedEvent` (`type: "thinking", subtype:
  "completed"`) — end-of-reasoning marker.
- `CursorAssistantEvent` (`type: "assistant"`) — `message.content[]` of
  `{type:"text", text}` blocks **only**. Cursor does NOT inline tool
  blocks (unlike Claude's `tool_use` blocks).
- `CursorToolCallStartedEvent` / `CursorToolCallCompletedEvent` (`type:
  "tool_call"`, `subtype: "started" | "completed"`) — separate top-level
  events with `call_id`, `model_call_id`, and a wrapper payload
  `tool_call: {<name>ToolCall: {args | result}}` (e.g. `readToolCall`,
  `grepToolCall`). The single key encodes the tool name; `args` on
  `started`, `result` (or `result.error.errorMessage` on failure) on
  `completed`.
- `CursorResultEvent` (`type: "result", subtype: "success"`) — terminal
  event with `result`, `duration_ms`, `duration_api_ms`, `is_error`,
  `request_id`, and `usage: {inputTokens, outputTokens, cacheReadTokens,
  cacheWriteTokens}`. Note: cursor does **not** emit `total_cost_usd`.
- `CursorUnknownEvent` — forward-compat fallback.

`parseCursorStreamEvent(line)`: NDJSON → typed event or `null` (mirrors
`parseClaudeStreamEvent`). `unwrapCursorToolCall(toolCall)`: flattens
the `<name>ToolCall` wrapper into `{name, args?, result?,
errorMessage?}` (strips trailing `ToolCall` suffix from the wrapper key).

`CursorLifecycleHooks`: `onInit(event)` / `onAssistant(event)` /
`onResult(event)` typed counterparts to `RuntimeLifecycleHooks` for
consumers that import the cursor sub-path directly. `onAssistant`
fires once per `assistant` event, closing the matrix row
"per-assistant-turn lifecycle hook: cursor: no".

### 3.10.1 `cursor/session.ts` — Cursor Faux Session

Cursor CLI has no streaming-input transport, so the session is emulated.
Internals are split across four files for focused unit tests:
`session.ts` (lifecycle + worker loop), `argv.ts` (`buildCursorSendArgs`),
`chat.ts` (`createCursorChat` + `CreateCursorChatOptions`), and `pumps.ts`
(stdout/stderr pumps). `session.ts` re-exports `buildCursorSendArgs`,
`createCursorChat`, and `CreateCursorChatOptions` for back-compat — every
existing `from "./session.ts"` import keeps working.

`createCursorChat(opts)` (`cursor/chat.ts`): runs `cursor agent
create-chat`, trims stdout, returns the chat ID. Throws on non-zero exit or
empty output. 30 s default timeout via `AbortSignal.timeout`.

`buildCursorSendArgs({chatId, message, permissionMode?, cursorArgs?})`
(`cursor/argv.ts`): `agent -p --resume <chatId>` → optional `--yolo` →
expanded `cursorArgs` → `--output-format stream-json` → `--trust` →
message. Reuses `CURSOR_RESERVED_FLAGS` from `cursor/process.ts`.

`openCursorSession(opts)`: resolves chat ID (create-chat or
`resumeSessionId`), pushes a synthetic `{type:"system", subtype:"init",
synthetic:true, session_id:<chatId>, runtime:"cursor"}` event, starts an
internal worker loop. Both `chatId` and the neutral-named `sessionId`
alias are exposed on the concrete `CursorSession` handle. `send(content)`
**enqueues and returns immediately** — it does not wait for the
subprocess to spawn or complete. Rejects with typed `SessionError`
subclasses: `SessionAbortedError` / `SessionInputClosedError` (no
`SessionDeliveryError` from `send` itself — per-turn subprocess failures
are surfaced asynchronously, not as rejected sends). The worker spawns
one `cursor agent -p --resume <id> <msg>` subprocess per dequeued item,
streams its NDJSON output into the shared event queue, and waits for exit
before processing the next. Per-turn subprocess failures surface three
ways: (a) a synthetic `{type:"error", subtype:"send_failed",
runtime:"cursor", error:…, synthetic:true}` event on the event stream;
(b) the last exit code reflected on `done`; (c) the typed
`onSendFailed?: (err: SessionDeliveryError, message: string) => void`
callback on `CursorSessionOptions` — fired once per failed subprocess
with a `SessionDeliveryError` whose `cause` carries the underlying error
and whose `runtime` is `"cursor"`. The callback runs before the
synthetic event is pushed; consumer exceptions are swallowed (mirrors
the contract of `onEvent` / `onStderr`). The session advertises
`capabilities.sessionFidelity = "emulated"` so cross-runtime consumers
can branch on the deviation listed under "Emulated session caveat" on
`RuntimeSession`'s JSDoc (synchronous `send` enqueue, dropped `model`,
first-message `systemPrompt` only). The neutral `adaptRuntimeSession` wrapper adds one
synthetic `turn-end` event after each per-turn subprocess's native
`result` via the shared `isTurnEnd` predicate (FR-L21). `pid` is a
getter returning the active subprocess PID or `0` while idle (concrete
`CursorSession` only — not on the neutral `RuntimeSession`).
`endInput()` is signal-only: flips `inputClosed`, wakes the worker, and
returns. The worker drains any remaining queued sends and closes the
event stream; full shutdown is observable via `done`. `abort(reason?)`
SIGTERMs the active subprocess, closes the queue; idempotent. External
`AbortSignal` is wired to `abort()`. `done` resolves with
`{exitCode, signal, stderr}` (last subprocess exit + concatenated
stderr across all turns). `systemPrompt` is merged into the **first**
user message of a newly created chat; silently suppressed on resume.
Model selection is ignored (Cursor's `--resume` rejects `--model`).

### 3.11 `skill/` — Skill Model

**`skill/types.ts`:**

- `SkillFrontmatter` — union of all known SKILL.md frontmatter fields across
  IDEs. Required: `name`, `description`. Optional Claude Code fields:
  `argument-hint`, `when_to_use`, `allowed-tools`, `model`, `effort`,
  `context`, `agent`, `paths`, `hooks`, `shell`, `type`,
  `disable-model-invocation`, `user-invocable`, `hide-from-slash-command-tool`,
  `version`. Optional OpenCode: `license`, `compatibility`, `metadata`.
  Index signature `[key: string]: unknown` for forward compatibility.
- `SkillDef` — parsed skill directory: `frontmatter`, `body` (markdown after
  `---`), `rootPath` (absolute), `files[]` (relative, excludes SKILL.md).

**`skill/parser.ts`:**

- `parseSkill(skillDir)` — reads `SKILL.md`, extracts YAML frontmatter via
  `@std/yaml`, validates required `name` and `description`, recursively scans
  directory for additional files. Error on: missing SKILL.md, invalid YAML,
  unterminated frontmatter, missing required fields.


### 3.10.1 `codex/permission-mode.ts` — Shared Permission-Mode Decision

Single source of truth for the runtime-neutral `permissionMode` →
`{sandbox?, approvalPolicy?}` decision shared by both Codex transports.

- `SandboxMode` literal union
  (`"read-only" | "workspace-write" | "danger-full-access"`).
- `ApprovalPolicy` literal union
  (`"never" | "on-request" | "on-failure" | "untrusted"`).
- `CODEX_SANDBOX_MODES`, `CODEX_APPROVAL_MODES` typed sets used for
  pass-through detection.
- `decidePermissionMode(mode?: string): CodexPermissionDecision` —
  pure mapping; normalizes `plan`/`acceptEdits`/`bypassPermissions`
  into `{sandbox, approvalPolicy}` pairs, passes through native
  Codex-specific modes verbatim, returns `{}` for `default` /
  `undefined` / unknown.

Consumers are thin serializers:

- `permissionModeToCodexArgs(mode)` in `codex/argv.ts` (re-exported from
  `codex/process.ts`) → `--sandbox <mode>` +
  `--config approval_policy="<mode>"` argv (one-shot exec transport).
  `--full-auto` (deprecated in Codex `rust-v0.128.0`, rejected by
  `codex-cli 0.159.1`) is intentionally never emitted — permission
  profiles are the supported replacement.
- `permissionModeToThreadStartFields(mode)` in `codex/session.ts` →
  `{approvalPolicy?, sandbox?}` fields for `thread/start` /
  `thread/resume` (app-server transport).

Cross-serializer-equivalence is enforced by
`codex/permission-mode_test.ts`.

### 3.10.2 `codex/items.ts` — Conceptual Tool-Item Layer

Runtime-neutral, wire-format-agnostic view of Codex tool items shared
between the snake_case NDJSON exec protocol and the camelCase
app-server JSON-RPC protocol.

- `CodexConceptualKind` union: `command_execution | file_change |
  mcp_tool_call | web_search | dynamic_tool_call`.
- `CodexConceptualItem`: `{id, kind, name, input, status?}`. `name`
  is wire-specific (`<server>.<tool>` for `mcpToolCall`/`mcp_tool_call`,
  `item.tool` for `dynamicToolCall`, the discriminator verbatim
  otherwise). For MCP calls, `input` is the direct tool `arguments`
  object for both protocols; lifecycle `status` stays on
  `CodexConceptualItem.status`, not inside `input`.
- `parseExecItem(snake)` lifts a snake_case `CodexExecItem` (returns
  `undefined` for `agent_message` / `reasoning` / `error` /
  `todo_list`).
- `parseAppServerItem(camel)` lifts a camelCase JSON-RPC item. MCP
  calls unwrap `arguments` directly into `input`; non-MCP tool items
  drop `id` / `type` and preserve every other field under `input` so
  the parser survives upstream field additions. Items without a stable
  `id` are rejected (mirrors the historical `extractCodexContent`
  invariant).

Consumers are thin wrappers:

- `codexItemToToolUseInfo` in `codex/process.ts` → discards `kind` /
  `status`, returns `{id, name, input}` for the tool-observation hook.
- `extractCodexContent` in `codex/content.ts` → wraps each conceptual
  item in `{kind:"tool", id, name, input}`. The `agentMessage` final
  branch and the `agentMessage/delta` text branch stay inline because
  they are not tool items.

Cross-parser equivalence (id / kind / status) is enforced by
`codex/items_test.ts`.

### 3.10.3 `codex/exec-events.ts` — Typed `codex exec` NDJSON Events

Discriminated union `CodexExecEvent` over the snake_case NDJSON
protocol consumed by `codex/process.ts` (entirely separate from the
camelCase JSON-RPC `CodexNotification` union in `codex/events.ts`):

- `CodexExecThreadStartedEvent` (`type: "thread.started"`) — `thread_id`.
- `CodexExecTurnCompletedEvent` (`type: "turn.completed"`) — `usage`
  (`CodexExecUsage`: `input_tokens`, `cached_input_tokens`,
  `output_tokens`, `reasoning_output_tokens` — the last field added
  in Codex `rust-v0.128.0` (#19308); older binaries omit it, 0.159.1
  sends it on every turn).
- `CodexExecTurnFailedEvent` (`type: "turn.failed"`) — `error`
  (`CodexExecErrorPayload`: `message`).
- `CodexExecErrorEvent` (`type: "error"`) — top-level transport
  error with `message`.
- `CodexExecItemCompletedEvent` (`type: "item.completed"`) — wraps
  `item: CodexExecItem`.
- `CodexExecUnknownEvent` — forward-compat fallback.

`CodexExecItem` covers eight item kinds plus an unknown fallback:
`agent_message` (`text`), `command_execution` (`command`, `status`,
`exit_code`, `aggregated_output`), `file_change` (`status`,
`changes: CodexExecFileChange[]`), `mcp_tool_call` (`server`, `tool`,
`status`, `arguments`), `web_search` (`query`), `reasoning` (`text`),
`todo_list` (`items: CodexExecTodoEntry[]`), `error` (`message`),
`CodexExecUnknownItem`.

Every interface carries `[key: string]: unknown` for forward-compat
with `codex-cli >= 0.121.0` minor bumps. `parseCodexExecEvent(line):
CodexExecEvent | null` mirrors `parseClaudeStreamEvent` /
`parseCursorStreamEvent` — pure NDJSON-line → typed event, returns
`null` on invalid JSON, missing/non-string `type`, or JSON arrays.
Consumers in `codex/process.ts` (`applyCodexEvent`,
`formatCodexEventForOutput`) cast inside narrowed switch branches to
the precise variant, mirroring the `claude/stream.ts:processStreamEvent`
pattern. The tool-item lifting (`codexItemToToolUseInfo`) is delegated
to `parseExecItem` in `codex/items.ts` (§3.10.2).

### 3.10.4 `codex/process.ts` — Codex Runner (modular split)

`codex/process.ts` is the runner: `invokeCodexCli` (retry loop, abort
handling) + `executeCodexProcess` (subprocess driver with stdin prompt
piping, NDJSON parsing, denial synthesis). Pure helpers moved out:

- `codex/argv.ts` — `buildCodexArgs`, `permissionModeToCodexArgs`,
  reserved-flag sets (`CODEX_RESERVED_FLAGS`,
  `CODEX_RESERVED_POSITIONALS`, `CODEX_INTENTIONALLY_OPEN_FLAGS`).
  Canonical placement: every emitted flag lives at subcommand position
  (after `exec`); reserved singletons (`--json`, `--model`, `--cd`,
  `--sandbox`; plus the private `CODEX_RESERVED_FLAG_ALIASES` =
  `--experimental-json`, a hidden clap alias of `--json`, rejected but
  never emitted) structurally de-duplicate against
  `extraArgs`; typed `--output-schema` / `--ephemeral` are emitted at
  most once and guarded against `extraArgs` by
  `rejectTypedFlagCollision`; `resume <id>` closes argv; `--config` is
  intentionally open (repeatable, last-wins
  per Codex convention) and adapter-emitted `--config` keys
  (`approval_policy`, `model_reasoning_effort`,
  `mcp_servers.<name>.*`) never collide among themselves. Codex
  `rust-v0.123.0` root-inheritance does not apply — the adapter never
  writes flags before `exec`.
- `codex/run-state.ts` — `CodexRunState`, `createCodexRunState`,
  `applyCodexEvent` (snake_case event aggregator),
  `extractCodexOutput`, `codexItemToToolUseInfo`,
  `formatCodexEventForOutput`. `CodexRunState.reasoningOutputTokens`
  accumulates the 0.128+ wire-field; `reasoningOutputReported`
  (optional, set once any turn carried the field) lets
  `extractCodexUsage` project it onto `CliRunUsage.reasoning_tokens`
  whenever reported, `0` included (or when the sum is `> 0`, for a
  consumer-built state without the flag), and leave it `undefined` for
  older binaries that never send it.
- `codex/transcript.ts` — `defaultCodexSessionsDir`,
  `findCodexSessionFile` (walks
  `<sessionsDir>/YYYY/MM/DD/rollout-*-<thread_id>.jsonl`).

`codex/process.ts` re-exports every helper for backwards compatibility
— existing imports `from "../codex/process.ts"` keep working in
production code, tests, and `mod.ts`.

### 3.11 `codex/app-server.ts` — JSON-RPC Transport

`CodexAppServerClient.spawn(opts)` starts `codex app-server --listen
stdio://` with piped stdin/stdout/stderr. Pure transport layer — knows
nothing about threads or turns. The private `NotificationQueue`
async-iterable plus the `decodeConcat` / `abortReason` byte/abort helpers
live in `codex/app-server-internals.ts`, keeping `app-server.ts` focused on
the client class. Line-delimited JSON-RPC 2.0:

- `request<T>(method, params)` — monotonic numeric id, registers a
  resolver, rejects with `CodexAppServerError` on server error response,
  or a generic Error when the stream closes before a response arrives.
- `notify(method, params)` — fire-and-forget; used for `initialized`.
- `notifications: AsyncIterable<CodexAppServerNotification>` — inbound
  messages without an `id`, delivered via a single-consumer async FIFO
  queue that closes when stdout EOFs.
- `close()` — graceful: EOF stdin, await exit. Pending-but-unanswered
  requests reject when the stream closes.
- `abort(reason?)` — SIGTERM; idempotent.
- `done: Promise<CodexAppServerStatus>` — resolves with exit code,
  signal, and captured stderr after stdout/stderr drain.

External `AbortSignal` composed via listener; process registry
(`register`/`unregister`) wraps the subprocess lifecycle. Reserved argv
flags: `app-server`, `--listen` (set in `CODEX_APP_SERVER_RESERVED_FLAGS`).

**Experimental upstream.** Method names, param shapes, and notification
payloads can shift between `codex-cli` versions; client targets
`codex-cli >= 0.121.0`. Generate current TS bindings with `codex
app-server generate-ts --out <dir>` when protocol drift is suspected.

**FR-L26 typed events.** The `CodexAppServerNotification` type returned
by `client.notifications` is a *runtime* shape (`{method: string,
params: Record<string, unknown>}` — re-exported as
`CodexUntypedNotification` from `codex/events.ts`) — `method` is
arbitrary because new Codex CLI versions can emit notifications the
library has not narrowed yet. Sharp narrowing is opt-in via
`isCodexNotification(note, method)` in `codex/events.ts`, which acts as
a TypeScript type guard:

```ts
for await (const note of client.notifications) {
  if (isCodexNotification(note, "turn/started")) {
    // note.params.turn is `CodexTurn` here — no cast required.
  }
}
```

`codex/events.ts` hand-mirrors the variants from
`codex app-server generate-ts --experimental` output. Today it covers
`thread/started`, `turn/started`, `turn/completed`, `item/started`,
`item/completed`, `item/agentMessage/delta`, `item/reasoning/textDelta`,
`item/reasoning/summaryTextDelta`,
`item/commandExecution/outputDelta`, `response.processed`, `error`.
`response.processed` is `@deprecated` and never fires: upstream #21642
makes Codex send it to the model provider over the Responses
websocket, not to app-server clients, and the codex-cli 0.159.1
schema and binary hold no such method. Its guessed `params`
(`{ threadId, turnId, [key: string]: unknown }`) stay exported until
the next major release.
The `CodexThreadItem` sub-union covers `userMessage`, `agentMessage`,
`reasoning`, `plan`, `commandExecution`, `fileChange`, `mcpToolCall`,
`dynamicToolCall`, `webSearch`, `contextCompaction`. Both unions
deliberately omit a fallback `type: string` variant — including one
would break literal discriminator narrowing on every `if (event.type
=== "X")` check. Future variants surface at the runtime layer
(`CodexUntypedNotification` / `CodexUntypedItem`) where consumers can
assert manually.

**Permissive fallback.** Unknown notification methods (e.g. variants
introduced in a newer `codex-cli` minor that the library has not
narrowed yet) reach the consumer as `CodexUntypedNotification` —
`{method, params}` verbatim. `isCodexNotification` returns `false` for
every known method literal, so the consumer's `if` chain falls through
to a default branch where it can read `note.method` / `note.params`
directly. The transport queue is field-agnostic — Codex 0.122+
ThreadStore-backed `thread/started` payloads (no local `rolloutPath`
field) round-trip unchanged. The library never throws on an unknown
method or a payload missing an optional field.

**Multi-env / sticky-env optional fields (Codex 0.122/0.124).**
`CodexTurn`, `CodexThreadStartedParams`, and `CodexTurnStartedParams`
expose first-class optional `environmentId?`, `cwd?`, and
`stickyEnvironment?` fields (per-turn environment selection from 0.124,
sticky-environment marker from 0.122). Schemas are mirrored best-effort
from upstream release notes — re-run `codex app-server generate-ts
--experimental` to refresh once a 0.124+ binary is locally available.
Absent fields stay `undefined`; the `[key: string]: unknown` index
signature still absorbs anything the library has not narrowed yet.


### 3.12 `codex/session.ts` — Streaming-Input Session

`openCodexSession(opts)` spawns a `CodexAppServerClient`, performs the
`initialize`/`initialized` handshake, then starts (`thread/start`) or
resumes (`thread/resume`) a thread and returns `CodexSession extends
RuntimeSession` with `threadId`, neutral `sessionId` alias (= threadId),
`send`, `events`, `endInput`, `abort`, `done`.

Thread/turn semantics:

- First `send(content)` issues `turn/start` with `input: [{type:"text",
  text, text_elements: []}]` (the sibling `text_elements` array is
  required by the protocol due to serde Rust conventions — omitting it
  yields `-32602` "invalid params"). Resolves on the RPC ack (input
  accepted by the server); turn completion is observable via events.
- Subsequent `send(content)` calls while a turn is active issue
  `turn/steer` with `expectedTurnId` set to the current `activeTurnId`.
  Both RPC methods' failures are wrapped in `SessionDeliveryError`
  (the original `CodexAppServerError` is attached via standard
  `Error.cause`) so consumers catch a single typed class across
  runtimes (FR-L22).
- `send` rejects with `SessionAbortedError` / `SessionInputClosedError`
  for the closed-input / aborted states — same contract as other
  runtimes.
- `endInput()` is signal-only — calls
  `CodexAppServerClient.closeStdin()` (EOFs stdin and returns after
  flush) and resolves. Full shutdown is observable via `done`. The
  legacy `CodexAppServerClient.close()` (EOF + await done) is retained
  for callers that want to block until the process has exited.
- Inbound notifications are mapped to `RuntimeSessionEvent
  { runtime: "codex", type: lastPathSegment(method), raw: {method,
  params} }` and pushed into the shared `SessionEventQueue<T>` from
  `runtime/event-queue.ts`. Immediately after each `turn/completed`
  notification, the notification pump injects a synthetic `{type:
  "turn-end", synthetic: true, raw: {method: "turn/completed", params}}`
  event into the same queue (FR-L21) — same contract as the other three
  adapters so consumers can write one turn-boundary handler.
- `activeTurnId` tracking has two writers, ordered to close the
  response-vs-notification race:
  1. **Synchronous (RPC response)** — `send()` promotes `result.turn.id`
     from the `TurnStartResponse` (and `result.turnId` from
     `TurnSteerResponse`) into `activeTurnId` immediately after the RPC
     ack returns. Without this, two `send()` calls back-to-back would
     both route through `turn/start` because the asynchronous
     `turn/started` notification has not yet been drained from the
     event queue.
  2. **Asynchronous (notifications)** — the notification pump applies
     `updateActiveTurnId(current, note)` per inbound notification:
     `turn/started` overwrites with the authoritative id (no-op when
     it matches the value already set from the response);
     `turn/completed` clears the field so the next `send` starts a new
     turn. The pure helper is exported for testing.

Wire shape — only the fields actually accepted by the upstream
generated schemas (`v2/ThreadStartParams.ts`,
`v2/ThreadResumeParams.ts`, `v2/UserInput.ts`) are emitted:

- `thread/start` sends `model?`, `cwd?`, `approvalPolicy?`, `sandbox?`,
  `baseInstructions?`. Earlier drafts also sent
  `experimentalRawEvents: false` (orphaned — never present in the
  upstream schema, silently ignored by the server) and
  `persistExtendedHistory: false` (a no-op duplicating the server
  default; the field is gated by `capabilities.experimentalApi: true`
  and only meaningful when set to `true`). Both were removed.
- `thread/resume` sends `threadId`, plus the same overrides as
  `thread/start`.
- `turn/start` / `turn/steer` send `threadId` + `input` (variant
  `{type:"text", text, text_elements: []}` from `v2/UserInput.ts`),
  plus `expectedTurnId` for the `turn/steer` precondition.

Permission-mode mapping is a thin serializer over the shared
`decidePermissionMode` (see §3.10.1). `permissionModeToThreadStartFields`
returns `{approvalPolicy?, sandbox?}` for `thread/start` /
`thread/resume`; the one-shot exec transport renders the same decision
as argv via `permissionModeToCodexArgs`. Same conceptual decision in
both places — drift between the two is prevented by the
cross-serializer-equivalence test in `codex/permission-mode_test.ts`.

`expandCodexSessionExtraArgs(map)` converts an `ExtraArgsMap` to the
`--config key=value` argv list the app-server subprocess accepts;
`null` values drop the flag. `CODEX_SESSION_CLIENT_VERSION` is advertised
via the `initialize` handshake (visible in Codex logs).

Handshake failure tears down the subprocess (`abort` → `await done`) so
callers never see a zombie process on rejection.

### 3.12.5 `runtime/env-cwd-sync.ts` — Subprocess `PWD` Sync (FR-L33)

Pure helper: `withSyncedPWD(env, cwd) → env`. Returns `env` unchanged
when `cwd` is `undefined` or when the caller already supplied
`env.PWD`; otherwise returns `{ ...env, PWD: resolve(cwd) }`. Imported
at every adapter spawn site that accepts `cwd`
(`runtime/{claude,opencode,codex}-adapter.ts`,
`claude/{process,session}.ts`,
`opencode/{process,session,transcript}.ts`,
`codex/{process,app-server}.ts`,
`cursor/{process,session}.ts`). Marked with a `// FR-L33` traceability
comment at every call site.

`Deno.Command({cwd, env})` updates the kernel-level cwd via `chdir(2)`
but leaves `env.PWD` inherited from the parent process. Tools inside
the spawned IDE binary that resolve relative paths against `$PWD`
(instead of `getcwd(2)`) then operate on the wrong directory. The
helper closes that gap at the spawn boundary without mutating
`Deno.env` (would race across concurrent sessions).

### 3.12.5a `runtime/spawn-env.ts` — Env Inheritance Opt-Out (FR-L53)

Leaf helpers, no per-runtime imports. Login lists are passed in as
`AuthEnvMatcher = (name) => boolean`, one per runtime in
`<runtime>/auth-env.ts` (`claudeAuthEnv`, `codexAuthEnv`,
`opencodeAuthEnv`, `cursorAuthEnv`); `NO_LOGIN_ENV` accepts nothing.

- `IDENTITY_ENV = [PATH, HOME, USER, LOGNAME]` — OS-user vars always
  carried into an isolated child.
- `spawnEnvOptions(env, inheritEnv, authEnv) → {env?, clearEnv?}` —
  spread into every agent `Deno.Command` (11 sites: claude
  process/session, codex process/app-server, opencode
  process/session/transcript, cursor process/session/chat,
  `AcpStdioClient`). Default → `env ? {env} : {}`
  (unchanged merge); `false` → `{clearEnv: true, env: {...carried,
  ...env}}` where carried = this process's vars in `IDENTITY_ENV` or
  accepted by `authEnv`; throws when the result has no `PATH`.
- `hostEnv(name, env, inheritEnv, authEnv)` — isolated → `env[name]`,
  else this process's value when `name` is carried, else `undefined`;
  default → `Deno.env.get(name)`.
- `hostHome(env, inheritEnv, purpose)` — isolated → `env.HOME` ??
  this process's `HOME`, else throw naming `purpose`; default →
  `Deno.env.get("HOME") ?? Deno.cwd()`.

Matcher plumbing: each per-runtime spawn site imports its own matcher.
ACP internals (`invokeViaAcp`, `openSessionViaAcp`, `fetchAcpCommands`
→ `spawnClient` → `AcpStdioClient`) take an optional `authEnv`; every
runtime adapter passes its matcher, absent (tests) → `NO_LOGIN_ENV`.
`runtime/` never imports `<runtime>/auth-env.ts` outside the adapters.

Callers of the lookups (optional `(env?, inheritEnv?)` params, additive):
`defaultCodexSessionsDir` (`codex/transcript.ts`,
resolved once before the exec spawn and passed to both
`findCodexSessionFile` calls), `resolveOpenCodeLogDir`
(`opencode/upstream-error-detector.ts`), ACP `spawnClient`
(`CODEX_CONFIG` read).
`AcpStdioClient` drops its explicit `Deno.env.toObject()` copy when
isolated; `spawnEnvOptions` adds the carried vars. `inheritEnv` is threaded wherever `env` is forwarded
(adapters, `fetchInventoryViaInvoke`, `fetchAcpCommands`,
`openCodexSession` → `CodexAppServerClient.spawn`, cursor
`createCursorChat`, `exportOpenCodeTranscript`). Not an ACP-unsupported
option: the front is spawned by this library.

### 3.12.6 `claude/nonessential-traffic.ts` — Startup-Traffic Strip (FR-L45)

Pure helper: `withNonessentialTrafficDisabled(env) → env`. Returns
`env` unchanged when the caller already populated
`CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` (any value, `""` included);
otherwise returns `{ ...env, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:
"1" }`. Imported at both CLI-transport spawn sites
(`claude/process.ts`, `claude/session.ts`), each marked with a
`// FR-L45` traceability comment. The ACP transport reaches the same
outcome through the launcher registry: the Claude entry in
`runtime/acp/fronts.ts` carries `env: { CLAUDE_CODE_DISABLE_
NONESSENTIAL_TRAFFIC: "1" }`, and `runtime/acp/handshake.ts` spreads
caller `env` over `front.env`, so consumer intent still wins.

The switch bundles `DISABLE_AUTOUPDATER`, `DISABLE_BUG_COMMAND`,
`DISABLE_ERROR_REPORTING`, `DISABLE_TELEMETRY` plus the gateway's
model-discovery refresh. Every spawn otherwise pays for all of them
before the model is asked anything. Measured on macOS (2026-09-15,
short prompt, median of 5 runs): first token 2.04 s → 1.31 s, process
exit 3.08 s → 1.90 s.

The ACP front pays the same cost because it runs the same binary —
`@agentclientprotocol/claude-agent-acp` depends on
`@anthropic-ai/claude-agent-sdk`, whose bundled `claude` executable
reads the variable. Measured through `transport: "acp"` (macOS,
2026-09-15, 9 alternating pairs): first event 1278 ms → 958 ms median,
round-trip 4571 ms → 3095 ms median.

Claude reads the variable for truthiness, so `"0"` also enables the
strip; only an empty value restores the traffic. The library's
"caller wins" contract covers what reaches the child env, not how
Claude interprets it.

### 3.13 `e2e/` — Real-Binary Test Suite (FR-L31)

Opt-in Deno-native suite; does not run under `deno task check`. Layered:

**`e2e/_helpers.ts`:**

- `detectBinary(runtime): Promise<BinaryProbe>` — `sh -c "command -v
  <bin>"` probe, cached per runtime in a module-level `Map`. Returns
  `{ present, path?, reason? }`.
- `e2eEnabled(runtime): Promise<boolean>` — composes `E2E=1`,
  `E2E_RUNTIMES` allow-list, the binary probe, and the FR-L34 auth
  probe (throws on auth failure rather than returning `false`).
- `resolveEnabledMap(): Promise<EnabledMap>` — one-shot `Promise.all` of
  all four gates for use at test-file top level (`Deno.test#ignore` is
  boolean-only; the generator pre-resolves once).
- `ceiling(ms, onFire): cancel` — installs a single-shot timer used as a
  per-scenario hard ceiling.
- `ONE_WORD_OK`, `ONE_WORD_DONE`, `LONG_COUNT_PROMPT` — canonical
  token-minimal prompts shared across scenarios.

**`e2e/_auth.ts` (FR-L34):**

- `assertAuthenticated(runtime): Promise<void>` — one-shot
  `adapter.invoke({ taskPrompt: "Reply with exactly the word: ok",
  timeoutSeconds: 25 })` per runtime, JSON-stringifies the
  `CliRunOutput`, lower-cases it, and scans for
  `AUTH_FAIL_PATTERNS` (`"not logged in"`, `"please run /login"`,
  `"invalid api key"`, `"401 unauthorized"`, …). On match throws a
  loud `Error` carrying the runtime, matched pattern, and a
  truncated payload. Cached per runtime in a module-level
  `Map<RuntimeId, Promise<void>>` so the four-runtime fan-out in
  `resolveEnabledMap` pays the cost at most once.
- `_resetAuthProbeCache()` — test-only cache reset.

**`e2e/_matrix.ts`:**

- `SESSION_CONTRACT_MATRIX: MatrixScenario[]` — 7 shared scenarios
  driven by the generator. Each `MatrixScenario` carries `id`,
  `run(runtime)`, optional `only`/`skip` lists, and an optional
  per-runtime `ceilingMs` override. Cursor uses `CURSOR_CEILING_MS =
  90_000` ms (cold start + `create-chat` + `--resume`); others use
  `DEFAULT_CEILING_MS = 60_000` ms.
- `RUNTIME_SPECS: Record<RuntimeId, RuntimeMatrixSpec>` — per-runtime
  `turnEndRaw` predicate. Claude/Cursor accept `raw.type === "result"`;
  Codex accepts `raw.method` ending in `/completed`; OpenCode accepts
  either `session.idle` or `session.status` (dispatcher is
  edge-triggered on busy→idle).
- Scenario coverage:
  1. `sessionId-sync` (`only: opencode/cursor/codex`) — `sessionId`
     non-empty synchronously after `openSession()`.
  2. `sessionId-after-first-event` (`only: claude`) — `""` before the
     first event; populated after `system/init`.
  3. `synthetic-turn-end-once-per-turn` — exactly one
     `SYNTHETIC_TURN_END`, `synthetic: true`, raw passes the runtime's
     predicate.
  4. `send-after-endInput-throws-SessionInputClosedError`.
  5. `send-after-abort-throws-SessionAbortedError`.
  6. `abort-mid-turn-terminates` — `done` resolves within the runtime's
     ceiling; exit-form assertion (non-zero exit or signal) applies only
     to Claude / Cursor, which propagate SIGTERM. Codex app-server and
     OpenCode serve catch SIGTERM and exit cleanly (`0`, null signal),
     so the portable invariant is the elapsed-time bound.
  7. `two-turns` — two sends, two turn-ends, clean `endInput` + `done`.
  8. `content-normalization` — cross-runtime FR-L23 check: every
     event in a single-word-reply turn passes through
     `extractSessionContent` without throwing, synthetic events map
     to `[]`, non-synthetic events yield ≥1 `NormalizedContent`, and
     the concatenation of `kind:"text"` + `kind:"final"` entries
     contains the reply word on every adapter. Closes the loop
     between the stub-based contract test in
     `runtime/session_contract_test.ts` and real CLI behaviour.
  9. `codex-typed-notification-narrowing` (codex-only) — FR-L26
     check: live `codex app-server` notification stream surfaces
     `turn/started` and `turn/completed` notifications that narrow
     via `isCodexNotification` to typed payloads; field access uses
     `note.params.turn.id` / `.status` directly without casts so an
     upstream schema rename breaks the access site.

**`e2e/session_matrix_e2e_test.ts`:** iterates `RuntimeId ×
SESSION_CONTRACT_MATRIX`, filters via `only`/`skip`, and registers one
`Deno.test({ ignore: !enabled[runtime] })` per allowed pair. `enabled`
is pre-resolved via top-level `await resolveEnabledMap()` — the
`ignore` field must be a synchronous boolean.

**`e2e/invoke_abort_e2e_test.ts`:** Cross-runtime `invoke()` abort
symmetry (FR-L15). Generates one `pre-start abort` /
`mid-run abort` / `timeout-without-signal` triple per runtime via
`getRuntimeAdapter(runtime).invoke(...)`, asserting the uniform
`"Aborted before start"` / `"Aborted: <reason>"` contract on every
live binary. Mid-run upper bound is 25 s (Cursor's per-turn
subprocess teardown is slower than Claude's; still well below the
60 s `timeoutSeconds` ceiling).

**`e2e/tool_use_observed_e2e_test.ts`:** Cross-runtime
`onToolUseObserved` (FR-L16) for Claude / OpenCode / Codex. One
short tool-emitting prompt per runtime under
`permissionMode: "bypassPermissions"` in a `Deno.makeTempDir()`
scratch dir; asserts the observer fires with `runtime`, `id`,
`name`, and `turn` populated. Cursor is excluded (covered by the
FR-L30 standalone test).

**`e2e/tool_filter_e2e_test.ts`:** Claude-only argv-propagation
smoke for the typed `allowedTools` / `disallowedTools` fields
(FR-L24). One short invoke with both fields set; asserts the
binary accepts the flags (no parse error). Behavioural blocking
of disallowed tools depends on `--permission-mode` and Claude's
internal policy and is deliberately NOT asserted — that is a
Claude-CLI concern, not an adapter concern.

**`e2e/claude_settings_e2e_test.ts`:** Claude-only FR-L18. `[]` in plan
mode must return output (login kept); `["local"]` in a temp cwd whose
`.claude/settings.json` and `settings.local.json` each carry a
`SessionStart` hook touching a marker → only the local marker exists.

**`e2e/claude_hook_events_e2e_test.ts`:** Claude-only FR-L25 hook
events. Temp cwd, hooks from `claudeArgs["--settings"]` (failing
`SessionStart`, `PreToolUse:Read` echoing stdin), `--include-hook-events`,
`settingSources: ["local"]`, plan mode, `reasoningEffort: "low"`. Asserts
every `hook_response` has a `hook_started` peer, the failing hook gives
`outcome:"error"` + `exit_code: 3`, and the tool hook's stdin carries
`effort.level === "low"`.

**`e2e/lifecycle_hooks_e2e_test.ts`:** Cross-runtime
`RuntimeLifecycleHooks` (FR-L17) check across Claude / OpenCode /
Cursor / Codex. One short prompt per runtime with
`hooks: { onInit, onResult }`; asserts `onInit` fires with
`info.runtime === <runtime>` and `onResult` fires exactly once with
a defined `CliRunOutput`. Pins the live binary against an
init-event-translation regression in any adapter.

**`e2e/reasoning_effort_e2e_test.ts`:** Real-binary smoke for the
typed `reasoningEffort` field (FR-L25) on Claude and Codex.
`reasoningEffort: "low"` produces `--effort low` (Claude) /
`--config model_reasoning_effort="low"` (Codex); the test asserts
the binary accepts the resulting argv without flag-parse /
unknown-config error. OpenCode is excluded (`--variant` is
provider-specific and may lack a `low` configuration on a fresh
install — argv propagation is unit-tested instead); Cursor is
excluded (`capabilities.reasoningEffort = false`).

**`e2e/cursor_typed_stream_e2e_test.ts`:** Cursor-only FR-L30 check.
One-shot `invokeCursorCli` with `permissionMode: "bypassPermissions"`
(maps to `--yolo`) in a `Deno.makeTempDir()` scratch dir holding a
single `hello.txt` file; prompts Cursor to read it. Asserts the
captured raw NDJSON re-parses through `parseCursorStreamEvent` into a
typed `CursorToolCallStartedEvent`, that `unwrapCursorToolCall`
flattens the `<name>ToolCall` wrapper into a non-empty `{name, args?}`,
and that `onToolUseObserved` fires with `runtime: "cursor"` plus
non-empty `id`/`name`. Stays out of the matrix because the matrix is
session-only and does not surface `permissionMode`.

Finalizer discipline: every session scenario wraps the body in
`try/finally` that calls `session.abort("e2e-cleanup")` and
`await session.done` so the next `Deno.test` starts with the
process-registry empty. The outer hard-ceiling timer is cleared in
`finally` regardless of failure.

Publish exclusion: `deno.json:publish.exclude` covers both `e2e` and
`e2e/**` so the suite is absent from the JSR tarball. CI wiring:

- `.github/workflows/e2e.yml` — manual `workflow_dispatch`,
  selectable runtime list. Used for ad-hoc runs from a repo with
  API key secrets configured, and for Cursor (the only surface
  where Cursor verification is practical, run from a macOS
  workstation that has the proprietary CLI installed).
- E2E does not run automatically in CI (FR-L34). The previous
  `.github/workflows/ci-e2e.yml` soak workflow was removed because
  running the suite without authenticated CLI sessions produced
  spurious failures (`"Not logged in"` smuggled inside
  `CliRunOutput.result`) that hid real regressions. Local runs
  rely on a logged-in CLI; the FR-L34 auth-probe converts a
  missing login into a single, loud, actionable error per runtime
  at test-file load time.


## 4. Data

### Runtime capability matrix

| Runtime  | permissionMode | transcript | toolUseObservation | session | capabilityInventory | toolFilter |
|----------|----------------|------------|--------------------|---------|---------------------|------------|
| claude   | true           | true       | true               | true    | true                | true       |
| opencode | true           | true       | true               | true    | true                | false      |
| cursor   | false          | false      | false              | true    | true                | false      |
| codex    | true           | true       | true               | true    | true                | false      |

**`session` specifics:**

- When `true`, adapter implements `openSession(opts)` returning a long-lived
  `RuntimeSession` with push-based `send()`, async-iterable `events`,
  signal-only `endInput()`, SIGTERM `abort()`. Uniform contract:
  `send` resolves on input acceptance; `endInput` returns promptly; `done`
  is the source of truth for full shutdown; `pid` is NOT on the neutral
  interface. See FR-L19 and §3.6 / §3.8 / §3.10.1 / §3.11-3.12, and
  `runtime/session_contract_test.ts` for the backend-independent
  invariants.
- **Claude** — real streaming-input transport backed by `claude/session.ts`
  (`claude -p --input-format stream-json --output-format stream-json
  --verbose`); one long-lived subprocess with piped stdin/stdout.
- **OpenCode** — `opencode/session.ts` spawns a dedicated `opencode serve`
  subprocess, creates a session via `POST /session`, and consumes
  `GET /event` SSE — each `openSession` call spawns its own server
  (no pooling).
- **Cursor** — _faux_ session backed by `cursor/session.ts`. Cursor CLI has
  no streaming-input mode, so `openCursorSession` obtains a chat ID via
  `cursor agent create-chat` (or accepts `resumeSessionId`) and spawns a
  fresh `cursor agent -p --resume <chatId> <message>` subprocess for every
  `send()`. Sends are serialized through a worker queue; `events` yields a
  synthetic `system.init` carrying the chat ID followed by the raw NDJSON
  events from each turn. `pid` is a getter — reflects the currently active
  subprocess (or `0` while idle). Model selection is silently dropped
  (Cursor's `--resume` rejects `--model`); `systemPrompt` is merged into
  the first user message of newly created chats.
- **Codex** — `codex/session.ts` + `codex/app-server.ts`. Spawns the
  experimental `codex app-server --listen stdio://` JSON-RPC transport
  (NOT `codex exec`, which closes stdin immediately and cannot accept
  follow-ups), does `initialize`/`initialized` handshake, then
  `thread/start` (fresh) or `thread/resume` (on `resumeSessionId`). First
  `send` → `turn/start`; subsequent sends during an active turn →
  `turn/steer` with `expectedTurnId` from the most recent `turn/started`
  notification. Targets `codex-cli >= 0.121.0`.
- Callers MUST check `adapter.capabilities.session` before invoking
  `openSession`; the method is optional on `RuntimeAdapter`.

**`capabilityInventory` specifics:**
- When `true`, adapter implements `fetchCapabilitiesSlow(opts)` which spawns
  the IDE CLI via `adapter.invoke`, sends a fixed system + task prompt
  (`CAPABILITY_INVENTORY_SYSTEM_PROMPT` / `CAPABILITY_INVENTORY_PROMPT`),
  and parses the JSON reply through `parseCapabilityInventoryResponse`.
  Returns `CapabilityInventory = { runtime, skills, commands }`. See FR-L20.
- Schema enforcement per runtime:
  - Claude — `--json-schema <inline-json>` + `--max-turns 1` (strict).
  - Codex — writes `CAPABILITY_INVENTORY_SCHEMA` to a temp file and passes
    `--output-schema <path>`; temp file cleaned in `finally` (strict).
  - OpenCode — no schema flag; relies on the prompt alone.
  - Cursor — no schema flag; relies on the prompt alone.
- Parser tolerates pure minified JSON, markdown-fenced JSON, and
  prose-embedded JSON (first/last-brace slice); throws a descriptive error
  with truncated raw payload when no shape matches.
- **Expensive.** One full LLM turn per call, seconds-to-minutes latency,
  model-priced. The `Slow` suffix is intentional; callers should cache.
- Callers MUST check `adapter.capabilities.capabilityInventory` before
  invoking `fetchCapabilitiesSlow`; the method is optional on
  `RuntimeAdapter`.

**Codex specifics:**

- `permissionMode` — normalized values (`default` / `plan` / `acceptEdits` /
  `bypassPermissions`) map to `--sandbox` + `approval_policy` overrides;
  Codex-native pass-through values (`read-only` / `workspace-write` /
  `danger-full-access` / `never` / `on-request` / `on-failure` / `untrusted`)
  emit a single matching flag. See `permissionModeToCodexArgs` in
  `codex/process.ts`.
- `transcript` — Codex persists each session as
  `~/.codex/sessions/YYYY/MM/DD/rollout-*-<thread_id>.jsonl`; the runner
  resolves the matching path post-run via `findCodexSessionFile` and
  surfaces it as `CliRunOutput.transcript_path`.
- `toolUseObservation` — fires `onToolUseObserved` once per
  `item.completed` for `command_execution`, `file_change`, `mcp_tool_call`,
  and `web_search` items; an `"abort"` decision SIGTERMs Codex and the
  runner synthesizes a `permission_denials[]` entry for the observed item.
- `toolFilter` — `capabilities.toolFilter === false`.
  `allowedTools` / `disallowedTools` are validated (same rules as
  Claude via `validateToolFilter`) and ignored in argv; first
  set-value call emits one `console.warn` per process. See FR-L24.

**OpenCode specifics:**

- `transcript` — OpenCode persists sessions in a local SQLite DB
  (`~/.local/share/opencode/opencode.db`); there is no per-session file
  path to copy. The adapter instead invokes `opencode export <sessionId>`
  post-run, captures stdout, writes it to a temp file via
  `Deno.makeTempFile`, and surfaces the path as
  `CliRunOutput.transcript_path`. See `exportOpenCodeTranscript` in
  `opencode/process.ts`; failures (missing binary, non-zero exit) are
  swallowed best-effort so transcript export never masks the primary
  invocation result.
- `toolUseObservation` — fires `onToolUseObserved` once per `tool_use`
  event whose `state.status` reaches `completed` or `failed`; an
  `"abort"` decision SIGTERMs the subprocess and the runner synthesizes
  a `permission_denials[]` entry for the observed tool. Tool id is taken
  from `part.id`, falling back to `part.callID`. See
  `openCodeToolUseInfo` and `executeOpenCodeProcess` in
  `opencode/process.ts`.
- `OpenCodeStreamEvent` — exported discriminated union
  (`OpenCodeStepStartEvent | OpenCodeTextEvent | OpenCodeToolUseEvent
  | OpenCodeStepFinishEvent | OpenCodeErrorEvent`) for consumers that
  want typed narrowing of `RuntimeInvokeOptions.onEvent`. Each member
  keeps `[key: string]: unknown` for forward-compat with upstream CLI
  field additions.
- `toolFilter` — `capabilities.toolFilter === false`.
  `allowedTools` / `disallowedTools` are validated (same rules as
  Claude via `validateToolFilter`) and ignored in argv; first
  set-value call emits one `console.warn` per process. See FR-L24.

### 3.x Reasoning-effort mapping (FR-L25)

Abstract enum on `RuntimeInvokeOptions.reasoningEffort` /
`RuntimeSessionOptions.reasoningEffort`:
`"minimal" | "low" | "medium" | "high"`. `runtime/reasoning-effort.ts`
owns the enum + shared `validateReasoningEffort(runtime, opts)` that
every adapter invokes before dispatch.

- **Claude (`capabilities.reasoningEffort: true`)** —
  `buildClaudeArgs` / `buildClaudeSessionArgs` emit
  `--effort <value>` via `mapReasoningEffortToClaude`. Claude's
  native enum is `low | medium | high | xhigh | max`; the abstract
  `"minimal"` has no equivalent and degrades to `"low"` with a
  one-time `console.warn` (latch in `claude/process.ts`;
  `_resetClaudeReasoningEffortWarning` for tests).
- **Codex (`capabilities.reasoningEffort: true`)** — `buildCodexArgs`
  emits `--config model_reasoning_effort="<value>"` for the
  `codex exec` transport. `openCodexSession` prepends the same
  `--config` override to the `codex app-server` argv via
  `expandCodexSessionExtraArgs`, so the effort applies across turns.
  1:1 mapping; no warning.
- **OpenCode (`capabilities.reasoningEffort: true`)** — invoke path
  (`opencode run`) emits `--variant <value>`; session path sets
  `body.variant = <value>` on every
  `POST /session/:id/prompt_async`. OpenCode's `--variant` is
  provider-specific (the value is forwarded to the active model
  provider's reasoning-effort dial, whose enum may differ from the
  abstract 4-level ladder), so the adapter emits a one-time
  `console.warn` on first set-value use
  (`_resetReasoningEffortWarning` for tests).
- **Cursor (`capabilities.reasoningEffort: false`)** — no native
  control. The typed field is validated (so malformed input still
  throws uniformly) and ignored in argv / subprocess args; first
  set-value call emits one `console.warn` per process.

**Sidecar channels (Claude Code v2.1.133+).** Claude Code propagates
the active effort level out-of-band to tool hooks (`PreToolUse` /
`PostToolUse`; verified v2.1.302):

- `effort.level` is included in hook-stdin JSON (the hook process
  reads it from its own stdin).
- `$CLAUDE_EFFORT` is set on tool-hook and Bash-tool subprocess env.
- `SessionStart` / `UserPromptSubmit` hooks get neither; their env
  inherits any parent `CLAUDE_EFFORT` (a host Claude Code session
  exports its own), so an echo there reports the PARENT's level.

Neither lives in `--output-format stream-json`, so the library
itself cannot observe drift between the requested `reasoningEffort`
argv and the value Claude Code ends up exposing to hooks (e.g. if a
hypothetical mid-session picker override fires — not possible in
headless `-p` mode today, but listed here for completeness). Strict
round-trip recipe (pinned by `e2e/claude_hook_events_e2e_test.ts`):
`claudeArgs` `--settings <file>` with a tool hook that echoes its
stdin, plus `--include-hook-events` (tool-hook events are hidden by
default), plus `settingSources: ["local"]` to keep user hooks out; read
`effort.level` from `ClaudeHookResponseEvent.stdout` — the library
stays out of the round-trip check itself.

**Validation contract** (uniform across adapters):

- Value outside the 4-level enum → synchronous throw.
- Typed field set AND either `--effort` or `--variant` present in
  `extraArgs` → synchronous throw (collision).
- Legacy `extraArgs: {"--effort": …}` / `{"--variant": …}` without
  the typed field still works — reserved-flag lists are NOT extended.

**Reserved-flag coverage** — every adapter exports two paired
constants: `<RUNTIME>_RESERVED_FLAGS` (extraArgs key collision throws)
and `<RUNTIME>_INTENTIONALLY_OPEN_FLAGS` (flags the builder emits but
which stay legacy-extraArgs-routable on purpose, e.g. `--allowedTools`,
`--effort`, `--variant`, `--config`). The cross-runtime test
`runtime/reserved-flag-coverage_test.ts` asserts both directions: every
emitted flag is reserved-or-open, and every reserved entry shows up in
some scenario's argv (catches stale reservations after refactors).
Adding a flag to a builder without updating one of the two lists fails
the test loudly.

### 3.x MCP-server injection (FR-L35)

Typed `mcpServers?: McpServers` field on `RuntimeInvokeOptions` /
`RuntimeSessionOptions` registers a custom MCP server for one
invocation. Discriminated union:

- `McpStdioServer = { type: "stdio"; command: string; args?: string[]; env?: Record<string, string> }`
- `McpHttpServer = { type: "http"; url: string; headers?: Record<string, string> }`
- `McpServers = Record<string, McpStdioServer | McpHttpServer>`

`runtime/mcp-injection.ts` owns the union, the
`validateMcpServers(runtime, opts)` synchronous validator, and the
three per-runtime renderers consumed by adapters.

- **Claude (`capabilities.mcpInjection: true`)** —
  `claude/mcp.ts:prepareMcpConfigFile(spec)` writes
  `JSON.stringify({mcpServers: renderClaudeMcpServers(spec)})` to
  `Deno.makeTempDir({prefix:"claude-mcp-"})/mcp.json` and returns
  `{path, cleanup}`. `executeClaudeProcess` and `openClaudeSession`
  push `["--mcp-config", path]` (and `"--strict-mcp-config"` when
  the optional `strictMcpConfig: true` is set) and register
  `cleanup` in the same `finally` chain that already runs
  `settingCleanup`. Tmp-file lifecycle is per-attempt: keeps
  cleanup atomic across success / retry / abort / crash. Both
  `--mcp-config` and `--strict-mcp-config` live in
  `CLAUDE_INTENTIONALLY_OPEN_FLAGS`; legacy `claudeArgs: {
  "--mcp-config": "/path" }` keeps working when `mcpServers` is
  unset; collision is detected by `validateMcpServers`, which
  throws synchronously. Both stdio and HTTP server shapes are
  supported (Claude CLI accepts the union).
- **OpenCode (`capabilities.mcpInjection: true`)** —
  `buildOpenCodeConfigContent(servers)` renders both transports
  per upstream OpenCode config schema:
  - stdio: `{mcp: {<name>: {type:"local", command:[cmd, …args],
    environment?, enabled:true}}}`
  - http:  `{mcp: {<name>: {type:"remote", url, headers?,
    enabled:true}}}`
  `executeOpenCodeProcess` and `openOpenCodeSession` set the
  rendered JSON on `env.OPENCODE_CONFIG_CONTENT`. **Merge, not
  replacement.** Per upstream OpenCode docs, the env var is one
  layer in the config-precedence chain (global → project →
  `OPENCODE_CONFIG_CONTENT` → `OPENCODE_CONFIG`); same-named
  entries override on conflict but siblings (auth providers,
  agents, model routing, user-defined MCP servers under different
  names) survive. Empty-string pre-existing value treated as
  "not set" and overwritten; non-empty value collides and throws.
- **Codex (`capabilities.mcpInjection: true`)** —
  `buildCodexMcpServersArgs(servers)` emits both transports per
  upstream codex-cli ≥ 0.124:
  - stdio: `--config mcp_servers.<name>.command="<cmd>"`,
    `--config mcp_servers.<name>.args=[<JSON-escaped tokens>]`,
    and (when `env` set) `--config mcp_servers.<name>.env={k=v, …}`
  - http:  `--config mcp_servers.<name>.url="<url>"`, and
    (when `headers` set) `--config mcp_servers.<name>.http_headers={k=v, …}`
  Codex discriminates the transport by which keys are present (no
  explicit `type` field upstream). TOML inline-table escaping
  handles values containing newlines, equals signs, double quotes,
  and backslashes via `JSON.stringify`. Called from
  `buildCodexArgs` (after `permissionModeToCodexArgs` /
  reasoning-effort, before `expandExtraArgs`) and from
  `openCodexSession` (prepended to `extraArgv`). Reserved-flag
  list NOT extended — Codex's `--config` is intentionally open
  and the validator catches collisions.
- **Cursor (`capabilities.mcpInjection: false`)** — Cursor CLI has
  no `--mcp-config` flag yet. Typed field validated uniformly
  (malformed input still throws), then ignored on the wire; first
  set-value call emits one `console.warn` per process (latch in
  `runtime/cursor-adapter.ts`; `_resetMcpInjectionWarning` for
  tests). Order is **validate → warn → ignore**: malformed input
  throws BEFORE the latch fires.

**Validation contract** (uniform across adapters):

- `undefined` → no-op.
- Empty record (`{}`) → throw.
- Empty server name (`""`) → throw.
- `type` outside `"stdio" | "http"` → throw.
- Stdio entry with empty `command` → throw.
- HTTP entry with empty `url` → throw.
- Claude only: `extraArgs?.["--mcp-config"]` set when `mcpServers`
  is set → throw.
- OpenCode only: non-empty pre-existing
  `env?.["OPENCODE_CONFIG_CONTENT"]` when `mcpServers` is set →
  throw.
- HTTP transport is supported on every runtime with
  `capabilities.mcpInjection: true` (Claude / OpenCode / Codex).
  Codex requires `codex-cli ≥ 0.124` for native HTTP.

`mod.ts` re-exports `McpServerSpec`, `McpStdioServer`,
`McpHttpServer`, `McpServers` so JSR slow-types
(`private-type-ref`) remain green; `deno publish --dry-run` runs
last in `deno task check` to enforce.

### 3.x ACP Transport (FR-L39)

Opt-in alternate transport routing
`RuntimeAdapter.invoke` / `openSession` through the Agent Client
Protocol JSON-RPC stdio interface instead of the per-runtime CLI
subprocess wrapper. One implementation
(`runtime/acp/adapter.ts:invokeViaAcp` /
`openSessionViaAcp`) backs every supported runtime; the
`RuntimeId` parameter only picks which ACP front to spawn.

- `runtime/acp/client.ts` — `AcpStdioClient` hand-rolled JSON-RPC 2.0
  stdio client. Owns subprocess lifecycle, routes responses by id,
  surfaces notifications via single-consumer `notifications()` async
  iterable, answers inbound `session/request_permission` requests via
  caller-supplied `onRequest`. A throwing `onRequest` produces an error
  envelope for that one request: the thrown value's numeric `code` when
  present, else `-32000` (FR-L43). `dispose()` is bounded:
  `writer.close()` races a 1s timer (falls back to `writer.abort()`),
  SIGTERM races a 5s timer (escalates to SIGKILL), stdout/stderr
  readers cancelled explicitly to break grandchild-holds-pipe
  deadlock, drain awaits race a 1s timer. All race timers cleared
  on winner. Exposes `pendingNotificationCount` getter consumed by
  the adapter's `flushDrain()` helper.
- `runtime/acp/inbound.ts` — `createInboundRequestHandler` router shared
  by `invokeViaAcp` and `openSessionViaAcp` (FR-L43). Delegates
  `session/request_permission` to `createPermissionHandler`; rejects any
  other method with `AcpMethodNotFoundError` (`code: -32601`) and reports
  it once through `OnCallbackError` (`source: "onEvent"`). Rejection is
  per-request — the turn keeps streaming, so a front that grows a new
  client-side call (elicitation, refusal consent, logout) degrades
  instead of failing the run. With `clientFs` set it also serves
  `fs/read_text_file` / `fs/write_text_file` through
  `runtime/acp/client-fs.ts` (FR-L56): relative paths anchored to the
  session cwd, writes confined to `writeRoot`. `confineClientFsWrite`
  checks the lexical path (strictly inside, so never the root itself),
  refuses a target that `lstat` reports as a
  symlink, then compares the real paths of `writeRoot` and of the
  target's deepest existing ancestor (missing tail appended), so a
  symlink inside the root cannot redirect the write. `serveClientFs`
  then writes a sibling temp file with `createNew` (O_EXCL, never follows
  a link) and the final `mode` set at creation (old `0o777` bits; Deno
  has no `fchmod`, and a path chmod could be redirected), and renames it
  over the target,
  which defeats hard links and a symlink swapped in at the final
  component. An intermediate directory swapped for a symlink after the
  check still races it; Deno exposes no `openat` / `O_NOFOLLOW` walk.
- Permission answers use the protocol's `outcome` discriminator
  (FR-L54). Sessions pass `onToolUseObserved` to the permission handler
  (FR-L55); `acpSessionMeta` rides as `_meta` on `session/new` /
  `session/load` (FR-L57). The three are ACP-only: every non-ACP
  `openSession` rejects them through `ACP_ONLY_SESSION_OPTIONS`
  (`runtime/run-options.ts`).
- `openAcpConnection` (`runtime/acp/adapter.ts`, FR-L58) — one front,
  many sessions. `handshake` is split into `initializeClient` (once per
  process) and `openSessionOnClient` (once per session). Notifications
  and inbound requests are routed by `params.sessionId`; updates that
  arrive before `openSession` registers the id are held and delivered on
  registration; a message for an unknown session is reported through
  `onCallbackError`. `AcpRuntimeSession` takes a lifecycle: an owned
  session disposes its front on `endInput` / `abort`, a connection
  session leaves the routing table and sends `session/close` when
  `initialize` advertised `sessionCapabilities.close`; its `done`
  resolves after that answer.
- Turn-end ordering (FR-L59): `AcpStdioClient.receivedNotificationCount`
  counts notifications parsed off the wire; a `DeliveryTracker` counts
  those the drain loop has handled. `send()` reads the first when the
  prompt response lands and waits for the second to reach it before it
  queues turn-end.
- `runtime/acp/fronts.ts` — frozen `Record<RuntimeId, AcpFrontLauncher>`
  registry. Claude piloted via `<deno> run -A --no-config
  npm:@agentclientprotocol/claude-agent-acp@~0.113.0` — the adapter's
  package `bin`, which npm `exports` does not govern (0.103.0+ export
  only `.` + `./package.json`, so the former deep import of
  `dist/index.js` failed with `ERR_PACKAGE_PATH_NOT_EXPORTED`);
  `--no-config` keeps any `deno.json` / `deno.lock` (caller cwd, this
  repo's tests) from choosing another adapter; the version lives only in
  the `CLAUDE_ADAPTER` constant. Codex piloted via `<deno> run -A` on a
  bundled entry module (`fronts/codex.ts`), where `<deno>` is `resolveDenoCli(Deno.execPath())`:
  the running executable when its name is `deno` / `deno.*`, else the
  bare `deno` for PATH lookup — a `deno compile` consumer's
  `execPath` is its own binary and cannot `run`. `spawnClient`
  (`runtime/acp/handshake.ts`) maps the spawn's
  `Deno.errors.NotFound` to `missingFrontExecutableError`, which names
  the runtime and the executable and, for the bare `deno`, the remedy.
  For `codex` it also passes the requested model to
  `codexThreadStartEnv`, so the front starts with it in `CODEX_CONFIG`
  and its `thread/start` opens on that model (FR-L47).
  Versions (FR-L46): Claude pins the adapter MINOR (`~0.N.P`, `0.y`
  minors may break); the codex entry module resolves
  `@agentclientprotocol/codex-acp@^2.0.1` by RANGE — successor to the
  deprecated `@zed-industries/codex-acp`, FR-L43 — floored at the lowest
  API-compatible front and open to the next major, so a newer front and
  the IDE core it embeds arrive through the consumer's lock refresh; OpenCode piloted via the
  locally-installed `opencode acp` subcommand; Cursor wired but
  `pilot: false` until `cursor-agent` becomes part of the validation
  matrix. The `AcpFrontLauncher` interface is re-exported from
  `mod.ts` and `runtime/index.ts` because it appears on the public
  `RuntimeInvokeOptions.acpFront` / `RuntimeSessionOptions.acpFront`
  override (consumer escape hatch — bypasses the pilot guard).
- `runtime/acp/content.ts` — `extractAcpContent(runtime, type, raw)`
  per-transport `NormalizedContent` extractor (FR-L23 + FR-L39).
  Variant-based projection: `agent_message_chunk` → delta text
  (`cumulative: false`), `tool_call_update` → tool content (name
  falls back from `title` to `kind`; input threads through
  `rawInput`), `available_commands_update` → `NormalizedCommandsContent`
  (`kind: "commands"`, FR-L42) via `parseAvailableCommands`. Pure;
  never throws. Wired into the `runtime/content.ts` dispatcher ahead of
  the per-CLI switch via `isAcpShapedEvent`.
- `runtime/acp/mapping.ts` — pure mappers between runtime-neutral
  options and ACP wire shapes:
  - `buildInitializeParams()` — `clientCapabilities.fs/terminal`
    declined per ADR-0002.
  - `buildSessionNewParams(runtime, opts)` — translates `cwd`,
    `mcpServers` (via `validateMcpServers`) into ACP arrays.
  - `pickModeForPermissionMode(runtime, declared, mode)` —
    `session/set_mode` resolution against declared modes. Claude has a
    static permission-mode→mode-id table; Codex routes the mode through
    `decidePermissionMode` and keys the resulting sandbox literal into
    `CODEX_SANDBOX_TO_MODE` (`read-only` / `agent` /
    `agent-full-access`, FR-L44), so CLI and ACP share one decision;
    other runtimes match by direct id.
  - `pickConfigForReasoningEffort` / `pickConfigForModel` —
    `session/set_config_option` selection. `AcpConfigOptionDecl`
    accepts both wire shapes: claude/codex `values[].id` and opencode
    `options[].value`. The handshake reads either
    `sessionConfigOptions` (claude/codex) or `configOptions`
    (opencode) from the `session/new` response.
  - `codexThreadStartEnv(env, inherited, model)` — the Codex front's
    start env with `model` merged into its `CODEX_CONFIG` JSON object
    (FR-L47); throws on a non-object value.
  - `mapSessionUpdate` — normalizes `session/update` notifications
    into `RuntimeSessionEvent`.
  - `collectDegradedOptions(opts)` — synthesizes `AcpDegradedOption[]`
    for fields ACP cannot losslessly carry (`allowedTools`,
    `disallowedTools`, `settingSources`, `systemPrompt`). Adapter
    routes each entry through `OnCallbackError` (FR-L32) so consumers
    can monitor coverage gaps.
  - `collectUnsupportedOptions(kind, opts)` + the pinned tuples
    `ACP_UNSUPPORTED_INVOKE_OPTIONS` / `ACP_UNSUPPORTED_SESSION_OPTIONS`
    — the **error** counterpart to the warn-only
    `collectDegradedOptions`. Classifies silent-drop fields the ACP
    wire cannot carry at all (`strictMcpConfig`, `extraArgs`, `agent`,
    `systemPromptFile`, `streamStallTimeoutSeconds`, `streamLogPath`,
    `verbosity`, `onOutput`). Pure, presence-based (empty `extraArgs`
    map exempt). Adapter entry (`invokeViaAcp` / `openSessionViaAcp`)
    throws `AcpUnsupportedOptionError` (`runtime/acp/errors.ts`)
    synchronously when the result is non-empty — before any front spawns
    and before the degraded-options warn path.
  - **Capability-gated resume (FR-L19).** `resumeSessionId` is
    deliberately NOT in the two tuples above: support depends on the
    front-advertised `agentCapabilities.loadSession`, known only after
    `initialize`. `handshake` gates it post-init — routes `session/load`
    (params = `buildSessionNewParams` + `sessionId`) when `loadSession
    === true` (fail-closed), else throws the SAME
    `AcpUnsupportedOptionError`. The throw therefore moves from adapter
    entry to inside `handshake` for this one field: `invokeViaAcp`
    re-throws it from `attemptInvocation` (no retry; the `finally`
    disposes the spawned client), and `openSessionViaAcp` disposes the
    client before rethrowing. Claude advertises `loadSession` today;
    Codex / OpenCode keep throwing, only later in the lifecycle.
  - `buildTurnEndEvent` — synthetic `SYNTHETIC_TURN_END` event
    emitted by the session after each `session/prompt` completes
    (FR-L21 cross-runtime invariant).
- `runtime/acp/permissions.ts` — inbound
  `session/request_permission` handler collapses ACP's multi-option
  shape down to the existing `OnRuntimeToolUseObservedCallback`
  allow/deny contract (ADR-0002 keeps HITL out of scope). No callback
  → first declared `reject_once`/`reject_always` option, or
  `cancelled` if none.
- `runtime/acp/handshake.ts` — shared `spawnClient` + `handshake`
  primitives (FR-L39 / FR-L42), extracted from the adapter so the
  invoke/session path AND the commands fast-channel reuse one
  spawn-and-handshake path (keeps the `adapter.ts → content.ts →
  commands.ts` graph acyclic). `handshake(client, runtime, opts,
  { skipModeAndConfig? })` runs `initialize` → `session/new` (or
  `session/load` when `opts.resumeSessionId` is set and the front
  advertises `loadSession`, FR-L19); the flag short-circuits the
  `session/set_mode` + `session/set_config_option` RPCs for one-shot
  captures.
- `runtime/acp/adapter.ts` — owns `invokeViaAcp` and `openSessionViaAcp`:
  - `spawnClient` (from `handshake.ts`) resolves the launcher from
    `getAcpFront(runtime)` or the `opts.acpFront` override (bypasses
    the `pilot` guard).
  - External `AbortSignal` + `AbortSignal.timeout(timeoutSeconds)`
    listeners registered separately (not via `AbortSignal.any` — the
    composed signal's handlers do not always fire on Deno 2.8 during
    long JSON-RPC awaits). A first-fire latch guards
    double-invocation.
  - **`flushDrain(client)`** — bounded best-effort drain after
    `session/prompt` resolves: yields the event loop until
    `client.pendingNotificationCount === 0` for two consecutive
    ticks (cap 20 ticks / 250ms wall clock). Closes the race between
    PromptResponse resolve and the tail `agent_message_chunk` still
    sitting in the stdout parser.
  - `AcpRuntimeSession` implements `RuntimeSession`: `send` wraps
    `AcpRpcError` in `SessionDeliveryError`, `endInput` is
    signal-only (flips `#inputClosed`, fire-and-forget dispose —
    full-shutdown observation lives on `session.done`), `abort` is
    idempotent (`session/cancel` notify + dispose, both fire-and-
    forget after the `#aborted` guard). Synthetic
    `SYNTHETIC_TURN_END` queued after each prompt completes.
  - **Retry loop (FR-L39)** — `invokeViaAcp` wraps a private
    `attemptInvocation(runtime, opts)` in an outer loop driven by
    `opts.maxRetries` / `opts.retryDelaySeconds` (default 0 / 1s,
    multiplier 2.0). `shouldRetry` consults the classifier output:
    `auth`/`policy`/`context_window`/`token_budget`/`plan_limit`
    are terminal; `rate_limit`/`quota`/`runtime_error` retry;
    unclassified `error` retries once like the CLI loop.
    `abortableSleep` is inlined from `claude/process.ts:sleep`
    (leaf-pure; shared helper is a follow-up — see Risks in
    `documents/tasks/2026/06/acp-reliability-parity.md`). Each
    attempt spawns a fresh `AcpStdioClient`; the previous one is
    disposed in the same iteration's `finally` so the next attempt
    sees a clean `ProcessRegistry`. Abort during sleep returns
    `error: "Aborted: <reason>"`.
  - **`runtime_error` analysis (FR-L37)** — three failure surfaces
    funnel through `analyzeRuntimeErrorSignal`: `AcpRpcError`
    envelope (source `"error_string"`, `assumeRuntimeError: true`),
    `PromptResponse.stopReason` (synthesised text for
    `max_tokens → token_budget`; direct kind for
    `max_turn_requests/refusal`; passthrough for
    `end_turn`/`cancelled`; low-confidence runtime_error for
    unknown), and stderr tail (source `"stderr"`). Precedence:
    RPC wins unless its kind is generic `runtime_error` AND
    stderr classifies to something narrower
    (`pickClassification`).
  - **`onInit.model` (FR-L17)** — after `handshake` resolves,
    `invokeViaAcp` fires `hooks.onInit({ runtime, sessionId, model })`
    with `model` set from `opts.model` (best-effort — ACP fronts do not
    echo the effective model) and omitted when unset, matching the CLI
    adapters and `RuntimeInitInfo.model?`. `openSessionViaAcp` has no
    `hooks` (session options omit them) so it fires no `onInit`.
  - **`capabilityInventory` over ACP (FR-L20)** — the three pilots
    advertise `capabilityInventory: true` on `capabilitiesFor("acp")`.
    The driver is transport-agnostic: `FetchCapabilitiesOptions.transport`
    threads through `fetchInventoryViaInvoke` into the captured
    `(inner) => this.invoke(inner)` callback, so the single inventory turn
    routes through `invokeViaAcp` when `transport: "acp"`. The CLI schema
    flags (`--json-schema` / `--output-schema` / `--max-turns`) are
    suppressed on ACP — they have no wire home and would otherwise trip
    `AcpUnsupportedOptionError` via the `extraArgs` unsupported entry; the
    tolerant `parseCapabilityInventoryResponse` is the only enforcement
    layer on that path (same posture as OpenCode / Cursor under CLI).

Public surface unchanged. New fields on `RuntimeInvokeOptions` /
`RuntimeSessionOptions`: `transport?: "cli" | "acp"` (default `"cli"`)
and `acpFront?: AcpFrontLauncher` (honored only when transport is
`"acp"`). Per-runtime adapters dispatch to `invokeViaAcp` /
`openSessionViaAcp` when `transport === "acp"`; otherwise the CLI
path runs byte-for-byte unchanged.

### 3.x Commands Fast-Channel (FR-L42)

Zero-LLM-cost slash-command discovery, complementary to the expensive
LLM-probed `fetchCapabilitiesSlow` (FR-L20). Commands only — skills
stay on the slow path.

- `runtime/commands.ts` — neutral surface (public, `./runtime/commands`
  sub-path): `Command` (`{ name, description, input?: { hint? } }`),
  `CommandsSnapshot` (`{ runtime, sessionId?, commands }`),
  `FetchCommandsOptions` (`transport`, optional `processRegistry`
  defaulting to `defaultRegistry`, `acpFront`, `cwd`, `env`,
  `timeoutMs`, `signal`), and `CommandsUnavailableError`
  (`reason: "no_fast_channel" | "timeout" | "front_not_piloted"`). Pure
  types; re-exported from `mod.ts` and `runtime/index.ts`.
- `runtime/acp/commands.ts` — `parseAvailableCommands(update)` pure
  projector (skips entries missing string `name`/`description`;
  accepts both `params.update.*` and flat `params.*` wrapper depths)
  plus `fetchAcpCommands(runtime, opts)`: `front_not_piloted` guard →
  `spawnClient` → `handshake(…, { skipModeAndConfig: true })` → await
  the first `available_commands_update` (bounded by `timeoutMs` +
  caller `signal`; already-aborted signal handled eagerly since
  `addEventListener("abort")` never fires post-abort) → dispose. No
  auto-prompt: a front that gates the variant on `session/prompt`
  times out.
- **Transport-scoped capability** — `RuntimeCapabilities.commandsFastChannel`
  read through `adapter.capabilitiesFor(transport)`: `false` on CLI
  for every runtime; `true` on ACP for the three pilots, `false` for
  cursor. `adapter.fetchCommands(opts)` (on claude / codex / opencode)
  delegates to `fetchAcpCommands` on `transport: "acp"` and rejects
  `CommandsUnavailableError(no_fast_channel)` on `cli` before any I/O;
  cursor leaves the method undefined. No auto-fallback into
  `fetchCapabilitiesSlow` — the choice is explicit.

### 3.x Per-Run Options (FR-L49..FR-L52)

`runtime/run-options.ts` — cycle-free leaf shared by every runtime:
`RuntimeUnsupportedOptionError(runtime, fields)` (CLI counterpart of
`AcpUnsupportedOptionError`), `rejectUnsupportedRunOptions` (`false` =
unset), `rejectTypedFlagCollision` (typed field + same `extraArgs` flag
throws; flag alone stays open — FR-L24 rule, so the new flags sit in
`*_INTENTIONALLY_OPEN_FLAGS`, not reserved), `validateOutputSchema`,
`parseStructuredReply` (JSON-parse final message), `requireStructuredOutput`
(missing object → error), `rejectProcessGroupOnWindows`.

- **Usage (FR-L49).** `runtime/acp/mapping.ts:usageFromPromptResponse`
  maps `PromptResponse.usage` (`inputTokens` / `outputTokens` /
  `cachedReadTokens` / `cachedWriteTokens` / `thoughtTokens`) to
  `CliRunUsage`, copied as-is: both fronts report one prompt turn
  (measured / read 2026-10-17, SRS §3.47). `invokeViaAcp` puts it on
  `output.usage`; the ACP session puts it on the synthetic turn-end as
  `raw.usage` (`buildTurnEndEvent(runtime, stopReason, usage?)`).
  `claude/stream.ts` maps `cache_creation_input_tokens`.
- **Schema (FR-L50).** `outputSchema` → Claude `--json-schema <JSON>`
  (`buildClaudeRunOptionArgs`, invoke + session); `structured_output`
  copied from the `result` event (`null` = absent); `executeClaudeProcess`
  applies `requireStructuredOutput`. Codex exec: `invokeCodexCli`
  validates, writes one temp file for all attempts
  (`buildCodexArgs(opts, schemaPath)` → `--output-schema`, before
  `resume`), removes it in `finally`; each attempt runs
  `parseStructuredReply`, so a bad reply is retried. Codex app-server:
  `outputSchema` on `turn/start` only. OpenCode / Cursor →
  `RuntimeUnsupportedOptionError`; ACP → tuple entry. Sessions return no
  parsed object. `fetchInventoryViaInvoke(..., extraArgs?, outputSchema?)`
  passes the schema on CLI, drops it on ACP, prefers `structured_output`.
- **Process group (FR-L51).** `processGroup` → `detached: true` at the
  agent spawn sites (claude invoke/session, codex exec/app-server,
  opencode run/serve, cursor invoke/per-send, `AcpStdioClient`), registered
  as group leader; every SIGTERM/SIGKILL there goes through `signalChild`.
  Excluded: `cursor create-chat`,
  `opencode export`. Without it an orphaned grandchild holds the stdout
  pipe open, so an aborted run waits for it (`runtime/process_group_test.ts`
  control case). Trade-off: a detached group leaves the terminal's
  foreground group → tty Ctrl-C no longer reaches it; the consumer's
  `SIGINT` → `killAll()` handler does. A leader that exited normally is
  unregistered, so `killAll` does not reap its leftover group members.
- **Ephemeral (FR-L52).** Codex exec `--ephemeral` + no rollout lookup;
  app-server `thread/start {ephemeral: true}`, refused with
  `resumeSessionId`; Claude `--no-session-persistence`; OpenCode / Cursor
  throw; ACP tuple entry (`ephemeral: false` not counted).
- **Setting sources (FR-L28).** Codex / OpenCode / Cursor adapters run
  `rejectUnsupportedRunOptions(runtime, opts, [..., "settingSources"])`
  on the CLI branch of `invoke` and `openSession`, after the ACP
  dispatch: any array, `[]` included, throws before spawn. ACP keeps the
  `collectDegradedOptions` report.

## 5. Constraints

- **No domain logic:** Library MUST NOT contain git, GitHub, workflow, DAG,
  or any domain-specific code.
- **No engine imports:** Zero imports from `@korchasa/flowai-workflow`.
- **Structural typing:** `RuntimeConfigSource` uses structural shape, not
  imported workflow types.
- **Publish order:** `ai-ide-cli` published before `engine` — engine's
  workspace imports auto-pin to ide-cli version at publish time.
- **Claude-only `stream.log` markers (FR-L40 divergence):** Claude's
  `--- turn N ---` / `--- end ---` / `formatFooter` lines are NOT
  synthesized for Codex / Cursor / OpenCode. They depend on
  Claude-specific event shape (`event.type === "assistant"`) and result
  fields (`usage`, `total_cost_usd`); cross-runtime equivalents would
  require either duplicate per-runtime knowledge or a runtime-neutral
  "turn boundary" abstraction that none of the other three upstream
  streams expose uniformly. Intentional divergence.
