/**
 * `memory_read` given a key it does not take (`tools/builtins/memory.ts`, `refuseKeys`). Read with no key it uses, it
 * answered with the agent's own `MEMORY.md` as if nothing were wrong: Nouva called it with `{"id": "live-20048"}`,
 * read its own file for the conversation it asked for, and wrote itself "Wrong param; use conversation." between its
 * steps, which reached the person's chat on WhatsApp and on the dashboard.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createMemoryReadTool } from "@/modules/tools/builtins/memory.ts";
import { GADING_DM, at, household, type Household } from "./fixture.ts";

let h: Household;
beforeEach(async () => {
  h = await household();
});
afterEach(() => h.close());

const OWN = "## How I work\n- The agent's own file, which only a read with no key returns.";
const ctx = () => ({ agentId: "nouva", agentDir: join(h.dir, "agents", "nouva"), sessionId: "s", signal: new AbortController().signal, ...GADING_DM }) as never;

function withOwnFile(): void {
  mkdirSync(join(h.dir, "agents", "nouva"), { recursive: true });
  writeFileSync(join(h.dir, "agents", "nouva", "MEMORY.md"), OWN);
}

describe("memory_read given a key it does not take", () => {
  test("`id` in place of `conversation` is refused, the keys it takes named, and nothing read", async () => {
    withOwnFile();
    h.dm(GADING_DM, "nouva", "the carousel goes out on Friday", "Noted: Friday.", at(9));
    const read = await createMemoryReadTool(h.memory).execute({ id: "live-20048" }, ctx());
    expect(read.isError).toBe(true);
    expect(read.content).toContain("Nothing was read. It does not take `id`.");
    expect(read.content).toContain("It takes `conversation`, `document`, `page`, `related`.");
    expect(read.content).not.toContain("only a read with no key returns");
    expect(read.content).not.toContain("carousel");
  });

  test("a misspelt key and an empty `conversation` are refused the same way", async () => {
    withOwnFile();
    const tool = createMemoryReadTool(h.memory);
    const misspelt = await tool.execute({ conversaton: "2026-09-25-0900-nouva" }, ctx());
    expect([misspelt.isError, misspelt.content.includes("It does not take `conversaton`.")]).toEqual([true, true]);
    const empty = await tool.execute({ conversation: "  " }, ctx());
    expect(empty.isError).toBe(true);
    expect(empty.content).toContain("`conversation` was empty");
    expect(empty.content).not.toContain("only a read with no key returns");
  });

  test("with the archive's own keys too, where a conversation has one", async () => {
    const tool = createMemoryReadTool(h.memory, { between: () => [], timezone: "Asia/Jakarta" });
    const read = await tool.execute({ chat: "x" }, ctx());
    expect(read.content).toContain("It takes `conversation`, `document`, `page`, `related`, `earlier`, `query`.");
  });

  test("a key it takes only beside another, given alone, is refused and points at the search", async () => {
    // Asked for an earlier conversation, an agent read `{"query": "Nouride Dev"}` as a search and was handed its own file.
    withOwnFile();
    const tool = createMemoryReadTool(h.memory, { between: () => [], timezone: "Asia/Jakarta" });
    const query = await tool.execute({ query: "Nouride Dev", related: true }, ctx());
    expect(query.isError).toBe(true);
    expect(query.content).toContain("Nothing was read. `query` is read only with `earlier`, `related` is read only with `conversation`.");
    expect(query.content).toContain("To find a past conversation by what was said in it, `memory_search`, then read it here by its id.");
    expect(query.content).not.toContain("only a read with no key returns");
    const page = await tool.execute({ page: 2 }, ctx());
    expect([page.isError, page.content.includes("`page` is read only with `conversation`")]).toEqual([true, true]);
    // Beside the key it needs, it is read: no refusal.
    const earlier = await tool.execute({ earlier: "1790658397401-1790662000000", query: "carousel" }, ctx());
    expect(earlier.content).not.toContain("Nothing was read.");
  });

  test("no key at all still reads the agent's own MEMORY.md, as its description says; `agents` from the MCP surface is taken", async () => {
    withOwnFile();
    const tool = createMemoryReadTool(h.memory);
    expect(await tool.execute({}, ctx())).toEqual({ content: OWN, isError: false });
    expect(await tool.execute({ agents: ["nouva"] }, ctx())).toEqual({ content: OWN, isError: false });
  });
});
