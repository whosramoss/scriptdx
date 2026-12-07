import { recordAgentHandoff } from "./session.js";
import type { AgentSession, AgentUI } from "./types.js";

export type AgentHandoff = {
  to: string;
  input: string;
  reason?: string;
};

export type AgentNodeResult = string | { output: string; handoff?: AgentHandoff };

export type AgentNode = {
  name: string;
  run(input: string, agent: AgentUI): Promise<AgentNodeResult>;
};

export type AgentGraph = {
  add(node: AgentNode): void;
  edge(from: string, to: string): void;
  handoff(from: string, to: string, reason?: string): AgentUI;
  run(entry: string, input: string): Promise<string>;
};

export class AgentGraphError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AgentGraphError";
  }
}

/** Nodes and edges over one session. The graph does not choose a model, fetch, or run tools. */
export function createAgentGraph(session: AgentSession, options?: { maxHandoffs?: number }): AgentGraph {
  const maxHandoffs = options?.maxHandoffs ?? 8;
  const nodes = new Map<string, AgentNode>();
  const edges = new Map<string, Set<string>>();

  function hasEdge(from: string, to: string): boolean {
    return edges.get(from)?.has(to) === true;
  }

  function requireNode(name: string): AgentNode {
    const node = nodes.get(name);
    if (node === undefined) throw new AgentGraphError(`Unknown node "${name}".`);
    return node;
  }

  const graph: AgentGraph = {
    add(node: AgentNode): void {
      nodes.set(node.name, node);
    },
    edge(from: string, to: string): void {
      const targets = edges.get(from) ?? new Set<string>();
      targets.add(to);
      edges.set(from, targets);
    },
    handoff(from: string, to: string, reason?: string): AgentUI {
      if (!hasEdge(from, to)) throw new AgentGraphError(`No edge from "${from}" to "${to}".`);
      const source = session.agent(from);
      const target = session.agent(to);
      recordAgentHandoff(source, target, reason);
      return target;
    },
    async run(entry: string, input: string): Promise<string> {
      return await walk(requireNode(entry), input, 0);
    },
  };

  async function walk(node: AgentNode, input: string, sent: number): Promise<string> {
    const agent = session.agent(node.name);
    const result = await node.run(input, agent);
    const step = typeof result === "string" ? { output: result } : result;
    const next = step.handoff;
    if (next === undefined) return step.output;
    if (sent >= maxHandoffs) throw new AgentGraphError(`Handoff limit of ${String(maxHandoffs)} exceeded.`);
    if (!hasEdge(node.name, next.to)) throw new AgentGraphError(`No edge from "${node.name}" to "${next.to}".`);
    requireNode(next.to);
    graph.handoff(node.name, next.to, next.reason);
    return walk(requireNode(next.to), next.input, sent + 1);
  }

  return graph;
}
