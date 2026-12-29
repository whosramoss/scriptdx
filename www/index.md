# scriptdx

AI Agent Runtime Experience for the terminal.

scriptdx paints agent activity, tools, streaming, tokens, and cost in the terminal. The CLI toolkit stays on the main entry.

- Site: https://scriptdx.whosramoss.com
- About: https://scriptdx.whosramoss.com/about.md
- Contact: https://scriptdx.whosramoss.com/contact.md
- Terms: https://scriptdx.whosramoss.com/terms.md
- Toolkit docs: https://github.com/whosramoss/scriptdx/blob/main/docs/API.md
- Agent docs: https://github.com/whosramoss/scriptdx/blob/main/docs/ai.md
- GitHub: https://github.com/whosramoss/scriptdx
- Npm: https://www.npmjs.com/package/scriptdx

## Two surfaces, one package

Import the agent block from `scriptdx/ai`. Import logs, steps, and tables from `scriptdx`. The main entry does not reexport the runtime.

### Runtime

`createAgentUI` paints what the host already produced. It does not run tools, read an API key from the environment, or call a second model to score the answer.

### Toolkit

Logger, loading, `runStep`, spinner, table, menu, `hasTool`, font, format, diff, retry, box, tree, JSON, gradient, and OSC 8 links.

## One block. The whole run.

Default theme opens with `✦ SCRIPTDX AI`, the agent name, and `Tools: N`. Distinct tool names count once. `minimal` skips the three banner lines.

## What 2.1.0 adds

1. Activity — `start`, `progress`, and `complete` keep the live line and the finished lines on one stream.
2. Tools — `tool` paints running, completed, and failed, with args and result. The block does not execute the tool.
3. Stream — `write` and `stream` append caller text. A TTY paints each chunk. Without one, text lands as one line.
4. Cost — `complete({ tokens })` prints the total. A known model or host `pricing` adds `Cost:`.
5. Timeline — `timeline()` returns start, progress, reasoning, tool, stream, output, approval, handoff, score, and complete.
6. Show — `show` writes JSON, a schema, or a table inside the block. Tables go through `showTable`.
7. Session — `createAgentSession` gives each agent its own block. A second agent on a non-TTY prefixes activity lines.
8. Approve — `approve` asks y/n and returns false when stdin is not a TTY. It does not run the action.
9. Banner — Default theme prints the runtime mark, `Agent:`, and `Tools: N`. Minimal omits those lines.
10. Rates — Built-in rates cover six model ids. An unknown id prints tokens and skips cost. Host pricing replaces the table.
11. Reason — `reason` records model reasoning on the timeline and paints it with `·`. Empty text does nothing.
12. Providers — `createProvider` talks to OpenAI, Anthropic, Gemini, and Ollama through injectable `fetch`. No SDK.
13. Run — `agent.run` paints text, reasoning, tool calls, and usage. Returned tool calls are not executed.
14. Registry — `registerProvider` writes the process-wide map. `openAiCompatibleStream` covers an OpenAI-shaped endpoint.
15. Graph — `createAgentGraph` hands off along a declared edge and paints `→`. `maxHandoffs` defaults to 8.
16. Evaluate — `evaluate` scores includes, excludes, JSON, and max tokens locally. `score` prints the result.

## Copy and run

```ts
import { createAgentUI, evaluate } from "scriptdx/ai";

const agent = createAgentUI({
  name: "Documentation Agent",
  model: "claude-sonnet",
});

agent.start("Analyzing repository");
agent.tool("file_search", { status: "running", args: { query: "auth" } });
agent.tool("file_search", { status: "completed", result: "12 files found" });
agent.reason("The README has no architecture section.");
agent.complete({ tokens: { input: 1200, output: 840 } });

const scores = evaluate("The retry helper backs off.", [
  { kind: "includes", text: "retry" },
]);
for (const score of scores) agent.score(score);
```

With `claude-sonnet`, 1,200 + 840 tokens print `Tokens: 2,040` and `Cost: USD 0.0162`.

## The CLI toolkit stays where it was

Logger, loading, spinner, `runStep`, menu, table, and `hasTool` keep the same signatures. Node.js 18+.

## Install

```bash
npm install scriptdx
```
