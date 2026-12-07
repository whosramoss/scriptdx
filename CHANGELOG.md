# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

### Changed

### Fixed

## [2.1.0] - 2026-12-06

### Added

- `scriptdx/ai` entry with `createAgentUI`, `createAgentSession`, `createProvider`, `registerProvider`, `listProviders`, `createAgentGraph`, `evaluate`, `lookupModelRate`, and `openAiCompatibleStream`. The main entry does not reexport them.
- Agent activity block with `start`, `progress`, and `complete` on one stream. `complete` prints token totals and, when a rate is known, an estimated cost.
- Tool rows for `running`, `completed`, and `failed`, with args and result. The block does not execute the tool.
- `write` and `stream` for model text supplied by the caller. On a TTY each chunk is painted as it arrives. Without a TTY the chunks are joined into one line when the iterable finishes.
- `show` for JSON, a schema, and tables inside the agent block. Tables go through `showTable`.
- `timeline()` for `start`, `progress`, `reasoning`, `tool`, `stream`, `output`, `approval`, `handoff`, `score`, and `complete`. `at` is relative to `start`.
- `approve` asks `y` or `n` and returns `false` when stdin is not a TTY. It does not run the action.
- Optional `pricing` on the session or the agent. A pricing object replaces the built-in table. Resolution order is agent pricing, session pricing, the agent `model`, then the session `model`.
- `theme` of `default` or `minimal`. The default theme prints `✦ SCRIPTDX AI`, `Agent:`, and `Tools: N` for each distinct tool name. `minimal` omits those three lines.
- Built-in rates for `gpt-4o`, `gpt-4o-mini`, `claude-sonnet`, `claude-haiku`, `gemini-2.0-flash`, and `llama3.1`. An unknown id prints tokens and skips `Cost:`.
- `reason` records model reasoning on the timeline and paints it with `·`.
- `createProvider` for OpenAI, Anthropic, Gemini, and Ollama through an injectable `fetch`, with no provider SDK and no read of `process.env`. A missing cloud key or an unknown provider name throws `AgentProviderError` before `fetch`.
- Gemini sends the API key in the `x-goog-api-key` header. The URL query is `alt=sse` and does not carry the key.
- `agent.run` paints provider text, reasoning, tool calls, and token usage into the block and returns the raw text plus `toolCalls`. It does not execute tools.
- `registerProvider` writes the process-wide adapter map. The same name replaces the previous adapter, including a built-in. `listProviders` lists the active names.
- `createAgentSession` gives each agent its own block on one stream. On a non-TTY stream, activity lines from a second agent are prefixed with the agent name. The banner lines are not.
- `createAgentGraph` hands work along a declared edge and paints `→`. `maxHandoffs` defaults to 8. The handoff that would pass the cap throws `AgentGraphError` and does not call the next node.
- `evaluate` scores text locally with `includes`, `excludes`, `json`, and `maxTokens`, without calling a model. `score` prints `Score:` on the block.

### Changed

- Package exports gain a `./ai` subpath. Logger, loading, spinner, `runStep`, menu, table, and `hasTool` are unchanged.

### Security

- Text, reasoning, tool arguments, tool results, and tool names painted by the agent block have terminal control sequences removed. `agent.run` still returns the original model text.
- A provider response is capped at 5242880 bytes. The default request times out after 60 seconds unless the caller passes `signal`. Error text does not include the response body or the API key.
- `baseUrl` must be `https`, or `http` on `localhost`, `127.0.0.1`, or `::1`, with a path of `/`, `/v1`, `/openai/v1`, or `/v1beta`. Userinfo, query, hash, and `..` are rejected. Requests use `redirect: "error"`.

## [2.0.0] - 2026-11-26

### Added

- `AbortSignal` support on `simpleLoading` and `linearLoading`. Abort resolves without throwing.
- `timeoutMs`, `timeoutMessage`, and `showDuration` on `runStep`. Timeouts return `TimeoutError`.
- `runStepLegacy` for callers that still want a `boolean` result.
- `isMac()`, `isDarwin()`, and `getPlatform()` in the system helpers.
- Chainable color modifiers: `.bold`, `.dim`, `.italic`, `.underline`, `.strikethrough`, `.inverse`.
- ANSI string helpers: `stripAnsi`, `hasAnsi`, `stringWidth`, `padEnd`, `padStart`, `center`, `truncate`, `wrapText`.
- Table truncation and wrapping via `maxWidth`, `wrap`, `maxRows`, `headerStyle`, and `createTableBuilder`.
- Humanize helpers: `formatBytes`, `formatNumber`, `formatDuration`, `formatPercent`, `formatRelativeTime`.
- Colored diffs: `diff`, `formatDiff`, `showDiff`, `inlineDiff`.
- Retry helpers: `retry`, `retryAsync`, `withRetry`, `retryLinear`, `retryFixed`.
- Spinner presets via `spinnerPresets` / `getSpinnerFrames`. `createSpinner` accepts `frames` and `color`; `runStep` accepts `spinnerFrames` and `spinnerColor`.
- Decorative layout: `box`, `banner`, `callout`, `separator`, `printBox`.
- Tree views: `showTree`, `treeFromPaths`, `treeFromObject`, `printTree`.
- JSON highlighting: `highlightJson`, `compactJson`, `parseJsonSafe`, `printJson`.
- Title fonts `"banner"` and `"slant"`, plus `getAvailableFonts` and `printTitle`.
- Gradients: `gradient`, `applyGradient`, `gradientPresets`, `gradientBanner`, `animateGradient`.
- Terminal hyperlinks: `link`, `mailto`, `fileLink`, `linkify`, `linkList`, `breadcrumb`, `printLink`, `supportsHyperlinks`.

### Changed

- **Breaking:** `runStep` now returns `StepResult` (`{ ok: true, durationMs }` or `{ ok: false, error, durationMs }`) instead of `boolean`. Use `runStepLegacy` for the previous boolean result.
- **Breaking:** `hasTool` now checks that a bare executable exists on `PATH`. Absolute and relative paths are rejected. On Windows, `.exe`, `.cmd`, `.bat`, and `.ps1` are searched.

## [1.2.0] - 2026-09-08

### Added

- Optional `stream` parameter on `logColor`, `logSuccess`, `logError`, `logSection`, `simpleLoading`, and `linearLoading` for custom output redirection.
- Lazy loading for `FONT_MAP` to reduce startup time when fonts are unused.
- `scriptdx/font` subpath export for explicit font module import.
- `TableOptions` type with `columnWidth` and `minWidth` options for `showTable`.
- `columnWidth: "auto"` option for dynamic column width based on content.
- `NO_COLOR` environment variable support per [no-color.org](https://no-color.org/) standard.
- `FORCE_COLOR` environment variable support for CI environments.
- Automatic TTY detection to disable colors when output is redirected.
- `isColorEnabled()` function to check current color state.
- `setColorEnabled(enabled: boolean)` function for programmatic color control.

### Changed

- `showTable` now accepts optional `TableOptions` third parameter (backward-compatible).

## [1.1.0] - 2026-07-24

### Added

- JSDoc documentation on all public API exports for better IDE hints and typedocs.
- Runtime input validation for logger, loading, menu, and table helpers (invalid arguments throw `TypeError`).
- Expanded asynchronous test coverage for spinner and loading flows.

### Changed

- Modularized the public entry point into focused modules (`colors`, `logger`, `loading`, `spinner`, `menu`, `table`, `system`, `validations`, `font`) while keeping the same public exports.
- Simplified the internal `ColorChain` implementation.

## [1.0.0] - 2026-05-28

### Added

- Initial public release of `scriptdx`.
- Logger helpers: `logInfo`, `logSuccess`, `logWarning`, `logError`, `logColor`, `logSection`, `logTopic`, `logQuestion`, and `color.*` chains with `.bold`.
- Backward-compatible aliases: `success`, `info`, `warning`, `error`, `debug`.
- Loading animations: `simpleLoading`, `linearLoading`.
- Step runner with spinner: `runStep`; manual spinner via `createSpinner`.
- Terminal tables: `showTable`, `showTableWithBorders`.
- CLI menu helper: `runMenuByIndex`.
- Tool validation: `hasTool`, `summarizeToolValidation`.
- System helpers: `isLinux`, `isWindows`.
- ASCII banner: `showScriptTitle`.
- Dual ESM/CJS build with TypeScript declarations (`dist/`).
- Documentation in `docs/` (examples and API reference).

[2.1.0]: https://github.com/whosramoss/scriptdx/releases/tag/v2.1.0
[2.0.0]: https://github.com/whosramoss/scriptdx/releases/tag/v2.0.0
[1.2.0]: https://github.com/whosramoss/scriptdx/releases/tag/v1.2.0
[1.1.0]: https://github.com/whosramoss/scriptdx/releases/tag/v1.1.0
[1.0.0]: https://github.com/whosramoss/scriptdx/releases/tag/v1.0.0
