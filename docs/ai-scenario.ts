import { logSection, logSuccess } from "../src/index";
import {
  createAgentGraph,
  createAgentSession,
  createAgentUI,
  createProvider,
  evaluate,
} from "scriptdx/ai";

function sseBody(): string {
  const text = {
    choices: [{ delta: { content: "The retry helper backs off." } }],
  };
  const tokens = { usage: { prompt_tokens: 1200, completion_tokens: 840 } };
  return `data: ${JSON.stringify(text)}\n\ndata: ${JSON.stringify(tokens)}\n\ndata: [DONE]\n\n`;
}

export async function runAgentExample(): Promise<void> {
  logSection(
    "Agent runtime",
    "Activity, tools, cost, a local provider stream, and a handoff. No network call.",
  );

  const agent = createAgentUI({
    name: "Documentation Agent",
    model: "claude-sonnet",
  });
  agent.start("Analyzing repository");
  agent.tool("file_search", { status: "running", args: { query: "auth" } });
  agent.tool("file_search", { status: "completed", result: "12 files found" });
  agent.reason("The README has no architecture section.");
  agent.show({
    title: "Result",
    json: { ok: true },
    table: { header: ["File"], rows: [["README.md"]] },
  });
  agent.complete({ tokens: { input: 1200, output: 840 } });

  const scores = evaluate("The retry helper backs off.", [
    { kind: "includes", text: "retry" },
    { name: "no secrets", kind: "excludes", text: "token" },
    { kind: "maxTokens", limit: 4000, usage: { input: 1200, output: 840 } },
  ]);
  for (const item of scores) agent.score(item);

  const runner = createAgentUI({
    name: "Documentation Agent",
    model: "gpt-4o",
  });
  const result = await runner.run(
    createProvider({
      provider: "openai",
      model: "gpt-4o",
      apiKey: "tutorial-key",
      fetch: () => Promise.resolve(new Response(sseBody(), { status: 200 })),
    }),
    { messages: [{ role: "user", content: "Describe the retry helper" }] },
  );
  logSuccess(result.text);

  const session = createAgentSession({ theme: "minimal" });
  const graph = createAgentGraph(session);
  graph.add({
    name: "Documentation Agent",
    run(value, block) {
      block.start(value);
      block.complete();
      return Promise.resolve({
        output: value,
        handoff: { to: "Test Agent", input: value, reason: "docs ready" },
      });
    },
  });
  graph.add({
    name: "Test Agent",
    run(value, block) {
      block.start(value);
      block.complete();
      return Promise.resolve(value);
    },
  });
  graph.edge("Documentation Agent", "Test Agent");
  await graph.run("Documentation Agent", "Describe the retry helper");
}
