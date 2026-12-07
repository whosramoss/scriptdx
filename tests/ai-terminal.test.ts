import { afterEach, describe, expect, it } from "vitest";
import { stripAnsi } from "../src/ansi-utils.js";
import { setColorEnabled } from "../src/colors.js";
import { stripTerminalControls } from "../src/ai/render.js";
import { createAgentUI } from "../src/ai/index.js";

const csi = "\u001b[2Aforjado";
const osc = "\u001b]0;x\u0007";

function mockStream(target: string[], tty = false): NodeJS.WritableStream {
  return {
    isTTY: tty,
    write(chunk: string | Uint8Array): boolean {
      target.push(String(chunk));
      return true;
    },
  } as NodeJS.WriteStream;
}

describe("model text on the terminal", () => {
  afterEach(() => {
    setColorEnabled(true);
  });

  it("drops CSI, OSC, and a bare escape", () => {
    expect(stripTerminalControls(`${csi}${osc}`)).toBe("forjado");
    expect(stripTerminalControls("\u001b]0;x\u001b\\forjado")).toBe("forjado");
    expect(stripTerminalControls("\u001bplain")).toBe("plain");
    expect(stripTerminalControls(`${csi}${osc}`)).not.toContain("\u001b");
  });

  it("paints the model text without escapes and keeps the banner glyph", () => {
    setColorEnabled(true);
    const chunks: string[] = [];
    const agent = createAgentUI({
      name: "Documentation Agent",
      stream: mockStream(chunks, true),
    });
    agent.start("Analyzing repository");
    agent.write(`${csi}${osc}`);
    const frame = chunks.at(-1) ?? "";
    const lines = frame.split("\n");
    expect(lines[0]).toBe("\u001b[1;36m✦\u001b[0m SCRIPTDX AI");
    expect(lines).toContain("forjado");
    expect(frame).not.toContain("\u001b[2A");
    expect(frame).not.toContain("\u001b]0;");
  });

  it("prints a non-TTY stream line without escapes", async () => {
    setColorEnabled(false);
    const chunks: string[] = [];
    const agent = createAgentUI({
      name: "Documentation Agent",
      theme: "minimal",
      stream: mockStream(chunks),
    });
    await agent.stream([`${csi}${osc}`]);
    const painted = chunks.join("");
    expect(painted).toBe("forjado\n");
    expect(painted).not.toContain("\u001b");
    expect(stripAnsi(painted)).toBe("forjado\n");
  });

  it("strips escapes from tool args and the tool result", () => {
    setColorEnabled(false);
    const chunks: string[] = [];
    const agent = createAgentUI({
      name: "Documentation Agent",
      theme: "minimal",
      stream: mockStream(chunks),
    });
    agent.tool("file_search", { status: "running", args: { query: "\u001b[2Aauth" } });
    agent.tool("file_search", { status: "completed", result: `${osc}ok` });
    const painted = chunks.join("");
    expect(painted).toContain("  query: auth\n");
    expect(painted).toContain("  ok\n");
    expect(painted).not.toContain("\u001b");
  });
});
