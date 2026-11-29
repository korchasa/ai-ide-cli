/**
 * @module
 * Entry point for the Codex ACP front (FR-L43).
 *
 * `runtime/acp/fronts.ts` spawns this file with
 * `deno run -A <import.meta.resolve("./fronts/codex.ts")>`. The bare import
 * below resolves through this package's `deno.json` `imports`, and
 * `deno publish` rewrites it to the fully-qualified `npm:` form for
 * consumers installing from JSR.
 *
 * Deliberately NOT imported by `fronts.ts`: `import.meta.resolve` yields a
 * URL without pulling the npm package into this library's module graph, so
 * a consumer on the CLI transport never downloads it — and its dependency
 * `@openai/codex` ships a platform-native binary.
 */

import "@agentclientprotocol/codex-acp/dist/index.js";
