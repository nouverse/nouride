/**
 * The archive filled from what an install kept before it had one (`memory/fill.ts`, `boot/memory.ts`): the turn log's
 * finished turns and asks, the room log's lines, and the vault's episodes the logs no longer hold. Once, idempotent, and
 * never bringing back a conversation that was deleted.
 */

import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { gzipText, removePath, type SqliteDb } from "@nouride/runtime";
import { SHOWN_ANSWER } from "@nouride/shared";
import { bootMemory, checkMemoryVault } from "@/boot/memory.ts";
import { atLocal, localTime } from "@/commons/clock.ts";
import { openAndMigrate } from "@/db/index.ts";
import { RoomMessageStore } from "@/modules/chat-events/room-messages.store.ts";
import { parseConfig } from "@/modules/config/global/index.ts";
import { recordDeleted } from "@/modules/memory/deleted.ts";
import { renderEpisode, type Episode } from "@/modules/memory/episode.ts";
import { MemoryMessagesStore } from "@/modules/memory/memory-messages.store.ts";
import { vaultAt, type Vault } from "@/modules/memory/vault.ts";
import type { EventedTurnStore } from "@/modules/events/turn-events.store.ts";
import { isolateInstallPaths, tempDir, turnStore } from "../helpers.ts";
import { plant } from "./fixture.ts";

const TZ = "Asia/Jakarta";
const DAY = 86_400_000;
let dir: string;
let db: SqliteDb;
let vault: Vault;
let turns: EventedTurnStore;
let rooms: RoomMessageStore;

beforeEach(async () => {
  dir = tempDir("archive-fill");
  db = await openAndMigrate(join(dir, "data", "nouride.db"));
  turns = turnStore(db);
  rooms = new RoomMessageStore(db);
  vault = vaultAt(join(dir, "memory"));
});
afterEach(() => {
  db.close();
  removePath(dir);
});

async function boot() {
  const config = parseConfig({});
  isolateInstallPaths(config, join(dir, "data"));
  config.memory.dir = join(dir, "memory");
  config.daemon.timezone = TZ;
  config.people = [{ key: "gading", ids: ["telegram:814"], name: "Gading" }];
  return await bootMemory(config, db, {
    turns: { chatsActiveSince: () => [] },
    roomMessages: { forChat: () => [] },
    providers: {
      get: () => {
        throw new Error("no model is asked anything here");
      },
    },
    vaultFormat: await checkMemoryVault(config),
  });
}

/** A turn of the past, finished as `status`, at `at`. */
function turn(input: { chatId?: string; prompt: string; reply: string; at: number; messageId?: string; model?: string | null; status?: "done" | "failed"; cause?: Record<string, unknown>; agentId?: string; senderId?: string }) {
  const id = turns.begin({ sessionId: `nouva:telegram:nouva:${input.chatId ?? "814"}`, agentId: input.agentId ?? "nouva", gatewayId: "telegram:nouva", chatId: input.chatId ?? "814", senderId: input.senderId ?? "814", prompt: input.prompt, ...(input.messageId ? { messageId: input.messageId } : {}), ...(input.cause ? { cause: input.cause as never } : {}) });
  turns.finish(id, { status: input.status ?? "done", reply: input.reply, ...(input.model === null ? {} : { model: input.model ?? "m" }) });
  db.prepare("UPDATE turn_records SET started_at = ?, ended_at = ?, model = ? WHERE id = ?").run(input.at, input.at + 30_000, input.model === null ? null : (input.model ?? "m"), id);
  return id;
}

/** An episode's id, as a cut names one: its day, its time, its agent. */
const idAt = (at: number) => `${localTime(at, TZ).day}-${localTime(at, TZ).slug}-nouva`;

const episode = (at: number, transcript: string, extra: Partial<Episode> = {}): Episode => {
  const when = localTime(at, TZ);
  return { id: idAt(at), status: "summarized", kind: "dm", chat: "telegram:nouva:814", started: when.iso, ended: localTime(at + 60_000, TZ).iso, day: when.day, agents: ["nouva"], people: ["gading"], mentions: [], tags: [], related: [], summary: "A talk.", transcript, ...extra };
};

/** Every row, as `chat · who: text [episode]`. */
const rows = () =>
  new MemoryMessagesStore(db)
    .uncutSince(0)
    .concat(db.prepare<{ id: number }>("SELECT id FROM memory_messages WHERE cut = 1").all().flatMap((row) => new MemoryMessagesStore(db).rows([row.id])))
    .sort((a, b) => a.at - b.at || a.id - b.id)
    .map((row) => `${row.chat} · ${row.agent ? row.sender : `person ${row.sender}`}: ${row.text}${row.episode ? ` [${row.episode}]` : ""}`);

test("from the logs and the vault, once: turns, commands, asks, a room's lines, and the episodes the logs no longer hold", async () => {
  const now = Date.now();
  const recent = now - 2 * DAY;
  // Kept by the vault alone: a month and a half ago, the log swept since; and one compacted, its words in its archived copy.
  const old = now - 45 * DAY;
  plant(vault, episode(old, "09:00 · Gading\nthe carousel goes out on Friday\n\n09:01 · nouva\nNoted.\n"));
  const compacted = episode(old - DAY, "");
  plant(vault, { ...compacted, status: "compacted" });
  mkdirSync(dirname(vault.archive(compacted.id)), { recursive: true });
  writeFileSync(vault.archive(compacted.id), gzipText(renderEpisode({ ...compacted, transcript: "09:00 · Gading\nthe old router password is on the fridge\n\n09:01 · nouva\nKept.\n" })));

  // In the log: a question and its answer, cut into an episode the vault has; then a command, a failure, an ask.
  turn({ prompt: "deploy staging", reply: "Done.", at: recent, messageId: "m1" });
  plant(vault, episode(recent, "the transcript the cut wrote, cut to its ends\n"));
  turn({ prompt: "/status", reply: "All fine.", at: recent + 120_000, model: null });
  turn({ prompt: "/new", reply: "A new conversation.", at: recent + 180_000, model: null });
  turn({ prompt: "and production?", reply: "upstream down", at: recent + 240_000, status: "failed" });
  const asking = turn({ prompt: "ask nox about the build", reply: "Nox says lint.", at: recent + 300_000 });
  turn({ prompt: "Which step failed?", reply: "The lint step.", at: recent + 310_000, agentId: "nox", cause: { via: "ask_agent", parent: asking } });
  // A room's line, and the agent's answer to it there: the person's side is the line, once.
  rooms.record({ id: "g1", gatewayId: "telegram:nouva", chatId: "-100", senderId: "814", text: "nouva, lights?", at: recent + 400_000 });
  turn({ chatId: "-100", prompt: "nouva, lights?", reply: "Off at ten.", at: recent + 401_000 });
  // An answer the room already read as nox's own message: that turn, not its ask as well.
  const shownBy = turn({ chatId: "-100", prompt: "ask nox", reply: "Asking.", at: recent + 500_000 });
  turn({ chatId: "-100", prompt: "What time?", reply: "Ten.", at: recent + 510_000, agentId: "nox", cause: { via: "ask_agent", parent: shownBy } });
  turn({ chatId: "-100", prompt: "What time?", reply: "Ten.", at: recent + 511_000, agentId: "nox", senderId: "nouride:system", cause: { via: SHOWN_ANSWER, parent: shownBy } });

  await boot();
  const [older, olds, cut] = [idAt(old - DAY), idAt(old), idAt(recent)];
  expect(rows()).toEqual([
    `telegram:nouva:814 · person Gading: the old router password is on the fridge [${older}]`,
    `telegram:nouva:814 · nouva: Kept. [${older}]`,
    `telegram:nouva:814 · person Gading: the carousel goes out on Friday [${olds}]`,
    `telegram:nouva:814 · nouva: Noted. [${olds}]`,
    `telegram:nouva:814 · person 814: deploy staging [${cut}]`,
    `telegram:nouva:814 · nouva: Done. [${cut}]`,
    "telegram:nouva:814 · person 814: /status",
    "telegram:nouva:814 · nouva: All fine.",
    "telegram:nouva:814 · nouva: A new conversation.",
    "telegram:nouva:814 · person 814: ask nox about the build",
    "telegram:nouva:814 · nouva: Nox says lint.",
    "telegram:nouva:814 · nox: Asked by nouva: Which step failed?\n\nThe lint step.",
    "telegram:nouva:-100 · person 814: nouva, lights?",
    "telegram:nouva:-100 · nouva: Off at ten.",
    "telegram:nouva:-100 · nouva: Asking.",
    "telegram:nouva:-100 · nox: Ten.",
  ]);
  // A transcript's line at the time it says, on its episode's day, in the install's time zone.
  // Its second line, said in the same file a minute later, a millisecond after it in order.
  const noted = db.prepare<{ at: number; day: string }>("SELECT at, day FROM memory_messages WHERE text = 'Noted.'").get()!;
  expect(noted).toEqual({ at: atLocal(localTime(old, TZ).day, "09:01", TZ) + 1, day: localTime(old, TZ).day });
  const report = JSON.parse(db.prepare<{ value: string }>("SELECT value FROM daemon_state WHERE name = 'archive-filled'").get()!.value);
  expect(report).toMatchObject({ fromTurns: 10, fromAsks: 1, fromRooms: 1, fromVault: { episodes: 2, messages: 4 }, leftOut: 0, chats: 2 });

  // A second start fills nothing: what the logs hold now may be what a person deleted or forgot since.
  db.prepare("DELETE FROM memory_messages WHERE episode = ?").run(olds);
  await boot();
  expect(rows().some((line) => line.includes("carousel"))).toBe(false);
});

test("run twice, one archive: what was written is found written", async () => {
  const at = Date.now() - DAY;
  turn({ prompt: "deploy staging", reply: "Done.", at, messageId: "m1" });
  rooms.record({ id: "g1", gatewayId: "telegram:nouva", chatId: "-100", senderId: "814", text: "nouva, lights?", at });
  const memory = await boot();
  const before = rows();
  const kept = { turns: [{ id: "t", agentId: "nouva", gatewayId: "telegram:nouva", chatId: "814", messageId: "m1", senderId: "814", prompt: "deploy staging", reply: "Done.", kind: "reply" as const, startedAt: at, endedAt: at + 30_000 }], asks: [], lines: [{ id: "g1", gatewayId: "telegram:nouva", chatId: "-100", senderId: "814", text: "nouva, lights?", at }] };
  const again = await memory.fillArchive(kept);
  // The answer's source names the turn it came from, which this one is not; the question and the line are found written.
  expect(again).toMatchObject({ fromRooms: 0, fromVault: { episodes: 0, messages: 0 } });
  expect(again.fromTurns).toBe(1);
  expect(await memory.fillArchive(kept)).toMatchObject({ fromTurns: 0, fromRooms: 0 });
  expect(rows()).toHaveLength(before.length + 1);
});

test("a conversation deleted from memory before stays deleted: its turns in the log are not filled again", async () => {
  const at = Date.now() - 3 * DAY;
  turn({ chatId: "999", prompt: "my blood test results", reply: "Noted.", at });
  turn({ chatId: "999", prompt: "and the next appointment", reply: "Tuesday.", at: at + DAY });
  await recordDeleted(vault, [{ chat: "telegram:nouva:999", endedAt: at + 60_000 }]);
  await boot();
  expect(rows()).toEqual(["telegram:nouva:999 · person 814: and the next appointment", "telegram:nouva:999 · nouva: Tuesday."]);
  const report = JSON.parse(db.prepare<{ value: string }>("SELECT value FROM daemon_state WHERE name = 'archive-filled'").get()!.value);
  expect(report.leftOut).toBe(2);
});
