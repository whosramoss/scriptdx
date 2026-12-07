<h1>
  <p align="center">
    <img src="https://scriptdx.whosramoss.com/public/icons/android-chrome-192x192.png" alt="logo" width="128">
    <br>scriptdx
  </p>
</h1>

<p align="center">
  AI Agent Runtime Experience for the terminal.
  <br /> <br />
  <a href="#how-to-install">Install</a>
  ·
  <a href="#agent-runtime">Agent runtime</a>
  ·
  <a href="#cli-toolkit">CLI toolkit</a>
  ·
  <a href="#features">Features</a>
</p>

<p align="center">
  <a href="https://scriptdx.whosramoss.com">Live demo</a>
</p>

## How to install

```bash
npm install scriptdx
```

Requires **Node.js 18+**. The agent runtime is a separate entry. The main entry stays the logger, spinner, table, and the rest of the toolkit.

```ts
import { createAgentUI } from "scriptdx/ai";
import { logSuccess } from "scriptdx";
```

## Agent runtime

`scriptdx/ai` paints what an agent is doing. It does not run tools, read an API key from the environment, or call a second model to score the answer. You pass the text, the tool status, and, when you want a live model, a `fetch` the host already owns.

`theme: "default"` opens with `✦ SCRIPTDX AI`, the agent name, and `Tools: N` (one count per distinct tool name). `"minimal"` skips that banner. On a TTY, each agent keeps its own block under that banner. When the stream is not a TTY and more than one agent shares it, activity lines are prefixed with the agent name. The three banner lines stay unprefixed.

```ts
import { createAgentUI, evaluate } from "scriptdx/ai";

const agent = createAgentUI({
  name: "Documentation Agent",
  model: "claude-sonnet",
});

agent.start("Analyzing repository");
agent.tool("file_search", {
  status: "running",
  args: { query: "auth" },
});
agent.tool("file_search", {
  status: "completed",
  result: "12 files found",
});
agent.reason("The README has no architecture section.");
agent.show({
  title: "Result",
  json: { ok: true },
  table: { header: ["File"], rows: [["README.md"]] },
});
agent.complete({ tokens: { input: 1200, output: 840 } });

const scores = evaluate("The retry helper backs off.", [
  { kind: "includes", text: "retry" },
  { kind: "maxTokens", limit: 4000, usage: { input: 1200, output: 840 } },
]);
for (const score of scores) agent.score(score);
```

`complete` prints `Tokens: 2,040`. With `claude-sonnet` it also prints `Cost: USD 0.0162`. The built-in table covers `gpt-4o`, `gpt-4o-mini`, `claude-sonnet`, `claude-haiku`, `gemini-2.0-flash`, and `llama3.1`. An id outside that table prints tokens and skips the cost. A `pricing` object from the host replaces the table for that agent.

`evaluate` is local: `includes`, `excludes`, `json`, and `maxTokens`. `score` writes `Score: …` on the block. `timeline()` keeps `start`, `progress`, `reasoning`, `tool`, `stream`, `output`, `approval`, `handoff`, `score`, and `complete`.

### Providers

Built-ins are `openai`, `anthropic`, `gemini`, and `ollama`. There is no provider SDK. Cloud adapters need `apiKey` from the host. Ollama talks to `http://127.0.0.1:11434` without a key. A custom `baseUrl` must be `https`, or `http` on localhost.

```ts
import { createAgentUI, createProvider } from "scriptdx/ai";

const agent = createAgentUI({
  name: "Documentation Agent",
  model: "llama3.1",
});
const provider = createProvider({
  provider: "ollama",
  model: "llama3.1",
});

const result = await agent.run(provider, {
  messages: [{ role: "user", content: "Describe the retry helper" }],
});
```

`agent.run` paints text, reasoning, and tool calls as the stream arrives, then closes with tokens when the provider sends usage. The returned `text` is the raw model text. Tool calls are reported. They are not executed. `registerProvider` adds an adapter on the process-wide map. `openAiCompatibleStream` is there for an OpenAI-shaped endpoint.

`createAgentSession` shares one stream across agents. `createAgentGraph` runs nodes and paints `→` when a node hands off along an edge you declared. `maxHandoffs` defaults to 8. `approve` asks `y/n` and returns `false` when stdin is not a TTY. It does not run the action.

See **[docs/API.md](https://github.com/whosramoss/scriptdx/blob/main/docs/API.md)** for the toolkit and **[docs/ai.md](https://github.com/whosramoss/scriptdx/blob/main/docs/ai.md)** for `scriptdx/ai`. The tutorial menu includes **View Agent Runtime**.

## CLI toolkit

The main entry is unchanged: logs, steps, tables, and the rest of the terminal helpers.

```ts
import {
  logSection,
  logSuccess,
  logWarning,
  logError,
  runStep,
  showTable,
} from "scriptdx";

logSection("Deploy", "Example workflow with scriptdx");

const result = await runStep(
  async () => {
    await new Promise((resolve) => setTimeout(resolve, 500));
  },
  "Building project",
  { showDuration: true },
);

if (!result.ok) {
  logError("Build failed");
  process.exitCode = 1;
} else {
  logSuccess("Build finished");
}

const table = showTable(
  ["Service", "Port"],
  [
    ["API", "3000"],
    ["Worker", "3001"],
  ],
);
process.stdout.write(`${table}\n`);

logWarning("Dry run only");
```

`runStep` returns a `StepResult`. Use `runStepLegacy` if you still want a `boolean`.

Run the interactive tutorial from the repo:

```bash
npm run tutorial
```

**[docs/README.md](https://github.com/whosramoss/scriptdx/blob/main/docs/README.md)** has a copy-paste example per toolkit category.

## Features

| Category        | Highlights                                                                                                |
| --------------- | --------------------------------------------------------------------------------------------------------- |
| **Agent block** | `createAgentUI`: `start`, `progress`, `complete`, `reason`, `show`, `timeline`                            |
| **Tools**       | `tool` paints `running`, `completed`, and `failed` with args and result. It does not execute the tool     |
| **Stream**      | `write`, `stream`, and `agent.run`. A TTY paints each chunk. Without one, text lands as one line          |
| **Banner**      | `✦ SCRIPTDX AI`, `Agent:`, `Tools: N`. `theme: "minimal"` omits the three lines                           |
| **Cost**        | Rates for six model ids. Host `pricing` replaces the table. Unknown ids skip `Cost:`                      |
| **Providers**   | OpenAI, Anthropic, Gemini, and Ollama through injectable `fetch`. `registerProvider` for another endpoint |
| **Session**     | `createAgentSession` for more than one agent on the same stream                                           |
| **Graph**       | `createAgentGraph` hands off along an edge and stops at `maxHandoffs`                                     |
| **Checks**      | `evaluate` for includes, excludes, JSON, and token limit. `score` prints the result                       |
| **Approval**    | `approve` asks `y/n` and returns `false` when stdin is not a TTY                                          |
| **Logger**      | `logInfo`, `logSuccess`, `logWarning`, `logError`, `logColor`, `color.*`                                  |
| **Loading**     | `simpleLoading`, `linearLoading` with `AbortSignal`                                                       |
| **Step**        | `runStep` returns `StepResult`; timeout, duration, and spinner presets                                    |
| **Spinner**     | `createSpinner` with named frames and color                                                               |
| **Table**       | `showTable`, truncation, wrapping, `createTableBuilder`                                                   |
| **Menu**        | `runMenuByIndex` for numbered CLI menus                                                                   |
| **Validations** | `hasTool` checks executables on `PATH`; `summarizeToolValidation`                                         |
| **System**      | `isLinux`, `isWindows`, `isMac`, `getPlatform`                                                            |
| **Font**        | `showScriptTitle` via `scriptdx/font` — `standard`, `banner`, `slant`                                     |
| **Format**      | `formatBytes`, `formatNumber`, `formatDuration`, `formatRelativeTime`                                     |
| **Diff**        | `diff`, `formatDiff`, `showDiff`, `inlineDiff`                                                            |
| **Retry**       | `retry`, `retryAsync`, `withRetry` with backoff                                                           |
| **Layout**      | `box`, `banner`, `callout`, `showTree`, `highlightJson`                                                   |
| **Style**       | Gradients, OSC 8 links, and ANSI width helpers                                                            |
