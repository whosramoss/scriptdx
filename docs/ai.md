# scriptdx/ai

Agent runtime for the terminal. The main entry does not reexport these symbols. The block paints what the host and the provider already produced. It does not execute tools, read an API key from `process.env`, or call a second model to score the answer.

```ts
import { createAgentUI, createProvider, evaluate } from "scriptdx/ai";
```

A runnable copy lives in [README.md](./README.md#agent-runtime) and in the tutorial menu (`npm run tutorial`, “View Agent Runtime”). That scenario injects `fetch`. It does not open a socket. The rest of the toolkit is in [API.md](./API.md).

## `createAgentUI(options)` / `createAgentSession(options)`

`createAgentUI` is a session with one agent. `createAgentSession(options).agent(name, own?)` adds another block on the same stream.

`options`: `name` (required on the UI), `theme` (`"default"` or `"minimal"`, default `"default"`), `stream` (default `process.stdout`), `model`, `pricing`, `input` (default `process.stdin`, used by `approve`).

`"default"` prints three lines before the activity: `✦ SCRIPTDX AI`, `Agent: ${name}`, and `Tools: N`. `N` is the count of distinct tool names. `"minimal"` omits them. On a TTY the block redraws in place. Without a TTY each finished line is appended, and a second agent prefixes activity lines with its name. The three banner lines stay unprefixed.

## Activity, tools, and text

`start(message)` and `progress(message)` set the live line (`⟳`). `complete(summary?)` closes it (`✓`). `complete({ tokens: { input, output } })` prints `Tokens:` with `toLocaleString("en-US")` and, when a rate resolves, `Cost: ${currency} ${amount}` with four decimal places. `1,200 + 840` is `Tokens: 2,040`.

`tool(name, { status, args?, result? })` paints a row. `status` is `"running"`, `"completed"`, or `"failed"`. A second call with the same name updates that row. The block does not call the tool.

`write(chunk)` and `stream(chunks)` append caller-supplied text. On a TTY each chunk is painted as it arrives. Without a TTY the chunks are joined and written once when the iterable finishes, with no `\r`.

`reason(text)` records a `reasoning` event and paints `·` plus the text. An empty string does nothing. `show({ title?, json?, schema?, table? })` writes JSON via `highlightJson`, a schema or a table via `showTable({ columnWidth: "auto" })`, and records an `output` event. `score(result)` prints `Score: ${name} ${value.toFixed(2)}` and, when present, the detail on the next line.

`timeline()` returns the events already recorded. Reading it does not redraw. Each event is `{ at, agent, kind, label, detail? }`. `at` is milliseconds since the first event of that agent. `kind` is `start`, `progress`, `reasoning`, `tool`, `stream`, `output`, `approval`, `handoff`, `score`, or `complete`.

`approve(action)` writes `? ${action} [y/n]`, records an `approval` event, and resolves `true` only for `y` or `yes`. Any other answer is `false`. When `input` is not a TTY it resolves `false` and does not wait. It does not run the action.

Model text, reasoning, tool arguments, tool results, and tool names are painted with terminal control sequences removed. `start`, `progress`, `show`, `score`, `approve`, and a handoff reason are host strings and are written as given.

## Cost

`lookupModelRate(id)` and `modelRates` use an exact, case-sensitive id:

| `id` | input / 1M | output / 1M |
| --- | --- | --- |
| `gpt-4o` | 2.5 | 10 |
| `gpt-4o-mini` | 0.15 | 0.6 |
| `claude-sonnet` | 3 | 15 |
| `claude-haiku` | 1 | 5 |
| `gemini-2.0-flash` | 0.1 | 0.4 |
| `llama3.1` | 0 | 0 |

Currency is `USD`. `llama3.1` prints `Cost: USD 0.0000`. An unknown id prints tokens and skips `Cost:`.

A `pricing` object (`{ currency, inputPerMillion, outputPerMillion }`) replaces the table. Resolution order: agent `pricing`, session `pricing`, agent `model`, session `model`. The formula is `input / 1_000_000 * inputPerMillion + output / 1_000_000 * outputPerMillion`.

## `createProvider(options)` / `agent.run`

`options`: `provider`, `model`, `apiKey?`, `baseUrl?`, `fetch?` (default global `fetch`). Built-ins:

| Name | Default base URL | Key |
| --- | --- | --- |
| `openai` | `https://api.openai.com/v1` | `Authorization: Bearer` |
| `anthropic` | `https://api.anthropic.com/v1` | `x-api-key` and `anthropic-version: 2023-06-01` |
| `gemini` | `https://generativelanguage.googleapis.com/v1beta` | `x-goog-api-key` header. The URL is `.../models/${model}:streamGenerateContent?alt=sse` and does not carry the key |
| `ollama` | `http://127.0.0.1:11434` | none. Path `/api/chat` |

There is no provider SDK. A missing cloud key or an unknown provider name throws `AgentProviderError` before `fetch`. `baseUrl` must be `https`, or `http` on `localhost`, `127.0.0.1`, or `::1`, with a path of `/`, `/v1`, `/openai/v1`, or `/v1beta`. Userinfo, query, hash, and `..` are rejected. The error text is `Provider baseUrl must be https, or http on localhost.` and does not echo the URL. Requests use `redirect: "error"`.

A response larger than 5242880 bytes throws `Provider response exceeds 5242880 bytes.` The default request times out after 60 seconds unless `request.signal` is set. A non-2xx response throws `Provider request failed (${status}).` The body is not included. Transport errors have the key value removed.

`provider.complete(request)` reads `provider.stream(request)` into `{ text, reasoning?, toolCalls, tokens? }`. `request` is `{ messages, tools?, temperature?, maxTokens?, signal? }`. A message `role` is `system`, `user`, `assistant`, or `tool`.

`agent.run(provider, request, { stream?: boolean })` paints text, reasoning, and tool calls into the block, then calls `complete` when the provider sends usage. It returns the same result shape. `text` is the raw model text, including any escape the paint step removed. `toolCalls` are `{ name, args }`. They are not executed. Pass `{ stream: false }` to buffer text until the end even on a TTY.

## `registerProvider(adapter)` / `listProviders()`

`registerProvider` writes the process-wide adapter map. A session does not keep its own copy. The same `name` replaces the previous adapter, including `openai`, `anthropic`, `gemini`, and `ollama`. `createProvider` and `listProviders` read that map. `listProviders` returns builtins that were not replaced, in the order above, then custom names in first-registration order.

A test that replaces a built-in registers the original adapter again before another test in the same process runs. Pass the original `name`, `defaultBaseUrl`, `requiresKey`, and `stream`. `openAiCompatibleStream` is the OpenAI stream. A custom name stays registered for the rest of the process.

## `createAgentGraph(session, { maxHandoffs? })`

`add({ name, run })` stores a node. `add` does not call `session.agent`. `edge(from, to)` allows a handoff. `run(entry, input)` calls the node with the agent block. A node returns a string, or `{ output, handoff?: { to, input, reason? } }`. A handoff paints `→ ${to}` and the reason on the source block, records a `handoff` event, and continues on the next node. `maxHandoffs` defaults to 8. The handoff that would pass the cap throws `AgentGraphError` (`Handoff limit of ${n} exceeded.`) and does not call the next node. An unknown node throws `Unknown node "${name}".` A missing edge throws `No edge from "${from}" to "${to}".`

## `evaluate(output, checks)`

Synchronous and local. Each check is `includes`, `excludes`, `json`, or `maxTokens`. `includes` and `excludes` are case-sensitive. A miss stores the host’s check text in `detail`, not a slice of the model output. `json` parses an object. An array, `null`, or invalid JSON scores `0` with detail `invalid json`. Required fields that are missing score `(present / required)` and list the missing names. `maxTokens` scores `1` when `usage.input + usage.output` is within `limit`, otherwise `limit / total`. `run` does not call `evaluate`. The host passes each `AgentScore` to `agent.score`.
