/**
 * @module
 * The Claude ACP front starts the way a JSR consumer runs it. A consumer
 * spawns the launcher from `runtime/acp/fronts.ts` with no access to this
 * repository's `deno.lock`, so the adapter resolves to whatever release the
 * declared version admits on the day. `--no-lock` reproduces that here: the
 * repository lock would otherwise pin an older adapter and hide a break, as
 * it hid `ERR_PACKAGE_PATH_NOT_EXPORTED` once adapter 0.103.0 dropped its
 * `./*` export.
 *
 * `--version` makes the front load its whole module graph and exit, so the
 * check needs no login and spends no tokens. It downloads the adapter and
 * its bundled Claude Code (~450 MB cold), which is why it lives in `e2e/`.
 *
 * Gated on `E2E=1` + `E2E_RUNTIMES` (claude allowed).
 */

import { assertEquals, assertMatch } from "@std/assert";
import { getAcpFront } from "../runtime/acp/fronts.ts";
import { e2eRuntimeSelected } from "./_helpers.ts";

Deno.test({
  name: "e2e acp/claude front starts without this repository's lock",
  ignore: !e2eRuntimeSelected("claude"),
  fn: async () => {
    const front = getAcpFront("claude");
    const [run, ...rest] = front.args;
    const cwd = await Deno.makeTempDir();
    try {
      const out = await new Deno.Command(front.cmd, {
        args: [run, "--no-lock", ...rest, "--version"],
        cwd,
        env: { ...front.env },
        stdout: "piped",
        stderr: "piped",
        signal: AbortSignal.timeout(180_000),
      }).output();
      const stderr = new TextDecoder().decode(out.stderr);
      assertEquals(out.code, 0, `front failed to start:\n${stderr}`);
      assertMatch(new TextDecoder().decode(out.stdout).trim(), /^0\.\d+\.\d+$/);
    } finally {
      await Deno.remove(cwd, { recursive: true });
    }
  },
});
