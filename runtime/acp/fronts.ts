/**
 * @module
 * Registry of ACP-front launchers per supported {@link RuntimeId}.
 *
 * The two npm-shipped fronts run under a Deno CLI, with no Node and no
 * `npx`. Codex is `deno run -A ./fronts/codex.ts`, an entry module whose
 * single bare import resolves through this package's `deno.json`
 * `imports`. Claude is `deno run -A --no-config npm:<adapter>@~0.N.P`: the
 * adapter's package `bin`, versioned here and nowhere else (see
 * {@link CLAUDE_ADAPTER}). Cursor and OpenCode wrap a locally-installed
 * binary and have no npm package to pin.
 *
 * Claude, Codex, and OpenCode are piloted end-to-end (`pilot: true`).
 * Cursor wraps the locally-installed `cursor-agent` binary and stays
 * `pilot: false` until that binary is part of the validation matrix —
 * the launcher itself is recorded so a follow-up task can promote it
 * without touching any other module.
 */

import { basename } from "@std/path";
import type { RuntimeId } from "../../types.ts";

/** Launcher record for one ACP front. */
export interface AcpFrontLauncher {
  /**
   * Executable to spawn — a Deno CLI for the npm-shipped fronts (see
   * {@link resolveDenoCli}), a bare binary name (`cursor-agent`,
   * `opencode`) otherwise.
   */
  cmd: string;
  /** CLI args appended verbatim. */
  args: readonly string[];
  /** Frozen extra env vars merged into the subprocess env. */
  env?: Readonly<Record<string, string>>;
  /**
   * `true` ⇒ adapter accepts `transport: "acp"` for this runtime.
   * `false` ⇒ adapter rejects with a clear "not piloted yet" error. The
   * launcher itself is kept so a follow-up task can promote it without
   * touching any other module.
   */
  pilot: boolean;
}

/**
 * Pick the Deno CLI that runs the npm-shipped fronts.
 *
 * Under `deno run` / `deno test` / a JSR `deno install` shim,
 * `Deno.execPath()` is the Deno CLI and is used as-is — no PATH lookup,
 * and the same binary version the consumer already runs on. Inside a
 * `deno compile` binary it is the compiled executable, which has no `run`
 * subcommand, so the bare `deno` is returned and the spawner resolves it
 * on PATH. The check is by executable name (`deno`, `deno.exe`, …).
 *
 * A compiled consumer therefore needs a Deno CLI installed; when it is
 * missing, `spawnClient` fails with an error that says so. Passing a
 * custom `acpFront` remains the override for consumers that want neither.
 *
 * @param execPath What `Deno.execPath()` returned.
 * @returns `execPath` when it is a Deno CLI, else `"deno"`.
 */
export function resolveDenoCli(execPath: string): string {
  const name = basename(execPath).toLowerCase();
  return name === "deno" || name.startsWith("deno.") ? execPath : "deno";
}

/**
 * Argv that runs one npm-shipped front's entry module under a Deno CLI.
 *
 * `-A` matches the authority `npx` handed these fronts implicitly: each
 * one spawns its own agent binary (Claude Code, codex) and needs network,
 * filesystem and subprocess access to do its job. Narrowing it here would
 * only break the front, not sandbox it.
 */
function entryArgs(entry: string): readonly string[] {
  return Object.freeze(["run", "-A", import.meta.resolve(entry)]);
}

/**
 * The Claude ACP adapter, run as its package `bin` (`claude-agent-acp`).
 *
 * The bin is the interface the adapter promises to ACP clients, and npm
 * `exports` does not govern it. A deep import of `dist/index.js` broke for
 * every consumer once adapter 0.103.0 narrowed `exports` to `.` and
 * `./package.json`; the root export (`serveAcp`) carries none of the
 * entry's own setup (stdout kept for ACP, managed-policy env, shutdown).
 *
 * FR-L46: the adapter is `0.y`, where every minor may break and a new
 * minor ships almost daily, so the specifier pins the MINOR and takes its
 * patches (`~0.N.P`). Moving to a newer minor is a release of this library
 * after `deno task e2e:claude` passes against it.
 */
const CLAUDE_ADAPTER = "npm:@agentclientprotocol/claude-agent-acp@~0.113.0";

/**
 * Argv that runs the Claude adapter's bin under a Deno CLI. `--no-config`
 * keeps any `deno.json` / `deno.lock` — the caller's cwd, or this
 * repository's when its own tests run — from choosing another adapter, so
 * the library's tests run exactly what a JSR consumer runs. `-A`: see
 * {@link entryArgs}.
 */
function claudeAdapterArgs(): readonly string[] {
  return Object.freeze(["run", "-A", "--no-config", CLAUDE_ADAPTER]);
}

/**
 * FR-L46: the Codex front is declared in `deno.json` as a semver
 * RANGE, not a pin — the lowest API-compatible release and no upper
 * bound below the next major. A consumer therefore picks up a newer
 * front, and the newer IDE core that front embeds, by refreshing its own
 * lock; no release of this library is involved. Deno's npm specifier
 * grammar accepts only `^`, `~`, `N.x` and `*` (a `>=X <Y` specifier is
 * rejected outright as "Invalid package specifier"), so the next major
 * is the range ceiling and crossing it stays a deliberate step taken
 * after the handshake contract is re-verified against the new front.
 *
 * A front inside the range may declare MORE than it used to — extra
 * permission-mode presets, extra models, extra config categories. Every
 * mapper in `mapping.ts` therefore selects over what the session
 * actually declared instead of a table of expected literals.
 */
const FRONTS: Readonly<Record<RuntimeId, AcpFrontLauncher>> = Object.freeze({
  claude: {
    cmd: resolveDenoCli(Deno.execPath()),
    args: claudeAdapterArgs(),
    // FR-L45: the front runs the Claude Agent SDK, which spawns the same
    // Claude Code binary as the CLI transport — the switch reaches it and
    // buys the same startup saving. `handshake.ts` merges caller `env` over
    // this map, so a consumer can still override it.
    env: { CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" },
    pilot: true,
  },
  codex: {
    cmd: resolveDenoCli(Deno.execPath()),
    // FR-L43: `@zed-industries/codex-acp` is deprecated upstream ("replaced
    // by @agentclientprotocol/codex-acp") and its last release (0.16.0)
    // still embeds a codex-core that rejects newer `config.toml` values —
    // e.g. `model_reasoning_effort = "ultra"` aborts the front before the
    // handshake. The successor package accepts it.
    //
    // FR-L46: the range floor is the lowest front whose embedded
    // `@openai/codex` answers `model/list` with the current model family.
    // The front validates `session/set_config_option` against that answer,
    // so an older embedded core rejects a newer model id with JSON-RPC
    // -32602 while the same id works in `codex exec` on PATH. The floor is
    // NOT simply the major's first release: 2.0.0 embeds codex 0.158.0 and
    // omits `gpt-6.1-sol`, 2.0.1 embeds 0.159.1 and lists all eight, so the
    // floor sits at 2.0.1.
    args: entryArgs("./fronts/codex.ts"),
    pilot: true,
  },
  cursor: {
    cmd: "cursor-agent",
    args: ["acp"],
    pilot: false,
  },
  opencode: {
    cmd: "opencode",
    args: ["acp"],
    // Validated against opencode 1.16.2 on darwin-arm64 (FR-L39/FR-L43).
    // Front wraps the locally-installed `opencode` binary (no `npx`
    // wrapper), so the e2e gate requires `opencode` on PATH.
    pilot: true,
  },
});

/** Look up the pinned ACP-front launcher for a runtime. */
export function getAcpFront(runtime: RuntimeId): AcpFrontLauncher {
  return FRONTS[runtime];
}

/** Snapshot of the full registry. Returned reference is frozen. */
export function listAcpFronts(): Readonly<Record<RuntimeId, AcpFrontLauncher>> {
  return FRONTS;
}
