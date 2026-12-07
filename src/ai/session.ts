import { createInterface } from "node:readline/promises";
import { highlightJson } from "../json.js";
import { getOutputStream } from "../output.js";
import { showTable } from "../table.js";
import { resolveAgentPricing } from "./pricing.js";
import type { AgentModelRequest, AgentModelResult, AgentProvider } from "./provider-types.js";
import { paintProviderRun } from "./run.js";
import {
  formatArgLines,
  formatCount,
  formatHeader,
  formatTokenBlock,
  glyph,
  stripTerminalControls,
  isReadTty,
  isWriteTty,
  stringifyCell,
} from "./render.js";
import type {
  AgentEvent,
  AgentEventKind,
  AgentOutput,
  AgentOwnOptions,
  AgentScore,
  AgentSession,
  AgentSessionOptions,
  AgentStreamChunks,
  AgentSummary,
  AgentUI,
  AgentUIOptions,
  ToolStatus,
  ToolUpdate,
} from "./types.js";

type AgentRecord = {
  name: string;
  startedAt: number;
  closed: boolean;
  headerWritten: boolean;
  started: boolean;
  live: string | undefined;
  lines: string[];
  aside: string[];
  response: string;
  footer: string[];
  pendingStream: string;
  events: AgentEvent[];
  tools: Map<string, { status: ToolStatus; args?: unknown; result?: string }>;
};

function nowMs(): number {
  return Date.now();
}

type HandoffSink = {
  name: string;
  event(label: string, detail?: string): void;
  paint(toName: string, detail?: string): void;
};

const handoffSinks = new WeakMap<AgentUI, HandoffSink>();

export function recordAgentHandoff(from: AgentUI, to: AgentUI, reason?: string): void {
  const source = handoffSinks.get(from);
  const target = handoffSinks.get(to);
  if (source === undefined || target === undefined) {
    throw new Error("Handoff agents are not part of a session.");
  }
  const label = `${source.name} → ${target.name}`;
  const detail = reason === undefined || reason.length === 0 ? undefined : reason;
  source.event(label, detail);
  target.event(label, detail);
  source.paint(target.name, detail);
}

export function createAgentSession(options: AgentSessionOptions = {}): AgentSession {
  const stream = getOutputStream(options, process.stdout);
  const tty = isWriteTty(stream);
  const theme = options.theme ?? "default";
  const agents = new Map<string, AgentRecord>();
  const order: string[] = [];
  let painted = 0;
  let approving = false;

  function record(name: string): AgentRecord {
    const existing = agents.get(name);
    if (existing) return existing;
    const created: AgentRecord = {
      name,
      startedAt: 0,
      closed: false,
      headerWritten: false,
      started: false,
      live: undefined,
      lines: [],
      aside: [],
      response: "",
      footer: [],
      pendingStream: "",
      events: [],
      tools: new Map(),
    };
    agents.set(name, created);
    order.push(name);
    return created;
  }

  function at(agent: AgentRecord): number {
    if (agent.startedAt === 0) agent.startedAt = nowMs();
    return nowMs() - agent.startedAt;
  }

  function pushEvent(
    agent: AgentRecord,
    kind: AgentEventKind,
    label: string,
    detail?: string,
  ): void {
    const event: AgentEvent = { at: at(agent), agent: agent.name, kind, label };
    if (detail !== undefined) event.detail = detail;
    agent.events.push(event);
  }

  function prefix(agent: AgentRecord, text: string): string {
    return order.length > 1 ? `${agent.name} ${text}` : text;
  }

  function writeRaw(text: string): void {
    stream.write(`${text}\n`);
  }

  function writeLine(agent: AgentRecord, text: string): void {
    writeRaw(prefix(agent, text));
  }

  function bannerLines(agent: AgentRecord): string[] | undefined {
    if (theme === "minimal") return undefined;
    return formatHeader(agent.name, agent.tools.size);
  }

  function liveLine(agent: AgentRecord): string | undefined {
    if (agent.live === undefined) return undefined;
    return `${glyph("⟳", "lightCyan")} ${agent.live}`;
  }

  function doneLine(text: string, failed = false): string {
    const mark = failed ? glyph("✖", "lightRed") : glyph("✓", "lightGreen");
    return `${mark} ${text}`;
  }

  function blockLines(agent: AgentRecord): string[] {
    const out: string[] = [];
    const banner = bannerLines(agent);
    if (banner !== undefined) {
      out.push(...banner);
      out.push("");
    }
    out.push(...agent.lines);
    const live = liveLine(agent);
    if (live !== undefined) out.push(live);
    out.push(...agent.aside);
    for (const tool of agent.tools.values()) {
      if (tool.status === "running") out.push(...formatArgLines(tool.args));
    }
    if (agent.response.length > 0) out.push(agent.response);
    out.push(...agent.footer);
    return out;
  }

  function redraw(): void {
    if (approving) return;
    if (!tty) return;
    if (painted > 0) {
      stream.write(`\x1b[${String(painted)}A\x1b[J`);
    }
    const rows: string[] = [];
    for (const name of order) {
      const agent = agents.get(name);
      if (!agent) continue;
      rows.push(...blockLines(agent));
    }
    if (rows.length > 0) stream.write(`${rows.join("\n")}\n`);
    painted = rows.length;
  }

  function finishLive(agent: AgentRecord, failed = false): void {
    if (agent.live === undefined) return;
    const line = doneLine(agent.live, failed);
    agent.lines.push(line);
    if (!tty) writeLine(agent, line);
    agent.live = undefined;
    if (agent.aside.length > 0) {
      agent.lines.push(...agent.aside);
      agent.aside = [];
    }
  }

  function setLive(agent: AgentRecord, message: string): void {
    agent.live = message;
    if (tty) {
      redraw();
      return;
    }
    writeLine(agent, `${glyph("⟳", "lightCyan")} ${message}`);
  }

  function ensureHeader(agent: AgentRecord): void {
    if (agent.headerWritten || theme === "minimal") {
      agent.headerWritten = true;
      return;
    }
    agent.headerWritten = true;
    if (tty) return;
    const banner = bannerLines(agent);
    if (banner === undefined) return;
    for (const line of banner) writeRaw(line);
  }

  function noteToolCount(agent: AgentRecord): void {
    if (tty || theme === "minimal" || !agent.headerWritten) return;
    writeRaw(`Tools: ${formatCount(agent.tools.size)}`);
  }

    function bind(name: string, own?: AgentOwnOptions): AgentUI {
    const agent = record(name);

    const ui: AgentUI = {
      start(message: string): void {
        agent.started = true;
        ensureHeader(agent);
        pushEvent(agent, "start", message);
        setLive(agent, message);
      },
      progress(message: string): void {
        finishLive(agent);
        pushEvent(agent, "progress", message);
        setLive(agent, message);
      },
      reason(text: string): void {
        if (text.length === 0) return;
        pushEvent(agent, "reasoning", "reasoning", text);
        for (const part of text.split("\n")) {
          const line = `${glyph("·", "lightCyan")} ${stripTerminalControls(part)}`;
          if (agent.live !== undefined) agent.aside.push(line);
          else agent.lines.push(line);
          if (!tty) writeLine(agent, line);
        }
        if (tty) redraw();
      },
      complete(summary?: AgentSummary): void {
        finishLive(agent);
        agent.closed = true;
        if (summary?.tokens) {
          const pricing = resolveAgentPricing(options, own);
          for (const line of formatTokenBlock(summary.tokens, pricing)) {
            agent.footer.push(line);
            if (!tty) writeLine(agent, line);
          }
        }
        pushEvent(agent, "complete", name);
        if (tty) redraw();
      },
      tool(toolName: string, update: ToolUpdate): void {
        const safeName = stripTerminalControls(toolName);
        const isNewName = !agent.tools.has(toolName);
        agent.tools.set(toolName, update);
        if (isNewName) noteToolCount(agent);
        if (update.status === "running") {
          finishLive(agent);
          const label = `Calling tool: ${safeName}`;
          pushEvent(agent, "tool", toolName, update.status);
          setLive(agent, label);
          if (!tty) {
            for (const line of formatArgLines(update.args)) writeLine(agent, line);
          }
          return;
        }
        const failed = update.status === "failed";
        finishLive(agent, failed);
        const line = doneLine(safeName, failed);
        agent.lines.push(line);
        const detail = `${update.status}${update.result === undefined ? "" : ` ${update.result}`}`;
        pushEvent(agent, "tool", toolName, detail);
        if (!tty) writeLine(agent, line);
        if (update.result !== undefined) {
          const resultLine = `  ${stripTerminalControls(update.result)}`;
          agent.lines.push(resultLine);
          if (!tty) writeLine(agent, resultLine);
        }
        if (tty) redraw();
      },
      write(chunk: string): void {
        agent.response += stripTerminalControls(chunk);
        if (tty) redraw();
      },
      async stream(chunks: AgentStreamChunks): Promise<void> {
        agent.pendingStream = "";
        for await (const chunk of chunks) {
          const text = stripTerminalControls(chunk);
          agent.pendingStream += text;
          if (tty) {
            agent.response += text;
            redraw();
          }
        }
        if (!tty) {
          agent.response += agent.pendingStream;
          if (agent.pendingStream.length > 0) writeLine(agent, agent.pendingStream);
        }
        pushEvent(agent, "stream", agent.pendingStream);
        agent.pendingStream = "";
      },
      run(
        provider: AgentProvider,
        request: AgentModelRequest,
        runOptions?: { stream?: boolean },
      ): Promise<AgentModelResult> {
        return paintProviderRun({
          provider,
          request,
          paintEach: runOptions?.stream !== false && tty,
          ensureStarted() {
            if (!agent.started && agent.live === undefined) ui.start(`Running ${provider.model}`);
          },
          write(chunk: string) {
            ui.write(chunk);
          },
          flush(text: string) {
            const clean = stripTerminalControls(text);
            if (clean.length === 0) return;
            agent.response += clean;
            if (tty) redraw();
            else writeLine(agent, clean);
          },
          reason(text: string) {
            ui.reason(text);
          },
          tool(name: string, args: unknown) {
            ui.tool(name, { status: "running", args });
          },
          complete(tokens) {
            ui.complete({ tokens });
          },
        });
      },
      show(value: AgentOutput): void {
        const parts: string[] = [];
        if (value.title !== undefined) parts.push(value.title);
        if (value.json !== undefined) parts.push(highlightJson(value.json));
        if (value.schema !== undefined) {
          parts.push(
            showTable(
              ["Field", "Type", "Required"],
              value.schema.fields.map((field) => [
                field.name,
                field.type,
                field.required === true ? "true" : "false",
              ]),
              { columnWidth: "auto" },
            ),
          );
        }
        if (value.table !== undefined) {
          parts.push(
            showTable(
              value.table.header,
              value.table.rows.map((row) => row.map(stringifyCell)),
              { columnWidth: "auto" },
            ),
          );
        }
        const body = parts.join("\n");
        for (const line of body.split("\n")) {
          agent.lines.push(line);
          if (!tty) writeLine(agent, line);
        }
        pushEvent(agent, "output", value.title ?? "output");
        if (tty) redraw();
      },
      score(result: AgentScore): void {
        const shown = result.value.toFixed(2);
        const eventDetail = result.detail === undefined ? shown : `${shown} ${result.detail}`;
        pushEvent(agent, "score", result.name, eventDetail);
        const rows = [`Score: ${result.name} ${shown}`];
        if (result.detail !== undefined) rows.push(`  ${result.detail}`);
        for (const line of rows) {
          if (agent.live !== undefined) agent.aside.push(line);
          else agent.lines.push(line);
          if (!tty) writeLine(agent, line);
        }
        if (tty) redraw();
      },
      timeline(): AgentEvent[] {
        return agent.events.slice();
      },
      async approve(action: string): Promise<boolean> {
        const prompt = `? ${action} [y/n]`;
        agent.lines.push(prompt);
        if (tty) {
          approving = true;
          redraw();
        } else {
          writeLine(agent, prompt);
        }
        const input = options.input ?? process.stdin;
        let allowed = false;
        if (isReadTty(input)) {
          const rl = createInterface({ input, crlfDelay: Infinity });
          try {
            const answer = (await rl.question("")).trim().toLowerCase();
            allowed = answer === "y" || answer === "yes";
          } finally {
            rl.close();
          }
        }
        pushEvent(agent, "approval", action, String(allowed));
        approving = false;
        if (tty) redraw();
        return allowed;
      },
    };
    handoffSinks.set(ui, {
      name: agent.name,
      event(label: string, detail?: string): void {
        pushEvent(agent, "handoff", label, detail);
      },
      paint(toName: string, detail?: string): void {
        const lines = [`${glyph("→", "lightCyan")} ${toName}`];
        if (detail !== undefined) lines.push(`  ${detail}`);
        lines.push("");
        agent.lines.push(...lines);
        if (tty) {
          redraw();
          return;
        }
        for (const line of lines) {
          if (line.length === 0) writeRaw("");
          else writeLine(agent, line);
        }
      },
    });
    return ui;
  }

  return {
    agent(name: string, own?: AgentOwnOptions): AgentUI {
      return bind(name, own);
    },
  };
}

export function createAgentUI(options: AgentUIOptions): AgentUI {
  const { name, model, pricing, ...sessionOptions } = options;
  return createAgentSession(sessionOptions).agent(name, { model, pricing });
}
