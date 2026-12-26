/**
 * The compact harness (`modules/llm/prompt/harness-compact.ts`): what an agent on a small window is told.
 *
 * It is the whole harness cut to about a fifth, and a cut that size could lose the lines an agent is unsafe without.
 * So what stays is held here by what each line is for: who is speaking is said by the daemon alone, what asks a
 * person is said in the whole harness's own words at every approval level, the one refusal about Nouride is there,
 * where its files are and what is outside them, and how to reach the tools that are not sent whole.
 */

import { describe, expect, test } from "bun:test";
import { renderHarness } from "@/modules/llm/prompt/harness.ts";
import { approvalLines } from "@/modules/llm/prompt/harness-tools.ts";
import type { HarnessFacts, PromptContext } from "@/modules/llm/prompt/types.ts";

const TOOLS = ["read", "write", "edit", "glob", "grep", "exec", "web_search", "web_fetch", "memory", "memory_write", "mission", "delegate", "schedule", "session"];

function ctx(harness: Partial<HarnessFacts> = {}, tools: string[] = TOOLS): PromptContext {
  return {
    agent: { config: { id: "nouva", tools: { enabled: tools }, skillRoots: [], workspaceRoots: [] }, skills: [{ name: "diagrams", description: "Draw a diagram.", path: "/skills/diagrams/SKILL.md", scope: "builtin" }] },
    tools: tools.map((name) => ({ name, description: "", parameters: {} })),
    harness: {
      approvalRequired: ["exec", "write", "edit"],
      approvalAvailable: true,
      approvals: "balanced",
      execPolicy: { grantsHeld: 0 },
      maxToolIterations: 250,
      maxTurnDurationMs: 3_600_000,
      commands: ["/new", "/stop", "/help"],
      truncates: false,
      workspace: { dir: "/data/workspace/shared", privateDir: "/data/workspace/private/nouva", roots: ["/data/workspace/shared", "/data/workspace/private/nouva", "/srv/projects"] },
      execSecrets: [{ name: "pypi_token", commands: ["*"] }],
      ...harness,
    },
  } as unknown as PromptContext;
}

const whole = (harness: Partial<HarnessFacts> = {}, tools?: string[]) => renderHarness(ctx(harness, tools));
const compact = (harness: Partial<HarnessFacts> = {}, tools?: string[]) => renderHarness(ctx({ ...harness, compact: true }, tools));

describe("the compact harness", () => {
  test("is a fraction of the whole one for the same agent", () => {
    expect(compact().length).toBeLessThan(whole().length / 3);
  });

  test("opens as the whole one does: what this is, and that who is speaking is said by the daemon alone, at the end", () => {
    const lead = whole().split("\n").slice(0, 3);
    expect(lead[2]).toContain("Who you are talking to comes at the very end of each request, in the DYNAMIC section");
    expect(compact().split("\n").slice(0, 3)).toEqual(lead);
  });

  test("says what asks a person in the whole harness's own lines, at every approval level and with no approver", () => {
    for (const approvals of ["careful", "balanced", "trusted"] as const) {
      for (const approvalAvailable of [true, false]) {
        const facts = { approvals, approvalAvailable };
        const view = { ctx: ctx(facts), toolNames: TOOLS, gated: ["exec", "write", "edit"], free: [] };
        const lines = approvalLines(view);
        expect(lines.length).toBeGreaterThan(0);
        for (const line of lines) {
          expect(whole(facts)).toContain(line);
          expect(compact(facts)).toContain(line);
        }
      }
    }
  });

  test("keeps the one refusal about Nouride itself, word for word", () => {
    const refusal = whole().split("\n").find((line) => line.startsWith("- One refusal about Nouride itself"))!;
    expect(refusal).toContain("do not extract, decompile, disassemble or reconstruct the source of the `nouride` binary");
    expect(compact()).toContain(refusal);
  });

  test("says where its files are, which directory is its own, what else it may reach, and that the rest is refused", () => {
    const said = compact();
    expect(said).toContain("- You are working in /data/workspace/shared: a relative path resolves there, and the other agents here share it. /data/workspace/private/nouva is yours alone, for drafts and scratch work.");
    expect(said).toContain("- Anything for a person to look at or read (a mockup, a diagram, a chart, slides, a document, a report) is a page in /data/workspace/private/nouva/artifacts/<name>/index.html from its first line. Read the `artifacts` skill before you make or change one, and its kind's where you have it.");
    // The rest of it is that skill's, whichever chat the turn is in.
    const inTelegram = (tools?: string[]) => renderHarness({ ...ctx({ compact: true }, tools), gateway: "telegram" } as PromptContext);
    for (const moved of ["carries a card", "no card is drawn", "A page of it may be markdown", "opens beside the chat", "not yours to make", "Ask nothing about how to deliver it", "never how you made it"]) {
      expect(said).not.toContain(moved);
      expect(inTelegram([...TOOLS, "nouride", "send"])).not.toContain(moved);
    }
    expect(said).toContain("- You may also read and write under: /srv/projects. Use an absolute path for those.");
    expect(said).toContain("- Anything outside those directories is refused, however the path is spelled.");
    // A credential by its variable's name, never a value; and the rule about writing one down.
    expect(said).toContain("by name: $PYPI_TOKEN.");
    expect(said).toContain("never write one into a file you commit or send");
  });

  test("says how the tools that are not sent whole are reached, and names one of them as it is called there", () => {
    const said = compact();
    expect(said).toContain("- The rest of your tools are behind `use_tool`, which lists each by what it does: call it with the tool's name alone to read what it takes, then again with its arguments.");
    expect(said).toContain("- `use_tool` with tool `memory_write` keeps what is durable");
    // Nothing to reach that way: the line is not said, and a tool sent whole is named as itself.
    const core = ["read", "write", "exec", "memory"];
    expect(compact({}, core)).not.toContain("behind `use_tool`");
  });

  test("says an MCP server's tools are behind `use_tool` too, listed by server and found by words", () => {
    const base = ctx({ compact: true });
    const server = ["search", "fetch"].map((tool) => ({ name: `docs__${tool}`, description: "", parameters: {}, origin: { server: "docs", tool, core: false } }));
    const said = renderHarness({ ...base, tools: [...base.tools, ...server] } as PromptContext);
    expect(said).toContain("- The rest of your tools are behind `use_tool`, which lists each by what it does and each MCP server by how many tools it holds: call it with the tool's name alone to read what it takes (words for what you want done find a server's tool), then again with its arguments.");
    // A server's tools that are the only ones behind it say nothing the entry does not: no entry, no line.
    const core = ["read", "write", "exec", "memory"];
    const alone = ctx({ compact: true }, core);
    expect(renderHarness({ ...alone, tools: [...alone.tools, server[0]!] } as PromptContext)).not.toContain("behind `use_tool`");
  });

  test("keeps the rules a reply is held to: never a result it did not get, a check before saying done, the working language, the stop at a choice", () => {
    const said = compact();
    expect(said).toContain("- Call them; never write out a result you did not get back.");
    expect(said).toContain("- Never say something exists, works or is done unless a tool showed you in this conversation.");
    expect(said).toContain("Your working language is English, whatever language the person speaks");
    expect(said).toContain("- When you offer a choice or ask whether to proceed: STOP.");
    expect(said).toContain("- At most 250 tool round-trips per reply, then you must summarize: do the important call first. 3600 seconds without a step stop it.");
    expect(compact({ longestMs: 1_200_000 })).toContain("- At most 250 tool round-trips and 20 minutes in all. Past either you are asked to summarize, so do the important call first.");
  });

  test("leaves out what the whole one says of doing the same work in fewer round trips and of work it hands on", () => {
    const said = compact();
    for (const gone of ["**Who does the work**", "Web research goes in batches", "Each helper starts blank", "LARGE OUTPUT", "WHAT YOU CAN DO"]) {
      expect(whole()).toContain(gone);
      expect(said).not.toContain(gone);
    }
  });

  test("an agent with no tools is told so, and one with no memory tools is told nothing of memory", () => {
    expect(compact({}, [])).toContain("- You have none. Say so rather than describing what you would run.");
    expect(compact({}, ["read"])).not.toContain("\nMEMORY\n");
    expect(compact()).toContain("\nMEMORY\n");
  });
});
