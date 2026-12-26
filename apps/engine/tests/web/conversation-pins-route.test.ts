/**
 * An agent's conversations pinned in its History (`PUT` and `DELETE /sessions/:id/pin`, `pinned` of `GET /sessions`),
 * over the real stores and routes: up to ten with an agent, each account's own, found whatever page they are on, and
 * gone with the conversation.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { Hono } from "hono";
import { removePath } from "@nouride/runtime";
import { sessionIdFor } from "@nouride/shared";
import type { SessionSummary } from "@nouride/wire";
import { forgetAgentRows } from "@/db/agent-rows.ts";
import { openAndMigrate } from "@/db/index.ts";
import { RoomMessageStore } from "@/modules/chat-events/room-messages.store.ts";
import { MISSION_GATEWAY_ID } from "@/modules/missions/gateway.ts";
import { RoomStore } from "@/modules/rooms/rooms.store.ts";
import { CONVERSATION_PINS_MAX, ConversationPinStore } from "@/modules/sessions/conversation-pins.store.ts";
import { SessionStore } from "@/modules/sessions/sessions.store.ts";
import { UserStore } from "@/modules/users/users.store.ts";
import { registerConversationPinRoutes } from "@/modules/web/control/routes/conversation-pins.ts";
import { registerConversationRoutes } from "@/modules/web/control/routes/conversations.ts";
import { cheapPasswords, tempDir, turnStore } from "../helpers.ts";

const LOCAL = "web:dashboard";
const cleanup: (() => void)[] = [];
let as = "rina";
beforeEach(() => void (as = "rina"));
afterEach(() => {
  for (const undo of cleanup.splice(0).reverse()) undo();
});

async function house() {
  const dir = tempDir("conversation-pins");
  cleanup.push(() => removePath(dir));
  const db = await openAndMigrate(join(dir, "t.db"));
  cleanup.push(() => db.close());
  const users = new UserStore({ db, passwords: cheapPasswords });
  const accounts: Record<string, { id: string; principal: unknown }> = {};
  for (const [username, role] of [["mira", "admin"], ["rina", "operator"], ["vic", "viewer"]] as const) {
    const { id } = await users.create({ username, password: "correct horse battery", role, createdBy: "test" });
    accounts[username] = { id, principal: { kind: "user", actor: username, role, user: { id, username, displayName: "", role } } };
  }
  const sessions = new SessionStore(db);
  const turns = turnStore(db);
  const rooms = new RoomStore(db);
  const pins = new ConversationPinStore(db);
  let clock = Date.now() - 1_000_000;
  /** A conversation somebody had, each a second after the one before. */
  const said = (chatId: string, by: string, prompt: string, agentId = "nouva", gatewayId = LOCAL) => {
    const where = { agentId, gatewayId, chatId };
    turns.finish(turns.begin({ sessionId: sessionIdFor(where), ...where, senderId: accounts[by]!.id, prompt })!, { status: "done", reply: "ok" });
    sessions.save(where, [{ role: "user", content: prompt, timestamp: 1 }], 1);
    clock += 1_000;
    db.prepare("UPDATE sessions SET updated_at = ? WHERE id = ?").run(clock, sessionIdFor(where));
    return sessionIdFor(where);
  };
  const deps = {
    local: { id: LOCAL, platform: "web" },
    ctx: { config: { people: [], daemon: {}, gateways: [] }, gateways: new Map() },
    sessions,
    turns,
    rooms,
    conversationPins: pins,
    roomMessages: new RoomMessageStore(db),
    audit: { record: () => undefined },
    registry: { get: () => ({ config: { id: "nouva", enabled: true } }), all: () => [{ config: { id: "nouva" } }], isPaused: () => false },
    pipeline: { chatTypeOf: () => undefined },
  };
  const app = new Hono<{ Variables: { principal: unknown } }>();
  app.use("*", async (c, next) => {
    c.set("principal", as === "token" ? { kind: "token", actor: "token", role: "admin" } : accounts[as]!.principal);
    await next();
  });
  for (const register of [registerConversationRoutes, registerConversationPinRoutes]) register(app as never, deps as never);
  const ask = async (method: string, path: string) => {
    const answer = await app.request(path, { method });
    return { status: answer.status, body: (await answer.json()) as Record<string, unknown> };
  };
  const list = async (search: string) => (await ask("GET", `/sessions?agent=nouva${search}`)).body as { sessions: SessionSummary[]; pinned?: SessionSummary[]; nextBefore?: number };
  return {
    db,
    said,
    sessions,
    rooms,
    ask,
    pin: (id: string) => ask("PUT", `/sessions/${id}/pin`),
    unpin: (id: string) => ask("DELETE", `/sessions/${id}/pin`),
    list,
    pinned: async (search = "") => ((await list(search)).pinned ?? []).map((one) => one.title),
    removeUser: (name: string) => db.prepare("DELETE FROM users WHERE id = ?").run(accounts[name]!.id),
    rows: () => db.prepare<{ n: number }>("SELECT COUNT(*) AS n FROM conversation_pins").get()!.n,
  };
}

describe("a pinned conversation", () => {
  test("is first in its agent's list, the newest pin first, though it is older than the first page; taken off, it is not", async () => {
    const h = await house();
    const [old, older] = [h.said("c-old", "rina", "resep rendang"), h.said("c-older", "rina", "jadwal dokter")];
    for (let n = 0; n < 60; n += 1) h.said(`c${n}`, "rina", `obrolan ${n}`);
    await h.pin(old);
    expect(await h.pin(older)).toEqual({ status: 200, body: { pinned: true } });
    const first = await h.list("&limit=50");
    expect(first.pinned?.map((one) => one.title)).toEqual(["jadwal dokter", "resep rendang"]);
    expect(first.sessions.some((one) => one.id === old)).toBe(false);
    // The next page is the days' alone.
    expect((await h.list(`&limit=50&before=${first.nextBefore}`)).pinned).toBeUndefined();
    // Pinned again, it keeps its place.
    await h.pin(old);
    expect(await h.pinned()).toEqual(["jadwal dokter", "resep rendang"]);
    expect(await h.unpin(older)).toEqual({ status: 200, body: { pinned: false } });
    expect(await h.pinned()).toEqual(["resep rendang"]);
  });

  test("a search looks through them as through the rest", async () => {
    const h = await house();
    await h.pin(h.said("c1", "rina", "resep rendang"));
    await h.pin(h.said("c2", "rina", "jadwal dokter"));
    expect(await h.pinned("&q=rendang")).toEqual(["resep rendang"]);
    expect(await h.pinned("&q=nothing")).toEqual([]);
  });

  test("an eleventh with one agent is refused in words that say what to do, and another agent has ten of its own", async () => {
    const h = await house();
    const ids = Array.from({ length: CONVERSATION_PINS_MAX + 1 }, (_, n) => h.said(`c${n}`, "rina", `obrolan ${n}`));
    for (const id of ids.slice(0, -1)) expect((await h.pin(id)).status).toBe(200);
    const refused = await h.pin(ids.at(-1)!);
    expect(refused.status).toBe(409);
    expect(refused.body.plain).toBe("You have 10 conversations pinned here, as many as fit. Take one off first.");
    expect(await h.pinned()).toHaveLength(10);
    expect((await h.pin(h.said("other", "rina", "with another", "nix"))).status).toBe(200);
    await h.unpin(ids[0]!);
    expect((await h.pin(ids.at(-1)!)).status).toBe(200);
  });
});

describe("whose a pin is", () => {
  test("two accounts pin the same conversation apart, and neither sees the other's", async () => {
    const h = await house();
    const [hers, admins] = [h.said("c1", "rina", "resep rendang"), h.said("c2", "mira", "gaji bulan ini")];
    await h.pin(hers);
    as = "mira";
    expect(await h.pinned()).toEqual([]);
    expect(await h.pinned("&whose=everyone")).toEqual([]);
    await h.pin(admins);
    // One of somebody else's an admin pinned is among their own pins, so it is never counted and out of sight.
    await h.pin(hers);
    expect(await h.pinned()).toEqual(["resep rendang", "gaji bulan ini"]);
    await h.unpin(hers);
    as = "rina";
    expect(await h.pinned()).toEqual(["resep rendang"]);
  });

  test("one that is not theirs is not there to be pinned; an account that only looks and the control token pin nothing", async () => {
    const h = await house();
    const [theirs, looked] = [h.said("c1", "mira", "gaji bulan ini"), h.said("c2", "vic", "halo")];
    expect((await h.pin(theirs)).status).toBe(404);
    expect((await h.pin("ses_nobody:web:dashboard:x")).status).toBe(404);
    as = "vic";
    expect([(await h.pin(looked)).status, (await h.unpin(looked)).status]).toEqual([403, 403]);
    as = "token";
    expect((await h.pin(theirs)).body.plain).toBe("Sign in with an account to pin conversations: each account has pins of its own.");
    expect(h.rows()).toBe(0);
  });

  test("a room's and a mission's are in no agent's History, so neither is pinned", async () => {
    const h = await house();
    h.rooms.create({ gatewayId: LOCAL, chatId: "room-1", agentIds: ["nouva"], title: "Dapur", createdBy: "rina" });
    as = "mira";
    expect([(await h.pin(h.said("room-1", "mira", "belanja"))).status, (await h.pin(h.said("msn_1", "mira", "its own", "nouva", MISSION_GATEWAY_ID))).status]).toEqual([400, 400]);
  });
});

describe("a pin goes", () => {
  test("with its conversation, deleted or past its days, and with the account", async () => {
    const h = await house();
    const [one, two, three] = [h.said("c1", "rina", "satu"), h.said("c2", "rina", "dua"), h.said("c3", "rina", "tiga")];
    for (const id of [one, two, three]) await h.pin(id);
    h.sessions.delete(one);
    expect(h.rows()).toBe(2);
    h.db.prepare("UPDATE sessions SET updated_at = 1 WHERE id = ?").run(two);
    h.sessions.sweep(30);
    expect(h.rows()).toBe(1);
    expect(await h.pinned()).toEqual(["tiga"]);
    h.removeUser("rina");
    expect(h.rows()).toBe(0);
  });

  test("not with its agent, whose conversations stay to be read", async () => {
    const h = await house();
    await h.pin(h.said("c1", "rina", "resep rendang"));
    forgetAgentRows(h.db, "nouva");
    expect(await h.pinned()).toEqual(["resep rendang"]);
  });
});
