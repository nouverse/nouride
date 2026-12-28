/**
 * A connected app's conversation, as the dashboard is given it: in the list of whoever connected the app and nobody
 * else's, under the app's name, its messages the app's and not that person's, and read here without being written in.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { Hono } from "hono";
import { removePath, writeTextFile } from "@nouride/runtime";
import { APP_GATEWAY_ID, sessionIdFor } from "@nouride/shared";
import type { ApprovalRequest, ChatListPayload, SessionSummary, Transcript } from "@nouride/wire";
import { openAndMigrate } from "@/db/index.ts";
import { directChat, newAppChat } from "@/modules/gateways/app.ts";
import { McpTokenStore } from "@/modules/mcp-server/tokens.store.ts";
import { SessionStore } from "@/modules/sessions/sessions.store.ts";
import { registerApprovalRoutes } from "@/modules/web/control/routes/approvals.ts";
import { registerChatListRoutes } from "@/modules/web/control/routes/chat-list.ts";
import { registerChatRoutes } from "@/modules/web/control/routes/chat.ts";
import { registerConversationRoutes } from "@/modules/web/control/routes/conversations.ts";
import { tempDir, turnStore } from "../helpers.ts";

const LOCAL = "web:dashboard";
const PEOPLE = [
  { key: "gading", name: "Gading", ids: ["web:u1", "telegram:814"] },
  { key: "rina", name: "Rina", ids: ["web:u2", "telegram:555"] },
];
const account = (id: string, username: string, role: "admin" | "operator") => ({ kind: "user", actor: username, role, user: { id, username, displayName: "", role } });
const ACCOUNTS = { gading: account("u1", "gading", "admin"), rina: account("u2", "rina", "operator"), sari: account("u3", "sari", "operator") };

const cleanup: (() => void)[] = [];
let as: keyof typeof ACCOUNTS = "rina";
beforeEach(() => void (as = "rina"));
afterEach(() => {
  for (const undo of cleanup.splice(0).reverse()) undo();
});

async function house() {
  const dir = tempDir("app-conversations");
  cleanup.push(() => removePath(dir));
  const db = await openAndMigrate(join(dir, "t.db"));
  cleanup.push(() => db.close());
  const sessions = new SessionStore(db);
  const turns = turnStore(db);
  const mcpTokens = new McpTokenStore(db, () => null);
  const requests: { id: string; gateway: string; chatId: string; agentId: string; tool: string }[] = [];
  const app = new Hono<{ Variables: { principal: unknown } }>();
  app.use("*", async (c, next) => {
    c.set("principal", ACCOUNTS[as]);
    await next();
  });
  const deps = {
    local: { id: LOCAL, platform: "web" },
    ctx: { config: { people: PEOPLE, daemon: {}, gateways: [] }, gateways: new Map() },
    sessions,
    turns,
    mcpTokens,
    audit: { record: () => undefined },
    approvals: { pending: () => requests, get: (id: string) => requests.find((one) => one.id === id), resolve: () => true },
    registry: { get: () => ({ config: { id: "nouva", enabled: true } }), all: () => [{ config: { id: "nouva" } }], enabled: () => [], isPaused: () => false },
    // Nothing waits, runs beside or is set apart in any chat.
    pipeline: { chatTypeOf: () => undefined, knownRooms: () => [], agentTags: () => ({}), untaggedAnswerer: () => null, roomMention: () => null, asideIn: () => false, messagesWaiting: () => [], messagesFolded: () => ({}), waitedIn: () => [], takesWordsFrom: () => false },
  };
  for (const register of [registerChatRoutes, registerConversationRoutes, registerChatListRoutes, registerApprovalRoutes]) register(app as never, deps as never);
  const ask = async <T>(path: string, init?: RequestInit) => {
    const answer = await app.request(path, init);
    return { status: answer.status, body: (await answer.json()) as T };
  };
  const { id } = mcpTokens.create({ person: "rina", agents: ["nouva"], scopes: ["agents"], label: "zed", name: "Zed", now: 1, lastsDays: null }).token;
  /** What the app asked for whoever is written so, its turn finished or still running. */
  const asked = (senderId: string, prompt: string, over = true) => {
    const where = { agentId: "nouva", gatewayId: APP_GATEWAY_ID, chatId: newAppChat(id) };
    const turn = turns.begin({ sessionId: sessionIdFor(where), ...where, senderId, prompt, messageId: `msg_${prompt.length}` });
    if (over) {
      turns.finish(turn, { status: "done", reply: "on it" });
      sessions.save(where, [{ role: "user", content: prompt }, { role: "assistant", content: "on it" }], 10);
    }
    return sessionIdFor(where);
  };
  const listed = async (search = "") => (await ask<{ sessions: SessionSummary[] }>(`/sessions${search}`)).body.sessions;
  const transcript = (session: string) => ask<Transcript>(`/sessions/${encodeURIComponent(session)}/turns`);
  return { dir, app, db, sessions, turns, ask, asked, listed, transcript, id, requests };
}

describe("in the list of conversations", () => {
  test("it is whoever connected the app's, with the app's name, from its first message on", async () => {
    const h = await house();
    const done = h.asked("web:u2", "what is left to do?");
    const running = h.asked("telegram:555", "and after that?", false);
    const rows = await h.listed("?agent=nouva");
    // Hers, whichever account of hers the app was connected with.
    for (const id of [done, running]) expect(rows.find((row) => row.id === id)).toMatchObject({ kind: "private", app: "Zed", person: { key: "rina", name: "Rina" } });
  });

  test("another person has no word of it; an admin finds it among everyone's", async () => {
    const h = await house();
    const session = h.asked("web:u2", "what is left to do?");
    as = "sari";
    expect(await h.listed()).toEqual([]);
    expect((await h.transcript(session)).body).toMatchObject({ session: null, turns: [] });
    as = "gading";
    expect(await h.listed()).toEqual([]);
    expect((await h.listed("?whose=everyone")).map((row) => row.app)).toEqual(["Zed"]);
  });

  test("it is not the newest chat an agent's row opens on the dashboard", async () => {
    const h = await house();
    h.asked("web:u2", "what is left to do?");
    expect((await h.ask<ChatListPayload>("/chat-list")).body.agents).toEqual([{ agentId: "nouva", helpers: 0, working: false }]);
  });
});

describe("a question raised there", () => {
  test("waits on the dashboard of whoever connected the app, and is there for nobody else", async () => {
    const h = await house();
    const session = h.asked("web:u2", "restart the box", false);
    const chatId = h.db.prepare<{ chat_id: string }>("SELECT chat_id FROM turn_records WHERE session_id = ?").get(session)!.chat_id;
    h.requests.push({ id: "ap_1", gateway: APP_GATEWAY_ID, chatId, agentId: "nouva", tool: "exec" });
    const waiting = async () => (await h.ask<{ pending: { id: string }[] }>("/approvals")).body.pending.map((one) => one.id);
    expect(await waiting()).toEqual(["ap_1"]);
    as = "sari";
    expect(await waiting()).toEqual([]);
    expect((await h.ask("/approvals/ap_1/allow-once", { method: "POST" })).status).toBe(409);
    as = "rina";
    expect((await h.ask("/approvals/ap_1/allow-once", { method: "POST" })).status).toBe(200);
  });

  test("names the app, and says when the call is the app's own and not its agent's", async () => {
    const h = await house();
    const theirs = { agentId: "nouva", gatewayId: APP_GATEWAY_ID, chatId: newAppChat(h.id) };
    const own = { ...theirs, chatId: directChat(h.id, "web:u2") };
    const telegram = { agentId: "nouva", gatewayId: "telegram:main", chatId: "555" };
    for (const [n, { gatewayId, ...place }] of [theirs, own, telegram].entries()) {
      h.sessions.keepOpened({ gatewayId, ...place }, "telegram:555");
      h.requests.push({ id: `ap_${n}`, gateway: gatewayId, tool: "exec", ...place });
    }
    const apps = async () => (await h.ask<{ pending: ApprovalRequest[] }>("/approvals")).body.pending.map(({ app }) => app);
    expect(await apps()).toEqual([{ name: "Zed" }, { name: "Zed", itself: true }, undefined]);
  });
});

describe("opened", () => {
  test("what was asked is the app's by name, never its person's own words, and nothing is written in it here", async () => {
    const h = await house();
    const session = h.asked("web:u2", "what is left to do?");
    const { body } = await h.transcript(session);
    expect(body.session).toMatchObject({ app: "Zed", writable: false, gatewayId: APP_GATEWAY_ID });
    expect(body.turns.map((turn) => turn.senderName)).toEqual(["Zed"]);
    const sent = await h.ask("/chat/send", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sessionId: session, text: "hello" }) });
    expect(sent.status).toBe(409);
  });

  test("its files open there, the app's and the agent's, for whoever connected it and nobody else", async () => {
    const h = await house();
    const session = h.asked("web:u2", "what is left to do?");
    const { id } = (await h.transcript(session)).body.turns[0]!;
    for (const [name, direction] of [["list.txt", "in"], ["report.txt", "out"]] as const) {
      await writeTextFile(join(h.dir, name), `the ${name}`);
      h.turns.addAttachment(id, { name, mimeType: "text/plain", kind: "file", direction, path: join(h.dir, name) });
    }
    const files = (await h.transcript(session)).body.turns[0]!.attachments!;
    expect(files.map(({ name, direction }) => [name, direction])).toEqual([["list.txt", "in"], ["report.txt", "out"]]);
    const opened = () =>
      Promise.all(
        files.map(async ({ url }) => {
          const answer = await h.app.request(`/sessions/${encodeURIComponent(session)}/${url}`);
          return answer.ok ? await answer.text() : answer.status;
        }),
      );
    expect(await opened()).toEqual(["the list.txt", "the report.txt"]);
    as = "sari";
    expect(await opened()).toEqual([404, 404]);
  });

  test("the turn at work says so too", async () => {
    const h = await house();
    const session = h.asked("web:u2", "what is left to do?", false);
    expect((await h.ask<{ turn: { senderName?: string } }>(`/sessions/${encodeURIComponent(session)}/live?after=0`)).body.turn.senderName).toBe("Zed");
  });

  test("the name outlives the app's access; with nothing left to say it, it is a connected app", async () => {
    const h = await house();
    const session = h.asked("web:u2", "what is left to do?");
    h.db.prepare("UPDATE mcp_tokens SET revoked_at = 5 WHERE id = ?").run(h.id);
    expect((await h.transcript(session)).body.session?.app).toBe("Zed");
    h.db.prepare("DELETE FROM mcp_tokens WHERE id = ?").run(h.id);
    const { body } = await h.transcript(session);
    expect([body.session?.app, body.turns[0]?.senderName]).toEqual(["A connected app", "A connected app"]);
  });
});
