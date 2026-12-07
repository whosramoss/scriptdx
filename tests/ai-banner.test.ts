import { afterEach, describe, expect, it } from "vitest";
import { stripAnsi } from "../src/ansi-utils.js";
import { setColorEnabled } from "../src/colors.js";
import { createAgentSession, createAgentUI } from "../src/ai/index.js";

function mockStream(target: string[], tty: boolean): NodeJS.WritableStream {
  return {
    isTTY: tty,
    write(chunk: string | Uint8Array): boolean {
      target.push(String(chunk));
      return true;
    },
  } as NodeJS.WriteStream;
}

function text(chunks: string[]): string {
  return stripAnsi(chunks.join(""));
}

afterEach(() => {
  setColorEnabled(true);
});

describe("runtime banner", () => {
  it("prints the brand, agent name, and distinct tool count without a TTY", () => {
    setColorEnabled(false);
    const chunks: string[] = [];
    const agent = createAgentUI({
      name: "Documentation Agent",
      theme: "default",
      stream: mockStream(chunks, false),
    });

    agent.start("Analyzing repository");
    agent.tool("file_search", { status: "completed", result: "12 files found" });
    agent.tool("read_file", { status: "completed", result: "README.md" });
    agent.tool("write_file", { status: "completed", result: "docs/architecture.md" });
    agent.tool("file_search", { status: "completed", result: "again" });

    expect(text(chunks)).toBe(
      [
        "✦ SCRIPTDX AI",
        "Agent: Documentation Agent",
        "Tools: 0",
        "⟳ Analyzing repository",
        "Tools: 1",
        "✓ Analyzing repository",
        "✓ file_search",
        "  12 files found",
        "Tools: 2",
        "✓ read_file",
        "  README.md",
        "Tools: 3",
        "✓ write_file",
        "  docs/architecture.md",
        "✓ file_search",
        "  again",
        "",
      ].join("\n"),
    );
  });

  it("redraws Tools in place on a TTY and keeps a blank line under the banner", () => {
    setColorEnabled(false);
    const chunks: string[] = [];
    const agent = createAgentUI({
      name: "Documentation Agent",
      theme: "default",
      stream: mockStream(chunks, true),
    });

    agent.start("Analyzing repository");
    agent.tool("file_search", { status: "completed", result: "12 files found" });
    agent.tool("read_file", { status: "completed", result: "README.md" });
    agent.tool("write_file", { status: "completed", result: "docs/architecture.md" });

    expect(text([chunks.at(-1) ?? ""])).toBe(
      [
        "✦ SCRIPTDX AI",
        "Agent: Documentation Agent",
        "Tools: 3",
        "",
        "✓ Analyzing repository",
        "✓ file_search",
        "  12 files found",
        "✓ read_file",
        "  README.md",
        "✓ write_file",
        "  docs/architecture.md",
        "",
      ].join("\n"),
    );
  });

  it("colors only the banner glyph", () => {
    setColorEnabled(true);
    const chunks: string[] = [];
    const agent = createAgentUI({
      name: "Documentation Agent",
      stream: mockStream(chunks, false),
    });
    agent.start("Analyzing repository");
    const rawLines = chunks.join("").split("\n");
    expect(rawLines[0]).toBe("\x1b[1;36m✦\x1b[0m SCRIPTDX AI");
    expect(rawLines[1]).toBe("Agent: Documentation Agent");
    expect(rawLines[2]).toBe("Tools: 0");
  });

  it("omits the banner on the minimal theme", () => {
    setColorEnabled(false);
    const chunks: string[] = [];
    const agent = createAgentUI({
      name: "Documentation Agent",
      theme: "minimal",
      stream: mockStream(chunks, false),
    });
    agent.start("Analyzing repository");
    agent.tool("file_search", { status: "completed", result: "12 files found" });
    expect(text(chunks)).toBe(
      ["⟳ Analyzing repository", "✓ Analyzing repository", "✓ file_search", "  12 files found", ""].join(
        "\n",
      ),
    );
  });

  it("closes the live line with a cross when the tool fails", () => {
    setColorEnabled(false);
    const chunks: string[] = [];
    const agent = createAgentUI({
      name: "Documentation Agent",
      stream: mockStream(chunks, false),
    });
    agent.start("Analyzing repository");
    agent.tool("write_file", { status: "failed", result: "denied" });
    expect(text(chunks)).toContain("Tools: 1\n✖ Analyzing repository\n✖ write_file\n  denied\n");
  });

  it("does not prefix the banner when several agents share the stream", () => {
    setColorEnabled(false);
    const chunks: string[] = [];
    const session = createAgentSession({
      theme: "default",
      stream: mockStream(chunks, false),
    });
    const docs = session.agent("Documentation Agent");
    const tests = session.agent("Test Agent");
    docs.start("Reading package.json");
    tests.start("Running unit tests");
    docs.tool("file_search", { status: "running", args: { query: "auth" } });

    expect(text(chunks)).toBe(
      [
        "✦ SCRIPTDX AI",
        "Agent: Documentation Agent",
        "Tools: 0",
        "Documentation Agent ⟳ Reading package.json",
        "✦ SCRIPTDX AI",
        "Agent: Test Agent",
        "Tools: 0",
        "Test Agent ⟳ Running unit tests",
        "Tools: 1",
        "Documentation Agent ✓ Reading package.json",
        "Documentation Agent ⟳ Calling tool: file_search",
        "Documentation Agent   query: auth",
        "",
      ].join("\n"),
    );
  });
});
