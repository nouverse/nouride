/**
 * Asking an agent about its mission from the mission's page (`web/control/ask-chat.ts`): one chat for each mission and
 * person, whose id is made by the page's answer and read again by the route that takes its messages.
 *
 * Over the real pipeline and the dashboard's own connection, with the missions on a database of their own: what is held
 * is who may begin such a chat, with which agent and under what name, and what is said to be open in it.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { Hono } from "hono";
import { sessionIdFor, type OpenInPane } from "@nouride/shared";
import { LocalGateway } from "@/modules/gateways/local.ts";
import type { Mission } from "@/modules/missions/types.ts";
import { NotesStore } from "@/modules/notes/store.ts";
import { RoomStore } from "@/modules/rooms/rooms.store.ts";
import { registerChatRoutes } from "@/modules/web/control/routes/chat.ts";
import { registerMissionRoutes } from "@/modules/web/control/routes/missions.ts";
import { missionsHarness, NO_APPROVALS } from "../missions/harness.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";

const LOCAL = "web:dashboard";
/** Rina is the person the missions here are started by, from Telegram. */
const PEOPLE = [
  { key: "gading", name: "Gading", ids: ["web:u1"] },
  { key: "rina", name: "Rina", ids: ["web:u2", "telegram:8142"] },
  { key: "sari", name: "Sari", ids: ["web:u4"] },
];
const account = (id: string, username: string, role: "admin" | "operator" | "viewer") => ({ kind: "user", actor: username, role, user: { id, username, displayName: "", role } });
const ACCOUNTS = {
  gading: account("u1", "gading", "admin"),
  rina: account("u2", "rina", "operator"),
  sari: account("u4", "sari", "operator"),
  looks: { ...account("u2", "rina", "viewer") },
  token: { kind: "token", actor: "token", role: "admin" },
};
type Who = keyof typeof ACCOUNTS;
type Asks = { chatId: string; sessionId?: string } | undefined;

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const undo of cleanup.splice(0).reverse()) undo();
});

/** A daemon with two agents, the dashboard's chat, and a mission of Nouva's that Rina started. */
async function daemon(over: { agentToml?: string; noChat?: boolean } = {}) {
  const local = new LocalGateway();
  const bench: Bench = await pipelineBench({
    turns: Array.from({ length: 6 }, (_, n) => ({ text: `answer ${n + 1}` })),
    gateways: [local],
    agents: [{ id: "nouva", ...(over.agentToml ? { configToml: over.agentToml } : {}) }, "nox"],
  });
  cleanup.push(bench.dispose);
  bench.pipeline.attach();
  const h = await missionsHarness({ agents: ["nouva", "nox"], settings: { perAgent: 9, maxRunning: 9 } });
  const mission = await h.start("put the shop online", { title: "The shop", agentId: "nouva" });
  /** Each message the route handed the dashboard's connection, as it did. */
  const dispatched: Parameters<LocalGateway["dispatch"]>[0][] = [];
  const dispatch = local.dispatch.bind(local);
  local.dispatch = (request) => (dispatched.push(request), dispatch(request));
  const deps = {
    ...(over.noChat ? {} : { local }),
    missions: h.missions,
    approvals: NO_APPROVALS,
    sessions: bench.sessions,
    turns: bench.turns,
    registry: bench.registry,
    pipeline: bench.pipeline,
    providers: bench.providers,
    rooms: new RoomStore(bench.db),
    notes: new NotesStore(`${bench.dataDir}/notes`),
    audit: { record: () => undefined },
    ctx: { config: { daemon: { ...bench.config.daemon, orchestrator: "nox" }, people: PEOPLE } },
  };
  let as: Who = "rina";
  const app = new Hono<{ Variables: { principal: unknown } }>();
  app.use("*", async (c, next) => {
    c.set("principal", ACCOUNTS[as]);
    await next();
  });
  for (const register of [registerChatRoutes, registerMissionRoutes]) register(app as never, deps as never);
  const call = async (who: Who, method: "GET" | "POST", path: string, body?: unknown): Promise<{ status: number; body: Record<string, unknown> }> => {
    as = who;
    const res = await app.request(path, { method, ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  const asks = async (who: Who, of: Mission = mission): Promise<Asks> => (await call(who, "GET", `/missions/${of.id}`)).body.asks as Asks;
  const say = (who: Who, body: Record<string, unknown>) => call(who, "POST", "/chat/send", { text: "how far is it?", ...body });
  return { h, bench, mission, dispatched, call, asks, say };
}

const OPEN_AGENT = '[agent]\naccess = "open"\n\n[open]\nmax_daily_tokens = 1000000\nmax_daily_messages_per_person = 100\n\n[llm]\nprovider = "test"\n';

describe("where a mission's page asks its agent", () => {
  test("one chat for each mission and person, the same each time it is read, and its conversation once it is begun", async () => {
    const d = await daemon();
    const chatId = `about-${d.mission.id}-u2`;
    expect(await d.asks("rina")).toEqual({ chatId });
    expect(await d.asks("rina")).toEqual({ chatId });
    // An admin who opens her mission asks in a chat of their own.
    expect(await d.asks("gading")).toEqual({ chatId: `about-${d.mission.id}-u1` });
    expect(await d.asks("token")).toEqual({ chatId: `about-${d.mission.id}-terminal` });
    const { sessionId } = (await d.say("rina", { chatId })).body;
    expect(await d.asks("rina")).toEqual({ chatId, sessionId: String(sessionId) });
    expect(await d.asks("gading")).toEqual({ chatId: `about-${d.mission.id}-u1` });
    await d.bench.pipeline.idle();
  }, 20_000);

  test("in every state of the mission: a draft, at work, ended", async () => {
    const d = await daemon();
    const draft = await d.h.start("write the news", { title: "The news", agentId: "nouva", byAgent: "nouva", proposed: true });
    expect(await d.asks("rina", draft)).toEqual({ chatId: `about-${draft.id}-u2` });
    d.h.missions.stop(d.mission.id, "Rina");
    expect(await d.asks("rina")).toEqual({ chatId: `about-${d.mission.id}-u2` });
  });

  test("none for an account that only reads, nor with no chat on the dashboard", async () => {
    const d = await daemon();
    expect(await d.asks("looks")).toBeUndefined();
    expect(await (await daemon({ noChat: true })).asks("rina")).toBeUndefined();
  });

  test("none where nobody answers: its agent is gone, switched off, or open to everyone", async () => {
    const gone = await daemon();
    gone.h.store.save({ ...gone.h.store.get(gone.mission.id)!, agentId: "deleted" });
    expect(await gone.asks("rina")).toBeUndefined();
    const off = await daemon();
    off.bench.registry.get("nouva")!.config.enabled = false;
    expect(await off.asks("rina")).toBeUndefined();
    expect(await (await daemon({ agentToml: OPEN_AGENT })).asks("rina")).toBeUndefined();
  });
});

describe("its first message", () => {
  test("begins it: with the mission's agent whoever the message names, under the mission's name, the sender's, and with the mission open", async () => {
    const d = await daemon();
    const chatId = `about-${d.mission.id}-u2`;
    const sent = await d.say("rina", { chatId, agent: "nox" });
    expect(sent.status).toBe(200);
    const id = sessionIdFor({ agentId: "nouva", gatewayId: LOCAL, chatId });
    expect(sent.body).toMatchObject({ sessionId: id });
    expect(d.dispatched).toHaveLength(1);
    expect(d.dispatched[0]).toMatchObject({ chatId, agent: "nouva", open: { kind: "mission", id: d.mission.id } });
    expect(d.bench.sessions.find(id)).toMatchObject({ agentId: "nouva", title: "The shop", openedBy: "web:u2" });
    // Its first answer does not name it over, and no model is asked to.
    await d.bench.pipeline.idle();
    expect(d.bench.sessions.find(id)!.title).toBe("The shop");
    expect(d.bench.namings).toHaveLength(0);
    // Started again, as every morning starts it, it is still called by its mission; its person may call it otherwise.
    const key = { agentId: "nouva", gatewayId: LOCAL, chatId };
    d.bench.sessions.clear(key);
    expect(d.bench.sessions.find(id)!.title).toBe("The shop");
    d.bench.sessions.rename(key, "Toko");
    expect(d.bench.sessions.find(id)!.title).toBe("Toko");
  }, 20_000);

  test("one its person gave another name keeps it, though they write in it by the mission's page again", async () => {
    const d = await daemon();
    const chatId = `about-${d.mission.id}-u2`;
    const { sessionId } = (await d.say("rina", { chatId })).body;
    await d.bench.pipeline.idle();
    d.bench.sessions.rename({ agentId: "nouva", gatewayId: LOCAL, chatId }, "Toko");
    expect((await d.say("rina", { chatId })).body).toMatchObject({ sessionId });
    await d.bench.pipeline.idle();
    expect(d.bench.sessions.find(String(sessionId))!.title).toBe("Toko");
  }, 20_000);

  test("an unnamed mission's chat is called by its goal's first words", async () => {
    const d = await daemon();
    const mission = await d.h.start("# Tidy the logs\nand keep a week of them", { agentId: "nouva" });
    d.h.store.save({ ...d.h.store.get(mission.id)!, title: "" });
    const { sessionId } = (await d.say("rina", { chatId: `about-${mission.id}-u2` })).body;
    expect(d.bench.sessions.find(String(sessionId))!.title).toBe("Tidy the logs");
    await d.bench.pipeline.idle();
  }, 20_000);

  test("is refused as a chat that is not there where the id names somebody else, a mission that is not the sender's to see, or none", async () => {
    const d = await daemon();
    for (const [who, chatId] of [
      ["sari", `about-${d.mission.id}-u2`],
      ["gading", `about-${d.mission.id}-u2`],
      ["sari", `about-${d.mission.id}-u4`],
      ["rina", "about-msn_gone-u2"],
      ["token", `about-${d.mission.id}-u2`],
    ] as const) {
      const sent = await d.say(who, { chatId });
      expect({ who, chatId, status: sent.status }).toEqual({ who, chatId, status: 404 });
      expect(d.bench.sessions.find(chatId)).toBeNull();
    }
    expect(d.dispatched).toEqual([]);
    // Any other name a client gives a new chat is its own affair, as before.
    expect((await d.say("sari", { chatId: "about-the-shop" })).status).toBe(200);
    await d.bench.pipeline.idle();
  }, 20_000);
});

describe("a chat about a mission that is there", () => {
  test("goes on from Chats with the mission open, though the page says nothing of it, and goes on without it once the mission is gone", async () => {
    const d = await daemon();
    const { sessionId } = (await d.say("rina", { chatId: `about-${d.mission.id}-u2` })).body;
    await d.bench.pipeline.idle();
    expect((await d.say("rina", { sessionId })).status).toBe(200);
    expect(d.dispatched.at(-1)!.open).toEqual({ kind: "mission", id: d.mission.id });
    await d.bench.pipeline.idle();
    d.h.missions.stop(d.mission.id, "Rina");
    expect(await d.h.missions.delete(d.mission.id, "Rina")).not.toHaveProperty("refused");
    expect((await d.say("rina", { sessionId })).status).toBe(200);
    expect(d.dispatched).toHaveLength(3);
    expect(d.dispatched.at(-1)!.open).toBeUndefined();
    await d.bench.pipeline.idle();
  }, 20_000);

  test("another member cannot write in it by its id", async () => {
    const d = await daemon();
    const chatId = `about-${d.mission.id}-u2`;
    const { sessionId } = (await d.say("rina", { chatId })).body;
    expect((await d.say("sari", { sessionId })).status).toBe(404);
    expect((await d.say("sari", { chatId })).status).toBe(404);
    expect(d.dispatched).toHaveLength(1);
    await d.bench.pipeline.idle();
  }, 20_000);
});

describe("a mission's page open beside any chat", () => {
  test("is passed on where its reader sees the mission, and not where they do not; what else is open goes on as it came", async () => {
    const d = await daemon();
    const passed = async (who: Who, open: OpenInPane) => {
      expect((await d.say(who, { agent: "nox", open })).status).toBe(200);
      return d.dispatched.at(-1)!.open;
    };
    const shop: OpenInPane = { kind: "mission", id: d.mission.id };
    expect(await passed("rina", shop)).toEqual(shop);
    expect(await passed("gading", shop)).toEqual(shop);
    expect(await passed("sari", shop)).toBeUndefined();
    expect(await passed("rina", { kind: "mission", id: "msn_gone" })).toBeUndefined();
    const file: OpenInPane = { kind: "file", id: "turn_1/0", at: 42 };
    expect(await passed("sari", file)).toEqual(file);
    await d.bench.pipeline.idle();
  }, 20_000);

  test("what is open beside a chat about a mission is what is open: the mission only where nothing else is", async () => {
    const d = await daemon();
    const file: OpenInPane = { kind: "file", id: "turn_1/0" };
    const { sessionId } = (await d.say("rina", { chatId: `about-${d.mission.id}-u2`, open: file })).body;
    expect(d.dispatched.at(-1)!.open).toEqual(file);
    const other = await d.h.start("write the news", { title: "The news", agentId: "nouva" });
    await d.say("rina", { sessionId, open: { kind: "mission", id: other.id } });
    expect(d.dispatched.at(-1)!.open).toEqual({ kind: "mission", id: other.id });
    await d.bench.pipeline.idle();
  }, 20_000);
});
