/**
 * Every word is found and read back from memory's archive (`archive-search.ts`, `reading.ts`): however old, never cut
 * into an episode, as long as it was, and only where the chat asking may see it.
 *
 * An agent could not find a talk of the day before: it was found, and printed by its first line ("Release test, please
 * ignore after: …"), so it was passed over. A talk never cut was gone with the turn log after thirty days, and a
 * message over 6,000 characters had lost its middle in the only copy left.
 */

import { afterEach, beforeEach, expect, test } from "bun:test";
import { join } from "node:path";
import { createMemoryReadTool } from "@/modules/tools/builtins/memory.ts";
import { createMemorySearchTool } from "@/modules/tools/builtins/memory-search.ts";
import { FAMILY, GADING_DM, at, household, speaker, type Household } from "./fixture.ts";

let h: Household;
beforeEach(async () => {
  h = await household();
});
afterEach(() => h.close());

/** The same person's direct chat with another agent: where a search from elsewhere is asked. */
const ELSEWHERE = { ...GADING_DM, gatewayId: "telegram:nix" };
const ctx = (where: typeof GADING_DM, agentId: string) => ({ agentId, agentDir: join(h.dir, "agents", agentId), sessionId: "s", signal: new AbortController().signal, ...where }) as never;

test("a direct chat never cut, forty days old, is found by a word said in its middle, with the line, and read whole", async () => {
  h.config.memory.pass = false;
  h.dm(GADING_DM, "nouva", "Release test, please ignore after: the build is 0.8.57\nthe carousel goes out on Friday\nthat is all", "Noted: Friday.", at(1, 12, 3));
  h.clock.now = at(9, 0, 3) + 40 * 86_400_000;

  const found = await h.memory.search(speaker(ELSEWHERE, "nix"), { query: "carousel" });
  expect(found).toHaveLength(1);
  const hit = found[0]!;
  expect(hit.kind === "episode" && hit.lines).toEqual([{ time: "01:12", speaker: "Gading", text: "the carousel goes out on Friday" }]);

  const said = (await createMemorySearchTool(h.memory).execute({ query: "carousel" }, ctx(ELSEWHERE, "nix"))).content;
  expect(said).toContain("Talk not filed in a conversation yet, with the lines your words are in: `memory_read` one for the whole of it:");
  expect(said).toMatch(/^- \[nouva's conversation\] 2026-09-03 01:12 · a direct chat · with gading ⟨live-\d+⟩\n {4}01:12 · Gading: the carousel goes out on Friday$/m);

  const id = hit.kind === "episode" ? hit.episode.id : "";
  const read = (await createMemoryReadTool(h.memory).execute({ conversation: id }, ctx(ELSEWHERE, "nix"))).content;
  expect(read).toContain("All 2 messages.");
  expect(read).toContain("01:12 · Gading\nRelease test, please ignore after: the build is 0.8.57\nthe carousel goes out on Friday\nthat is all\n\n01:12 · nouva\nNoted: Friday.");
});

test("a message of 20,000 characters is read back whole, on one page", async () => {
  const long = `head ${"x".repeat(9_990)} needle ${"y".repeat(9_990)} tail`;
  h.dm(GADING_DM, "nouva", long, "Read it.", at(9));
  await h.memory.cutAll();
  const read = await h.memory.read(speaker(GADING_DM), "2026-09-25-0900-nouva");
  expect("page" in read && read.page.text).toBe(`09:00 · Gading\n${long}\n\n09:00 · nouva\nRead it.`);
  // And found by the word in its middle, the line cut around where it is.
  const found = await h.memory.search(speaker(GADING_DM), { query: "needle" });
  expect(found[0]!.kind === "episode" && found[0]!.lines?.[0]?.text).toMatch(/^…x+ needle y+…$/);
});

test("a long conversation is read in pages of whole messages, each naming the next, and together they are all of it", async () => {
  for (let n = 0; n < 30; n += 1) h.dm(GADING_DM, "nouva", `question ${n} ${"q".repeat(1_500)}`, `answer ${n}`, at(9, n));
  await h.memory.cutAll();
  const tool = createMemoryReadTool(h.memory);
  const first = (await tool.execute({ conversation: "2026-09-25-0900-nouva" }, ctx(GADING_DM, "nouva"))).content;
  expect(first).toMatch(/^Messages 1 to \d+ of 60, page 1 of 2\. The next: memory_read with conversation "2026-09-25-0900-nouva" and page 2\.$/m);
  const pages = await Promise.all([1, 2].map(async (page) => await h.memory.read(speaker(GADING_DM), "2026-09-25-0900-nouva", page)));
  const text = pages.map((one) => ("page" in one ? one.page.text : "")).join("\n\n");
  for (let n = 0; n < 30; n += 1) expect(text.split(`question ${n} `)).toHaveLength(2);
  expect(pages.every((one) => "page" in one && one.page.text.length <= 24_000)).toBe(true);
  expect(await h.memory.read(speaker(GADING_DM), "2026-09-25-0900-nouva", 3)).toMatchObject({ refused: expect.stringContaining("has no page 3") });
});

test("a group never finds or reads a direct chat's words; the direct chat's person does, from elsewhere", async () => {
  h.dm(GADING_DM, "nouva", "my blood test came back fine", "Good to hear.", at(9));
  h.group(FAMILY, "@nouva lampu teras?", at(10), { agentId: "nouva", text: "Jam 22:00." });
  expect(await h.memory.search(speaker(FAMILY), { query: "blood" })).toEqual([]);
  const mine = await h.memory.search(speaker(ELSEWHERE, "nix"), { query: "blood" });
  expect(mine).toHaveLength(1);
  const id = mine[0]!.kind === "episode" ? mine[0]!.episode.id : "";
  expect(await h.memory.read(speaker(FAMILY), id)).toMatchObject({ refused: expect.stringContaining("that this chat may see") });
  // Cut into an episode, the same.
  await h.memory.cutAll();
  expect(await h.memory.search(speaker(FAMILY), { query: "blood" })).toEqual([]);
  expect(await h.memory.read(speaker(FAMILY), "2026-09-25-0900-nouva")).toMatchObject({ refused: expect.any(String) });
  expect(await h.memory.read(speaker(FAMILY), id)).toMatchObject({ refused: expect.any(String) });
  // And the id it was found by, before the cut, opens the episode it became.
  expect(await h.memory.read(speaker(ELSEWHERE, "nix"), id)).toMatchObject({ episode: { id: "2026-09-25-0900-nouva" } });
});

test("a conversation a person deletes from memory leaves the archive with it: not found, not read", async () => {
  h.dm(GADING_DM, "nouva", "the spare key is under the blue pot", "Noted.", at(9));
  await h.memory.cutAll();
  expect(await h.memory.search(speaker(GADING_DM), { query: "spare key" })).toHaveLength(1);
  await h.memory.deleteEpisode("2026-09-25-0900-nouva");
  expect(await h.memory.search(speaker(GADING_DM), { query: "spare key" })).toEqual([]);
  expect(h.db.prepare<{ n: number }>("SELECT COUNT(*) AS n FROM memory_messages").get()?.n).toBe(0);
});

test("a conversation deleted before it was cut leaves the archive; one already cut is memory's, and stays", async () => {
  h.dm(GADING_DM, "nouva", "the old router password is on the fridge", "Noted.", at(9));
  await h.memory.cutAll();
  h.dm(GADING_DM, "nouva", "and the new one is in the drawer", "Noted too.", at(10));
  expect(h.memory.forgetTalk(GADING_DM.gatewayId, GADING_DM.chatId)).toBe(2);
  expect(await h.memory.search(speaker(GADING_DM), { query: "drawer" })).toEqual([]);
  expect(await h.memory.search(speaker(GADING_DM), { query: "fridge" })).toHaveLength(1);
});

test("the local day's end cuts every chat's talk of the days before, once, with no model, and leaves today's", async () => {
  h.config.memory.pass = false;
  h.dm(GADING_DM, "nouva", "yesterday's question", "Yesterday's answer.", at(21, 0, 24));
  h.dm(GADING_DM, "nouva", "today's question", "Today's answer.", at(8, 0, 25));
  h.clock.now = at(9, 0, 25);
  expect(await h.memory.cutDays()).toBe(1);
  expect(await h.memory.cutDays()).toBe(0);
  expect(h.memory.episodes({}, 10).map((episode) => episode.id)).toEqual(["2026-09-24-2100-nouva"]);
  // Today's is still talk in no episode, found all the same.
  const found = await h.memory.search(speaker(ELSEWHERE, "nix"), { query: "today" });
  expect(found.map((hit) => hit.kind === "episode" && hit.unfiled !== undefined)).toEqual([true]);
  // The next day, today's becomes its own.
  h.clock.now = at(0, 5, 26);
  expect(await h.memory.cutDays()).toBe(1);
});
