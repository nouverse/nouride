/**
 * A mission as what is open while its person writes (`writtenThere` in `web/control/page.ts`): on the mission's own page,
 * where the chat that floats over it is told which one, and with that page in the panel beside a chat.
 *
 * Over the real pipeline and the dashboard's own connection, with the missions on a database of their own: what is held
 * is what the message carries to the agent, and that nobody is told of a mission they may not see.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { Hono } from "hono";
import type { OpenInPane } from "@nouride/shared";
import { LocalGateway } from "@/modules/gateways/local.ts";
import { NotesStore } from "@/modules/notes/store.ts";
import { RoomStore } from "@/modules/rooms/rooms.store.ts";
import { registerChatRoutes } from "@/modules/web/control/routes/chat.ts";
import { missionsHarness, NO_APPROVALS } from "../missions/harness.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";

/** Rina is the person the missions here are started by, from Telegram. */
const PEOPLE = [
  { key: "gading", name: "Gading", ids: ["web:u1"] },
  { key: "rina", name: "Rina", ids: ["web:u2", "telegram:8142"] },
  { key: "sari", name: "Sari", ids: ["web:u4"] },
];
const account = (id: string, username: string, role: "admin" | "operator") => ({ kind: "user", actor: username, role, user: { id, username, displayName: "", role } });
const ACCOUNTS = {
  gading: account("u1", "gading", "admin"),
  rina: account("u2", "rina", "operator"),
  sari: account("u4", "sari", "operator"),
};
type Who = keyof typeof ACCOUNTS;

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const undo of cleanup.splice(0).reverse()) undo();
});

/** A daemon with two agents, the dashboard's chat, and a mission of Nouva's that Rina started. */
async function daemon() {
  const local = new LocalGateway();
  const bench: Bench = await pipelineBench({
    turns: Array.from({ length: 6 }, (_, n) => ({ text: `answer ${n + 1}` })),
    gateways: [local],
    agents: ["nouva", "nox"],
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
    local,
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
  registerChatRoutes(app as never, deps as never);
  /** What the agent is handed as open, of a message sent so. */
  const open = async (who: Who, body: Record<string, unknown>): Promise<OpenInPane | undefined> => {
    as = who;
    const res = await app.request("/chat/send", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "how far is it?", agent: "nox", ...body }) });
    expect(res.status).toBe(200);
    return dispatched.at(-1)!.open;
  };
  return { h, bench, mission, open };
}

const pageAt = (path: string) => ({ page: { path, title: "Missions", subject: "The shop" } });

describe("a message written on a mission's page", () => {
  test("carries that mission, at whichever of its tabs, and no other page's does", async () => {
    const d = await daemon();
    const shop: OpenInPane = { kind: "mission", id: d.mission.id };
    for (const path of [`/dashboard/missions/${d.mission.id}`, `/dashboard/missions/${d.mission.id}?tab=details`, `/missions/${d.mission.id}/`]) expect({ path, open: await d.open("rina", pageAt(path)) }).toEqual({ path, open: shop });
    for (const path of ["/dashboard/missions", "/dashboard/agents/nouva", `/dashboard/work?from=${d.mission.id}`]) expect({ path, open: await d.open("rina", pageAt(path)) }).toEqual({ path, open: undefined });
    await d.bench.pipeline.idle();
  }, 20_000);

  test("is told of none where its writer may not see it, or it is gone", async () => {
    const d = await daemon();
    const at = pageAt(`/dashboard/missions/${d.mission.id}`);
    expect(await d.open("gading", at)).toEqual({ kind: "mission", id: d.mission.id });
    expect(await d.open("sari", at)).toBeUndefined();
    expect(await d.open("rina", pageAt("/dashboard/missions/msn_gone"))).toBeUndefined();
    await d.bench.pipeline.idle();
  }, 20_000);
});

describe("a mission's page open beside any chat", () => {
  test("is passed on where its reader sees the mission, and not where they do not; what else is open goes on as it came", async () => {
    const d = await daemon();
    const shop: OpenInPane = { kind: "mission", id: d.mission.id };
    expect(await d.open("rina", { open: shop })).toEqual(shop);
    expect(await d.open("gading", { open: shop })).toEqual(shop);
    expect(await d.open("sari", { open: shop })).toBeUndefined();
    expect(await d.open("rina", { open: { kind: "mission", id: "msn_gone" } })).toBeUndefined();
    const file: OpenInPane = { kind: "file", id: "turn_1/0", at: 42 };
    expect(await d.open("sari", { open: file })).toEqual(file);
    await d.bench.pipeline.idle();
  }, 20_000);
});
