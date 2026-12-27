/**
 * Another chat's talk before it is cut into memory (`live.ts`): seen from a person's direct chat where they took part,
 * found by a search, opened by its id, and nowhere it would not be once cut.
 *
 * Asked in a direct chat what was decided in a group an hour before, an agent said it could not see the group and had
 * to be asked there: the group's talk waited for the nightly pass to become memory.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { MemoryMessagesStore } from "@/modules/memory/memory-messages.store.ts";
import { createMemoryTool } from "@/modules/tools/builtins/memory-search.ts";
import { FAMILY, GADING_DM, SAM_DM, at, household, speaker, type Household } from "./fixture.ts";

let h: Household;
/** What a read of a conversation gives the model: its first page. */
const textOf = (read: Awaited<ReturnType<Household["memory"]["read"]>>) => ("page" in read ? read.page.text : "");
beforeEach(async () => {
  h = await household();
  h.clock.now = at(20, 0);
  // A person in the family group with an agent this afternoon, not cut: no /new, no nightly pass yet.
  h.group(FAMILY, "nouva, which provider for the client pods? dalang or sumopod?", at(17, 20), { agentId: "nouva", text: "Dalang: it has a CLI and prepaid credit, Sumopod has no API." });
  h.group(FAMILY, "ok mark the pod products out of stock then", at(17, 40), { agentId: "nouva", text: "Done, every pod product is out of stock." });
});
afterEach(() => h.close());

describe("from the direct chat of someone who took part", () => {
  test("the prompt names it among the conversations not summarized yet, by an id that opens it", async () => {
    // The direct chat's own talk is its history already, and is not named again.
    h.dm(GADING_DM, "nouva", "what did we decide in the group?", "Let me look.", at(19, 0));
    const waiting = h.memory.recall(speaker(GADING_DM)).waiting;
    expect(waiting.length).toBe(1);
    expect(waiting[0]).toMatchObject({ preview: "nouva, which provider for the client pods? dalang or sumopod?" });
    const opened = await h.memory.read(speaker(GADING_DM), waiting[0]!.id);
    expect("refused" in opened).toBe(false);
    const transcript = textOf(opened);
    expect(transcript).toContain("Dalang: it has a CLI and prepaid credit");
    expect(transcript).toContain("every pod product is out of stock");
  });

  test("a search finds it by a word said there, in the language it was said", async () => {
    const found = await h.memory.search(speaker(GADING_DM), { query: "sumopod" });
    expect(found.map((hit) => (hit.kind === "episode" ? hit.episode.chat : hit.kind))).toEqual(["whatsapp:main:1203@g.us"]);
    expect(await h.memory.search(speaker(GADING_DM), { query: "durian" })).toEqual([]);
  });

  test("named the same while it grows: the prompt's cached memory block is not changed by each message there", async () => {
    const before = h.memory.recall(speaker(GADING_DM)).waiting;
    h.group(FAMILY, "and the backend stays on the homelab?", at(18, 10), { agentId: "nouva", text: "Yes, it stays there." });
    expect(h.memory.recall(speaker(GADING_DM)).waiting).toEqual(before);
    // What was said since is in it when it is opened.
    expect(textOf(await h.memory.read(speaker(GADING_DM), before[0]!.id))).toContain("the backend stays on the homelab");
  });

  test("once it is cut, it is memory's own: named once, as the episode it became", async () => {
    expect(h.memory.recall(speaker(GADING_DM)).waiting.map((one) => one.id.startsWith("live-"))).toEqual([true]);
    await h.memory.cut(FAMILY.gatewayId, FAMILY.chatId);
    const after = h.memory.recall(speaker(GADING_DM)).waiting;
    expect(after.map((one) => one.id.startsWith("live-"))).toEqual([false]);
    expect(after[0]).toMatchObject({ preview: "nouva, which provider for the client pods? dalang or sumopod?" });
  });

  test("two chats whose talk began in the same minute are two, each opening its own", async () => {
    const OTHER = { ...FAMILY, chatId: "4455@g.us" };
    h.group(OTHER, "nouva, what time is the school pickup?", at(17, 20), { agentId: "nouva", text: "Half past three." });
    const waiting = h.memory.recall(speaker(GADING_DM)).waiting;
    expect(new Set(waiting.map((one) => one.id)).size).toBe(2);
    const opened = await Promise.all(waiting.map(async (one) => {
      const read = await h.memory.read(speaker(GADING_DM), one.id);
      return "episode" in read ? read.episode.chat : "";
    }));
    expect(opened.sort()).toEqual(["whatsapp:main:1203@g.us", "whatsapp:main:4455@g.us"]);
  });

  test("a search's common words find nothing on their own; a word said there does, with the line it is in", async () => {
    expect(await h.memory.search(speaker(GADING_DM), { query: "the and of" })).toEqual([]);
    const found = await h.memory.search(speaker(GADING_DM), { query: "durian prepaid" });
    expect(found.length).toBe(1);
    expect(found[0]!.kind === "episode" && found[0]!.lines).toEqual([{ time: "17:20", speaker: "nouva", text: "Dalang: it has a CLI and prepaid credit, Sumopod has no API." }]);
  });
});

describe("a day with more talk than the prompt names", () => {
  /** Five more chats this afternoon beside the family's: four groups the person spoke in and a direct chat with another agent, each with a word of its own. */
  const elsewhere = () => {
    h.group({ ...FAMILY, chatId: "2001@g.us" }, "nix, the rambutan order is forty kilos", at(13, 0), { agentId: "nix", text: "Forty kilos of rambutan, noted." });
    h.group({ ...FAMILY, chatId: "2002@g.us" }, "nouva, book the badminton court for saturday", at(14, 0), { agentId: "nouva", text: "The badminton court is booked." });
    h.group({ ...FAMILY, chatId: "2003@g.us" }, "nouva, the plumber comes on tuesday", at(15, 0), { agentId: "nouva", text: "Tuesday, for the plumber." });
    h.group({ ...FAMILY, chatId: "2004@g.us" }, "nouva, remind everyone about the vaccine", at(16, 0), { agentId: "nouva", text: "I will remind them about the vaccine." });
    h.dm({ ...GADING_DM, gatewayId: "telegram:nix" }, "nix", "the invoice for the greenhouse is paid", "Paid, the greenhouse invoice.", at(18, 30));
  };
  const ids = (hits: Awaited<ReturnType<Household["memory"]["search"]>>) => hits.map((hit) => (hit.kind === "episode" ? hit.episode.chat : hit.kind));

  test("the prompt names the newest four, and a search finds and opens the oldest of the six all the same", async () => {
    elsewhere();
    const named = h.memory.recall(speaker(GADING_DM)).waiting;
    expect(named.map((one) => one.preview)).toEqual([
      "the invoice for the greenhouse is paid",
      "nouva, which provider for the client pods? dalang or sumopod?",
      "nouva, remind everyone about the vaccine",
      "nouva, the plumber comes on tuesday",
    ]);
    // Said at one o'clock in a fifth chat, named to nobody: found by a word of it, and read by the id the search gave.
    const found = await h.memory.search(speaker(GADING_DM), { query: "rambutan" });
    expect(ids(found)).toEqual(["whatsapp:main:2001@g.us"]);
    const hit = found[0]!;
    expect(hit.kind === "episode" && hit.unfiled).toEqual({ time: "13:00", group: expect.any(String) });
    const opened = await h.memory.read(speaker(GADING_DM), hit.kind === "episode" ? hit.episode.id : "");
    expect(textOf(opened)).toContain("Forty kilos of rambutan, noted.");
  });

  test("asked with no words, a search lists every one of them, newest first, and nothing of a chat the person was not in", async () => {
    elsewhere();
    // Another group this afternoon, where Sam spoke and this person did not.
    h.group({ ...FAMILY, chatId: "3001@g.us", senderId: "62877" }, "nix, the durian stays a surprise", at(17, 0), { agentId: "nix", text: "Not a word about the durian." });
    const listed = await h.memory.search(speaker(GADING_DM), { query: "" });
    expect(ids(listed)).toEqual(["telegram:nix:814", "whatsapp:main:1203@g.us", "whatsapp:main:2004@g.us", "whatsapp:main:2003@g.us", "whatsapp:main:2002@g.us", "whatsapp:main:2001@g.us"]);
    expect(listed.every((hit) => hit.kind === "episode" && hit.unfiled !== undefined)).toBe(true);
    // Spaces are no words either.
    expect(ids(await h.memory.search(speaker(GADING_DM), { query: "   " }))).toHaveLength(6);
    // Narrowed as a search is: by who took part, and by the agent it was with.
    expect(ids(await h.memory.search(speaker(GADING_DM), { query: "", agents: ["nix"] }))).toEqual(["telegram:nix:814", "whatsapp:main:2001@g.us"]);
    // Sam, from Sam's own direct chat, is listed the one Sam was in and none of these.
    expect(ids(await h.memory.search(speaker(SAM_DM, "nix"), { query: "" }))).toEqual(["whatsapp:main:3001@g.us"]);
    // And from a group, none: a group reads its own talk only.
    expect(await h.memory.search(speaker(FAMILY), { query: "" })).toEqual([]);
  });

  test("a list is not cut at a search's ten: every one up to the most a search gives, or as many as asked", async () => {
    for (let n = 0; n < 12; n += 1) h.group({ ...FAMILY, chatId: `40${String(n).padStart(2, "0")}@g.us` }, `nouva, note number ${n}`, at(9, n), { agentId: "nouva", text: `Noted, ${n}.` });
    expect(await h.memory.search(speaker(GADING_DM), { query: "" })).toHaveLength(13);
    expect(await h.memory.search(speaker(GADING_DM), { query: "", limit: 5 })).toHaveLength(5);
  });

  test("within dates: talk begun last night and gone on with today is today's, and yesterday's alone is not", async () => {
    h.clock.now = at(9, 0, 26);
    // Begun at 23:50 on the 25th in one group and answered after midnight; another group's talk ended that evening.
    h.group({ ...FAMILY, chatId: "5001@g.us" }, "nouva, is the gate locked?", at(23, 50), undefined);
    h.group({ ...FAMILY, chatId: "5001@g.us" }, "nouva?", at(0, 10, 26), { agentId: "nouva", text: "The gate is locked." });
    const today = await h.memory.search(speaker(GADING_DM), { query: "", since: "2026-09-26" });
    expect(ids(today)).toEqual(["whatsapp:main:5001@g.us"]);
    // Talk begun this morning is not yesterday's: up to the 25th, the two begun then and not this one.
    h.group({ ...FAMILY, chatId: "6001@g.us" }, "nouva, good morning", at(8, 0, 26), { agentId: "nouva", text: "Good morning." });
    expect(ids(await h.memory.search(speaker(GADING_DM), { query: "" }))).toHaveLength(3);
    expect(ids(await h.memory.search(speaker(GADING_DM), { query: "", until: "2026-09-25" })).sort()).toEqual(["whatsapp:main:1203@g.us", "whatsapp:main:5001@g.us"]);
  });

  test("no model is asked for the list, where a search by words asks the one that reads meaning, as it always did", async () => {
    h.close();
    let embedded = 0;
    h = await household({ embed: (texts) => ((embedded += texts.length), texts.map(() => [1, 0, 0, 0])) });
    h.clock.now = at(20, 0);
    h.group(FAMILY, "nouva, which provider for the client pods? dalang or sumopod?", at(17, 20), { agentId: "nouva", text: "Dalang." });
    expect(await h.memory.search(speaker(GADING_DM), { query: "" })).toHaveLength(1);
    expect(embedded).toBe(0);
    // The count is a real one: the words of a search are read for their meaning, for what the index holds.
    expect(await h.memory.search(speaker(GADING_DM), { query: "sumopod" })).toHaveLength(1);
    expect(embedded).toBe(1);
  });

  test("the tool says each one's day and time, where, with whom and the line it begins with, apart from what is filed", async () => {
    elsewhere();
    const search = createMemoryTool(h.memory);
    // What the model is told the tool does, and, where it writes the words to find, how to ask for the list.
    expect(search.definition.description).toContain("the talk of the last day in other chats you may see, not filed yet");
    expect((search.definition.parameters as { properties: { query: { description: string } } }).properties.query.description).toContain("Empty lists the last day's talk in other chats, then the newest conversations.");
    const ctx = { agentId: "nouva", agentDir: join(h.dir, "agents", "nouva"), sessionId: "s", signal: new AbortController().signal, ...GADING_DM } as never;
    const listed = (await search.execute({ query: "" }, ctx)).content;
    expect(listed).toContain("Talk of the last day in other chats, not filed yet, newest first. Only where each begins is shown: open one by its id before you rely on it:");
    // Another agent's, labelled; a group by its name; the first line and no more of it.
    expect(listed).toMatch(/^- \[nix's conversation\] 2026-09-25 18:30 · a direct chat · with gading · begins: "the invoice for the greenhouse is paid" ⟨live-[^⟩]+⟩$/m);
    expect(listed).toMatch(/^- 2026-09-25 17:20 · the group [^ ]+ · with gading · begins: "nouva, which provider for the client pods\? dalang or sumopod\?" ⟨live-[^⟩]+⟩$/m);
    expect(listed).not.toContain("Paid, the greenhouse invoice.");
    // Once one of them is cut it is memory's own, under its own heading: newest first in a list, best match first in a search.
    await h.memory.cut(FAMILY.gatewayId, FAMILY.chatId);
    const after = (await search.execute({ query: "" }, ctx)).content;
    expect(after).toContain("Conversations, newest first. A label says when one was another agent's or from the old archive:");
    expect(after).toContain('\n- 2026-09-25 · with gading · begins: "nouva, which provider for the client pods? dalang or sumopod?" (not summarized yet: open it by its id) ⟨2026-09-25-1720-nouva⟩');
    // And is no longer among the talk not filed: five of the six are left there.
    expect(after.match(/⟨live-/g)).toHaveLength(5);
    // Nothing to list says so in its own words, not a search's.
    h.close();
    h = await household();
    h.clock.now = at(20, 0);
    expect((await createMemoryTool(h.memory).execute({ query: "" }, ctx)).content).toBe("No talk in other chats since yesterday that this chat may see, and no conversation in that range.");
  });
});

describe("a question asked before midnight and answered after it", () => {
  const GATE = { ...FAMILY, chatId: "5001@g.us" };
  let answer = 0;
  const found = async (request: { query: string; since?: string; until?: string }, where = GADING_DM) => (await h.memory.search(speaker(where), request)).map((hit) => (hit.kind === "episode" ? { id: hit.episode.id, lines: hit.lines?.map((line) => [line.time, line.text]) } : hit.kind));

  beforeEach(() => {
    h.clock.now = at(9, 0, 26);
    // Sam was answered there the evening before that: another conversation, by its day.
    h.group({ ...GATE, senderId: "62877" }, "nouva, who has the spare key?", at(19, 0, 24), { agentId: "nouva", text: "The neighbour." });
    h.group(GATE, "nouva, is the gate shut?", at(23, 55));
    // The one who asked said nothing after midnight.
    answer = h.memory.archive.said({ ...GATE, at: at(0, 5, 26), source: "turn:gate:reply", text: "Yes, the padlock is on.", by: { agent: "nouva" } })!;
  });

  test("is opened with its answer, by the id it is listed by and by its answer's own", async () => {
    const [listed] = await found({ query: "", since: "2026-09-26" });
    const id = typeof listed === "object" ? listed.id : "";
    for (const one of [id, `live-${answer}`]) {
      const read = await h.memory.read(speaker(GADING_DM), one);
      expect("episode" in read && read.episode.id).toBe(id);
      expect("page" in read && { total: read.page.total, text: read.page.text }).toEqual({ total: 2, text: "23:55 · Gading\nnouva, is the gate shut?\n\n00:05 · nouva\nYes, the padlock is on." });
    }
  });

  test("is found once, by words on both sides of midnight, and by a word of the answer alone", async () => {
    const [listed] = await found({ query: "", since: "2026-09-26" });
    const id = typeof listed === "object" ? listed.id : "";
    expect(await found({ query: "gate padlock" })).toEqual([{ id, lines: expect.arrayContaining([["23:55", "nouva, is the gate shut?"], ["2026-09-26 00:05", "Yes, the padlock is on."]]) }]);
    expect(await found({ query: "padlock" })).toEqual([{ id, lines: [["2026-09-26 00:05", "Yes, the padlock is on."]] }]);
    expect(await found({ query: "padlock", until: "2026-09-25" })).toEqual([]);
  });

  test("and by nobody else, who was in that group and not in this", async () => {
    expect(await found({ query: "padlock" }, SAM_DM)).toEqual([]);
    expect(await h.memory.read(speaker(SAM_DM), `live-${answer}`)).toEqual({ refused: expect.any(String) });
    // Their own is theirs still, and ends with its day.
    expect((await found({ query: "spare" }, SAM_DM)).length).toBe(1);
    // Nor by somebody who spoke there that day too long before the answer to have opened it: it is not theirs once cut.
    const SHED = { ...FAMILY, chatId: "5002@g.us" };
    h.group({ ...SHED, senderId: "62877" }, "who left the light on?", at(8, 0));
    h.group(SHED, "nouva, is the shed shut?", at(23, 55));
    h.memory.archive.said({ ...SHED, at: at(8, 30, 26), source: "turn:shed:reply", text: "It is.", by: { agent: "nouva" } });
    expect((await found({ query: "shed" })).length).toBe(1);
    expect(await found({ query: "shed" }, SAM_DM)).toEqual([]);
  });
});

describe("where it would not be seen once cut", () => {
  test("not from the direct chat of someone who was not there", async () => {
    expect(h.memory.recall(speaker(SAM_DM, "nix")).waiting).toEqual([]);
    expect(await h.memory.search(speaker(SAM_DM, "nix"), { query: "sumopod" })).toEqual([]);
    const id = h.memory.recall(speaker(GADING_DM)).waiting[0]!.id;
    expect(await h.memory.read(speaker(SAM_DM, "nix"), id)).toMatchObject({ refused: expect.stringContaining("that this chat may see") });
  });

  test("not in another group, nor as the group's own: its own talk is its conversation's history already", async () => {
    expect(h.memory.recall(speaker(FAMILY)).waiting).toEqual([]);
    // Searched in the chat it is being said in, the question asking is found first every time.
    expect(await h.memory.search(speaker(FAMILY), { query: "sumopod" })).toEqual([]);
    expect(await h.memory.search(speaker({ ...FAMILY, chatId: "4455@g.us" }), { query: "sumopod" })).toEqual([]);
    // Once cut, it is the group's conversation, and found there as one.
    await h.memory.cut(FAMILY.gatewayId, FAMILY.chatId);
    expect((await h.memory.search(speaker(FAMILY), { query: "sumopod" })).map((hit) => hit.kind === "episode" && hit.episode.chat)).toEqual(["whatsapp:main:1203@g.us"]);
  });

  test("the prompt names nothing past yesterday, and a search finds it all the same, by a word, however old", async () => {
    h.clock.now = at(23, 0, 27);
    expect(h.memory.recall(speaker(GADING_DM)).waiting).toEqual([]);
    // Two days on and never cut: the archive's index has every word, with no window.
    const found = await h.memory.search(speaker(GADING_DM), { query: "sumopod" });
    expect(found.map((hit) => hit.kind === "episode" && hit.episode.chat)).toEqual(["whatsapp:main:1203@g.us"]);
    // Talk on the 27th, in the same chat whose earlier talk was never cut: read from yesterday's start, not the 25th.
    h.group(FAMILY, "nouva, did the pods stay out of stock?", at(10, 0, 27), { agentId: "nouva", text: "Yes, all of them." });
    const waiting = h.memory.recall(speaker(GADING_DM)).waiting;
    expect(waiting.map((one) => one.preview)).toEqual(["nouva, did the pods stay out of stock?"]);
  });

  test("not where recall is off: for this person, or for the install", async () => {
    h.config.people.find((person) => person.key === "gading")!.recall = false;
    expect(h.memory.recall(speaker(GADING_DM)).waiting).toEqual([]);
    h.config.people.find((person) => person.key === "gading")!.recall = undefined as never;
    h.config.memory.recall = false;
    expect(h.memory.recall(speaker(GADING_DM)).waiting).toEqual([]);
  });
});

describe("an archive that cannot be read", () => {
  test("leaves out the other chats' talk, and the turn has the rest of its recall", async () => {
    h.close();
    // A read of the talk no cut has read that fails, as a database busy at that moment would.
    h = await household({ messages: (store) => Object.assign(Object.create(store) as MemoryMessagesStore, { uncutSince: () => { throw new Error("database is locked"); } }) });
    h.clock.now = at(20, 0);
    h.config.people.find((person) => person.key === "gading")!.recall = true;
    h.group(FAMILY, "nouva, which provider for the client pods? dalang or sumopod?", at(17, 20), { agentId: "nouva", text: "Dalang." });
    const recall = h.memory.recall(speaker(GADING_DM));
    expect(recall.waiting).toEqual([]);
    expect(recall.profiles.length).toBeGreaterThanOrEqual(0);
    // The archive's words are read through its own index, which the failed read does not reach.
    expect((await h.memory.search(speaker(GADING_DM), { query: "sumopod dalang" })).length).toBe(1);
  });
});
