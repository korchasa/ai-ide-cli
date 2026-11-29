# Changelog

All notable changes to this project will be documented in this file. See [standard-version](https://github.com/conventional-changelog/standard-version) for commit guidelines.

### [3.0.4](https://github.com/korchasa/ai-ide-cli/compare/v3.0.3...v3.0.4) (2026-11-29)


### Bug Fixes

* **acp:** run the claude-agent-acp bin, pinned to ~0.113.0 ([b22775f](https://github.com/korchasa/ai-ide-cli/commit/b22775f644f4e36dc43ec71cbc9288d35fc5bc42))


### Documentation

* **tasks:** mark the claude acp front task done ([150cb03](https://github.com/korchasa/ai-ide-cli/commit/150cb03750f065bcfcdfc7828cf3434751f6a07c))
* **tasks:** plan claude acp front fix for adapter 0.103+ exports ([103948c](https://github.com/korchasa/ai-ide-cli/commit/103948ca1140037982d5da792d0ab7eb709027ea))
* **tasks:** record claude acp front findings and session status ([32cd87d](https://github.com/korchasa/ai-ide-cli/commit/32cd87d249f32157da4ad20637f7c61bbe46dbd8))
* **tasks:** record the chosen claude acp front fix ([ae50ab4](https://github.com/korchasa/ai-ide-cli/commit/ae50ab4aceb52ec9f5dfdf988533531f8f62acf6))
* **tasks:** record the real-session ACP e2e evidence ([2718f47](https://github.com/korchasa/ai-ide-cli/commit/2718f47c39a114dd3671ba2af02625fd1566520b))
* **tasks:** write release steps and update session status ([afbd773](https://github.com/korchasa/ai-ide-cli/commit/afbd7735f354705af7d11b550cc238e4c6af5d57))

### [3.0.3](https://github.com/korchasa/ai-ide-cli/compare/v3.0.2...v3.0.3) (2026-10-18)


### Bug Fixes

* **acp:** create the client-fs temp file with its final mode, inside writeRoot ([5ab50e5](https://github.com/korchasa/ai-ide-cli/commit/5ab50e5a69617b950f5e13ada935e81241834e7b))

### [3.0.2](https://github.com/korchasa/ai-ide-cli/compare/v3.0.1...v3.0.2) (2026-10-18)


### Bug Fixes

* **acp:** replace the client-fs write target instead of writing through it ([d1d90f3](https://github.com/korchasa/ai-ide-cli/commit/d1d90f3799187ae9e2dd980e127779fa0a6d1f05))

### [3.0.1](https://github.com/korchasa/ai-ide-cli/compare/v3.0.0...v3.0.1) (2026-10-18)


### Bug Fixes

* **acp:** confine client-fs writes on real paths, not lexically ([3fdeefc](https://github.com/korchasa/ai-ide-cli/commit/3fdeefc072397ca7a4661e6e042c17a36d784076))

## [3.0.0](https://github.com/korchasa/ai-ide-cli/compare/v2.1.0...v3.0.0) (2026-10-18)


### ⚠ BREAKING CHANGES

* **runtime:** prepareSettingSourcesDir, PrepareSettingSourcesResult
and defaultClaudeConfigDir are no longer exported from
./runtime/setting-sources.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
* **runtime:** passing settingSources to the codex, opencode or cursor
adapter on the CLI transport now throws instead of being ignored.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

### Features

* **claude:** map settingSources to native --setting-sources (FR-L18) ([f86f59c](https://github.com/korchasa/ai-ide-cli/commit/f86f59cb75cf656eaed7da70dbeb898d22ca5485))
* **runtime:** reject settingSources on non-Claude CLI runtimes (FR-L28) ([73b4c9d](https://github.com/korchasa/ai-ide-cli/commit/73b4c9d730ce584a5f1c9a2e23c7fe79b3f169a0))


### Documentation

* rescope stale FR-L27, FR-L28 and FR-L29 ([c8d9edb](https://github.com/korchasa/ai-ide-cli/commit/c8d9edb62330f6f396910b7baea2a389962a45bb))


### Code Refactoring

* **runtime:** remove the temp-dir settingSources helpers (FR-L18) ([7fd4073](https://github.com/korchasa/ai-ide-cli/commit/7fd4073f283908ac6a454fbd912ebf09651052d2))

## [2.1.0](https://github.com/korchasa/ai-ide-cli/compare/v2.0.0...v2.1.0) (2026-10-18)


### Features

* **acp:** session options, shared connection and client-fs for embedders ([0a58b2f](https://github.com/korchasa/ai-ide-cli/commit/0a58b2f2a2f94489f0c3445e73736be654ef9eaa))


### Documentation

* tick checkboxes the 2.0.0 release already satisfies (FR-L48, FR-L37, FR-L39) ([1e13cd8](https://github.com/korchasa/ai-ide-cli/commit/1e13cd8d9cbbefa3f500acfa6ade962e247930e5))

## [2.0.0](https://github.com/korchasa/ai-ide-cli/compare/v1.2.1...v2.0.0) (2026-10-18)


### ⚠ BREAKING CHANGES

* **runtime:** RuntimeAdapter no longer has launchInteractive and
RuntimeCapabilities no longer has interactive. Delete stub members
and `interactive:` fields from adapter literals; spawn the IDE binary
directly for a terminal session.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

### Features

* **runtime:** remove launchInteractive and the interactive flag ([f97ee77](https://github.com/korchasa/ai-ide-cli/commit/f97ee7728f126a010d7a3f13c1f1a9d15dd48849))


### Bug Fixes

* **codex:** emit documented --json and reserve its hidden alias (FR-L13/FR-L14) ([2506c64](https://github.com/korchasa/ai-ide-cli/commit/2506c64389159ff69b524aafe871b13077350a1b))
* **codex:** keep a reported zero reasoning_tokens (FR-L13/FR-L26) ([33aac60](https://github.com/korchasa/ai-ide-cli/commit/33aac6066e59188b886f322bfbdc93c091bd211b)), closes [#21642](https://github.com/korchasa/ai-ide-cli/issues/21642)


### Documentation

* **codex:** record --full-auto removal in codex-cli 0.159.1 (FR-L13) ([6ae65ff](https://github.com/korchasa/ai-ide-cli/commit/6ae65fff92209d2de06331903df771ed3c31e09f)), closes [#6](https://github.com/korchasa/ai-ide-cli/issues/6)


### Tests

* **claude:** pin hook events and effort sidecar on real binary (FR-L25) ([e383fce](https://github.com/korchasa/ai-ide-cli/commit/e383fce1b0267db14665dbb3cb506fc3ef9038d5))
* **codex:** cover post-May argv paths in placement invariant (FR-L13/FR-L14) ([a1eda89](https://github.com/korchasa/ai-ide-cli/commit/a1eda8946351e4402585d66bcb8c6f3112bd9423)), closes [#7](https://github.com/korchasa/ai-ide-cli/issues/7)

### [1.2.1](https://github.com/korchasa/ai-ide-cli/compare/v1.2.0...v1.2.1) (2026-10-18)


### Bug Fixes

* **runtime:** keep the agent logged in under inheritEnv: false ([1b44752](https://github.com/korchasa/ai-ide-cli/commit/1b4475258c41e707308a832700805b07c676498a))

## [1.2.0](https://github.com/korchasa/ai-ide-cli/compare/v1.1.0...v1.2.0) (2026-10-17)


### Features

* **runtime:** opt out of env inheritance with inheritEnv: false ([5281b99](https://github.com/korchasa/ai-ide-cli/commit/5281b999bb28dfffd6010b2f59a55f115df365e3))


### Documentation

* **srs:** name the model the Codex ACP smoke actually pins ([8321963](https://github.com/korchasa/ai-ide-cli/commit/8321963d1320777d818d36cc6dbaf802e1f7c9dc))
* **tasks:** record claude e2e for FR-L49 and FR-L50, close task ([d385bfb](https://github.com/korchasa/ai-ide-cli/commit/d385bfb5ab0cc0a2a799f43d6623b33b4049db1b))
* **tasks:** record real-binary runs for FR-L42, close task ([3605647](https://github.com/korchasa/ai-ide-cli/commit/3605647a4e4e595c007cd2062314097c0276fb98))

## [1.1.0](https://github.com/korchasa/ai-ide-cli/compare/v1.0.0...v1.1.0) (2026-10-17)


### Features

* **runtime:** ACP usage, outputSchema, processGroup, ephemeral runs ([41d0bc9](https://github.com/korchasa/ai-ide-cli/commit/41d0bc9601340635e491c5c6b21d88dedc5f5833))


### Chores

* **deps:** resolve the ACP fronts to the top of their ranges ([a739154](https://github.com/korchasa/ai-ide-cli/commit/a73915452878213c3fe3dc0a7028c28ebc444442))


### Tests

* **e2e:** pin the OpenCode ACP smoke to a model OpenAI still serves ([770e881](https://github.com/korchasa/ai-ide-cli/commit/770e881a7f767752bb343b8de4a3eadb81bcde2a))

## [1.0.0](https://github.com/korchasa/ai-ide-cli/compare/v0.10.2...v1.0.0) (2026-10-03)

### [0.10.2](https://github.com/korchasa/ai-ide-cli/compare/v0.10.1...v0.10.2) (2026-10-03)


### Bug Fixes

* **acp:** give a workspace-write sandbox the preset it asked for ([1a4c70e](https://github.com/korchasa/ai-ide-cli/commit/1a4c70e670cd29a2b627bec262ca6ee043a3da04))


### Continuous Integration

* **release:** let a breaking marker outrank the forced patch bump ([25339ef](https://github.com/korchasa/ai-ide-cli/commit/25339efa18a8fbacfcd96f0980b84e858a397006))


### Documentation

* **semver:** state what the 1.0.0 version line promises (FR-L48) ([aaa3b39](https://github.com/korchasa/ai-ide-cli/commit/aaa3b398227e50f1e414e1551ce142db25044929))

### [0.10.1](https://github.com/korchasa/ai-ide-cli/compare/v0.10.0...v0.10.1) (2026-10-03)


### Bug Fixes

* **acp:** open the Codex thread on the requested model ([#17](https://github.com/korchasa/ai-ide-cli/issues/17)) ([add7954](https://github.com/korchasa/ai-ide-cli/commit/add79543875157c4dc76345a7743ccff6740f796))

## [0.10.0](https://github.com/korchasa/ai-ide-cli/compare/v0.9.1...v0.10.0) (2026-09-30)


### ⚠ BREAKING CHANGES

* **acp:** consumers resolve `@agentclientprotocol/codex-acp` 2.x
instead of 1.11.0 and `claude-agent-acp` 0.84.x instead of 0.77.0. Lock
the front yourself if you need the old one.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>

* fix(acp): raise the codex front floor to 2.0.1

`^2.0.0` let the range resolve a front whose embedded `@openai/codex` is
0.158.0, and that core does not list `gpt-6.1-sol` — a model a consumer
already runs a stage on. The floor is therefore not "the major's first
release" but the lowest front VERIFIED to list the current model set:
2.0.1, which embeds 0.159.1 and lists all eight.

A front pins its own core only by range (2.0.0 declares
`@openai/codex ^0.158.0`, 2.0.1 declares `^0.159.1`), so pinning a front
exactly would not pin the model set either. Asking the front is the only
check that means anything, and FR-L46 now says so.

Verified 2026-10-01 against the resolved 2.0.1 front: eight models
including `gpt-6.1-sol` and `gpt-6-luna`, `protocolVersion: 1`,
`agentCapabilities.loadSession`, the same `mode` / `model` /
`thought_level` categories, and `session/set_config_option` accepts
`gpt-6.1-sol`. `deno task check` green (710 tests), live codex and
claude ACP smokes green.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>

### Features

* **acp:** declare the npm fronts as ranges, not pins ([#15](https://github.com/korchasa/ai-ide-cli/issues/15)) ([e5fee31](https://github.com/korchasa/ai-ide-cli/commit/e5fee31b0f5d943f4167284cb4d70b85f3b16f35))

### [0.9.1](https://github.com/korchasa/ai-ide-cli/compare/v0.9.0...v0.9.1) (2026-09-19)


### Bug Fixes

* **acp:** run the npm fronts through a Deno CLI from a compiled consumer ([b1ebf6d](https://github.com/korchasa/ai-ide-cli/commit/b1ebf6dbda5f0328244fb00258e5aa0d73af288b))

## [0.9.0](https://github.com/korchasa/ai-ide-cli/compare/v0.8.15...v0.9.0) (2026-09-19)


### ⚠ BREAKING CHANGES

* **acp:** `AcpFrontLauncher.versionPin` is gone. Consumers
reading it, or setting it on a custom `acpFront`, must drop the field;
the version lives in `deno.json` / `deno.lock`.

Co-Authored-By: Claude Opus 5 <noreply@anthropic.com>

### Features

* **acp:** drop versionPin from AcpFrontLauncher ([4b4cd1b](https://github.com/korchasa/ai-ide-cli/commit/4b4cd1b702dcc8787dc0a4aa93eab9cdee8ded89))
* **acp:** run npm fronts as deno deps, drop npx ([1e999f2](https://github.com/korchasa/ai-ide-cli/commit/1e999f29df23835e9116b5aeabd1727a91d12115))

### [0.8.15](https://github.com/korchasa/ai-ide-cli/compare/v0.8.14...v0.8.15) (2026-09-15)


### Features

* **claude:** disable non-essential startup traffic on every spawn ([1a42ddd](https://github.com/korchasa/ai-ide-cli/commit/1a42dddbbe5e8587c7f8205ec513dc86c9c22ee8))

### [0.8.14](https://github.com/korchasa/ai-ide-cli/compare/v0.8.13...v0.8.14) (2026-09-07)


### Bug Fixes

* **runtime/acp:** put the JSON-RPC error data into AcpRpcError's message ([dec533a](https://github.com/korchasa/ai-ide-cli/commit/dec533a697139033215198793621a63efeb7d2ef))

### [0.8.13](https://github.com/korchasa/ai-ide-cli/compare/v0.8.12...v0.8.13) (2026-08-31)


### Bug Fixes

* **runtime/acp:** map codex permission modes onto declared presets (FR-L44) ([3162efd](https://github.com/korchasa/ai-ide-cli/commit/3162efdad5f4bd3e113df13a8b68865c284cc052))

### [0.8.12](https://github.com/korchasa/ai-ide-cli/compare/v0.8.11...v0.8.12) (2026-07-26)


### Features

* **runtime/acp:** route inbound methods and refresh front pins (FR-L43) ([caa546c](https://github.com/korchasa/ai-ide-cli/commit/caa546c198a9c69d31d0ee443a1d17b441dc6ffe))


### Documentation

* **tasks:** flip acp-resume-via-session-load to done after live e2e ([fd894de](https://github.com/korchasa/ai-ide-cli/commit/fd894de7bdb892c7f6c0ab0e51dd43d4eac191f3))


### Chores

* **gitignore:** ignore the FoxCode browser profile ([786d32e](https://github.com/korchasa/ai-ide-cli/commit/786d32e3e4b9eada58f29e0304e9e3cec7cfbb62))

### [0.8.11](https://github.com/korchasa/ai-ide-cli/compare/v0.8.10...v0.8.11) (2026-06-05)


### Features

* **runtime/acp:** capability-gated resume via session/load (FR-L19) ([a1cdcf0](https://github.com/korchasa/ai-ide-cli/commit/a1cdcf00ed552d17b8e2198b4ace0dd96a846611))
* **runtime:** onInit.model + capabilityInventory on ACP transport (FR-L17 + FR-L20) ([461341c](https://github.com/korchasa/ai-ide-cli/commit/461341cbb2e90645aa787c099a1b13ee91e0326f))

### [0.8.10](https://github.com/korchasa/ai-ide-cli/compare/v0.8.9...v0.8.10) (2026-06-05)


### Features

* **codex:** classify permanent invalid_request as non-retryable (FR-L41) ([2a4d4a2](https://github.com/korchasa/ai-ide-cli/commit/2a4d4a2e3cbeeca7d01c2c0a447fb3f53dd85005))
* **runtime/acp:** throw AcpUnsupportedOptionError on unsupported options (FR-L39) ([2394e8e](https://github.com/korchasa/ai-ide-cli/commit/2394e8e66e7449bea40e5d7febe6e478f58a4d73))
* **runtime:** commands fast-channel helper + adapter.fetchCommands (FR-L42) ([6ffb476](https://github.com/korchasa/ai-ide-cli/commit/6ffb4764ecaef2906adae5d415903dd757db0883))
* **runtime:** commands fast-channel neutral surface + ACP content arm (FR-L42) ([1d930d9](https://github.com/korchasa/ai-ide-cli/commit/1d930d9d39cb2b0537a08b11dba0c333619b630d))


### Documentation

* **tasks:** plan ACP unsupported-option error + available-commands discovery (FR-L39/L40) ([3e96f62](https://github.com/korchasa/ai-ide-cli/commit/3e96f621930f5d9f05bb47f2cc505214ff16c226))

### [0.8.9](https://github.com/korchasa/ai-ide-cli/compare/v0.8.8...v0.8.9) (2026-06-03)


### Features

* **runtime:** unify stream.log format across runtimes (FR-L40) ([d974c77](https://github.com/korchasa/ai-ide-cli/commit/d974c770df509582664bc20c49468cc9391a1eb5))

### [0.8.8](https://github.com/korchasa/ai-ide-cli/compare/v0.8.7...v0.8.8) (2026-06-01)


### Features

* **runtime:** normalize ACP session/update content (FR-L23) ([235267f](https://github.com/korchasa/ai-ide-cli/commit/235267f8155faf6470fd34c3978271a50bc94f7d))
* **runtime:** opt-in ACP transport (claude + codex + opencode pilots) ([2d99810](https://github.com/korchasa/ai-ide-cli/commit/2d9981034c9e13c1c5041a59864291bc8a6bf12a))
* **runtime:** retry loop in invokeViaAcp (FR-L39) ([40994a6](https://github.com/korchasa/ai-ide-cli/commit/40994a6a1c5b2f3ff1f44ef4e9b6606c4bd0e537))
* **runtime:** runtime_error analysis for ACP transport (FR-L37) ([44ec5da](https://github.com/korchasa/ai-ide-cli/commit/44ec5da7a7f8a92cb05f80e9a3e5be19aada1103))
* **runtime:** transport-aware capabilities for ACP (FR-L39) ([fa7d6d0](https://github.com/korchasa/ai-ide-cli/commit/fa7d6d051594dadff52957309d08711567a37ebe))


### Code Refactoring

* **runtime:** fold extractAgentChunkText into extractAcpContent (FR-L23) ([23d31d5](https://github.com/korchasa/ai-ide-cli/commit/23d31d595e77a994c8b59863296ddc34ab95026f))


### Tests

* **e2e:** assert extractSessionContent returns text on ACP turn (FR-L23) ([0466fb6](https://github.com/korchasa/ai-ide-cli/commit/0466fb6fa7e0c5be7492846f40af1c6953dd4a64))
* **e2e:** assert invokeViaAcp retries past broken first attempt (FR-L39) ([7e14c42](https://github.com/korchasa/ai-ide-cli/commit/7e14c42baac547202faf9f30605c81d890022347))


### Documentation

* **readme:** document opt-in ACP transport surface (FR-L39) ([58be3ab](https://github.com/korchasa/ai-ide-cli/commit/58be3abea9e18e87e81f0972d4d1d77f5f5976e4))
* **tasks:** mark acp-surface-parity DoD complete ([9a992b8](https://github.com/korchasa/ai-ide-cli/commit/9a992b84627ed3fe950c4d734175a6704ca095f1))
* **tasks:** plan ACP transport parity closeouts (FR-L17/L19/L20/L39) ([b2332b1](https://github.com/korchasa/ai-ide-cli/commit/b2332b13ec92a412626e76a76226762083600624))

### [0.8.7](https://github.com/korchasa/ai-ide-cli/compare/v0.8.6...v0.8.7) (2026-05-17)


### Features

* **runtime:** support Claude system prompt files ([36650d7](https://github.com/korchasa/ai-ide-cli/commit/36650d790b5719861f111ee0a8d5f80a15f36cfa))

### [0.8.6](https://github.com/korchasa/ai-ide-cli/compare/v0.8.5...v0.8.6) (2026-05-17)


### Features

* **runtime:** surface structured runtime errors ([32e2d73](https://github.com/korchasa/ai-ide-cli/commit/32e2d735a36ba86f5325b381092055d28ed67eb7))


### Bug Fixes

* **runtime:** tighten runtime error classification ([1f2f504](https://github.com/korchasa/ai-ide-cli/commit/1f2f504ae515f4f3c73cad23470410a5a0730f9b))


### Chores

* add IDE version change analyzer skill ([31bea0f](https://github.com/korchasa/ai-ide-cli/commit/31bea0f047ecccc732cbdae9843244338ee36fb6))

### [0.8.5](https://github.com/korchasa/ai-ide-cli/compare/v0.8.4...v0.8.5) (2026-05-17)


### Features

* **claude:** type system.hook_started/hook_response stream events (FR-L25) ([3f9a0fa](https://github.com/korchasa/ai-ide-cli/commit/3f9a0fa165c76d24e10e83d2dd95a0126da2434a)), closes [#8](https://github.com/korchasa/ai-ide-cli/issues/8)
* **codex:** surface reasoning-token usage on CliRunUsage (FR-L13/FR-L26) ([c22b9bd](https://github.com/korchasa/ai-ide-cli/commit/c22b9bdca347eb13d2f517663e71d910c5f3056a)), closes [#19308](https://github.com/korchasa/ai-ide-cli/issues/19308) [#21642](https://github.com/korchasa/ai-ide-cli/issues/21642) [#9](https://github.com/korchasa/ai-ide-cli/issues/9)
* **codex:** type multi-env/sticky-env app-server fields and codify permissive fallback (FR-L13/FR-L26) ([3c347a7](https://github.com/korchasa/ai-ide-cli/commit/3c347a7f8efa30e213c92128bf84f220e6514cd0)), closes [#10](https://github.com/korchasa/ai-ide-cli/issues/10)


### Tests

* **codex:** pin --full-auto deprecation ban (FR-L13) ([dee834c](https://github.com/korchasa/ai-ide-cli/commit/dee834cd963c3607bf408a8ee85daadfc27ccafc)), closes [#6](https://github.com/korchasa/ai-ide-cli/issues/6)
* **codex:** pin canonical argv flag placement (FR-L13/FR-L14) ([665fee7](https://github.com/korchasa/ai-ide-cli/commit/665fee746fa8497940b9d991ac5208633bf6371b)), closes [#7](https://github.com/korchasa/ai-ide-cli/issues/7)


### Documentation

* remove completed task file for FR-L13/FR-L26 hardening ([e9cb746](https://github.com/korchasa/ai-ide-cli/commit/e9cb7465d0f02a97cbe730b6ee5139ce2b7e17e8))

### [0.8.4](https://github.com/korchasa/ai-ide-cli/compare/v0.8.3...v0.8.4) (2026-05-13)


### Bug Fixes

* **codex:** unwrap MCP tool arguments ([245b73e](https://github.com/korchasa/ai-ide-cli/commit/245b73ecf8c83b083048f9c8f9b45dbcf13c2db7))
* **opencode:** settle session abort request ([43e9f7d](https://github.com/korchasa/ai-ide-cli/commit/43e9f7d48d7874b67f3760fd1d9a03a6cc5c817d))

### [0.8.3](https://github.com/korchasa/ai-ide-cli/compare/v0.8.2...v0.8.3) (2026-05-10)


### Features

* **opencode:** stream-stall detector with typed error category (FR-L36) ([1324b21](https://github.com/korchasa/ai-ide-cli/commit/1324b218a13b134aa41dfb7c7c671190a6c1f5ba))

### [0.8.2](https://github.com/korchasa/ai-ide-cli/compare/v0.8.1...v0.8.2) (2026-05-09)


### Features

* **opencode:** detect upstream HTTP 401/402/403/429 in CLI internal log and fail fast ([82c4b8d](https://github.com/korchasa/ai-ide-cli/commit/82c4b8d179b66fe386d53a3a67150873dde85838))

### [0.8.1](https://github.com/korchasa/ai-ide-cli/compare/v0.8.0...v0.8.1) (2026-05-03)


### Features

* **mcp:** generic per-invocation MCP server registration (FR-L35) ([723d3f8](https://github.com/korchasa/ai-ide-cli/commit/723d3f814fb5306a65fd6068db631fa350f7f9e9))

## [0.8.0](https://github.com/korchasa/ai-ide-cli/compare/v0.7.0...v0.8.0) (2026-05-02)


### ⚠ BREAKING CHANGES

* removes HitlConfig, HumanInputRequest,
HumanInputOption, hitlConfig + hitlMcpCommandBuilder on
RuntimeInvokeOptions / RuntimeSessionOptions, hitl_request field on
CliRunOutput, hitl flag on RuntimeCapabilities, and the sub-path
exports ./hitl-mcp, ./opencode/hitl-mcp, ./codex/hitl-mcp.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>

### Features

* remove HITL from library scope (ADR-0002) ([1053b6c](https://github.com/korchasa/ai-ide-cli/commit/1053b6ccdcb59b958ebb3cdbb61f500de6127907))


### Tests

* **e2e:** cover lifecycle hooks (FR-L17) and reasoning effort (FR-L25) ([32577c8](https://github.com/korchasa/ai-ide-cli/commit/32577c8589904b0efcbcfcdb2c73c5ffa09ef987))
* **e2e:** expand FR coverage — invoke-abort symmetry, tool-use, tool-filter ([542f795](https://github.com/korchasa/ai-ide-cli/commit/542f795701695c8485a8ea9bd325d90891a3986a))

## [0.7.0](https://github.com/korchasa/ai-ide-cli/compare/v0.6.0...v0.7.0) (2026-05-02)


### ⚠ BREAKING CHANGES

* **e2e:** add auth-probe gate (FR-L34); disable e2e in CI

### Features

* **e2e:** add auth-probe gate (FR-L34); disable e2e in CI ([ab9b09a](https://github.com/korchasa/ai-ide-cli/commit/ab9b09a3e8aaa644b875eeead59ebc1aa481c89e))

## [0.6.0](https://github.com/korchasa/ai-ide-cli/compare/v0.5.11...v0.6.0) (2026-05-02)


### ⚠ BREAKING CHANGES

* **runtime:** pass processRegistry through every test/e2e/script call site
* **runtime:** RuntimeInvokeOptions.processRegistry and RuntimeSessionOptions.processRegistry are now required. Per-runtime options (ClaudeInvokeOptions, ClaudeSessionOptions, CursorSessionOptions, OpenCodeSessionOptions, CodexAppServerClientOptions, etc.) follow suit. The defaultRegistry singleton remains exported for standalone callers; embedded callers MUST pass per-scope ProcessRegistry instances.

Tests still pending fixes — type errors expected on this commit.
* **types:** total_cost_usd and duration_api_ms on CliRunOutput are now optional. Use the new CliRunOutput.usage field for per-runtime token counts. Cursor and Codex no longer emit total_cost_usd: 0 when the runtime reports no cost — the field is undefined to truthfully signal "not reported".

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
* **runtime:** onToolUseObserved callback throws no longer auto-abort the run; they default to "allow" and surface via onCallbackError. exportOpenCodeTranscript returns OpenCodeTranscriptResult instead of string|undefined.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
* **runtime:** `RuntimeSession.events` and the per-runtime equivalents
are typed `AsyncIterableIterator` (one-shot). Code that called
`Symbol.asyncIterator` on the events twice — or passed the field to a
helper that did — fails at compile time instead of at the runtime guard.
Single-iteration consumers are unaffected.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>
* **claude:** `PermissionMode` and `VALID_PERMISSION_MODES` moved from
`types.ts` to `claude/permission-mode.ts`. The root `mod.ts` re-export
stays as a `@deprecated` shim for one release. Dead values `"dontAsk"`
and `"auto"` are removed from the enum and the new validator rejects
them at argv-build time.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>

### Features

* **cursor:** expose sessionFidelity capability and surface per-turn send failures ([c45d047](https://github.com/korchasa/ai-ide-cli/commit/c45d047a784524de5b57935994c0c761a47d6c3c))
* **runtime:** add onCallbackError option and surface transcript export failures ([0692dbb](https://github.com/korchasa/ai-ide-cli/commit/0692dbb89e8f9d9b60ae8dc888a95717b0ead032))
* **runtime:** make processRegistry required on invoke and session options (source) ([4ce4e8a](https://github.com/korchasa/ai-ide-cli/commit/4ce4e8a373bf8d11e908c6126b0931350154def3))
* **runtime:** sync env.PWD with subprocess cwd at every spawn boundary ([8f57be7](https://github.com/korchasa/ai-ide-cli/commit/8f57be794d9888ff6358b0af4e7568e5679b69b3))
* **types:** optional cost fields and new usage telemetry on CliRunOutput ([19513ff](https://github.com/korchasa/ai-ide-cli/commit/19513ff5bab631c9d60ee69a217f40edd6e567ae))


### Bug Fixes

* **jsr:** re-export types referenced from runtime/index.ts public API ([ed793da](https://github.com/korchasa/ai-ide-cli/commit/ed793da279bb718d6627f63113560c30039d4be7))


### Continuous Integration

* add per-runtime e2e workflow with soak window ([db3d1dd](https://github.com/korchasa/ai-ide-cli/commit/db3d1dd768a0a008f41ec4abe2907c3d25d8df74))


### Tests

* **runtime:** coverage test for reserved-flag completeness ([4453dd9](https://github.com/korchasa/ai-ide-cli/commit/4453dd9b297517d4166061b5149c138e8d47d74e))
* **runtime:** pass processRegistry through every test/e2e/script call site ([2e01a96](https://github.com/korchasa/ai-ide-cli/commit/2e01a96dfe7e701e7b07723ddd5647c87e8be539))


### Chores

* update .gitignore to include .worktrees/ and remove obsolete subproject ([0cab0d5](https://github.com/korchasa/ai-ide-cli/commit/0cab0d5a45865e761292204b4d0199ce32a059bd))


### Documentation

* reflect runtime/types and codex/opencode/process module splits ([3df5904](https://github.com/korchasa/ai-ide-cli/commit/3df5904b3a6c4f998107d8b14e23d9e8546e5c7c))
* refresh AGENTS.md Layout and relax module-AGENTS rule ([aeff0ae](https://github.com/korchasa/ai-ide-cli/commit/aeff0aee1bfd9ce2cc5608295b860776e03d2ec1))


### Code Refactoring

* **autonomous-task:** standardize tool list formatting and add spacing for clarity ([d9728db](https://github.com/korchasa/ai-ide-cli/commit/d9728db616f6057b66eede411752b633eb333f63))
* **claude:** move PermissionMode to claude submodule and drop dead values ([9b3bca6](https://github.com/korchasa/ai-ide-cli/commit/9b3bca6e323edc45bc7c04b6fc574c3f4c7797c2))
* **codex:** extract permission-mode decision and tool-item conceptual model ([a622e46](https://github.com/korchasa/ai-ide-cli/commit/a622e465f7417c5a5f7a5a26641081ba221802a4))
* **codex:** split codex/process.ts into argv / run-state / transcript ([e6ad9bf](https://github.com/korchasa/ai-ide-cli/commit/e6ad9bf5a2a483d4b85e2d336471a54e47a63919))
* **codex:** type the exec --experimental-json NDJSON event stream ([2557daf](https://github.com/korchasa/ai-ide-cli/commit/2557daf6b73a005b5fffdf7f44dbf3e11f7f61e6))
* **content:** split runtime/content.ts into per-runtime extractors ([fb40e86](https://github.com/korchasa/ai-ide-cli/commit/fb40e8665f5916f7a77844eb6f2e87888e533468))
* **opencode:** split opencode/process.ts into argv / events / transcript ([de99dd5](https://github.com/korchasa/ai-ide-cli/commit/de99dd5b8013d65af2c808dff5cd1f94f8452f2f))
* **runtime:** extract expandExtraArgs into cycle-free runtime/argv.ts ([a385100](https://github.com/korchasa/ai-ide-cli/commit/a3851009ba01e2853e8c9eed824191d2e7683c89))
* **runtime:** split positional subcommand names out of reserved-flag lists ([c896d9e](https://github.com/korchasa/ai-ide-cli/commit/c896d9e16058a2d5dc7ba5e193dd8c553a6e3a64))
* **runtime:** split runtime/types.ts into focused modules ([d9a430c](https://github.com/korchasa/ai-ide-cli/commit/d9a430cfdd8060b463e4aa31360000b0f5002b43))
* **runtime:** type RuntimeSession.events as AsyncIterableIterator ([a1b6001](https://github.com/korchasa/ai-ide-cli/commit/a1b600173f10feafb125f637544518c2859b6eec))
* split files over 600 LOC into focused modules ([37d7b07](https://github.com/korchasa/ai-ide-cli/commit/37d7b0729993f3d29c93c7420561f38c4bf88e9f))

### [0.5.11](https://github.com/korchasa/ai-ide-cli/compare/v0.5.10...v0.5.11) (2026-04-30)


### ⚠ BREAKING CHANGES

* **types:** `CliRunOutput.total_cost_usd` and `CliRunOutput.duration_api_ms` are now optional (`number | undefined`). Cursor and Codex previously synthesized `total_cost_usd: 0` because the field was required, masking "no cost reported" as a real free run. Both now leave the field `undefined` so cost-aggregating consumers can branch on presence. New optional `CliRunOutput.usage` (typed `CliRunUsage`) carries per-runtime token telemetry (`input_tokens`, `output_tokens`, `cached_tokens`, `cost_usd`) — every adapter populates the subset its native event stream exposes.
* **runtime:** `RuntimeSession.events` (and the per-runtime `ClaudeSession.events` / `OpenCodeSession.events` / `CursorSession.events`) is now typed `AsyncIterableIterator<…>` (one-shot) instead of `AsyncIterable<…>` (multi-shot). Code that called `Symbol.asyncIterator` on the events twice — or passed `events` to a helper that did — fails at compile time instead of at the existing runtime guard. Existing single-iteration consumers (`for await (const e of session.events) {}` once) are unaffected. The runtime guard in `SessionEventQueue` stays as a belt-and-suspenders fallback.

### Features

* **e2e:** add real-binary test suite across four adapters (FR-L24) ([73f8d86](https://github.com/korchasa/ai-ide-cli/commit/73f8d86513935e11c109156be819e36cde544441))


### Documentation

* capture e2e gotchas + tighten traceability rule ([d06378c](https://github.com/korchasa/ai-ide-cli/commit/d06378c5ec09fd38abcf1594296e3b4ff9e22203))
* **srs:** add Event Mapping Contracts section to §5 ([af26a2a](https://github.com/korchasa/ai-ide-cli/commit/af26a2a74db98031e9c863727af1e90a5a165b64))


### Code Refactoring

* **docs:** renumber e2e suite FR-L24 → FR-L25 ([6978f96](https://github.com/korchasa/ai-ide-cli/commit/6978f965c272828852a68828d8c2046982f333bc))


### Chores

* merge main into worktree-e2e-real-ide-tests; renumber e2e suite FR-L25 → FR-L31 ([e31144a](https://github.com/korchasa/ai-ide-cli/commit/e31144a666c03ac1275e08c96fae7c3f410cbaf0))
* **release:** 0.5.10 ([7aa2941](https://github.com/korchasa/ai-ide-cli/commit/7aa294103dec27e394f60776c22bd0672647471c))


### Tests

* **e2e:** add content-normalization scenario across four adapters ([fa88a3c](https://github.com/korchasa/ai-ide-cli/commit/fa88a3cc661e93f8550f4070587ac5fb40937364))
* **e2e:** real-binary coverage for FR-L26 + FR-L30 ([6620ff5](https://github.com/korchasa/ai-ide-cli/commit/6620ff52f1801d6d3a0758c515bfc868e38f9bbd))

### [0.5.10](https://github.com/korchasa/ai-ide-cli/compare/v0.5.9...v0.5.10) (2026-04-30)


### Bug Fixes

* **opencode:** emit -- separator before positional prompt ([eb857a7](https://github.com/korchasa/ai-ide-cli/commit/eb857a70029a8fc56d7baa80be209ad3a6e17ae5))

### [0.5.9](https://github.com/korchasa/ai-ide-cli/compare/v0.5.8...v0.5.9) (2026-04-29)


### Features

* **cursor:** type stream-json events and surface tool-call observation (FR-L30) ([9cd3ee0](https://github.com/korchasa/ai-ide-cli/commit/9cd3ee04e20d97f0c844d4f8e0f4bf2341cd78d8))


### Bug Fixes

* **codex:** close session turn-id race and align app-server payload with upstream schema ([3943c89](https://github.com/korchasa/ai-ide-cli/commit/3943c89cbeadb0b87ed3095c1240b128da7f10a0))


### Documentation

* **agents:** enhance documentation on stream-event types and runtime integration guidelines ([e1a1c14](https://github.com/korchasa/ai-ide-cli/commit/e1a1c14d884329994a5b5e7c229e1f4108eabdcd))
* **cursor:** codify HITL=false rationale and ban ~/-mutation workarounds ([99b8cf2](https://github.com/korchasa/ai-ide-cli/commit/99b8cf2baa1e3d7996c57623a57ad140d76f6444))

### [0.5.8](https://github.com/korchasa/ai-ide-cli/compare/v0.5.7...v0.5.8) (2026-04-27)


### Features

* **codex:** typed app-server notification events (FR-L26) ([b41e8f4](https://github.com/korchasa/ai-ide-cli/commit/b41e8f49b9d1b1da94ae0673c9413eacaee41aed))


### Documentation

* **agents:** update capabilities and content extraction details in AGENTS.md ([ed95b8e](https://github.com/korchasa/ai-ide-cli/commit/ed95b8e7d18a6c201abab0abb377e1206f0bb129))
* **readme:** expand typed-API asymmetry rows in feature matrix ([d9c3df1](https://github.com/korchasa/ai-ide-cli/commit/d9c3df1db5d663aa78abd03426eeedad379bbeb1))
* **readme:** surface typed-event-union and settingSources asymmetry ([90fff94](https://github.com/korchasa/ai-ide-cli/commit/90fff948b31a3a91ec7b700454b7e8287f665ac7))

### [0.5.7](https://github.com/korchasa/ai-ide-cli/compare/v0.5.6...v0.5.7) (2026-04-26)


### Features

* **process-registry:** expose `ProcessRegistry` class for instance-scoped
  child-process tracking. The module continues to export
  `register`/`unregister`/`onShutdown`/`killAll` as free-function wrappers
  over a default singleton, so existing call sites are unchanged.
* **runtime:** add optional `processRegistry?: ProcessRegistry` to
  `RuntimeInvokeOptions` and `RuntimeSessionOptions`. Adapters route
  spawned subprocesses through the supplied registry, falling back to
  the module default when omitted. Lets embedders host multiple
  independent runtimes in one Deno process and reap each one's
  subprocesses via `killAll` without affecting siblings.
* **codex:** typed Codex app-server notification events (FR-L26).
  New `codex/events.ts` exposes the discriminated union
  `CodexNotification` covering `thread/started`, `turn/started`,
  `turn/completed`, `item/started`, `item/completed`,
  `item/agentMessage/delta`, `item/reasoning/textDelta`,
  `item/reasoning/summaryTextDelta`,
  `item/commandExecution/outputDelta`, `error`, plus the
  `CodexThreadItem` sub-union (`userMessage` / `agentMessage` /
  `reasoning` / `plan` / `commandExecution` / `fileChange` /
  `mcpToolCall` / `dynamicToolCall` / `webSearch` / `contextCompaction`).
  Sharp narrowing through the `isCodexNotification(note, method)`
  type guard. The `CodexAppServerNotification` transport shape is
  unchanged (still `{method: string, params: Record<string, unknown>}`)
  for forward-compat with new CLI methods.

### [0.5.6](https://github.com/korchasa/ai-ide-cli/compare/v0.5.5...v0.5.6) (2026-04-26)


### Features

* **runtime:** cascade reasoningEffort + suppress --effort on Claude resume (FR-L25) ([c258188](https://github.com/korchasa/ai-ide-cli/commit/c258188945d2f583095d6ebb31465fc3919dfa2e))


### Documentation

* fix codex coverage gaps and expose validator sub-paths ([21375fb](https://github.com/korchasa/ai-ide-cli/commit/21375fb3254e40f85785af6c76107792ac91a1cc))
* **readme:** list toolFilter and reasoningEffort in feature matrix ([e3ac545](https://github.com/korchasa/ai-ide-cli/commit/e3ac545dfbc1344e6eebe7206a03eca5e0cae208))


### Chores

* **jsr:** expose runtime/capabilities sub-path ([1d01456](https://github.com/korchasa/ai-ide-cli/commit/1d0145694c4c2bd7576036122cde4258388df558))

### [0.5.5](https://github.com/korchasa/ai-ide-cli/compare/v0.5.4...v0.5.5) (2026-04-24)


### Features

* **runtime:** abstract reasoningEffort on call options (FR-L25) ([382ecb5](https://github.com/korchasa/ai-ide-cli/commit/382ecb57864d5cfeba71c3ca2e20ca61e9c38ec4))

### [0.5.4](https://github.com/korchasa/ai-ide-cli/compare/v0.5.3...v0.5.4) (2026-04-19)


### Features

* **runtime:** typed allowedTools/disallowedTools (FR-L24) ([3af57c0](https://github.com/korchasa/ai-ide-cli/commit/3af57c0ed21a1bbed1fc0e9dc703674d8db225fb)), closes [#3](https://github.com/korchasa/ai-ide-cli/issues/3)

### [0.5.3](https://github.com/korchasa/ai-ide-cli/compare/v0.5.2...v0.5.3) (2026-04-19)


### Features

* **runtime:** normalize session event content across adapters (FR-L23) ([435197a](https://github.com/korchasa/ai-ide-cli/commit/435197a6f978f19490d8d12a810f2063e89f85f5)), closes [#2](https://github.com/korchasa/ai-ide-cli/issues/2)


### Documentation

* **agents:** add baseline gate, autonomous test rule, check/test iteration tip ([265c67e](https://github.com/korchasa/ai-ide-cli/commit/265c67e49380d23485db468a2051ad0b91916b76))
* **codex:** warn about parallel wire protocols in [@module](https://github.com/module) docblocks ([13f1041](https://github.com/korchasa/ai-ide-cli/commit/13f10418cb57b428c3341cd1793755b9baeaddec))

### [0.5.2](https://github.com/korchasa/ai-ide-cli/compare/v0.5.1...v0.5.2) (2026-04-19)


### Features

* **session:** neutral turn-end signal, sessionId, typed errors ([8ee0f24](https://github.com/korchasa/ai-ide-cli/commit/8ee0f24545609b714770743b2a36a9be0ae41b8a))

### [0.5.1](https://github.com/korchasa/ai-ide-cli/compare/v0.5.0...v0.5.1) (2026-04-19)


### Features

* **opencode:** observe tool use, export transcript, expose typed stream events ([42059f6](https://github.com/korchasa/ai-ide-cli/commit/42059f6599262c4930d1947d0add345dbd237253))


### Documentation

* **readme:** add feature support matrix and tg-ide-bridge reference ([775841d](https://github.com/korchasa/ai-ide-cli/commit/775841d0d3dd8cf0e1d6e06797674c7fd1a60341))
* sync README and AGENTS layout with 0.5.0 alignment ([fe0be6f](https://github.com/korchasa/ai-ide-cli/commit/fe0be6f93619b675df243ab56d5b45cbfd1a6c31))

## [0.5.0](https://github.com/korchasa/ai-ide-cli/compare/v0.4.1...v0.5.0) (2026-04-19)


### ⚠ BREAKING CHANGES

* **runtime:** RuntimeSession no longer exposes `pid`. Consumers that
read `session.pid` through the neutral handle must cast to a concrete
runtime session type (e.g. ClaudeSession) or observe the pid via
runtime-native session events.

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>

### Features

* **codex:** add openSession via experimental app-server JSON-RPC ([377c254](https://github.com/korchasa/ai-ide-cli/commit/377c25421e90eeea4063a9de73c2e9ce149405c2))
* **cursor:** add openSession faux streaming session ([9c3223a](https://github.com/korchasa/ai-ide-cli/commit/9c3223aa445067890c02d8cf940b315283f8a1aa))


### Chores

* ignore .claude/ runtime state ([343be35](https://github.com/korchasa/ai-ide-cli/commit/343be35c03d4e74d61a1163aaa186db527a1f32a))


### Code Refactoring

* **runtime:** align openSession semantics across all four runtimes ([60de5ca](https://github.com/korchasa/ai-ide-cli/commit/60de5cafbc4921c910aae2f098ddd4ebf9c6656f))

### [0.4.1](https://github.com/korchasa/ai-ide-cli/compare/v0.4.0...v0.4.1) (2026-04-19)


### Features

* **opencode:** add openSession for streaming-input sessions ([71b0550](https://github.com/korchasa/ai-ide-cli/commit/71b0550922a8827d2db2572b18426d16aa5b0c4c))

## [0.4.0](https://github.com/korchasa/ai-ide-cli/compare/v0.2.0...v0.4.0) (2026-04-19)


### ⚠ BREAKING CHANGES

* borrow SDK patterns — typed events, AbortSignal, map extraArgs, hooks, settingSources

### Features

* add streaming-input session support for Claude ([7ae4ff8](https://github.com/korchasa/ai-ide-cli/commit/7ae4ff84aeae9e29bc7ebbd61655f7223adc78cb))
* borrow SDK patterns — typed events, AbortSignal, map extraArgs, hooks, settingSources ([26f0f7b](https://github.com/korchasa/ai-ide-cli/commit/26f0f7b616f5ab1afb7b7ac647f598b2fc742d1f))
* **codex:** add Codex CLI runtime adapter ([363419c](https://github.com/korchasa/ai-ide-cli/commit/363419c718cf79724affa56837197bc7fdc20ddf))
* **codex:** full capability parity with Claude/OpenCode adapters ([7f833e3](https://github.com/korchasa/ai-ide-cli/commit/7f833e3d345ca39a3b27817095aca2ca9036804a))
* **runtime:** add fetchCapabilitiesSlow for LLM-probed skill/command inventory ([cc3cf32](https://github.com/korchasa/ai-ide-cli/commit/cc3cf32c9e49ac224cc1e88839866f2ffa9806d1))


### Chores

* add .versionrc.json for standard-version ([7d8f02e](https://github.com/korchasa/ai-ide-cli/commit/7d8f02e5239591a3f0c45abf30662c2263613af2))


### Tests

* add scripts/smoke.ts for real-binary AbortSignal and settingSources checks ([2359199](https://github.com/korchasa/ai-ide-cli/commit/2359199be5d9c4bdb6b403c264bb9e7d54babeb7))


### Documentation

* capture Claude init-event gotcha and JSR explicit-type convention ([67a3f87](https://github.com/korchasa/ai-ide-cli/commit/67a3f87ffd08e0ec06c7c49b62256313738a80f8))
* **changelog:** note loader-side shim plan for flowai-workflow ([0ef6516](https://github.com/korchasa/ai-ide-cli/commit/0ef65167536cb3782f7d3734d4a418f095b93576))
* consolidate split SRS/SDS into single files ([555996e](https://github.com/korchasa/ai-ide-cli/commit/555996ec15720bc0394107ebb2bd45aed12e7168))
* drop mandated Release Flow section ([9d9b68d](https://github.com/korchasa/ai-ide-cli/commit/9d9b68dfb04829bc33353281d62bbeed60f3e093))
* link upstream SDK repos for Claude and Codex adapters ([7c688e5](https://github.com/korchasa/ai-ide-cli/commit/7c688e5eb606a0ea383459ea3e700bc6884f7a33))
* **runtime:** document circular-import and stdin-writer gotchas ([001d0a4](https://github.com/korchasa/ai-ide-cli/commit/001d0a44a1c509b9ad306e7e0a9a0cb3c8047789))

## 0.3.0 — 2026-04-19

Patterns borrowed from Anthropic's Claude Agent SDK (without adding the
SDK as a dependency). See
[`documents/tasks/2026-04-19-evaluate-claude-agent-sdk.md`](documents/tasks/2026-04-19-evaluate-claude-agent-sdk.md)
for the full rationale.

### Breaking

- **`extraArgs` / `runtime_args` shape changed** from `string[]` to
  `Record<string, string | null>`. Value semantics:
  - `""` emits a bare boolean flag (`--flag`).
  - any other string emits a key/value pair (`--flag value`).
  - `null` suppresses the flag (useful to override a parent cascade).
  Reserved-flag lists per runtime now throw synchronously when a
  reserved key is passed. See [`expandExtraArgs`](runtime/index.ts) and
  `*_RESERVED_FLAGS` exports.
- `ResolvedRuntimeConfig.args` is now an `ExtraArgsMap` instead of
  `string[]`.

### Added

- **Typed `ClaudeStreamEvent` union** — discriminated union covering
  `system`, `assistant`, `user`, `result`, and forward-compat `unknown`
  events. `parseClaudeStreamEvent(line)` replaces ad-hoc `JSON.parse`
  casts and returns `null` on malformed input.
- **`AbortSignal` cancellation** across Claude, OpenCode, Cursor, and
  Codex adapters. `RuntimeInvokeOptions.signal` (and
  `ClaudeInvokeOptions.signal`) composes with the internal timeout via
  `AbortSignal.any`; aborts return `{ error: "Aborted: ..." }` without
  retries. Requires Deno ≥ 1.39.
- **Observed-tool-use hook (Claude)** — `onToolUseObserved(info)` fires
  post-dispatch for every `tool_use` block and may return `"abort"` to
  terminate the run. Hook-driven aborts synthesize a `CliRunOutput`
  with `is_error: true` and a `permission_denials[]` entry.
- **Typed lifecycle hooks** — Claude exposes `hooks.onInit`,
  `hooks.onAssistant`, `hooks.onResult` with narrowed event types;
  runtime-neutral `RuntimeLifecycleHooks` (`onInit`, `onResult`) is
  honored by all four adapters.
- **Setting-sources isolation (Claude)** — `settingSources` option
  redirects `CLAUDE_CONFIG_DIR` to a tmp dir populated from the listed
  sources (`'user'` supported fully; `'project'`/`'local'` tracked as a
  follow-up). See `runtime/setting-sources.ts`.
- New capability flag `toolUseObservation` on `RuntimeCapabilities`
  (Claude: `true`; others: `false`).

### Notes

- Consumers that pass `runtime_args: ["--foo", "bar"]` must migrate to
  `runtime_args: { "--foo": "bar" }`. `@korchasa/flowai-workflow` gets a
  loader-side shim in a companion update.

## 0.2.0 — 2026-04-18

### Added

- Initial release as standalone package, extracted from the
  [korchasa/flowai-workflow](https://github.com/korchasa/flowai-workflow)
  monorepo. Git history for library files preserved via `git filter-repo`.
- Thin wrappers around Claude, OpenCode, and Cursor CLIs (`claude/process`,
  `opencode/process`, `cursor/process`).
- Runtime adapter layer (`runtime/`) with a stable interface across the three
  supported IDE runtimes.
- HITL MCP server for OpenCode (`opencode/hitl-mcp`).
- SKILL.md parser and typed skill model (`skill/`).
- Process registry with cross-runtime shutdown handling (`process-registry`).

### Notes

- No code changes from `@korchasa/ai-ide-cli@0.2.0` as published from the
  monorepo — this release is a pure repository split.
- Consumers continue to import via `jsr:@korchasa/ai-ide-cli@^0.2.0`; no
  version bump required on their side.
