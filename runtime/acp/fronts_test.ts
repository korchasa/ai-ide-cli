import { assert, assertEquals, assertMatch } from "@std/assert";
import { getAcpFront, listAcpFronts, resolveDenoCli } from "./fronts.ts";

/** npm specifiers this package declares in its `deno.json` imports. */
async function declaredNpmSpecifiers(): Promise<Map<string, string>> {
  const url = import.meta.resolve("../../deno.json");
  const cfg = JSON.parse(await Deno.readTextFile(new URL(url))) as {
    imports: Record<string, string>;
  };
  return new Map(
    Object.entries(cfg.imports).filter(([, spec]) => spec.startsWith("npm:")),
  );
}

/** npm packages this package declares in its `deno.json` imports. */
async function declaredNpmPackages(): Promise<string[]> {
  return [...(await declaredNpmSpecifiers()).keys()];
}

// The claude front runs the adapter's package `bin`, which `exports` does
// not govern, under `--no-config` so no `deno.json` / `deno.lock` — neither
// this repository's nor the caller's cwd — changes which adapter runs.
// Tests here therefore run the same adapter a JSR consumer gets.
Deno.test("Claude front runs the adapter package bin outside any deno.json", () => {
  const front = getAcpFront("claude");
  assertEquals(front.cmd, resolveDenoCli(Deno.execPath()));
  assertEquals(front.pilot, true);
  assertEquals(front.args.slice(0, 3), ["run", "-A", "--no-config"]);
  assertEquals(front.args.length, 4);
  assert(
    front.args[3].startsWith("npm:@agentclientprotocol/claude-agent-acp@"),
    `expected the adapter package as main module, got ${front.args[3]}`,
  );
  // No Node in the spawn path — the whole point of dropping `npx`.
  assertEquals(front.args.some((a) => a.includes("npx")), false);
});

// FR-L46: the Claude adapter is 0.y, where every minor may break, and it
// ships a minor almost daily — so the front pins the MINOR (`~0.N.P`) and
// takes only that minor's patches. The assertion is about the form.
Deno.test("Claude front pins the adapter minor", () => {
  const spec = getAcpFront("claude").args[3];
  const version = spec.slice(spec.lastIndexOf("@") + 1);
  assertMatch(version, /^~0\.\d+\.\d+$/);
});

Deno.test("codex front is piloted (npm self-contained, no local IDE required)", () => {
  const front = getAcpFront("codex");
  assertEquals(front.pilot, true);
  assertEquals(front.cmd, Deno.execPath());
  assertEquals(front.args.slice(0, 2), ["run", "-A"]);
  assert(
    front.args[2]?.endsWith("/runtime/acp/fronts/codex.ts"),
    `expected the codex entry module, got ${front.args[2]}`,
  );
});

// FR-L43: the deprecated `@zed-industries/codex-acp` must not come back —
// its embedded codex-core rejects current `config.toml` values.
Deno.test("the deprecated zed codex front is not declared anywhere", async () => {
  const declared = await declaredNpmPackages();
  assertEquals(declared.includes("@zed-industries/codex-acp"), false);
  // The successor must be there — it is what the entry module imports.
  assertEquals(declared.includes("@agentclientprotocol/codex-acp"), true);
});

Deno.test("opencode front is piloted (wraps local `opencode acp` binary)", () => {
  const front = getAcpFront("opencode");
  assertEquals(front.pilot, true);
  assertEquals(front.cmd, "opencode");
  assertEquals(front.args.includes("acp"), true);
});

Deno.test("cursor front stays pilot:false (needs local cursor-agent binary)", () => {
  const front = getAcpFront("cursor");
  assertEquals(front.pilot, false);
});

Deno.test("listAcpFronts returns frozen registry", () => {
  const fronts = listAcpFronts();
  assertEquals(Object.isFrozen(fronts), true);
  assertEquals(Object.keys(fronts).sort(), [
    "claude",
    "codex",
    "cursor",
    "opencode",
  ]);
});

// FR-L45: the Claude front spawns the same Claude Code binary, so the
// non-essential-traffic switch belongs on its launcher too.

Deno.test("claude front carries the non-essential-traffic switch", () => {
  const front = getAcpFront("claude");
  assertEquals(front.env?.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC, "1");
});

Deno.test("no other front carries the Claude-only traffic switch", () => {
  for (const runtime of ["codex", "cursor", "opencode"] as const) {
    assertEquals(
      getAcpFront(runtime).env?.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC,
      undefined,
    );
  }
});

// A `deno compile` consumer's `Deno.execPath()` is its own binary, which has
// no `run` subcommand — the npm fronts must then go through a Deno CLI on
// PATH. The check is by executable name, like flowai-workflow's own re-exec.
Deno.test("resolveDenoCli keeps a Deno CLI path as-is", () => {
  assertEquals(resolveDenoCli("/usr/local/bin/deno"), "/usr/local/bin/deno");
  assertEquals(resolveDenoCli("/tmp/x/Deno.EXE"), "/tmp/x/Deno.EXE");
});

Deno.test("resolveDenoCli falls back to the bare `deno` for a compiled consumer", () => {
  assertEquals(resolveDenoCli("/opt/homebrew/bin/flowai-workflow"), "deno");
  assertEquals(resolveDenoCli("/tmp/x/deno-compiled-app"), "deno");
});

Deno.test("npm fronts run under the resolved Deno CLI", () => {
  const expected = resolveDenoCli(Deno.execPath());
  assertEquals(getAcpFront("claude").cmd, expected);
  assertEquals(getAcpFront("codex").cmd, expected);
});

// FR-L46: the fronts declared in `deno.json` (codex) are ranges, never exact
// versions — an exact pin is what forced a library release for every
// upstream front (and for every IDE core those fronts embed). The assertion
// is about the FORM of the specifier, so it carries no version number of its
// own to drift.
Deno.test("front specifiers are open ranges, not exact pins", async () => {
  const specifiers = await declaredNpmSpecifiers();
  for (const [name, spec] of specifiers) {
    if (!name.startsWith("@agentclientprotocol/")) continue;
    const version = spec.slice(spec.lastIndexOf("@") + 1);
    assert(
      /^(\^|~)/.test(version) || version.endsWith(".x") || version === "*",
      `${name} must allow newer fronts (^ / ~ / N.x / *), got "${version}"`,
    );
  }
  assert(specifiers.size > 0, "no npm specifiers declared");
});
