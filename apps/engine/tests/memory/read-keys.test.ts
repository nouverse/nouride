/**
 * `memory` given a key it does not take, one it takes only beside another, or nothing to do (`tools/builtins/
 * memory-search.ts`, `refuseKeys`). While the read was a tool of its own, a call with no key it used answered with the
 * agent's own `MEMORY.md` as if nothing were wrong: Nouva called it with `{"id": "live-20048"}`, read its own file
 * for the conversation it asked for, and wrote itself "Wrong param; use conversation." between its steps, which
 * reached the person's chat on WhatsApp and on the dashboard. `id` is the key now, and nothing falls through.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createMemoryAnalyzeTool } from "@/modules/tools/builtins/memory-analyze.ts";
import { createMemoryTool } from "@/modules/tools/builtins/memory-search.ts";
import { GADING_DM, at, household, type Household } from "./fixture.ts";

let h: Household;
beforeEach(async () => {
  h = await household();
});
afterEach(() => h.close());

const OWN = "## How I work\n- The agent's own file, which only its own id opens.";
const ctx = () => ({ agentId: "nouva", agentDir: join(h.dir, "agents", "nouva"), sessionId: "s", signal: new AbortController().signal, ...GADING_DM }) as never;
const TAKES = "It takes `query`, `id`, `page`, `related`, `since`, `until`, `people`, `limit`, `agents`, `kind`";

function withOwnFile(): void {
  mkdirSync(join(h.dir, "agents", "nouva"), { recursive: true });
  writeFileSync(join(h.dir, "agents", "nouva", "MEMORY.md"), OWN);
}

describe("memory given a key it does not take", () => {
  test("the read's old key in place of `id` is refused, the keys it takes named, and nothing read", async () => {
    withOwnFile();
    h.dm(GADING_DM, "nouva", "the carousel goes out on Friday", "Noted: Friday.", at(9));
    const read = await createMemoryTool(h.memory).execute({ conversation: "live-20048" }, ctx());
    expect(read.isError).toBe(true);
    expect(read.content).toBe(`Nothing was read. It does not take \`conversation\`. ${TAKES}.`);
    expect(read.metadata).toEqual({ refused: "keys", unknown: ["conversation"] });
  });

  test("a misspelt key beside a real one is refused the same way, not searched without it", async () => {
    h.dm(GADING_DM, "nouva", "the carousel goes out on Friday", "Noted: Friday.", at(9));
    const misspelt = await createMemoryTool(h.memory).execute({ query: "carousel", sinse: "2026-09-01" }, ctx());
    expect([misspelt.isError, misspelt.content.includes("It does not take `sinse`.")]).toEqual([true, true]);
    expect(misspelt.content).not.toContain("Friday");
  });

  test("with the archive's own key too, where a conversation has one", async () => {
    const tool = createMemoryTool(h.memory, { between: () => [], timezone: "Asia/Jakarta" });
    const read = await tool.execute({ chat: "x" }, ctx());
    expect(read.content).toContain(`${TAKES}, \`earlier\`.`);
  });

  test("a key it takes only beside `id`, given without it, is refused", async () => {
    const tool = createMemoryTool(h.memory, { between: () => [], timezone: "Asia/Jakarta" });
    const related = await tool.execute({ query: "Nouride Dev", related: true }, ctx());
    expect(related.isError).toBe(true);
    expect(related.content).toContain("Nothing was read. `related` is read only with `id`.");
    const page = await tool.execute({ page: 2 }, ctx());
    expect([page.isError, page.content.includes("`page` is read only with `id`")]).toEqual([true, true]);
    // An `id` sent empty is no id: a model that fills every key sends it so.
    expect((await tool.execute({ id: " ", page: 2 }, ctx())).content).toContain("`page` is read only with `id`");
    // Beside the key it needs, it is read: no refusal.
    const earlier = await tool.execute({ earlier: "1790658397401-1790662000000", query: "carousel" }, ctx());
    expect(earlier.content).not.toContain("Nothing was read.");
  });

  test("a `limit` sent as 0 is one left out, here and where memory is counted: not the one best hit alone", async () => {
    const asked: unknown[] = [];
    const spy = { search: async (_: unknown, request: unknown) => (asked.push(request), []), analyze: async (_: unknown, request: unknown) => (asked.push(request), { rows: [] }) } as never;
    await createMemoryTool(spy).execute({ query: "carousel", limit: 0 }, ctx());
    await createMemoryAnalyzeTool(spy).execute({ intent: "top", field: "tags", limit: 0 }, ctx());
    expect(asked).toEqual([{ query: "carousel" }, { intent: "top", field: "tags" }]);
  });

  test("a search and something to open in one call is refused: one answers a question the other did not ask", async () => {
    h.dm(GADING_DM, "nouva", "the carousel goes out on Friday", "Noted: Friday.", at(9));
    const both = await createMemoryTool(h.memory).execute({ query: "carousel", id: "2026-09-25-0900-nouva" }, ctx());
    expect(both.isError).toBe(true);
    expect(both.content).toContain("`query` searches and `id` opens one thing whole: send one of the two");
    // The key not used, sent empty, is not a second ask.
    expect((await createMemoryTool(h.memory).execute({ query: "carousel", id: "" }, ctx())).isError).toBe(false);
  });

  test("no key at all is refused, saying what each does: it reads nothing in place of what was meant", async () => {
    withOwnFile();
    const tool = createMemoryTool(h.memory);
    const nothing = await tool.execute({}, ctx());
    expect(nothing).toMatchObject({ isError: true, content: `Nothing was read: \`query\` searches, and \`id\` opens what a search found. ${TAKES}.` });
    expect((await tool.execute({ agents: ["nouva"] }, ctx())).isError).toBe(true);
  });

  test("the agent's own MEMORY.md is opened by its own id; `agents` from the MCP surface is taken beside it", async () => {
    withOwnFile();
    const tool = createMemoryTool(h.memory);
    expect(await tool.execute({ id: "MEMORY.md" }, ctx())).toEqual({ content: OWN, isError: false });
    expect(await tool.execute({ id: "MEMORY.md", agents: ["nouva"] }, ctx())).toEqual({ content: OWN, isError: false });
  });
});
