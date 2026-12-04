/**
 * Cutting twice cuts once. A cut files the archive's rows no cut has read, and marks each one read: a row is in one
 * episode or in none, never two. Before the archive a cut started where the chat's latest episode ended, and a cursor
 * that fell behind (a crash, a restore, `/new` while the nightly pass cut) filed the same conversation again as `…-2`,
 * at a model call a copy. A crash between an episode's file and its rows' mark is mended by the next cut, which files
 * those rows into the episode that spans them (`adopt.ts`).
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { withoutStaleOpening, type Entry } from "@/modules/memory/cut.ts";
import { MemoryMessagesStore } from "@/modules/memory/memory-messages.store.ts";
import { FAMILY, GADING_DM, at, household, type Household } from "./fixture.ts";

let h: Household;

beforeEach(async () => {
  h = await household();
});

afterEach(() => h.close());

const ids = () => h.memory.episodes({}, 100).map((episode) => episode.id).sort();
const transcripts = async () => (await Promise.all(ids().map(async (id) => (await h.memory.episode(id))?.episode.transcript ?? ""))).join("\n");
const once = async (line: string) => (await transcripts()).split(line).length - 1;

describe("a mission's conversation", () => {
  test("is never cut: it is a work log, and the mission files what lasts of it once, from its report (0.8.0)", async () => {
    const mission = { gatewayId: "web:mission", chatId: "msn_0123456789abcdef0123", senderId: GADING_DM.senderId, chatType: "dm" as const };
    h.dm(mission, "nouva", "MISSION msn_0123 — turn 1", "Planned.", at(9));
    expect(await h.memory.cut(mission.gatewayId, mission.chatId)).toBe(0);
    expect(ids()).toEqual([]);
  });
});

describe("a cut that runs again", () => {
  test("starts where the chat's latest episode ends, and files nothing twice", async () => {
    h.dm(GADING_DM, "nouva", "Nouride bisa di android lawas?", "Bisa, pakai Termux.", at(9));
    expect(await h.memory.cutAll()).toBe(1);
    expect(await h.memory.cutAll()).toBe(0);

    h.dm(GADING_DM, "nouva", "Kalau RAM 2GB?", "Masih bisa.", at(10));
    expect(await h.memory.cutAll()).toBe(1);
    expect(await h.memory.cut(GADING_DM.gatewayId, GADING_DM.chatId)).toBe(0);
    expect(ids()).toEqual(["2026-09-25-0900-nouva", "2026-09-25-1000-nouva"]);
  });

  test("a clock set back cuts nothing a second time — not until it passes where the chat was cut", async () => {
    h.dm(GADING_DM, "nouva", "Nouride bisa di android lawas?", "Bisa, pakai Termux.", at(9));
    h.dm(GADING_DM, "nouva", "Kalau RAM 2GB?", "Masih bisa.", at(10));
    h.clock.now = at(11);
    expect(await h.memory.cutAll()).toBe(1);
    // A box with no clock of its own, started before it has the time: 09:30, before the episode just cut ends. The
    // vault's end is the only thing that says this chat was cut; taken for a hand edit, the cut started from nothing.
    h.clock.now = at(9, 30);
    expect(await h.memory.cutAll()).toBe(0);
    h.clock.now = at(12);
    h.dm(GADING_DM, "nouva", "Pakai SD card 32GB cukup?", "Cukup.", at(11, 30));
    expect(await h.memory.cutAll()).toBe(1);
    expect(ids()).toEqual(["2026-09-25-0900-nouva", "2026-09-25-1130-nouva"]);
  });

  test("an episode's last line, later in its second than its `ended` says, is not cut again", async () => {
    // `ended` is written to the second: a cut from it alone read a line said 600 ms into that second back out of the room log.
    h.group(FAMILY, "@nouva lampu teras jam berapa?", at(13, 0), { agentId: "nouva", text: "Jam 22:00." });
    h.group(FAMILY, "Makasih ya", at(13, 1) + 600);
    h.clock.now = at(13, 30);
    expect(await h.memory.cutAll()).toBe(1);
    h.group(FAMILY, "@nouva besok hujan?", at(15, 0), { agentId: "nouva", text: "Cerah berawan." });
    h.clock.now = at(15, 30);
    expect(await h.memory.cutAll()).toBe(1);
    expect(await once("Makasih ya")).toBe(1);
  });

  test("an answer that finished after another turn began waits for the next cut, so nothing is skipped", async () => {
    // Two agents in one group: nix's answer comes in after nouva's turn has started, and nouva is still working when
    // the chat is cut. A cut that took nix's answer and stopped before nouva's turn would end its episode past where
    // it stopped — and the next cut, starting from that episode's end, would start past nouva's turn.
    h.group(FAMILY, "Lampu teras jam berapa matinya?", at(13, 0));
    h.memory.archive.said({ ...FAMILY, at: at(13, 20), source: "turn:nix-1:reply", text: "Jam 22:00.", by: { agent: "nix" } });
    h.group({ ...FAMILY, senderId: "62877" }, "@nouva besok hujan?", at(13, 10));
    h.exchanges.push({ gatewayId: FAMILY.gatewayId, chatId: FAMILY.chatId, agentId: "nouva", senderId: "62877", prompt: "@nouva besok hujan?", reply: "", startedAt: at(13, 10), endedAt: at(13, 10), running: true });

    h.clock.now = at(13, 25);
    expect(await h.memory.cutAll()).toBe(0);

    h.exchanges.at(-1)!.running = false;
    h.memory.archive.said({ ...FAMILY, at: at(13, 30), source: "turn:nouva-1:reply", text: "Cerah berawan.", by: { agent: "nouva" } });
    h.clock.now = at(14, 0);
    expect(await h.memory.cutAll()).toBe(1);
    expect(await h.memory.cutAll()).toBe(0);

    for (const line of ["Lampu teras jam berapa matinya?", "Jam 22:00.", "@nouva besok hujan?", "Cerah berawan."]) expect(await once(line)).toBe(1);
  });

  test("rows a crash left unmarked after their episode's file was written are that episode's, not a second one's", async () => {
    h.dm(GADING_DM, "nouva", "Nouride bisa di android lawas?", "Bisa, pakai Termux.", at(9));
    expect(await h.memory.cutAll()).toBe(1);
    // As a crash between the file and the mark leaves them: read by no cut, in no episode.
    h.db.prepare("UPDATE memory_messages SET cut = 0, episode = NULL").run();
    h.dm(GADING_DM, "nouva", "Kalau RAM 2GB?", "Masih bisa.", at(10));
    expect(await h.memory.cutAll()).toBe(1);
    expect(ids()).toEqual(["2026-09-25-0900-nouva", "2026-09-25-1000-nouva"]);
    expect(await once("Bisa, pakai Termux.")).toBe(1);
    const filed = h.db.prepare<{ episode: string | null }>("SELECT episode FROM memory_messages ORDER BY at").all().map((row) => row.episode);
    expect(filed).toEqual(["2026-09-25-0900-nouva", "2026-09-25-0900-nouva", "2026-09-25-1000-nouva", "2026-09-25-1000-nouva"]);
  });

  test("two cuts at once choose two ids: one waits for the other, so neither file is written over", async () => {
    // A DM and a group with the same agent, starting the same minute: the same first choice of id.
    h.dm(GADING_DM, "nouva", "Nouride bisa di android lawas?", "Bisa, pakai Termux.", at(9));
    h.group(FAMILY, "@nouva lampu teras?", at(9), { agentId: "nouva", text: "Jam 22:00." });
    const cut = await Promise.all([h.memory.cut(GADING_DM.gatewayId, GADING_DM.chatId), h.memory.cut(FAMILY.gatewayId, FAMILY.chatId)]);
    expect(cut).toEqual([1, 1]);
    expect(ids()).toEqual(["2026-09-25-0900-nouva", "2026-09-25-0900-nouva-2"]);
    expect(await transcripts()).toContain("Bisa, pakai Termux.");
    expect(await transcripts()).toContain("Jam 22:00.");
  });
});

describe("a group's talk no agent was part of", () => {
  test("makes no episode, and once too old to open one it is marked read and not read again", async () => {
    let reads = 0;
    h.close();
    h = await household({ messages: (store) => Object.assign(Object.create(store) as MemoryMessagesStore, { uncut: (chat: string, before: number) => (reads++, store.uncut(chat, before)) }) });
    h.group(FAMILY, "@nouva lampu teras?", at(9), { agentId: "nouva", text: "Jam 22:00." });
    expect(await h.memory.cutAll()).toBe(1);
    h.group(FAMILY, "Nanti malam makan di mana?", at(20));
    h.clock.now = at(23, 0, 26);
    reads = 0;
    expect(await h.memory.cutAll()).toBe(0);
    expect(reads).toBe(1);
    // A day before any answer still to come: it opens no conversation, and no cut reads it again. It stays in the
    // archive, where a search of the group finds it.
    reads = 0;
    expect(await h.memory.cutAll()).toBe(0);
    expect(reads).toBe(0);
    expect((await h.memory.search({ agentId: "nouva", ...FAMILY }, { query: "makan" })).length).toBe(1);
  });

  test("opens the next conversation only from the day before the agent's reply", async () => {
    h.group(FAMILY, "@nouva lampu teras?", at(9), { agentId: "nouva", text: "Jam 22:00." });
    h.clock.now = at(10);
    expect(await h.memory.cutAll()).toBe(1);
    // Two quiet days of the family's own talk, then a question to the agent the evening after.
    h.group(FAMILY, "Arisan minggu depan di rumah Tante", at(12, 0, 26));
    h.group(FAMILY, "Siap, aku bawa kue", at(19, 0, 27));
    h.group(FAMILY, "@nouva besok hujan?", at(18, 0, 28), { agentId: "nouva", text: "Cerah berawan." });
    h.clock.now = at(23, 0, 28);
    expect(await h.memory.cutAll()).toBe(1);
    const said = await transcripts();
    expect(said).toContain("Siap, aku bawa kue");
    expect(said).not.toContain("Arisan minggu depan");
  });
});

describe("where a conversation opens", () => {
  const said = (at: number, agent = false): Entry => ({ at, who: agent ? "nouva" : "gading", name: agent ? "nouva" : "Gading", agent, text: String(at) });
  const DAY = 86_400_000;

  test("what people said up to a day before the first reply stays, and everything after it", () => {
    const entries = [said(0), said(2 * DAY), said(3 * DAY - 10), said(3 * DAY, true), said(5 * DAY), said(6 * DAY, true)];
    expect(withoutStaleOpening(entries).map((entry) => entry.at)).toEqual([2 * DAY, 3 * DAY - 10, 3 * DAY, 5 * DAY, 6 * DAY]);
  });

  test("with no reply at all, nothing is taken away — it is no episode either way", () => {
    expect(withoutStaleOpening([said(0), said(5 * DAY)])).toHaveLength(2);
  });
});
