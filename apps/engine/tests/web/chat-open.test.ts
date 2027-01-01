/**
 * `GET /chat/open` (`web/control/routes/chat-open.ts`): what a page of Chats reads as it opens, in one answer. Asked of a
 * whole install, as an admin, an operator, somebody who only looks and nobody at all: each part is what its own route
 * answers that reader, a refusal the same, so nothing is shown here that is not shown there. And what did not change
 * since the page read it is named and not sent.
 */

import { afterAll, afterEach, beforeAll, describe, expect, setSystemTime, test } from "bun:test";
import { Hono } from "hono";
import { sessionIdFor } from "@nouride/shared";
import type { ChatOpenPayload, KnowledgeCollection, RunningHere, Transcript } from "@nouride/wire";
import { SESSION_COOKIE } from "@/modules/users/auth.ts";
import { RoomStore } from "@/modules/rooms/rooms.store.ts";
import { addPending } from "@/modules/memory/knowledge/files.ts";
import { marked, markOf } from "@/modules/web/control/marks.ts";
import { registerChatOpenRoute } from "@/modules/web/control/routes/chat-open.ts";
import type { ControlApp, ControlDeps } from "@/modules/web/control/types.ts";
import { bindWebServer } from "@/modules/web/server.ts";
import { wholeInstall } from "../contracts/dashboard-wire/install.ts";

const AROUND = ["me", "setup", "status", "chats", "approvals", "access", "gateways", "drafts", "steps", "missions", "proposals", "knowledge", "automations", "commands", "health"];
const IN_SESSION = ["transcript", "live", "notes", "choices", "artifact"];
const IN_ROOM = ["transcript", "live", "room", "pins"];

let install: Awaited<ReturnType<typeof wholeInstall>>;
/** The cookie of each reader: the admin whose conversation it is, another account of each role, and nobody. */
let readers: Record<"admin" | "operator" | "viewer" | "nobody", string | null>;
let tester: string;
/** Another conversation of the admin's, whose newest turn is over. */
const OVER = { agentId: "nouva", gatewayId: "web:dashboard", chatId: "web-over" };
let session: string;

beforeAll(async () => {
  install = await wholeInstall();
  const account = async (username: string, role: "operator" | "viewer") => {
    const user = await install.users.create({ username, password: "a-password-of-theirs", role, createdBy: "test" });
    return `${SESSION_COOKIE}=${install.users.startSession(user.id).token}`;
  };
  tester = install.users.list().find((user) => user.username === "tester")!.id;
  const admin = `${SESSION_COOKIE}=${install.users.startSession(tester).token}`;
  readers = { admin, operator: await account("rina", "operator"), viewer: await account("tamu", "viewer"), nobody: null };

  session = sessionIdFor(OVER);
  said("what is the wifi called?", "Rumah-Tamu, for guests.");
  install.bench.sessions.save(OVER, [{ role: "user", content: "what is the wifi called?", timestamp: Date.now() }], 1);
  new RoomStore(install.bench.db).create({ gatewayId: "web:dashboard", chatId: "room_1", agentIds: ["nouva"], title: "Money", createdBy: "tester" });
});
/** The admin asked something there and was answered. */
function said(prompt: string, reply: string): void {
  const { turns } = install.bench;
  const turn = turns.begin({ sessionId: session, ...OVER, senderId: tester, prompt })!;
  turns.step(turn, "tool", "knowledge_search wifi", { callId: "c1", name: "knowledge_search" });
  turns.finish(turn, { status: "done", reply });
}
afterAll(() => install.close());
afterEach(() => {
  setSystemTime();
});

const open = async (query: string, as: string | null): Promise<{ status: number; text: string; payload: ChatOpenPayload }> => {
  const answer = await install.request(`/chat/open?${query}`, as);
  const text = await answer.text();
  return { status: answer.status, text, payload: JSON.parse(text) as ChatOpenPayload };
};
/** The parts of an answer as the next opening names them. */
const marksOf = ({ parts }: ChatOpenPayload) => Object.entries(parts).map(([name, part]) => (part.mark ? `${name}.${part.mark}` : name)).join(",");

/** What the daemon counts by itself from one moment to the next. */
const COUNTED = ["uptime", "durable", "memory"];
const still = (data: unknown) => (data && typeof data === "object" && !Array.isArray(data) ? Object.fromEntries(Object.entries(data).filter(([name]) => !COUNTED.includes(name))) : data);

describe("each part is what its own route answers the one who asks", () => {
  const routes = (id: string): Record<string, string> => ({
    me: "/auth/me", setup: "/setup/state", status: "/status", chats: "/chat-list", approvals: "/approvals", access: "/access", gateways: "/gateways", drafts: "/skills/drafts",
    steps: "/automations/waiting", missions: "/missions", proposals: "/memory/proposals", knowledge: "/knowledge", automations: "/automations", commands: "/commands",
    ...(id === "room_1"
      ? { transcript: "/rooms/room_1/turns?limit=30&steps=fold", live: "/rooms/room_1/live", room: "/rooms/room_1", pins: "/rooms/room_1/pins" }
      : { transcript: `/sessions/${id}/turns?limit=30&steps=fold`, live: `/sessions/${id}/live?brief=1`, notes: `/sessions/${id}/notes`, choices: `/chat/choices?session=${id}`, artifact: `/sessions/${id}/artifact` }),
  });

  test.each([
    ["admin", "a conversation"],
    ["operator", "a conversation"],
    ["viewer", "a conversation"],
    ["admin", "a room"],
    ["operator", "a room"],
    ["viewer", "a room"],
  ] as const)("%s, in %s of the admin's", async (who, what) => {
    const id = what === "a room" ? "room_1" : install.asked.session;
    const { payload } = await open(what === "a room" ? `room=${id}` : `session=${id}`, readers[who]);
    expect(payload.same).toEqual([]);
    expect(Object.keys(payload.parts).sort()).toEqual([...AROUND, ...(what === "a room" ? IN_ROOM : IN_SESSION)].sort());
    for (const [name, route] of Object.entries(routes(id))) {
      const own = await install.request(route, readers[who]);
      expect({ name, status: payload.parts[name]!.status, data: still(payload.parts[name]!.data) }).toEqual({ name, status: own.status, data: still(await own.json()) });
    }
  });

  test("the daemon's health, which is read outside this API, is what it answers there, with the same mark", async () => {
    const { config } = install.ctx;
    const web = bindWebServer({ ...config, dashboard: { ...config.dashboard, host: "127.0.0.1", port: 0 } }, install.ctx.startedAt, { phase: "ready" });
    try {
      web.serve(install.ctx);
      const own = await fetch(`http://127.0.0.1:${web.server.port}/api/health`);
      const { payload } = await open("since=health", readers.viewer);
      expect(still(payload.parts.health!.data)).toEqual(still(await own.json()));
      expect(own.headers.get("x-nouride-mark")).toBe(payload.parts.health!.mark!);
    } finally {
      await web.server.stop(true);
    }
  });

  test("somebody else's conversation is one that is not there, to an operator: no word of it, its title or its plan", async () => {
    const mine = await open(`session=${install.asked.session}`, readers.admin);
    expect(mine.text).toContain("is the disk full?");
    expect(mine.text).toContain("Measure the cache");
    const theirs = await open(`session=${install.asked.session}`, readers.operator);
    expect(theirs.payload.parts.transcript).toMatchObject({ status: 200, data: { session: null, turns: [] } });
    expect(theirs.text).not.toMatch(/is the disk full|40% used|Measure the cache|clean the build/);
    const room = await open("room=room_1", readers.operator);
    expect(room.payload.parts.transcript!.status).toBe(404);
    expect(room.text).not.toContain("Money");
  });

  test("a mark of it, however it was come by, says nothing of it either", async () => {
    const mine = await open(`session=${install.asked.session}`, readers.admin);
    const { payload } = await open(`session=${install.asked.session}&since=${marksOf(mine.payload)}`, readers.operator);
    expect(payload.same.filter((name) => ["transcript", "notes", "missions", "me"].includes(name))).toEqual([]);
  });

  test("nobody signed in is refused the whole of it", async () => {
    const answer = await open(`session=${install.asked.session}`, readers.nobody);
    expect(answer.status).toBe(401);
    expect(Object.keys(answer.payload)).not.toContain("parts");
  });
});

describe("what did not change is named and not sent", () => {
  test("opened again hours later with nothing new said, a conversation is brought up to date by a few hundred characters", async () => {
    const first = await open(`session=${session}`, readers.admin);
    setSystemTime(Date.now() + 3 * 60 * 60 * 1000);
    const again = await open(`session=${session}&since=${marksOf(first.payload)}`, readers.admin);
    expect(again.payload.parts).toEqual({});
    expect(again.payload.same.sort()).toEqual([...AROUND, ...IN_SESSION].sort());
    expect(again.text.length).toBeLessThan(500);
  });

  test("what is another by now comes whole, with its new mark, beside what is not", async () => {
    const first = await open(`session=${session}`, readers.admin);
    said("and the password?", "It is on the router.");
    const { payload } = await open(`session=${session}&since=${marksOf(first.payload)}`, readers.admin);
    // Its row in the list moved with it.
    expect(Object.keys(payload.parts).sort()).toEqual(["chats", "live", "transcript"]);
    expect((payload.parts.transcript!.data as Transcript).turns.map((one) => one.reply)).toEqual(["Rumah-Tamu, for guests.", "It is on the router."]);
    expect(payload.parts.transcript!.mark).not.toBe(first.payload.parts.transcript!.mark);
    const own = await install.request(`/sessions/${session}/turns?limit=30&steps=fold`, readers.admin);
    expect(own.headers.get("x-nouride-mark")).toBe(payload.parts.transcript!.mark!);
  });

  test("only what is named is answered, each once, and a name there is nothing for is passed over", async () => {
    const { payload } = await open(`session=${session}&since=chats,chats.0000,notes,nothing,toString,pins`, readers.admin);
    expect(payload).toEqual({ epoch: expect.any(String) as unknown as string, same: [], parts: { chats: expect.anything() as never, notes: expect.anything() as never } });
  });

  test("with no conversation named there is what is around one, and no more", async () => {
    const { payload } = await open("", readers.admin);
    expect(Object.keys(payload.parts).sort()).toEqual([...AROUND].sort());
  });
});

describe("a part that would keep the others waiting, or is not the page's to read here", () => {
  /** The route over others that answer as a test says: the daemon's own app with one part of it in another state. */
  const over = (routes: Record<string, () => Response | Promise<Response>>) => {
    const control = new Hono() as unknown as ControlApp;
    control.use("*", marked);
    for (const [path, answer] of Object.entries(routes)) control.get(path, answer);
    registerChatOpenRoute(control, {} as ControlDeps);
    return async (query: string) => (await (await control.request(`/chat/open?${query}`)).json()) as ChatOpenPayload;
  };
  const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

  test("one that does not answer is left out, within a moment", async () => {
    const ask = over({ "/commands": () => json({ commands: [] }), "/chat/choices": () => new Promise<Response>(() => {}) });
    const began = performance.now();
    const open = await ask("session=ses_1&since=commands,choices");
    expect(performance.now() - began).toBeLessThan(2_000);
    expect(Object.keys(open.parts)).toEqual(["commands"]);
  });

  test("a long list around the conversation is left to its own request, and a long conversation is not", async () => {
    const long = { rows: Array.from({ length: 2_000 }, (_, n) => `row ${n}`) };
    const ask = over({ "/missions": () => json(long), "/commands": () => json({ commands: [] }), "/sessions/ses_1/turns": () => json(long) });
    const first = await ask("session=ses_1&since=missions,commands,transcript");
    expect(Object.keys(first.parts).sort()).toEqual(["commands", "transcript"]);
    // One the page has already costs its name, however long it is.
    expect((await ask(`session=ses_1&since=missions.${markOf("/missions", JSON.stringify(long))}`)).same).toEqual(["missions"]);
  });

  test("a refusal travels with its status and its words, and has no mark to be named by", async () => {
    const ask = over({ "/missions": () => json({ error: "operator only" }, 403), "/commands": () => json({ error: "the disk is full" }, 500) });
    expect((await ask("since=missions.abc,commands")).parts).toEqual({ missions: { status: 403, data: { error: "operator only" } }, commands: { status: 500, data: { error: "the disk is full" } } });
  });

  test("what is no answer in JSON's words is left out: a file, a page, one packed already", async () => {
    const ask = over({
      "/commands": () => new Response("<html>", { headers: { "content-type": "text/html" } }),
      "/missions": () => json([], 200, { "content-disposition": "attachment" }),
      "/approvals": () => json([], 200, { "content-encoding": "gzip" }),
    });
    expect(await ask("since=commands,missions,approvals")).toEqual({ same: [], parts: {} });
  });
});

describe("what each route says for it", () => {
  test("a turn that is over is named by the live read beside the history, which has its words", async () => {
    const live = async (query: string) => (await (await install.request(`/sessions/${session}/live${query}`, readers.admin)).json()) as { turn: { id: string; reply: string } | null } & Partial<RunningHere>;
    const whole = await live("");
    expect(whole.turn?.reply).toBe("It is on the router.");
    const brief = await live("?brief=1");
    expect(brief).toMatchObject({ turn: null, over: { id: whole.turn!.id, cursor: 1 }, jobs: [] });
    // One at work is said whole either way: the history does not have it.
    const working = (await (await install.request(`/sessions/${install.asked.session}/live?brief=1`, readers.admin)).json()) as { turn: { status: string } | null; over?: unknown };
    expect(working.turn?.status).toBe("running");
    expect(working.over).toBeUndefined();
  });

  test("a collection says how many documents wait in it for a yes, and an archived one or one with none says nothing", async () => {
    const collections = async () => ((await (await install.request("/knowledge", readers.admin)).json()) as { collections: KnowledgeCollection[] }).collections;
    expect((await collections()).filter((one) => one.waiting !== undefined)).toEqual([]);
    const from = { title: "Boiler", savedAt: 1, agent: "nouva", from: "Gading, in a chat with Nouva" };
    for (const [id, name] of [["house", "boiler.md"], ["house", "roof.md"], ["old", "stale.md"]] as const) {
      expect(await addPending(install.home.knowledgeRoot, id, name, new TextEncoder().encode("kept aside"), from as never)).toEqual({ path: name });
    }
    expect((await collections()).filter((one) => one.waiting !== undefined).map((one) => [one.id, one.waiting])).toEqual([["house", 2]]);
  });
});
