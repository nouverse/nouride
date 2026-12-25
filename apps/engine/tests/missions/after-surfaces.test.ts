/**
 * Where a person or an agent tells a mission to start after another, and where they read it: the `mission` tool's
 * `after` (start and edit, the id or a prefix of it), the control API's start and draft edit, and the mission as the
 * page reads it (the one it follows by name, and what holds it in the queue in its notice's words).
 */

import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import type { ToolContext } from "@nouride/shared";
import { registerMissionRoutes } from "@/modules/web/control/routes/missions.ts";
import { createMissionTools } from "@/modules/tools/builtins/mission.ts";
import { missionsHarness, NO_APPROVALS, STARTERS_CTX } from "./harness.ts";

const CHAT = { agentId: "nova", gatewayId: "telegram:nova", chatId: "8142", senderId: "8142", turnId: "turn_9" } as ToolContext;

interface Shown {
  id: string;
  status: string;
  after: { id: string; title: string | null; status: string | null } | null;
  queuedFor?: string;
}

async function setup() {
  const h = await missionsHarness({ settings: { perAgent: 5, maxRunning: 5 } });
  const control = new Hono<{ Variables: { principal: unknown } }>();
  control.use("*", async (c, next) => {
    c.set("principal", { kind: "user", actor: "gading", role: "operator", user: { id: "usr_1", username: "gading" } });
    await next();
  });
  registerMissionRoutes(control as never, { ctx: STARTERS_CTX, missions: h.missions, notes: h.notes, approvals: NO_APPROVALS, audit: { record: () => {} } } as never);
  const call = async (path: string, body?: Record<string, unknown>) => {
    const answer = await control.request(path, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {});
    await h.settle();
    return { status: answer.status, body: (await answer.json()) as { mission?: Shown; changed?: string[]; error?: string } };
  };
  return { h, call, tools: createMissionTools(h.missions) };
}

describe("the mission tool's `after`", () => {
  test("a draft names the one it follows by a prefix of its id, and is kept with its whole id", async () => {
    const { h, tools } = await setup();
    const first = await h.start("ship the gate", { title: "The gate" });
    const answer = await tools.chat.execute({ action: "start", title: "The release", goal: "ship the release", after: first.id.slice(0, 10) }, CHAT);
    expect(answer.isError).toBe(false);
    const draft = h.missions.recent(10).find((one) => one.title === "The release")!;
    expect(draft.after).toBe(first.id);
  });

  test("one it cannot find is refused, saying where its id is read, and nothing is drafted", async () => {
    const { h, tools } = await setup();
    const answer = await tools.chat.execute({ action: "start", title: "The release", goal: "ship the release", after: "msn_nothere" }, CHAT);
    expect(answer.isError).toBe(true);
    expect(answer.content).toBe("No mission was drafted or started. No mission msn_nothere to start after: name it by the id its notice or `mission` (action \"list\") gives.");
    expect(h.missions.recent(10).some((one) => one.title === "The release")).toBe(false);
  });

  test("an edit sets it, and \"\" takes it off, each said as what changed", async () => {
    const { h, tools } = await setup();
    const first = await h.start("ship the gate", { title: "The gate" });
    await tools.chat.execute({ action: "start", title: "The release", goal: "ship the release" }, CHAT);
    const draft = h.missions.recent(10).find((one) => one.title === "The release")!;

    const set = await tools.chat.execute({ action: "edit", id: draft.id, after: first.id }, CHAT);
    expect(set.content).toContain("changed: it starts after The gate.");
    expect(h.store.get(draft.id)!.after).toBe(first.id);

    const off = await tools.chat.execute({ action: "edit", id: draft.id, after: "" }, CHAT);
    expect(off.content).toContain("changed: it starts by itself.");
    expect(h.store.get(draft.id)!.after).toBeNull();
  });
});

describe("the control API", () => {
  test("a mission started after another reads back the one it follows by name, and what it waits for", async () => {
    const { h, call } = await setup();
    const first = await h.start("ship the gate", { title: "The gate" });
    const made = await call("/missions", { agent: "nova", title: "The release", goal: "ship the release", after: first.id });
    expect(made.status).toBe(201);
    const id = made.body.mission!.id;

    const read = await call(`/missions/${id}`);
    expect(read.body.mission).toMatchObject({ status: "queued", after: { id: first.id, title: "The gate", status: "running" }, queuedFor: "waits for The gate" });

    // That one done, it starts, and still names the one it followed: the queue's words are gone with the queue.
    h.missions.end(h.store.get(first.id)!, "done");
    await h.settle();
    const started = await call(`/missions/${id}`);
    expect(started.body.mission).toMatchObject({ status: "running", after: { id: first.id, title: "The gate", status: "done" } });
    expect(started.body.mission!.queuedFor).toBeUndefined();
  });

  test("one following none reads `after: null`", async () => {
    const { call } = await setup();
    const made = await call("/missions", { agent: "nova", goal: "ship the release" });
    expect(made.body.mission!.after).toBeNull();
  });

  test("a draft's edit sets it and takes it off; one that cannot be followed is refused", async () => {
    const { h, call } = await setup();
    const first = await h.start("ship the gate", { title: "The gate" });
    const draft = await call("/missions", { agent: "nova", title: "The release", goal: "ship the release", draft: true });
    const id = draft.body.mission!.id;

    const set = await call(`/missions/${id}/edit`, { after: first.id });
    expect(set.body.changed).toEqual(["it starts after The gate"]);
    expect(set.body.mission!.after).toMatchObject({ id: first.id, title: "The gate" });

    const itself = await call(`/missions/${id}/edit`, { after: id });
    expect(itself.status).toBe(409);
    expect(itself.body.error).toBe("A mission cannot start after itself.");

    const off = await call(`/missions/${id}/edit`, { after: null });
    expect(off.body.changed).toEqual(["it starts by itself"]);
    expect(off.body.mission!.after).toBeNull();
  });
});
