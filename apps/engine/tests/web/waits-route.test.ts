/**
 * What the chat's strip is handed (`chat-waits.ts`, read by `pipeline/running-here.ts`) and its Stop
 * (`routes/conversations.ts`). What the pipeline waits on is its own test (`pipeline/waited.test.ts`); this one holds
 * the rows: an ask and a helper waited on, then the jobs, each with the agent it is and what it was asked, a server
 * marked as one; `needs you` where an approval of that agent's waits in this chat and not another's; and Stop, for one
 * that is there, gone or another chat's. The rows of real jobs and missions are `pipeline/running-here.test.ts`.
 */

import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import { Hono } from "hono";
import { removePath } from "@nouride/runtime";
import { sessionIdFor } from "@nouride/shared";
import type { RunningJob, WaitingMessage } from "@nouride/wire";
import { openAndMigrate } from "@/db/index.ts";
import { SessionStore } from "@/modules/sessions/sessions.store.ts";
import { registerChatRoutes } from "@/modules/web/control/routes/chat.ts";
import { registerConversationRoutes } from "@/modules/web/control/routes/conversations.ts";
import type { WaitedWork } from "@/modules/pipeline/waited.ts";
import { tempDir, turnStore } from "../helpers.ts";

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const fn of cleanup.splice(0).reverse()) fn();
});

const WHERE = { agentId: "nouva", gatewayId: "web:dashboard", chatId: "web-1" };
const SESSION = sessionIdFor(WHERE);
const AT = 1_800_000_000_000;

async function mount(options: { pendingFor?: { agentId: string; chatId: string }[]; principal?: unknown; messages?: WaitingMessage[]; folded?: Record<string, string> } = {}) {
  const dataDir = tempDir("waits");
  cleanup.push(() => removePath(dataDir));
  const db = await openAndMigrate(join(dataDir, "test.db"));
  cleanup.push(() => db.close());
  const sessions = new SessionStore(db);
  sessions.save(WHERE, [{ role: "user", content: "hello" }], 10);
  const waited: WaitedWork[] = [
    { id: "wait_1", kind: "ask", agentId: "nox", task: "Which step failed?", gatewayId: WHERE.gatewayId, chatId: WHERE.chatId, turnId: "turn_1", startedAt: AT, state: "working" },
    { id: "wait_2", kind: "helper", agentId: "nouva", task: "Read the build log", gatewayId: WHERE.gatewayId, chatId: WHERE.chatId, turnId: "turn_1", startedAt: AT + 1, state: "done" },
    { id: "wait_3", kind: "ask", agentId: "nera", task: "Elsewhere", gatewayId: WHERE.gatewayId, chatId: "web-2", startedAt: AT + 2, state: "working" },
  ];
  const stops: string[] = [];
  const pipeline = {
    asideIn: () => false,
    messagesWaiting: (at: typeof WHERE) => (at.agentId === WHERE.agentId && at.gatewayId === WHERE.gatewayId && at.chatId === WHERE.chatId ? (options.messages ?? []) : []),
    messagesFolded: (gatewayId: string, chatId: string) => (gatewayId === WHERE.gatewayId && chatId === WHERE.chatId ? (options.folded ?? {}) : {}),
    waitedIn: (gatewayId: string, chatId: string) => waited.filter((work) => work.gatewayId === gatewayId && work.chatId === chatId),
    findWaited: (id: string) => waited.find((work) => work.id === id),
    stopWaited: (id: string) => (stops.push(id), waited.find((work) => work.id === id)?.state === "working"),
  };
  const job = (id: string, more: Record<string, unknown>) => ({ id, agentId: "nouva", gatewayId: WHERE.gatewayId, chatId: WHERE.chatId, startedAt: AT + 10, brief: null, ask: null, ...more });
  const jobs = {
    running: (agentId: string) =>
      agentId !== "nouva"
        ? []
        : [
            job("job_ask", { kind: "ask", command: "ask nera: Did the tests pass?", ask: { agent: "nera", task: "Did the tests pass?" } }),
            job("job_helper", { kind: "helper", command: "helper: Check the links", brief: { goal: "Check the links", context: "", deliverable: "" } }),
            job("job_cmd", { kind: "command", command: "bun run build" }),
            job("job_srv", { kind: "command", command: "bun run dev" }),
            job("job_there", { kind: "command", command: "elsewhere", chatId: "web-9" }),
          ],
    isService: (id: string) => id === "job_srv",
  };
  const approvals = { pending: () => (options.pendingFor ?? []).map((p, i) => ({ id: `ap_${i}`, ...p })) };
  const app = new Hono<{ Variables: { principal: unknown } }>();
  app.use("*", async (c, next) => {
    c.set("principal", options.principal ?? { kind: "user", actor: "admin", role: "admin", user: { id: "u0", username: "admin" } });
    await next();
  });
  const deps = { local: { id: "web:dashboard" }, sessions, turns: turnStore(db), jobs, approvals, pipeline, audit: { record: () => undefined }, ctx: { config: { daemon: {}, people: [] } } } as never;
  registerChatRoutes(app as never, deps);
  registerConversationRoutes(app as never, deps);
  return {
    stops,
    live: async () => (await (await app.request(`/sessions/${encodeURIComponent(SESSION)}/live`)).json()) as { jobs: RunningJob[]; elsewhere?: number; waiting?: WaitingMessage[]; foldedInto?: Record<string, string> },
    stop: async (id: string) => {
      const res = await app.request(`/waits/${id}/stop`, { method: "POST" });
      return [res.status, await res.json()] as const;
    },
  };
}

test("the strip's rows: what the turn waits on first, then the jobs, each with its agent and what it was asked", async () => {
  const h = await mount();
  expect((await h.live()).jobs).toEqual([
    { id: "wait_1", command: "ask nox: Which step failed?", startedAt: AT, kind: "ask", agentId: "nox", task: "Which step failed?", state: "working", waited: true },
    { id: "wait_2", command: "helper: Read the build log", startedAt: AT + 1, kind: "helper", agentId: "nouva", task: "Read the build log", state: "done", waited: true },
    { id: "job_ask", command: "ask nera: Did the tests pass?", startedAt: AT + 10, kind: "ask", agentId: "nera", state: "working", task: "Did the tests pass?" },
    { id: "job_helper", command: "helper: Check the links", startedAt: AT + 10, kind: "helper", agentId: "nouva", state: "working", task: "Check the links" },
    { id: "job_cmd", command: "bun run build", startedAt: AT + 10, kind: "command" },
    { id: "job_srv", command: "bun run dev", startedAt: AT + 10, kind: "command", service: true },
  ]);
  // The job this agent started from another chat is a number here, and no row.
  expect((await h.live()).elsewhere).toBe(1);
});

test("needs you: an approval of that agent's waiting in this chat, and not one in another chat", async () => {
  const h = await mount({ pendingFor: [{ agentId: "nox", chatId: WHERE.chatId }, { agentId: "nera", chatId: "web-7" }] });
  const states = Object.fromEntries((await h.live()).jobs.map((row) => [row.id, row.state]));
  expect(states).toEqual({ wait_1: "needs you", wait_2: "done", job_ask: "working", job_helper: "working", job_cmd: undefined, job_srv: undefined });
});

test("the messages no turn has taken yet, as the pipeline says them; with none, nothing", async () => {
  const messages = [{ id: "m2", text: "and this one" }, { id: "m3", text: "", files: 2 }];
  expect((await (await mount({ messages })).live()).waiting).toEqual(messages);
  expect("waiting" in (await (await mount()).live())).toBe(false);
});

test("what became part of a later message, by its id with that one's; with none, nothing", async () => {
  expect((await (await mount({ folded: { m1: "m2" } })).live()).foldedInto).toEqual({ m1: "m2" });
  expect("foldedInto" in (await (await mount()).live())).toBe(false);
});

test("Stop: one working is stopped; one ended is not running; one not there is not found", async () => {
  const h = await mount();
  expect(await h.stop("wait_1")).toEqual([200, { ok: true, id: "wait_1" }]);
  expect(await h.stop("wait_2")).toEqual([409, { error: "not running", id: "wait_2" }]);
  expect(await h.stop("wait_404")).toEqual([404, { error: "no such wait", id: "wait_404" }]);
  expect(h.stops).toEqual(["wait_1", "wait_2"]);
});

test("Stop in a chat this reader may not open is answered as one not there, and stops nothing", async () => {
  // A member, not an admin: another person's dashboard chat is not theirs to open.
  const h = await mount({ principal: { kind: "user", actor: "rina", role: "member", user: { id: "u9", username: "rina" } } });
  expect(await h.stop("wait_3")).toEqual([404, { error: "no such wait", id: "wait_3" }]);
  expect(h.stops).toEqual([]);
});
