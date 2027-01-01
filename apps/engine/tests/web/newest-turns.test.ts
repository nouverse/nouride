/**
 * What a page of Chats reads of a conversation at first (`?limit=`, `?steps=fold`): its newest turns with their steps
 * folded, when that part begins, and nothing from before it. Asked for with neither, a conversation is sent whole.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Hono } from "hono";
import { removePath } from "@nouride/runtime";
import { sessionIdFor } from "@nouride/shared";
import type { Transcript, TurnRecordDetail } from "@nouride/wire";
import { openAndMigrate } from "@/db/index.ts";
import { ChatEventStore } from "@/modules/chat-events/chat-events.store.ts";
import { RoomMessageStore } from "@/modules/chat-events/room-messages.store.ts";
import { SessionStore } from "@/modules/sessions/sessions.store.ts";
import { TurnInspector } from "@/modules/turns/inspection.store.ts";
import { registerChatRoutes } from "@/modules/web/control/routes/chat.ts";
import { registerTurnRoutes } from "@/modules/web/control/routes/turns.ts";
import { tempDir, turnStore } from "../helpers.ts";

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const fn of cleanup.splice(0).reverse()) fn();
});

const PAGE = "/artifacts/nouva/artifacts/menu/index.html";

/** A daemon with one conversation: a private chat, a room made here, or a group on a chat app. */
async function daemon(kind: "private" | "room" | "group" = "private") {
  const root = tempDir("newest");
  cleanup.push(() => removePath(root));
  const db = await openAndMigrate(join(root, "test.db"));
  cleanup.push(() => db.close());
  const [turns, sessions, said, events] = [turnStore(db), new SessionStore(db), new RoomMessageStore(db), new ChatEventStore(db)];
  const where = { agentId: "nouva", gatewayId: kind === "group" ? "telegram:nouva" : "web:dashboard", chatId: "c1" };
  const app = new Hono<{ Variables: { principal: unknown } }>();
  app.use("*", async (c, next) => {
    c.set("principal", { kind: "user", actor: "admin", role: "admin", user: { id: "u0", username: "admin" } });
    await next();
  });
  const deps = {
    local: { id: "web:dashboard" },
    ...{ sessions, turns, roomMessages: said, chatEvents: events, turnInspector: new TurnInspector(db) },
    rooms: { has: () => kind === "room", get: () => null, membersOf: () => ["nouva", "nero"] },
    registry: { get: (id: string) => (id === "nouva" ? { config: { id } } : undefined) },
    audit: { record: () => undefined },
    ctx: { configSource: join(root, "config.toml"), config: { daemon: { dataDir: root, workspaceDir: join(root, "workspace") }, people: [] } },
  };
  registerChatRoutes(app as never, deps as never);
  registerTurnRoutes(app as never, deps as never);
  // A group's log is read through the agent's own session there, written once its first turn is over.
  if (kind === "group") sessions.save(where, [], 1);
  const get = async <T>(path: string) => (await (await app.request(path)).json()) as T;
  return {
    get,
    /** Written in one go: each on its own, forty turns took half a second. */
    together: (write: () => void) => db.transaction(write),
    /** One turn begun at `at`, over a moment later unless it is still at work. */
    turn(at: number, more: { work?: (id: string) => void; running?: true; answers?: string; agentId?: string } = {}) {
      const agentId = more.agentId ?? where.agentId;
      const id = turns.begin({ ...where, agentId, sessionId: sessionIdFor({ ...where, agentId }), prompt: `asked at ${at}`, ...(more.answers ? { messageId: more.answers } : {}) });
      more.work?.(id);
      if (!more.running) turns.finish(id, { status: "done", reply: `answered ${at}` });
      db.prepare("UPDATE turn_records SET started_at = ?1, ended_at = CASE WHEN ended_at IS NULL THEN NULL ELSE ?1 + 5 END WHERE id = ?2").run(at, id);
      return id;
    },
    call(id: string, call: string, done: Record<string, unknown> = {}) {
      turns.step(id, "tool", `$ ${call}`, { callId: call, name: "exec" });
      turns.step(id, "tool_done", "ok", { callId: call, name: "exec", error: false, ...done });
    },
    step: turns.step.bind(turns),
    say: (id: string, at: number) => said.record({ gatewayId: where.gatewayId, chatId: where.chatId, id, senderId: "u0", text: id, at }),
    happened: (at: number) => events.record({ gatewayId: where.gatewayId, chatId: where.chatId, audience: "ui", kind: "note" as never, text: `at ${at}`, at }),
    /** The session's own context: a question and an answer at each of these times. */
    remembers: (times: readonly number[]) => sessions.save(where, times.flatMap((at) => [{ role: "user" as const, content: `old question ${at}`, timestamp: at }, { role: "assistant" as const, content: `old answer ${at}`, timestamp: at + 1 }]), 1),
    write(path: string) {
      const file = join(root, "workspace", "private", "nouva", path);
      mkdirSync(join(file, ".."), { recursive: true });
      writeFileSync(file, "<h1>page</h1>");
    },
    transcript: (query = "") => get<Transcript>(kind === "room" ? `/rooms/${where.chatId}/turns${query}` : `/sessions/${encodeURIComponent(sessionIdFor(where))}/turns${query}`),
  };
}

const begun = (transcript: Transcript) => transcript.turns.map((turn) => turn.startedAt);
const upTo = (count: number) => Array.from({ length: count }, (_, index) => (index + 1) * 1_000);

describe("the newest part of a conversation", () => {
  test("is its newest turns in their order, with when they begin", async () => {
    const here = await daemon();
    here.together(() => upTo(40).forEach((at) => here.turn(at)));
    const part = await here.transcript("?limit=30");
    expect(begun(part)).toEqual(upTo(40).slice(10));
    expect(part.more).toBe(11_000);
  });

  test("is all of it when nobody asks for less, or for more than a page holds", async () => {
    const here = await daemon();
    here.together(() => upTo(40).forEach((at) => here.turn(at)));
    for (const query of ["", "?limit=0", "?limit=-3", "?limit=many", "?limit=40", "?limit=9999"]) {
      const whole = await here.transcript(query);
      expect(begun(whole)).toEqual(upTo(40));
      expect(whole.more).toBeUndefined();
    }
    // A room's transcript holds its newest two hundred turns. Whoever asks for a part is told that there are more.
    const room = await daemon("room");
    room.together(() => upTo(205).forEach((at) => room.turn(at)));
    const [all, most] = [await room.transcript(), await room.transcript("?limit=9999")];
    expect([begun(all), all.more]).toEqual([upTo(205).slice(5), undefined]);
    expect([begun(most), most.more]).toEqual([upTo(205).slice(5), 6_000]);
  });

  test("holds as many that are over while others are still at work, and those nowhere", async () => {
    const here = await daemon("room");
    here.together(() => upTo(32).forEach((at) => here.turn(at)));
    for (const at of [33_000, 34_000, 35_000]) here.turn(at, { running: true, agentId: at === 34_000 ? "nero" : "nouva" });
    const part = await here.transcript("?limit=30");
    expect(begun(part)).toEqual(upTo(32).slice(2));
    expect(part.more).toBe(3_000);
  });

  test("says that there is no more where only a turn at work is left out of it", async () => {
    const here = await daemon();
    here.together(() => upTo(30).forEach((at) => here.turn(at)));
    here.turn(31_000, { running: true });
    const part = await here.transcript("?limit=30");
    expect(begun(part)).toEqual(upTo(30));
    expect(part.more).toBeUndefined();
  });

  test("leaves out what happened before it, and what the session has from before its turns", async () => {
    const here = await daemon();
    here.remembers([100, 200]);
    here.together(() => upTo(40).forEach((at) => here.turn(at)));
    for (const at of [50, 10_999, 11_000, 20_500]) here.happened(at);
    const part = await here.transcript("?limit=30");
    expect(part.events!.map((event) => event.at).sort((a, b) => a - b)).toEqual([11_000, 20_500]);
    expect(part.earlier).toEqual([]);
    const whole = await here.transcript();
    expect(whole.events).toHaveLength(4);
    expect(whole.earlier.map((message) => message.timestamp)).toEqual([100, 101, 200, 201]);
  });

  test("with few turns kept, what the session has from before them makes it up", async () => {
    const here = await daemon();
    here.remembers(Array.from({ length: 40 }, (_, index) => 10 + index * 10));
    here.together(() => upTo(25).forEach((at) => here.turn(at)));
    const part = await here.transcript("?limit=30");
    expect(part.turns).toHaveLength(25);
    // Five turns short: five questions with their answers, the newest.
    expect(part.earlier.map((message) => message.timestamp)).toEqual([360, 361, 370, 371, 380, 381, 390, 391, 400, 401]);
    expect(part.more).toBe(360);
    expect((await here.transcript("?limit=65")).more).toBeUndefined();
  });

  test("where the session alone goes further back than thirty turns, it says so", async () => {
    const here = await daemon();
    here.remembers([100]);
    here.together(() => upTo(30).forEach((at) => here.turn(at)));
    const part = await here.transcript("?limit=30");
    expect(part.earlier).toEqual([]);
    expect(part.more).toBe(1_000);
  });
});

describe("the newest part of a room, and of a group on a chat app", () => {
  test.each(["room", "group"] as const)("a %s begins at the message its oldest turn answers, and keeps one a later turn answered", async (kind) => {
    const here = await daemon(kind);
    here.say("late", 900);
    here.together(() =>
      upTo(40).forEach((at) => {
        here.say(`m${at}`, at - 10);
        here.say(`aside ${at}`, at - 5);
        here.turn(at, { answers: at === 40_000 ? "late" : `m${at}` });
      }),
    );
    const part = await here.transcript("?limit=30");
    expect(begun(part)).toEqual(upTo(40).slice(10));
    expect(part.more).toBe(10_990);
    expect(part.messages!.map((message) => message.id)).toEqual(["late", ...upTo(40).slice(10).flatMap((at) => [`m${at}`, `aside ${at}`])]);
  });

  test.each(["room", "group"] as const)("a %s where more is said than answered begins at the oldest line of those it holds, turns and all", async (kind) => {
    const here = await daemon(kind);
    here.remembers([100, 1_200]);
    for (const at of [1_000, 2_000, 3_000]) here.turn(at);
    here.together(() => {
      for (let line = 0; line < 200; line += 1) here.say(`line ${line}`, 1_500 + line * 10);
    });
    const part = await here.transcript("?limit=30");
    expect(part.messages).toHaveLength(120);
    expect(part.messages![0]!.id).toBe("line 80");
    expect(part.more).toBe(2_300);
    expect(begun(part)).toEqual([3_000]);
    // One turn of thirty, and still nothing from before the line it begins at.
    expect(part.earlier).toEqual([]);
  });

  test("a room of few words is all there, answered or not", async () => {
    const here = await daemon("room");
    here.together(() => {
      for (let line = 0; line < 120; line += 1) here.say(`line ${line}`, line * 10);
    });
    const part = await here.transcript("?limit=30");
    expect(part.messages).toHaveLength(120);
    expect(part.more).toBeUndefined();
  });
});

describe("a turn's steps, folded", () => {
  test("are how many it took, with what was said to it as it worked and what it made", async () => {
    const here = await daemon();
    here.write("artifacts/menu/index.html");
    here.turn(1_000, {
      work(id) {
        here.step(id, "reasoning", "it thinks about the menu");
        here.call(id, "ls");
        here.step(id, "steer", "make it blue", { messageId: "m9" });
        here.step(id, "steer_reply", "blue it is");
        here.call(id, "write", { page: PAGE });
        here.step(id, "waiting", "asked before it runs", { callId: "rm", name: "exec" });
      },
    });
    here.turn(2_000);
    const [worked, plain] = (await here.transcript("?limit=30&steps=fold")).turns;
    expect(worked!.folded).toBe(3);
    expect(worked!.steps.map((step) => [step.kind, step.messageId ?? step.page])).toEqual([["steer", "m9"], ["steer_reply", undefined], ["tool_done", PAGE]]);
    expect([plain!.folded, plain!.steps]).toEqual([0, []]);
  });

  test("are all there when nobody asks for them folded, and by the turn's own id for whoever opens its list", async () => {
    const here = await daemon();
    const id = here.turn(1_000, { work: (turn) => (here.step(turn, "reasoning", "it thinks"), here.call(turn, "ls")) });
    const [turn] = (await here.transcript("?limit=30")).turns;
    expect(turn!.folded).toBeUndefined();
    expect(turn!.steps.map((step) => step.kind)).toEqual(["reasoning", "tool", "tool_done"]);
    const record = await here.get<TurnRecordDetail>(`/turns/${id}`);
    expect(record.steps).toEqual(turn!.steps);
    expect(record.steps.every((step) => typeof step.ms === "number")).toBe(true);
  });

  test("the pages that turns from before the part wrote are named with it, each with whether it is still there", async () => {
    const here = await daemon();
    here.write("artifacts/menu/index.html");
    const gone = "/artifacts/nouva/artifacts/old/index.html";
    here.turn(1_000, { work: (id) => (here.call(id, "ls"), here.call(id, "write", { page: gone })) });
    here.turn(2_000, { work: (id) => here.call(id, "ls") });
    here.turn(3_000, { work: (id) => here.call(id, "write", { page: PAGE }) });
    here.together(() => upTo(34).slice(4).forEach((at) => here.turn(at, at === 34_000 ? { work: (id) => here.call(id, "edit", { page: PAGE }) } : {})));
    const part = await here.transcript("?limit=30&steps=fold");
    expect([begun(part)[0], part.turns.at(-1)!.steps.map((step) => step.page)]).toEqual([5_000, [PAGE]]);
    expect(part.made!.map((turn) => [turn.startedAt, turn.endedAt, turn.steps.map((step) => [step.page, step.pageGone])])).toEqual([
      [1_000, 1_005, [[gone, true]]],
      [3_000, 3_005, [[PAGE, undefined]]],
    ]);
    // A conversation that is all there has them in its turns.
    expect((await here.transcript("?steps=fold")).made).toBeUndefined();
  });
});
