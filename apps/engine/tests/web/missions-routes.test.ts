/**
 * `/missions` over HTTP, as the dashboard's Missions page reads it (0.8.0): the list in the order a person reads it —
 * *needs you*, then working, then the rest — each row carrying how far along its checklist is, which is the progress
 * bar the list draws; one mission with its conversation's id; and who may act on one.
 */

import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readlinkSync, rmSync, symlinkSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { sessionIdFor } from "@nouride/shared";
import { MISSION_GATEWAY_ID } from "@/modules/missions/gateway.ts";
import { registerMissionRoutes } from "@/modules/web/control/routes/missions.ts";
import { missionsHarness, NO_APPROVALS, STARTERS_CTX } from "../missions/harness.ts";

/** Where a link leads, or null where it is gone: a descriptor closed since the folder was listed is. */
function leadsTo(link: string): string | null {
  try {
    return readlinkSync(link);
  } catch {
    return null;
  }
}

async function app(role: "admin" | "operator" | "viewer" = "operator", extra: Record<string, unknown> = {}, harness: Parameters<typeof missionsHarness>[0] = {}) {
  const h = await missionsHarness({ settings: { perAgent: 1, maxRunning: 4 }, ...harness });
  const control = new Hono<{ Variables: { principal: unknown } }>();
  control.use("*", async (c, next) => {
    c.set("principal", { kind: "user", actor: role, role, user: { id: `usr_${role}`, username: role, displayName: role } });
    await next();
  });
  registerMissionRoutes(control as never, {
      ctx: STARTERS_CTX,
    missions: h.missions,
    // The chat the harness starts missions from is the starter's own private chat: one an agent proposed there on
    // its own, which nobody owns yet, is theirs to see.
    sessions: { openerOfChat: () => "telegram:8142" },
    // The checklist the route reads is the one `notes` keeps for the mission's conversation.
    notes: h.notes,
    approvals: NO_APPROVALS,
    audit: { record: () => {} },
    ...extra,
  } as never);
  const get = async (path: string) => (await control.request(path)).json();
  const post = (path: string, body: unknown) => control.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const del = (path: string) => control.request(path, { method: "DELETE" });
  const open = (path: string) => control.request(path);
  return { h, get, post, del, open, control };
}

describe("the list", () => {
  test("needs you first, then working, then what ended — each with its checklist's count and the step it is on", async () => {
    const { h, get } = await app();
    const done = await h.start("ended one", { agentId: "nox" });
    h.missions.stop(done.id, "Gading");
    const working = await h.start("working one");
    await h.plan(working.id, [
      { text: "Read the logs", state: "done" },
      { text: "Skip the cache", state: "skipped", reason: "none here" },
      { text: "Write the report", state: "active" },
      { text: "Send it", state: "pending" },
    ]);
    const proposed = await h.start("waits for a yes", { agentId: "nox", startedBy: "nouride:system", byAgent: "nox", proposed: true });

    const { missions } = (await get("/missions")) as { missions: { id: string; seen: string; checklist: unknown }[] };
    expect(missions.map((m) => [m.id, m.seen])).toEqual([
      [proposed.id, "needs_you"],
      [working.id, "working"],
      [done.id, "ended"],
    ]);
    expect(missions[1]!.checklist).toEqual({ done: 2, total: 4, active: "Write the report" });
    // No checklist yet is said as none, not as nought of nought.
    expect(missions[0]!.checklist).toBeNull();
  });

  test("what ended stands by when it ended, done or not, and not by when it was made", async () => {
    const { h, get } = await app();
    const stopped = await h.start("made first, ended last");
    h.tick(60_000);
    const done = await h.start("made last, done first", { agentId: "nox", checks: ["true"] });
    h.turn(done, {}, () => h.missions.claim(done.id, { kind: "done", summary: "It is done.", report: "All of it.", files: [] }));
    await h.settle();
    h.tick(60_000);
    h.missions.stop(stopped.id, "Gading");
    const { missions } = (await get("/missions")) as { missions: { id: string; status: string }[] };
    expect(missions.map((m) => [m.id, m.status])).toEqual([
      [stopped.id, "stopped"],
      [done.id, "done"],
    ]);
  });

  test("a mission ended over a week ago only with ?all=1 — its record stays", async () => {
    const { h, get } = await app();
    const working = await h.start("one", { agentId: "nox" });
    const old = await h.start("two");
    h.missions.stop(old.id, "Gading");
    h.tick(8 * 24 * 60 * 60_000);
    const ids = async (path: string) => ((await get(path)) as { missions: { id: string }[] }).missions.map((m) => m.id);
    expect(await ids("/missions")).toEqual([working.id]);
    expect(await ids("/missions?all=1")).toContain(old.id);
  });

  test("?days= widens the ended ones to a month at most, never all — the open ones listed however old (0.8.8)", async () => {
    const { h, get } = await app();
    const ids = async (path: string) => ((await get(path)) as { missions: { id: string }[] }).missions.map((m) => m.id);
    const open = await h.start("still open", { agentId: "nox" });
    const tenDays = await h.start("ended ten days back");
    h.missions.stop(tenDays.id, "Gading");
    h.tick(10 * 24 * 60 * 60_000);
    const yesterday = await h.start("ended yesterday", { agentId: "nova" });
    h.missions.stop(yesterday.id, "Gading");
    h.tick(24 * 60 * 60_000);
    expect(await ids("/missions")).toEqual([open.id, yesterday.id]);
    expect(await ids("/missions?days=7")).toEqual([open.id, yesterday.id]);
    expect((await ids("/missions?days=30")).sort()).toEqual([open.id, tenDays.id, yesterday.id].sort());
    // Past a month the page cannot ask: 90 days reads as 30, and both ended more than 30 days back by now.
    h.tick(31 * 24 * 60 * 60_000);
    expect(await ids("/missions?days=90")).toEqual([open.id]);
  });

  test("a draft stays listed however many missions were started after it: the open ones are not cut to the newest", async () => {
    const { h, get } = await app();
    const draft = await h.start("an idea for later", { agentId: "nox", startedBy: "nouride:system", byAgent: "nox", proposed: true });
    for (const goal of ["one", "two", "three"]) {
      h.tick(60_000);
      h.missions.stop((await h.start(goal)).id, "Gading");
    }
    // Two rows asked for, the three newest all ended: the draft is older than every one of them, and still open.
    const { missions } = (await get("/missions?limit=2")) as { missions: { id: string; seen: string }[] };
    expect(missions[0]).toMatchObject({ id: draft.id, seen: "needs_you" });
    expect(missions.filter((m) => m.seen === "ended")).toHaveLength(2);
  });

  test("one agent's, when the page asks for it", async () => {
    const { h, get } = await app();
    await h.start("nova's");
    await h.start("nox's", { agentId: "nox" });
    const { missions } = (await get("/missions?agent=nox")) as { missions: { agentId: string }[] };
    expect(missions.map((m) => m.agentId)).toEqual(["nox"]);
  });
});

describe("one mission", () => {
  test("with its conversation's session id — what the page reads its turns and live steps from", async () => {
    const { h, get } = await app();
    const mission = await h.start();
    await h.plan(mission.id, [{ text: "Plan", state: "active" }]);
    const detail = (await get(`/missions/${mission.id}`)) as { sessionId: string; plan: { steps: unknown[] }; mission: { seen: string; workedMs: number } };
    expect(detail.sessionId).toBe(sessionIdFor({ agentId: "nova", gatewayId: MISSION_GATEWAY_ID, chatId: mission.id }));
    expect(detail.plan.steps).toHaveLength(1);
    expect(detail.mission.seen).toBe("working");
  });
});

test("what the daemon keeps of a mission for itself is in neither answer: whose it is by id, and what its card tells its person", async () => {
  const { h, get } = await app();
  const draft = await h.start("tidy the wiki", { byAgent: "nova", proposed: true, gist: "Wikinya dirapikan." });
  expect(h.store.get(draft.id)!.gist).toBe("Wikinya dirapikan.");
  const { missions } = (await get("/missions")) as { missions: Record<string, unknown>[] };
  const { mission } = (await get(`/missions/${draft.id}`)) as { mission: Record<string, unknown> };
  for (const shown of [missions[0]!, mission]) {
    expect(shown.goal).toBe("tidy the wiki");
    for (const kept of ["gist", "owner", "pausedByAgent", "again"]) expect(shown).not.toHaveProperty(kept);
  }
});

describe("its steps and its job (0.8.0)", () => {
  test("the steps its turns took, and the name of the job it is a run of — the id said nothing", async () => {
    const asked: string[] = [];
    const { h, get } = await app("operator", {
      // The turn store as the routes ask it: its steps counted, and no turn of it at work.
      turns: { stepsIn: (gatewayId: string, chatId: string) => (asked.push(`${gatewayId}:${chatId}`), 37), runningForChat: () => [] },
      cron: { store: { get: (id: string) => (id === "cron_1" ? { id, name: "Weekly mail" } : null) } },
    });
    const mission = await h.start();
    h.store.save({ ...h.store.get(mission.id)!, jobId: "cron_1" });
    const detail = (await get(`/missions/${mission.id}`)) as { steps: number; jobName?: string };
    expect(detail.steps).toBe(37);
    expect(detail.jobName).toBe("Weekly mail");
    expect(asked).toEqual([`${MISSION_GATEWAY_ID}:${mission.id}`]);
    // A job since deleted: no name, and the page says its id.
    h.store.save({ ...h.store.get(mission.id)!, jobId: "cron_gone" });
    expect(((await get(`/missions/${mission.id}`)) as { jobName?: string }).jobName).toBeUndefined();
  });
});

describe("acting on one", () => {
  test("starting one names what is missing", async () => {
    const { post } = await app();
    expect((await post("/missions", { agent: "nova" })).status).toBe(400);
    const started = await post("/missions", { agent: "nova", goal: "tidy the notes", checks: ["true"], noReview: true });
    expect(started.status).toBe(201);
    expect(((await started.json()) as { mission: unknown }).mission).toMatchObject({ goal: "tidy the notes", reviewOn: false, checks: ["true"] });
  });

  test("a start refused because the agent's mission tool is off is said in plain words that name what to do; any other refusal keeps the page's own", async () => {
    const { h, post } = await app();
    h.missionOff.add("nova");
    const off = await post("/missions", { agent: "nova", goal: "tidy the notes", checks: ["true"], noReview: true });
    expect(off.status).toBe(400);
    expect(await off.json()).toEqual({
      error: "Nova's `mission` tool is off, so it cannot be given a mission. Turn it on in its Tools tab.",
      plain: "This agent's mission tool is off, so it cannot be given a mission. Turn it on in its Tools tab.",
    });
    expect(h.store.recent(10)).toEqual([]);
    const unknown = await post("/missions", { agent: "nobody", goal: "tidy the notes", checks: ["true"], noReview: true });
    expect(unknown.status).toBe(400);
    expect(((await unknown.json()) as { plain: string }).plain).toBe("The mission was not started. Check its goal, its checks and its folder, and try again.");
  });

  test("a viewer may read but not stop it", async () => {
    const { h, post } = await app("viewer");
    const mission = await h.start();
    expect((await post(`/missions/${mission.id}/stop`, {})).status).toBe(403);
    expect(h.store.get(mission.id)!.status).toBe("running");
  });

  test("an operator stops it; a verb that does not apply is a 409 with why", async () => {
    const { h, post } = await app("operator");
    const mission = await h.start();
    const stopped = await post(`/missions/${mission.id}/stop`, {});
    expect(stopped.status).toBe(200);
    expect(((await stopped.json()) as { mission: { seen: string } }).mission.seen).toBe("ended");
    const again = await post(`/missions/${mission.id}/accept`, {});
    expect(again.status).toBe(409);
    expect(await again.json()).toEqual({ error: `Mission ${mission.id.slice(0, 10)} has already ended (stopped).`, plain: "This mission has already ended." });
    const answered = await post(`/missions/${mission.id}/answer`, { text: "yes" });
    expect(answered.status).toBe(409);
    expect(await answered.json()).toEqual({ error: `Mission ${mission.id.slice(0, 10)} has no question waiting.`, plain: "This mission has no question waiting for an answer." });
  });
});

/**
 * Deleting one (0.8.13): a mission went only with its conversation, from the chat list, and test missions lingered on the
 * live box. Only once it has ended; never over work nobody committed in its folder unless forced; its conversation ends
 * as deleting one ends it.
 */
describe("saved to the backlog", () => {
  test("the form's draft waits unstarted, is nobody's proposal, and is recorded as drafted; without the word it starts", async () => {
    const audit: { action: string }[] = [];
    const { h, post } = await app("operator", { audit: { record: (row: { action: string }) => void audit.push(row) } });
    const saved = await post("/missions", { agent: "nova", goal: "sweep the tests", draft: true });
    expect(saved.status).toBe(201);
    const draft = ((await saved.json()) as { mission: { id: string } }).mission;
    expect(h.store.get(draft.id)).toMatchObject({ status: "waiting", waitKind: "accept", startedAt: null, reason: "a draft, not started", turnsUsed: 0 });
    expect(audit.map((row) => row.action)).toEqual(["mission_drafted"]);
    const started = await post("/missions", { agent: "nox", goal: "tidy the notes" });
    expect(h.store.get(((await started.json()) as { mission: { id: string } }).mission.id)!.status).not.toBe("waiting");
    expect(audit.map((row) => row.action)).toEqual(["mission_drafted", "mission_started"]);
  });
});

describe("a picture of its result", () => {
  // The smallest PNG there is: its eight bytes of signature are what makes it one.
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  async function withResult(role: "operator" | "viewer" = "operator", extra: Record<string, unknown> = {}) {
    const dir = mkdtempSync(join(tmpdir(), "nr-result-"));
    writeFileSync(join(dir, "flow.png"), PNG);
    writeFileSync(join(dir, "notes.md"), "# notes");
    writeFileSync(join(dir, "logo.svg"), "<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>");
    const made = await app(role, extra);
    const mission = await made.h.start("draws a flow");
    const kept = made.h.store.get(mission.id)!;
    writeFileSync(join(dir, ".env"), "TOKEN=x");
    kept.files = [join(dir, "flow.png"), join(dir, "notes.md"), join(dir, "logo.svg"), join(dir, "gone.png"), join(dir, ".env")].map((path) => ({ path, send: false }));
    kept.workdir = dir;
    made.h.store.save(kept);
    return { ...made, id: mission.id, dir };
  }

  test("is served by its place among the result's files, as a picture drawn in the page", async () => {
    const { open, id } = await withResult();
    const res = await open(`/missions/${id}/files/0`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("content-disposition")).toBe('inline; filename="flow.png"');
    expect(res.headers.get("cache-control")).toBe("private, max-age=300");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(PNG);
  });

  test("every file it named, sent or not: words as plain text, and an SVG only as a download, which opened by its address would run as the dashboard", async () => {
    const { open, id } = await withResult();
    const notes = await open(`/missions/${id}/files/1`);
    expect([notes.status, notes.headers.get("content-type"), notes.headers.get("content-disposition")]).toEqual([200, "text/plain; charset=utf-8", 'inline; filename="notes.md"']);
    const svg = await open(`/missions/${id}/files/2`);
    expect([svg.status, svg.headers.get("content-type"), svg.headers.get("content-disposition")]).toEqual([200, "application/octet-stream", 'attachment; filename="logo.svg"']);
    // A name that may hold credentials is named on the page and never served.
    expect((await open(`/missions/${id}/files/4`)).status).toBe(404);
    expect(((await (await open(`/missions/${id}`)).json()) as { mission: { files: { held?: boolean }[] } }).mission.files.map((file) => file.held === true)).toEqual([false, false, false, false, true]);
    expect((await open(`/missions/${id}/files/9`)).status).toBe(404);
    // By its place, a whole number: nothing that reads as a path or as another number.
    expect((await open(`/missions/${id}/files/0x1`)).status).toBe(404);
    expect((await open(`/missions/${id}/files/-1`)).status).toBe(404);
    expect((await open(`/missions/${id}/files/..%2Fflow.png`)).status).toBe(404);
    // Named by the result and no longer on disk: said as that, not as a broken picture.
    expect((await open(`/missions/${id}/files/3`)).status).toBe(410);
    expect((await open("/missions/msn_nothinghere/files/0")).status).toBe(404);
  });

  test("never what a link leads to, put where the file was after it was handed back, or where its folder was", async () => {
    const { open, id, dir, h } = await withResult();
    // What the mission's agent could not read itself, and the daemon can: its database, another person's file.
    const elsewhere = mkdtempSync(join(tmpdir(), "nr-elsewhere-"));
    writeFileSync(join(elsewhere, "nouride.db"), "everybody's chats");
    writeFileSync(join(elsewhere, "flow.png"), "everybody's chats");
    rmSync(join(dir, "flow.png"));
    symlinkSync(join(elsewhere, "nouride.db"), join(dir, "flow.png"));
    const led = await open(`/missions/${id}/files/0`);
    expect([led.status, await led.json()]).toEqual([410, { error: "that file is no longer on disk" }]);

    mkdirSync(join(dir, "shots"));
    writeFileSync(join(dir, "shots/flow.png"), PNG);
    const kept = h.store.get(id)!;
    kept.files = [{ path: join(dir, "shots/flow.png"), send: false }];
    h.store.save(kept);
    expect((await open(`/missions/${id}/files/0`)).status).toBe(200);
    rmSync(join(dir, "shots"), { recursive: true });
    symlinkSync(elsewhere, join(dir, "shots"));
    expect((await open(`/missions/${id}/files/0`)).status).toBe(410);
  });

  test("a part of one, its headers alone, and one too large to hold in memory: each whole, and none left open", async () => {
    const { control, id, h, dir } = await withResult();
    const big = join(dir, "recording.mp4");
    writeFileSync(big, "start");
    truncateSync(big, 33 * 1024 * 1024);
    const kept = h.store.get(id)!;
    kept.files = [{ path: join(dir, "flow.png"), send: false }, { path: big, send: false }];
    h.store.save(kept);
    const ask = (index: number, init: RequestInit = {}) => control.request(`/missions/${id}/files/${index}`, init);
    /** How often this process has the file open: what a body nobody finished reading would leave behind. */
    const open = () => (process.platform === "linux" ? readdirSync("/proc/self/fd").filter((fd) => leadsTo(`/proc/self/fd/${fd}`) === big).length : 0);

    const part = await ask(0, { headers: { range: "bytes=1-3" } });
    expect([part.status, part.headers.get("content-range"), part.headers.get("content-length"), await part.text()]).toEqual([206, `bytes 1-3/${PNG.length}`, "3", "PNG"]);
    const past = await ask(0, { headers: { range: "bytes=900-" } });
    expect([past.status, past.headers.get("content-range")]).toEqual([416, `bytes */${PNG.length}`]);
    const head = await ask(1, { method: "HEAD" });
    expect([head.status, head.headers.get("content-length")]).toEqual([200, String(33 * 1024 * 1024)]);
    const whole = await ask(1);
    const bytes = new Uint8Array(await whole.arrayBuffer());
    expect([whole.status, bytes.byteLength, new TextDecoder().decode(bytes.subarray(0, 5))]).toEqual([200, 33 * 1024 * 1024, "start"]);
    // Closed by the last piece, and by somebody who stops reading halfway.
    const left = (await ask(1)).body!.getReader();
    await left.read();
    if (process.platform === "linux") expect(open()).toBe(1);
    await left.cancel();
    expect(open()).toBe(0);
  });

  test("to whoever may see the mission, and to nobody else", async () => {
    // The same mission, asked for by an operator it is not known to: it reports to a chat that is not theirs.
    const stranger = await withResult("operator", { ctx: { config: { people: [{ key: "other", name: "Other", ids: ["web:usr_someone"] }] } } });
    expect((await stranger.get(`/missions/${stranger.id}`) as { error?: string }).error).toBe("no such mission");
    expect((await stranger.open(`/missions/${stranger.id}/files/0`)).status).toBe(404);
    const viewer = await withResult("viewer");
    expect((await viewer.open(`/missions/${viewer.id}/files/0`)).status).toBe(200);
  });
});

describe("deleting one", () => {
  function recorded() {
    const ended: { key: unknown; mode: string }[] = [];
    const audit: { action: string; details?: Record<string, unknown> }[] = [];
    return {
      ended,
      audit,
      extra: {
        pipeline: { endConversation: async (key: unknown, mode: string) => (ended.push({ key, mode }), { stopped: 0, turns: 3 }) },
        audit: { record: (row: { action: string; details?: Record<string, unknown> }) => void audit.push(row) },
      },
    };
  }

  test("an ended one goes — its record, the folder made for it, its conversation — and the delete is recorded", async () => {
    const seen = recorded();
    const { h, del } = await app("operator", seen.extra);
    const mission = await h.start("ended one");
    h.missions.stop(mission.id, "Gading");
    const res = await del(`/missions/${mission.id}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, mission: mission.id, turns: 3 });
    expect(h.store.get(mission.id)).toBeNull();
    expect(h.removed).toContain(mission.id);
    const chat = { agentId: mission.agentId, gatewayId: MISSION_GATEWAY_ID, chatId: mission.id };
    expect(seen.ended).toEqual([{ key: { ...chat, sessionId: sessionIdFor(chat) }, mode: "delete" }]);
    expect(seen.audit).toContainEqual(expect.objectContaining({ action: "mission_deleted", details: { mission: mission.id, turns: 3 } }));
  });

  test("one still open is refused, not stopped on the way; a viewer may not; an unknown id is a 404", async () => {
    const seen = recorded();
    const { h, del } = await app("operator", seen.extra);
    const running = await h.start("still working");
    const open = await del(`/missions/${running.id}`);
    expect(open.status).toBe(409);
    expect(await open.json()).toMatchObject({ error: expect.stringContaining("is running. Stop it first, then delete it"), plain: "This mission is still at work. Stop it first, then delete it." });
    expect(h.store.get(running.id)!.status).toBe("running");
    expect(seen.ended).toEqual([]);
    expect((await del("/missions/msn_nothinghere")).status).toBe(404);
    const viewer = await app("viewer");
    const ended = await viewer.h.start();
    viewer.h.missions.stop(ended.id, "Gading");
    expect((await viewer.del(`/missions/${ended.id}`)).status).toBe(403);
    expect(viewer.h.store.get(ended.id)).not.toBeNull();
  });

  test("a draft goes at once: nothing of it has run, so there is nothing to stop first", async () => {
    const seen = recorded();
    const { h, del } = await app("operator", seen.extra);
    const draft = await h.start("an idea for later", { agentId: "nox", startedBy: "nouride:system", byAgent: "nox", proposed: true });
    const res = await del(`/missions/${draft.id}`);
    expect(res.status).toBe(200);
    expect(h.store.get(draft.id)).toBeNull();
    expect(seen.audit).toContainEqual(expect.objectContaining({ action: "mission_deleted" }));
    // One that waits for anything else is still open work: an answer, a limit, a result to accept.
    const asked = await h.start("asks something");
    h.missions.ask(asked.id, { question: "Which folder?" });
    expect((await del(`/missions/${asked.id}`)).status).toBe(409);
    expect(h.store.get(asked.id)).not.toBeNull();
  });

  test("work nobody committed in its folder refuses it by name, with the note that gets past it; force deletes", async () => {
    const seen = recorded();
    const { h, del } = await app("operator", seen.extra, { unsavedIn: () => ["/w/nova/missions/x/worktree"] });
    const mission = await h.start("left work behind");
    h.missions.stop(mission.id, "Gading");
    const refused = await del(`/missions/${mission.id}`);
    expect(refused.status).toBe(409);
    const body = (await refused.json()) as { error: string; note?: string; plain?: string };
    expect(body.error).toContain("holds work nobody committed: /w/nova/missions/x/worktree");
    expect(body.note).toContain("`--force`, or Delete anyway on its page");
    // The page's words, from what the mission said (its kind and its files), not out of its sentence (0.8.20).
    expect(body.plain).toBe("Its folder holds changes that were not kept in its history: 1 file. Deleted anyway, those changes are lost.");
    expect(h.store.get(mission.id)).not.toBeNull();
    expect(h.removed).not.toContain(mission.id);
    const forced = await del(`/missions/${mission.id}?force=1`);
    expect(forced.status).toBe(200);
    expect(h.store.get(mission.id)).toBeNull();
    expect(h.removed).toContain(mission.id);
    expect(seen.audit).toContainEqual(expect.objectContaining({ action: "mission_deleted", details: { mission: mission.id, turns: 3, force: true } }));
  });
});

/**
 * A draft changed on the dashboard before it starts (0.8.11): the new-mission form's fields, its
 * limits and its brief, by an operator; a started mission's are its own. And the page reads its brief.
 */
describe("a draft on the dashboard", () => {
  const draftOf = (h: Awaited<ReturnType<typeof missionsHarness>>) => h.start("Revise the RFC", { startedBy: "8142", byAgent: "nova", proposed: true });

  test("an operator changes its checks, limits and brief; the change is said back, recorded, and the page shows the brief", async () => {
    const audited: unknown[] = [];
    const { h, get, post } = await app("operator", { audit: { record: (entry: unknown) => void audited.push(entry) } });
    const draft = await draftOf(h);
    const res = await post(`/missions/${draft.id}/edit`, { checks: ["test -s RFC.md"], noReview: true, limits: { hours: 2 }, brief: "Read the owner's answers first." });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { changed: string[]; mission: { checks: string[]; limits: { hours: number } } };
    expect(body.changed).toEqual(["checks (1)", "no reviewer", "its hours limit", "the brief"]);
    expect(body.mission).toMatchObject({ checks: ["test -s RFC.md"], limits: { hours: 2 }, reviewOn: false });
    expect(audited).toEqual([{ action: "mission_edited", actor: "operator", agentId: "nova", details: { mission: draft.id, changed: body.changed } }]);
    expect(((await get(`/missions/${draft.id}`)) as { brief: string | null }).brief).toBe("Read the owner's answers first.");
  });

  test("with no checks and no reviewer, a new one and a draft are refused in words that say what to do", async () => {
    const { h, post } = await app();
    const refused = {
      error: "A mission with no checks needs the reviewer: nothing else would judge its result. Add a check, or keep the reviewer.",
      plain: "With no checks, the reviewer is what judges its result. Add a check, or keep the reviewer.",
    };
    const made = await post("/missions", { agent: "nova", goal: "tidy the notes", noReview: true, draft: true });
    expect([made.status, await made.json()]).toEqual([400, refused]);
    const draft = await draftOf(h);
    const edited = await post(`/missions/${draft.id}/edit`, { noReview: true });
    expect([edited.status, await edited.json()]).toEqual([409, refused]);
    expect(h.store.get(draft.id)).toMatchObject({ checks: [], reviewOn: true });
  });

  test("says what it would wait for were it started now, in the queue's own words; one that would start at once and one that has started say nothing", async () => {
    const { h, get } = await app();
    const behind = async (id: string) => ((await get(`/missions/${id}`)) as { behind?: string }).behind;
    const draft = await draftOf(h);
    expect(await behind(draft.id)).toBeUndefined();
    const working = await h.start("ship the gate", { title: "The gate" });
    expect(await behind(draft.id)).toBe('Nova works on one mission at a time and is on "The gate"');
    const waits = await h.start("ship the release");
    expect(h.missions.queuedFor(waits.id)).toBe('Nova works on one mission at a time and is on "The gate"');
    for (const { id } of [working, waits]) expect(await behind(id)).toBeUndefined();
    h.missions.stop(waits.id, "Gading");
    h.missions.stop(working.id, "Gading");
    expect(await behind(draft.id)).toBeUndefined();
  });

  test("refused once it has started, a limit that is no number above zero, and a viewer", async () => {
    const { h, post } = await app();
    const draft = await draftOf(h);
    expect((await post(`/missions/${draft.id}/edit`, { limits: { turns: 0 } })).status).toBe(409);
    // One that is no number is refused by its name, and what came with it is not saved without it.
    for (const tokens of [null, "50M"]) {
      const wrong = await post(`/missions/${draft.id}/edit`, { title: "Renamed", limits: { tokens } });
      expect([wrong.status, ((await wrong.json()) as { error: string }).error]).toEqual([409, expect.stringContaining("Its tokens limit must be")]);
    }
    h.missions.accept(draft.id, "Gading");
    await h.settle();
    const late = await post(`/missions/${draft.id}/edit`, { checks: ["true"] });
    expect(late.status).toBe(409);
    expect(((await late.json()) as { error: string }).error).toContain("has started");
    const viewer = await app("viewer");
    const other = await draftOf(viewer.h);
    expect((await viewer.post(`/missions/${other.id}/edit`, { checks: ["true"] })).status).toBe(403);
  });
});
