/**
 * From memory's archive to an indexed episode: a DM and a group cut into episodes, written, indexed, and
 * found by who may see them — the SQL scope agreeing with the access rule.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { readTextFileIfExists, removePath, writeTextFile, type SqliteDb } from "@nouride/runtime";
import type { Person } from "@nouride/shared";
import { openAndMigrate } from "@/db/index.ts";
import { audienceOf, canSeeEpisode, scopeOf } from "@/modules/memory/access.ts";
import { entriesOf, episodesOf } from "@/modules/memory/cut.ts";
import type { MessageRow } from "@/modules/memory/memory-messages.store.ts";
import { readEpisode } from "@/modules/memory/episodes.ts";
import { indexedEpisode, syncIndex } from "@/modules/memory/index-sync.ts";
import { MemoryIndexStore } from "@/modules/memory/memory-index.store.ts";
import { vaultAt, type Vault } from "@/modules/memory/vault.ts";
import { tempDir } from "../helpers.ts";
import { plant } from "./fixture.ts";

const TZ = "Asia/Jakarta";
const at = (hh: number, mm: number) => Date.UTC(2026, 8, 25, hh - 7, mm);
const people: Person[] = [
  { key: "gading", ids: ["telegram:814"], name: "Gading" },
  { key: "sam", ids: ["telegram:777"], name: "Kak Sam" },
];

let rowId = 0;
/** An archive row, as the pipeline writes one (`archive.ts`). */
const row = (chatId: string, kind: "dm" | "group", sender: string, text: string, when: number, options: { agent?: boolean; name?: string } = {}): MessageRow => ({
  id: (rowId += 1),
  chat: `telegram:nouva:${chatId}`,
  gateway: "telegram:nouva",
  kind,
  day: "2026-09-25",
  at: when,
  sender,
  agent: options.agent === true,
  ...(options.name ? { name: options.name } : {}),
  text,
  source: `test:${rowId}`,
  episode: null,
  cut: false,
});

/** The archive's rows of two chats: a direct one with a reminder in it, and a group. */
const rows: MessageRow[] = [
  row("814", "dm", "814", "Nouride bisa di android lawas?", at(4, 59)),
  row("814", "dm", "nouva", "Bisa, pakai Termux.", at(5, 0), { agent: true }),
  row("814", "dm", "nouva", "Jangan lupa minum air.", at(6, 0), { agent: true }),
  row("-1001", "group", "814", "Lampu teras jam berapa matinya?", at(13, 9)),
  row("-1001", "group", "777", "@nix lampu teras?", at(13, 10), { name: "Sam" }),
  row("-1001", "group", "nix", "Mati jam 22:00.", at(13, 11), { agent: true }),
];

let dir: string;
let db: SqliteDb;
let vault: Vault;
let index: MemoryIndexStore;

beforeEach(async () => {
  dir = tempDir("episodes");
  db = await openAndMigrate(join(dir, "test.db"));
  vault = vaultAt(join(dir, "memory"));
  index = new MemoryIndexStore(db);
});

afterEach(() => {
  db.close();
  removePath(dir);
});

function cut(chatId: string, group?: string) {
  const chat = { gatewayId: "telegram:nouva", chatId };
  const mine = rows.filter((one) => one.chat === `telegram:nouva:${chatId}`);
  return episodesOf({ chat, kind: mine[0]!.kind, entries: entriesOf(mine, people), timeZone: TZ, ...(group ? { group } : {}), taken: () => false }).map((one) => one.episode);
}

describe("cutting a chat", () => {
  test("a DM: each question and answer, named; a reminder with nobody asking adds only its reply", () => {
    const [episode, ...rest] = cut("814");
    expect(rest).toEqual([]);
    expect(episode).toMatchObject({
      id: "2026-09-25-0459-nouva",
      status: "raw",
      kind: "dm",
      chat: "telegram:nouva:814",
      day: "2026-09-25",
      started: "2026-09-25T04:59:00+07:00",
      agents: ["nouva"],
      people: ["gading"],
    });
    expect(episode!.transcript).toBe(
      "04:59 · Gading\nNouride bisa di android lawas?\n\n05:00 · nouva\nBisa, pakai Termux.\n\n06:00 · nouva\nJangan lupa minum air.\n",
    );
  });

  test("what an app wrote for a person is under their name, and said to be through an app; the agent's answer is its own", () => {
    const through = (one: MessageRow): MessageRow => ({ ...one, chat: "web:app:mcp-1", gateway: "web:app" });
    const said = entriesOf([through(row("mcp-1", "dm", "telegram:814", "What did we decide?", at(5, 0))), through(row("mcp-1", "dm", "nouva", "To wait.", at(5, 1), { agent: true }))], people);
    expect(said.map((entry) => [entry.name, entry.who])).toEqual([["Gading (through an app)", "gading"], ["nouva", "nouva"]]);
    // Their own words in their own chat are only theirs.
    expect(entriesOf([rows[0]!], people)[0]!.name).toBe("Gading");
  });

  test("a group: people from the room log, once; agents from their replies", () => {
    const [episode] = cut("-1001", "keluarga");
    expect(episode).toMatchObject({ kind: "group", group: "keluarga", agents: ["nix"], people: ["gading", "sam"] });
    expect(episode!.transcript.match(/@nix lampu teras\?/g)).toHaveLength(1);
  });

  test("a long stretch is one episode a day, its messages whole; a piece with no agent joins its neighbour", () => {
    const chat = { gatewayId: "telegram:nouva", chatId: "814" };
    const long = `head ${"x".repeat(19_990)} tail`;
    const next = (hh: number, mm: number) => Date.UTC(2026, 8, 26, hh - 7, mm);
    const entries = [
      { at: at(9, 0), who: "gading", name: "Gading", agent: false, text: long, row: 1 },
      { at: at(9, 1), who: "nouva", name: "nouva", agent: true, text: long, row: 2 },
      { at: at(9, 2), who: "gading", name: "Gading", agent: false, text: long, row: 3 },
      { at: next(8, 0), who: "gading", name: "Gading", agent: false, text: "and the next morning?", row: 4 },
      { at: next(8, 1), who: "nouva", name: "nouva", agent: true, text: "Still here.", row: 5 },
    ];
    const cuts = episodesOf({ chat, kind: "dm", entries, timeZone: TZ, taken: (id) => id === "2026-09-25-0900-nouva" });
    expect(cuts.map((one) => one.episode.id)).toEqual(["2026-09-25-0900-nouva-2", "2026-09-26-0800-nouva"]);
    expect(cuts.map((one) => one.rows)).toEqual([[1, 2, 3], [4, 5]]);
    // Nothing cut out of the middle: the first day's three messages, each whole.
    expect(cuts[0]!.episode.transcript.split(long)).toHaveLength(4);
    expect(cuts[0]!.episode.related).toEqual(["2026-09-26-0800-nouva"]);
    expect(cuts[1]!.episode.related).toEqual(["2026-09-25-0900-nouva-2"]);
  });

  test("nobody but agents and reminders is not an episode", () => {
    const chat = { gatewayId: "telegram:nouva", chatId: "1" };
    expect(episodesOf({ chat, kind: "dm", entries: [{ at: at(8, 0), who: "nouva", name: "nouva", agent: true, text: "ping" }], timeZone: TZ, taken: () => false })).toEqual([]);
  });
});

describe("written, indexed, found", () => {
  test("the file round-trips and the index is rebuilt from it; a hand edit is re-read, a deleted file dropped", async () => {
    const dm = cut("814")[0]!;
    const group = cut("-1001", "keluarga")[0]!;
    plant(vault, dm);
    plant(vault, group);
    expect(await readEpisode(vault, dm.id)).toEqual(dm);

    expect(await syncIndex(vault, index)).toMatchObject({ episodes: 2, dropped: 0, problems: [] });
    expect(await syncIndex(vault, index)).toMatchObject({ episodes: 0 });
    expect(index.episodesById([dm.id])).toEqual([indexedEpisode(dm)]);

    const file = vault.episode(dm.id);
    await writeTextFile(file, ((await readTextFileIfExists(file)) ?? "").replace("status: raw", "status: summarized").replace("kind: dm", 'summary: "Termux di android."\nkind: dm'));
    expect(await syncIndex(vault, index)).toMatchObject({ episodes: 1 });
    expect(index.episodesById([dm.id])[0]).toMatchObject({ status: "summarized", summary: "Termux di android." });

    removePath(file);
    expect(await syncIndex(vault, index)).toMatchObject({ dropped: 1 });
    expect(index.episodesById([dm.id])).toEqual([]);
  });

  test("the SQL scope and the access rule give the same answer, for every audience", async () => {
    const dm = cut("814")[0]!;
    // One from before its person was in People, filed under the account they wrote from.
    const before = { ...dm, id: "2026-09-25-0459-nix", chat: "telegram:nix:555", people: ["telegram:555"] };
    const episodes = [dm, cut("-1001", "keluarga")[0]!, before];
    for (const episode of episodes) plant(vault, episode);
    await syncIndex(vault, index);
    const audiences = [
      audienceOf({ chat: "telegram:nouva:814", chatType: "dm", person: "gading" }),
      audienceOf({ chat: "telegram:nix:777", chatType: "dm", person: "sam" }),
      audienceOf({ chat: "telegram:nix:999", chatType: "dm", person: "telegram:999" }),
      audienceOf({ chat: "telegram:nouva:555", chatType: "dm", person: "budi", accounts: ["whatsapp:62999", "telegram:555"] }),
      audienceOf({ chat: "telegram:nouva:-1001", chatType: "group", person: "gading" }),
      audienceOf({ chat: "telegram:nouva:-2002", chatType: "group", person: "gading" }),
    ];
    for (const audience of audiences) {
      const bySql = index.episodes({ scope: scopeOf(audience) }, 100).map((episode) => episode.id).sort();
      const byRule = episodes.filter((episode) => canSeeEpisode(episode, audience)).map((episode) => episode.id).sort();
      expect(bySql).toEqual(byRule);
    }
  });
});
