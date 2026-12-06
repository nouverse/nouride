/**
 * Where a piece of work stands, as an agent is told: one place, said once.
 *
 * The MEMORY section said it two ways to the same agent. One line sent "what you are in the middle of" to MEMORY.md;
 * another, eight lines down, sent where a piece of work stands to the work notes and said "not here". `memory_write`'s
 * own description sided with the first, and so did the pack a new agent starts with. The work notes are the place
 * wherever an agent holds them: they are shown at the end of every request and survive what a history does not.
 * MEMORY.md is read on every turn of every chat, and a task's state written there is paid for by all of them.
 */

import { describe, expect, test } from "bun:test";
import { renderMemory } from "@/modules/llm/prompt/harness-memory.ts";
import type { HarnessView } from "@/modules/llm/prompt/types.ts";
import { STARTER_AGENTS, STARTER_MEMORY } from "@/modules/setup/starter-pack.ts";
import { createMemoryWriteTool } from "@/modules/tools/builtins/memory.ts";

const memory = (toolNames: string[]): string =>
  renderMemory({ ctx: { harness: {}, tools: toolNames.map((name) => ({ name })) }, toolNames, gated: [], free: toolNames } as unknown as HarnessView).join("\n");

describe("where a piece of work stands", () => {
  test("an agent with work notes is sent there, once, and nothing sends it to MEMORY.md", () => {
    const text = memory(["memory_write", "memory_read", "memory_search", "notes"]);
    expect(text).toContain("- Write what is durable (a preference, a decision, a standing constraint). Not notes for the current reply, and not where a piece of work stands: that goes in this chat's work notes (`notes`).");
    expect(text).not.toContain("what you are in the middle of");
    expect(text.split("work notes").length - 1).toBe(1);
    expect(text).toContain("- `memory_write` keeps your own MEMORY.md by default: how you work, never what you learned about a person.");
  });

  test("an agent with no work notes keeps it in MEMORY.md, as there is nowhere else", () => {
    const text = memory(["memory_write", "memory_read", "memory_search"]);
    expect(text).toContain("- Write what is durable (a preference, a decision, a standing constraint) or what you are in the middle of across conversations. Not notes for the current reply.");
    expect(text).not.toContain("work notes");
  });

  test("`memory_write` says the same as the section: its own words named MEMORY.md for it", () => {
    const { description } = createMemoryWriteTool({} as never).definition;
    expect(description).toContain("about=agent (the default) is your own MEMORY.md (how you work, your conventions) and never facts about a person");
    expect(description).not.toContain("in the middle of");
  });

  test("and so does the pack a new agent starts with", () => {
    expect(STARTER_AGENTS).toContain("Where a piece of work stands goes in\nthe conversation's work notes (`notes`).");
    expect(STARTER_MEMORY).toContain("not where a piece of work stands (the conversation's\nwork notes keep that)");
    expect(`${STARTER_AGENTS}${STARTER_MEMORY}`).not.toContain("in the middle");
  });
});

describe("a mode of `memory_write` that is always refused", () => {
  const tool = createMemoryWriteTool({} as never);
  const mode = (tool.definition.parameters as { properties: { mode: { enum: string[] } } }).properties.mode;

  test("is not offered: the schema, its description and the MEMORY section named it on every request to say it is refused", () => {
    expect(mode.enum).toEqual(["append", "replace_section"]);
    expect(tool.definition.description).not.toContain("full_replace");
    expect(memory(["memory_write", "memory_read", "memory_search", "notes"])).not.toContain("full_replace");
  });

  test("a call that still sends it is refused with what to use instead, and writes nothing", async () => {
    const result = await tool.execute({ mode: "full_replace", content: "Everything, written again." }, { agentId: "nouva", agentDir: "/nonexistent/agents/nouva", sessionId: "s", signal: new AbortController().signal } as never);
    expect(result.isError).toBe(true);
    expect(result.content).toContain("Use replace_section to rewrite one heading, or append to add to the end.");
  });

  test("a mode nobody knows is told the two there are", async () => {
    const result = await tool.execute({ mode: "rewrite", content: "A line." }, { agentId: "nouva", agentDir: "/nonexistent/agents/nouva", sessionId: "s", signal: new AbortController().signal } as never);
    expect(result).toMatchObject({ isError: true, content: "`mode` must be append or replace_section." });
  });
});
