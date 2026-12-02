/**
 * What a model's harness says of finding what was said before: older conversations, and today's talk in other chats,
 * which is not filed yet.
 *
 * The prompt names the newest few of those; on a box where eight to fifteen chats talk each day the rest of a day's
 * talk is reached by `memory_search` or not at all, so the words that say so are held here.
 */

import { expect, test } from "bun:test";
import { buildSystemPrompt } from "@/modules/llm/prompt/index.ts";
import { fakeAgent } from "../helpers.ts";

const tool = (name: string) => ({ name, description: "", parameters: {} });

function prompt(tools: string[]): string {
  return buildSystemPrompt({
    agent: fakeAgent(),
    tools: tools.map(tool),
    harness: { approvalRequired: [], approvalAvailable: true, maxToolIterations: 25, commands: [], truncates: false, workspace: { dir: "/w", roots: ["/w"] } },
    gateway: "telegram",
    chatId: "1",
    chatType: "dm",
    sessionId: "s",
    model: "m",
    timezone: "UTC",
    now: new Date("2026-08-19T00:00:00Z"),
  } as never).text;
}

test("an agent that holds memory_search is told it reaches today's talk in other chats, how to list it, and to search before \"I do not recall\"", () => {
  const said = prompt(["memory_write", "memory_search"]);
  expect(said).toContain("`memory_search` reaches older conversations and facts, and today's talk in other chats, not filed yet (an empty query lists it); `memory_read` opens one conversation by its id.");
  expect(said).toContain("search before saying you do not recall");
});

test("an agent that does not hold it is told none of that", () => {
  expect(prompt(["memory_write"])).not.toContain("today's talk in other chats");
});
