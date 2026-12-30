/**
 * Somebody added to People finds, from their own direct chat, what they said before they were: it is filed under the
 * account they wrote from for good, and People says that account is theirs. Nobody else finds any more than they did.
 */

import { afterEach, beforeEach, expect, test } from "bun:test";
import { FAMILY, GADING_DM, SAM_DM, at, household, scripted, speaker, type Household } from "./fixture.ts";

/** Budi, who writes to one agent on Telegram and in the family's WhatsApp group, and later to another agent. */
const WITH_NIX = { gatewayId: "telegram:nix", senderId: "555", chatId: "555", chatType: "dm" as const };
const WITH_NOUVA = { ...WITH_NIX, gatewayId: "telegram:nouva" };
const LOCKER = "2026-09-20-0900-nix";
const KEYS = "2026-09-20-1000-nouva";

let h: Household;

beforeEach(async () => {
  h = await household();
  h.dm(WITH_NIX, "nix", "Loker gymku nomor 4477", "Dicatat.", at(9, 0, 20));
  h.group({ ...FAMILY, senderId: "62999" }, "Kunci cadangan di laci dapur", at(10, 0, 20), { agentId: "nouva", text: "Siap." });
  h.dm(SAM_DM, "nix", "Loker kantorku nomor 1212", "Dicatat.", at(11, 0, 20));
  await h.memory.pass(
    scripted([
      { when: "gymku", answer: { summary: "Somebody has a locker at the gym." } },
      { when: "laci", answer: { summary: "The spare key is in a kitchen drawer." } },
      { when: "kantorku", answer: { summary: "Sam has a locker at the office." } },
    ]).ask,
  );
});

afterEach(() => h.close());

const found = async (where: typeof GADING_DM, query: { query: string; people?: string[] }, agentId = "nouva") =>
  (await h.memory.search(speaker(where, agentId), query)).flatMap((hit) => (hit.kind === "episode" ? [hit.episode.id] : [])).sort();
const recent = (where: typeof GADING_DM) => h.memory.recall(speaker(where)).recent.map((one) => one.id).sort();
const added = () => void h.config.people.push({ key: "budi", name: "Budi", ids: ["telegram:555", "whatsapp:62999"] });

test("what they said on each of their accounts is theirs to find, in words, as a list, by name and in every prompt", async () => {
  // Nobody's yet: only what this one account said.
  expect(await found(WITH_NOUVA, { query: "" })).toEqual([LOCKER]);
  added();
  expect(await found(WITH_NOUVA, { query: "" })).toEqual([LOCKER, KEYS]);
  expect(await found(WITH_NOUVA, { query: "loker" })).toEqual([LOCKER]);
  expect(await found(WITH_NOUVA, { query: "laci" })).toEqual([KEYS]);
  expect(await found(WITH_NOUVA, { query: "nomor kunci", people: ["Budi"] })).toEqual([LOCKER, KEYS]);
  expect(recent(WITH_NOUVA)).toEqual([LOCKER, KEYS]);
  const read = await h.memory.read(speaker(WITH_NOUVA), KEYS);
  expect("refused" in read ? read.refused : read.page.text).toContain("Kunci cadangan di laci dapur");
});

test("what they say once they are in People is found beside what they said before", async () => {
  added();
  h.dm(WITH_NIX, "nix", "Loker baruku nomor 8", "Dicatat.", at(9));
  await h.memory.pass(scripted([{ when: "baruku", answer: { summary: "Budi has a new locker." } }]).ask);
  expect(h.memory.episodes({ since: "2026-09-25" }, 10).map((episode) => episode.participants)).toEqual([["budi"]]);
  expect(await found(WITH_NOUVA, { query: "loker" })).toEqual([LOCKER, "2026-09-25-0900-nix"]);
});

test("the words of the archive are found with the lines they are in", async () => {
  added();
  const hits = await h.memory.search(speaker(WITH_NOUVA), { query: "cadangan" });
  expect(hits.map((hit) => (hit.kind === "episode" ? hit.lines?.map((line) => line.text) : hit.kind))).toEqual([["Kunci cadangan di laci dapur"]]);
});

test("nobody else finds it: not another person, not a group, not somebody added with another account", async () => {
  added();
  h.config.people.push({ key: "tono", name: "Tono", ids: ["telegram:5555"] });
  const TONO = { gatewayId: "telegram:nouva", senderId: "5555", chatId: "5555", chatType: "dm" as const };
  expect(await found(SAM_DM, { query: "loker" }, "nix")).toEqual(["2026-09-20-1100-nix"]);
  expect(await found(GADING_DM, { query: "loker" })).toEqual([]);
  expect(await found(TONO, { query: "" })).toEqual([]);
  expect(await found(FAMILY, { query: "loker" })).toEqual([]);
  expect(await h.memory.read(speaker(TONO), LOCKER)).toEqual({ refused: `no conversation "${LOCKER}" that this chat may see` });
});
