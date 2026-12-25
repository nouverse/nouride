/**
 * The missions on the control API (0.8.0) — what the dashboard's Missions page and `nouride mission` read
 * and do, each as the signed-in person or the control token's operator:
 *
 *   GET  /missions                      the list, *needs you* first, then working, then the rest — each with its checklist's count
 *   GET  /missions/:id                  one mission, with its checklist, its parked approvals and its conversation's id
 *   POST /missions                      start one { agent, goal, checks?, review?, noReview?, accept?, workdir?, after? }
 *   POST /missions/:id/stop|pause|continue|accept|answer   { text?, question?, outside? } — what a person says to it;
 *                                       answer names its `question` by when it was asked; accept with `outside` closes
 *                                       it as done outside its checks, the note saying where (0.8.7)
 *   POST /missions/:id/tell             { text } — words for it while it works, answered with where they went (0.8.10)
 *   POST /missions/:id/model            { model } — the model it works on, picked by a person (`mission-model.ts`)
 *   DELETE /missions/:id[?force=1]      an ended mission gone: its record, its conversation, its own folder (0.8.13)
 *
 * Limits are not set here: they are `[missions]`, a person's from the settings, never an agent's.
 */

import type { MissionDetail, MissionView } from "@nouride/wire";
import { relative } from "@nouride/runtime";
import { missionLimitRefusal, sessionIdFor } from "@nouride/shared";
import { choiceRefused, type ChoiceRefusal } from "@/modules/missions/choice.ts";
import { retryAt, stepsDone } from "@/modules/missions/decide.ts";
import type { DraftChange } from "@/modules/missions/drafts.ts";
import { MISSION_GATEWAY_ID } from "@/modules/missions/gateway.ts";
import type { Missions } from "@/modules/missions/missions.ts";
import { workedMs } from "@/modules/missions/page.ts";
import type { Acted, Deleted, Refused } from "@/modules/missions/person.ts";
import { LIMIT_KEYS, saysMissionOff } from "@/modules/missions/start.ts";
import type { TellAnswer, TellWhere } from "@/modules/missions/tell.ts";
import { isFinal, seenAs, type Mission, type SaidBy } from "@/modules/missions/types.ts";
import { LOCAL_GATEWAY_ID } from "@/modules/gateways/local.ts";
import { atLeast } from "@/modules/users/auth.ts";
import { jsonBody } from "../payloads.ts";
import { choicePlain } from "../plain.ts";
import { leftOut } from "../system-files.ts";
import type { ControlApp, ControlDeps } from "../types.ts";
import { actorOf, mayNotAct, thingOfMission, thingsFor, type Things } from "../whose.ts";
import { inputsShown, registerMissionInputRoutes } from "./mission-inputs.ts";
import { openSaid, saidOf } from "./mission-said.ts";
import { listedFirst, registerMissionModelRoute } from "./mission-model.ts";
import { registerMissionFileRoute } from "./mission-files.ts";

/** Where a mission started from the dashboard reports, when the page names no chat. */
const DASHBOARD_MISSIONS_CHAT = "missions";
const ORDER = { needs_you: 0, working: 1, done: 2, ended: 3 } as const;
const DAY_MS = 24 * 60 * 60_000;
/**
 * How many days back an ended mission is listed (0.8.8): a week unless the page asks for more, a month at most: a short
 * list, never every mission that ever ended. One still open is listed
 * however old: it is what a person may have to act on.
 */
const LISTED_DAYS = { usual: 7, most: 30 } as const;

/**
 * A mission as the page reads it: the record, what a person sees it as, the hours it has worked, and which limits hold
 * and whether its tokens are known (0.8.8) — the meters drew "2 of 100" turns for a coding CLI's mission, which no turn
 * limit holds, and its tokens as a count where the CLI reported none.
 */
function view(missions: Missions, mission: Mission, things: Things, turns?: ControlDeps["turns"]) {
  // Its owner goes out as the person, never as the id it is kept under.
  // Who paused it goes out as the name alone, while it is paused.
  const { owner: _owner, pausedBy, pausedByAgent: _pausedByAgent, ...shown } = mission;
  const active = activeAt(turns, mission);
  const triesAt = retryAt(mission, missions.retryAttempt(mission.id));
  // The model it works on, while it is open: read from its agent as set up now, which says nothing of one that ended.
  const worksOn = isFinal(mission.status) ? null : missions.worksOn(mission);
  // The one it starts after, by name and how it stands, and what holds it in the queue, in its notice's words.
  const first = mission.after ? missions.find(mission.after) : null;
  const after = mission.after ? { id: mission.after, title: first?.title ?? null, status: first?.status ?? null } : null;
  const queuedFor = mission.status === "queued" ? missions.queuedFor(mission.id) : null;
  // A file whose name says it may hold credentials is named, never served or sent (`mission-files.ts`).
  const files = mission.files.map((file) => (leftOut(relative(mission.workdir, file.path)) ? { ...file, held: true } : file));
  return { ...shown, ...saidOf(mission, things.reader), files, after, ...(queuedFor ? { queuedFor } : {}), ...(triesAt !== null ? { retryAt: triesAt } : {}), ...(pausedBy && mission.waitKind === "paused" ? { pausedBy } : {}), seen: seenAs(mission.status), workedMs: workedMs(mission, missions.now()), shown: missions.limitsShown(mission), ...(active !== undefined ? { activeAt: active } : {}), ...(worksOn ? { worksOn } : {}), ...things.said(thingOfMission(mission)) };
}

/**
 * When a mission at work last did something: the newest step of its turn at work, or that turn's start. A coding CLI's
 * turn is hours long, and the record's own "updated" stood at its start for all of it.
 */
function activeAt(turns: ControlDeps["turns"], mission: Mission): number | undefined {
  if (mission.status !== "running") return undefined;
  const times = (turns?.runningForChat(MISSION_GATEWAY_ID, mission.id) ?? []).flatMap((turn) => [turn.startedAt, ...turn.steps.map((step) => step.at)]);
  return times.length > 0 ? Math.max(...times) : undefined;
}

/**
 * How far along its checklist is, for the list: steps settled (done or skipped, as its progress line counts them) of
 * steps, and the one it is on. Null before it has written one.
 */
function checklistOf(notes: ControlDeps["notes"], mission: Mission) {
  const plan = notes?.plan({ agentId: mission.agentId, gatewayId: MISSION_GATEWAY_ID, chatId: mission.id });
  if (!plan || plan.steps.length === 0) return null;
  return { done: stepsDone(plan), total: plan.steps.length, active: plan.steps.find((step) => step.state === "active")?.text ?? null };
}

/**
 * What the page says when a person's word to a mission is refused (0.8.20), worded here from why the mission refused it:
 * `refused` is said for the chat and the CLI, with its `/mission` commands and its flags, and stays theirs.
 */
function refusedPlain(refused: Refused | Exclude<Deleted, { mission: Mission }> | Exclude<TellAnswer, { mission: Mission }>, verb: string): string {
  switch (refused.why) {
    case "missing":
      return "This mission is not there any more. Reload the list.";
    case "ended":
      return "This mission has already ended.";
    case "open":
      return "This mission is still at work. Stop it first, then delete it.";
    case "unsaved":
      return `Its folder holds changes that were not kept in its history: ${refused.unsaved.length} ${refused.unsaved.length === 1 ? "file" : "files"}. Deleted anyway, those changes are lost.`;
    case "not-waiting":
      return "This mission is not waiting for you right now.";
    case "question":
      return "This mission asked a question. Answer it in the box under the question.";
    case "no-question":
      return "This mission has no question waiting for an answer.";
    case "answered":
      return "This question is already answered.";
    case "asked-since":
      return "This question no longer waits: the mission has asked another one since. Answer that one.";
    case "empty":
      return verb === "accept" ? "Say where the work was done, then accept it." : verb === "tell" ? "Write what it should know first." : "Write your answer first.";
    case "command":
      return "That reads as a command, not an answer. Write the answer itself.";
    case "not-started":
      return verb === "pause" ? "This mission has not started yet, so there is nothing to pause." : "This mission has not started yet, so there is nothing to accept. Stop it if it is not wanted.";
    case "checking":
      return verb === "pause" ? "Its checks are running now, so nothing of its own is at work to pause. Stop it if it should end." : "Its checks are running now. Decide once they are done.";
    case "working":
      return "This mission is still working and has not said it is done. Wait for it, or stop it.";
    case "paused":
      return "This mission is already paused. Resume lets it go on.";
    case "waiting":
      return "This mission is waiting for you already, so nothing of it is running to pause.";
    case "not-yours":
      return "This mission is not yours to change.";
    case "long":
      return `That is ${refused.length} characters, and a message to a mission can be ${refused.max} at most. Make it shorter.`;
  }
}

/**
 * Where a person's answer went, for a mission that asked and went on working, said on its page: handed to the turn at
 * work, or kept for the next, as words told to it are.
 */
function answeredPlain(where: TellWhere): string {
  switch (where) {
    case "next_step":
      return "Answered. It reads this before its next step.";
    case "into_cli":
      return "Answered. Its coding CLI is given this in the turn it is working on.";
    case "after_prompt":
      return "Answered. Its coding CLI reads this once the prompt it is working on ends.";
    default:
      return `Answered. ${toldPlain(where)}`;
  }
}

/**
 * Where a person's words to a mission went, said on its page (0.8.23), worded here from where the mission put them:
 * `said` is the chat's, naming the `/mission` command that moves it on, which a button on the page does instead.
 */
function toldPlain(where: TellWhere): string {
  switch (where) {
    case "next_step":
      return "Told. It reads this before its next step.";
    case "into_cli":
      return "Told. Its coding CLI is given this in the turn it is working on.";
    case "after_prompt":
      return "Told. Its coding CLI reads this once the prompt it is working on ends.";
    case "turn_full":
      return "Kept for its next turn: the turn at work has read all it can in one turn.";
    case "next_turn":
      return "Kept for its next turn, which reads it first.";
    case "queued":
      return "Kept: it has not started yet, and its first turn reads this.";
    case "checks_then_accept":
      return "Kept: its checks are running. If they fail, its next turn reads this; if they pass, it waits for you to accept it, with this shown.";
    case "checks_then_turn":
      return "Kept: its checks are running. If they fail, its next turn reads this; if they pass, it goes one more turn to read this.";
    case "answer":
      return "Kept for its next turn. It is waiting for your answer: answer it in the box under its question.";
    case "limit":
      return "Kept for its next turn. It is waiting at its limit: Continue lets it go on.";
    case "unstarted":
      return "Kept: it has not started. Start it, and its first turn reads this.";
    case "accept":
      return "Kept. It is waiting for you: Accept takes it as it is, and Continue has it work on what you said.";
    case "approval":
      return "Kept for its next turn. It is waiting for an approval to be answered, and goes on with this once it is.";
    case "stuck":
      return "Kept for its next turn. It is stuck: Continue lets it try again with this.";
    case "unknown_outcome":
      return "Kept for its next turn. It waits for you to say whether to go on: Continue lets it.";
    case "retry":
      return "Kept for its next turn: its model could not answer, and it tries again by itself.";
    case "paused":
      return "Kept for its next turn. It is paused: Resume lets it go on, with this read first.";
    case "kept":
      return "Kept for its next turn.";
  }
}

function strings(value: unknown): string[] | undefined {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : undefined;
}

/**
 * The limits a new mission's body names as its own, each held to the bounds its setting keeps — or the first that is
 * out of them, as a sentence about that limit. One that is not a number is refused, not dropped: a limit typed wrong
 * and ignored would start the mission with a limit its person did not choose.
 */
function ownLimitsOf(value: unknown): { own: Partial<Mission["limits"]> } | { refused: string } {
  const given = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const own: Partial<Mission["limits"]> = {};
  for (const key of LIMIT_KEYS) {
    if (given[key] === undefined || given[key] === null) continue;
    const why = missionLimitRefusal(key, given[key], `Its ${key} limit`);
    if (why) return { refused: why };
    own[key] = given[key] as number;
  }
  return { own };
}

/** What a body sent to a draft's edit changes: only the fields it names, each as the draft takes it (`MissionEdit`). */
function draftChangeOf(body: Record<string, unknown>): DraftChange {
  const checks = strings(body.checks);
  const number = (value: unknown) => (typeof value === "number" ? value : undefined);
  const limits = body.limits && typeof body.limits === "object" ? (body.limits as Record<string, unknown>) : {};
  const hours = number(limits.hours);
  const turns = number(limits.turns);
  const tokens = number(limits.tokens);
  return {
    ...(typeof body.title === "string" ? { title: body.title } : {}),
    ...(typeof body.goal === "string" ? { goal: body.goal } : {}),
    ...(checks ? { checks } : {}),
    ...(body.noReview === true ? { review: false } : typeof body.review === "string" ? { review: body.review } : body.noReview === false ? { review: true } : {}),
    ...(typeof body.accept === "boolean" ? { accept: body.accept } : {}),
    ...(typeof body.workdir === "string" || body.workdir === null ? { workdir: body.workdir as string | null } : {}),
    ...(typeof body.branch === "string" || body.branch === null ? { branch: body.branch as string | null } : {}),
    ...(typeof body.after === "string" || body.after === null ? { after: (body.after as string | null) || null } : {}),
    ...(hours !== undefined || turns !== undefined || tokens !== undefined ? { limits: { ...(hours !== undefined ? { hours } : {}), ...(turns !== undefined ? { turns } : {}), ...(tokens !== undefined ? { tokens } : {}) } } : {}),
    ...(typeof body.brief === "string" ? { brief: body.brief } : {}),
  };
}

/**
 * What a list holds: every mission still open, however many were started after it, then the newest `limit` that ended,
 * within `days` (null: however long ago). Read from the newest alone, a draft old enough left the page while it still
 * waited to be started.
 */
function listed(missions: Missions, ask: { agent: string | undefined; limit: number; days: number | null }): Mission[] {
  const now = missions.now();
  const ended = missions.recent(ask.limit, ask.agent).filter((mission) => mission.endedAt !== null && (ask.days === null || now - mission.endedAt < ask.days * DAY_MS));
  return [...missions.stillOpen(ask.agent), ...ended];
}

/** A person's word to a mission from the dashboard or the CLI, by its verb; null for a verb there is none of. */
function said(missions: Missions, verb: string, id: string, who: SaidBy, with_: { text: string | undefined; question: unknown; outside: unknown; account: string | undefined }): Acted | null {
  const by = who.name;
  switch (verb) {
    case "stop":
      return missions.stop(id, by);
    case "pause":
      return missions.pause(id, by);
    case "continue":
      return missions.continueMission(id, who, with_.text === undefined ? {} : { note: with_.text });
    case "answer":
      return missions.answer(id, with_.text ?? "", who, typeof with_.question === "number" ? { question: with_.question } : {});
    case "accept":
      if (typeof with_.outside === "string") return missions.acceptOutside(id, with_.outside, by);
      // A yes to one an agent proposed on its own makes it the account's (`acceptMission`): said as them.
      return missions.accept(id, by, with_.account ? { gatewayId: LOCAL_GATEWAY_ID, senderId: with_.account } : undefined);
    default:
      return null;
  }
}

/**
 * A new mission as its body asks for it, each field as the service takes it; who starts it and whose it is are the
 * caller's to add. Its owner is the account's, wherever it reports; the command line's is nobody's.
 */
function startOf(body: Record<string, unknown> & { agent: string; goal: string }, limits: Partial<Mission["limits"]>, chosen: { model?: string; effort?: string }) {
  const checks = strings(body.checks);
  return {
    agentId: body.agent,
    ...(typeof body.title === "string" && body.title.trim() ? { title: body.title } : {}),
    goal: body.goal,
    ...(checks ? { checks } : {}),
    ...(body.noReview === true ? { review: false as const } : typeof body.review === "string" && body.review.trim() ? { review: body.review } : {}),
    ...(body.accept === true ? { accept: true } : {}),
    ...(typeof body.workdir === "string" && body.workdir.trim() ? { workdir: body.workdir.trim() } : {}),
    ...(typeof body.after === "string" && body.after.trim() ? { after: body.after.trim() } : {}),
    ...(Object.keys(limits).length > 0 ? { limits } : {}),
    ...(typeof body.brief === "string" && body.brief.trim() ? { brief: body.brief.trim() } : {}),
    ...chosen,
    // Saved to the backlog: a draft, which waits there until someone starts it.
    ...(body.draft === true ? { proposed: true } : {}),
    gatewayId: typeof body.gatewayId === "string" ? body.gatewayId : LOCAL_GATEWAY_ID,
    chatId: typeof body.chatId === "string" ? body.chatId : DASHBOARD_MISSIONS_CHAT,
  };
}

/**
 * A model and an effort a new mission's body names for it alone, read before it is made (`missions/choice.ts`): one its
 * agent's coding CLI does not offer makes no mission, and is said in the page's words. Each left out is not sent on.
 */
async function chosenFor(deps: ControlDeps, missions: Missions, agentId: string, body: Record<string, unknown>): Promise<{ model?: string; effort?: string } | { refused: ChoiceRefusal }> {
  const chosen = { ...(typeof body.model === "string" && body.model.trim() ? { model: body.model } : {}), ...(typeof body.effort === "string" && body.effort.trim() ? { effort: body.effort } : {}) };
  if (Object.keys(chosen).length === 0) return chosen;
  await listedFirst(deps, deps.registry.get(agentId));
  const refused = missions.choiceRefusal(agentId, chosen);
  return refused ? { refused } : chosen;
}

export function registerMissionRoutes(control: ControlApp, deps: ControlDeps): void {
  const unavailable = { error: "missions are not run in this process" };
  /** What a route answers for a mission that is not there: also for one that is another person's (`whose.ts`). */
  const missing = { error: "no such mission", plain: "This mission is not there any more. Reload the list." };
  // Each before `/missions/:id/:verb` below, which would take their last part for a verb it does not know.
  for (const register of [registerMissionFileRoute, registerMissionModelRoute, registerMissionInputRoutes]) register(control, deps);
  control.get("/missions", (c) => {
    const missions: Missions | undefined = deps.missions;
    if (!missions) return c.json(unavailable, 501);
    const agent = c.req.query("agent") || undefined;
    // A month of a box's missions may be more than the usual hundred newest: asked for by days, up to the most a list holds.
    const days = Math.min(LISTED_DAYS.most, Math.max(1, Math.round(Number(c.req.query("days") ?? LISTED_DAYS.usual)) || LISTED_DAYS.usual));
    const limit = Math.min(500, Math.max(1, Number(c.req.query("limit") ?? (c.req.query("days") ? 500 : 100)) || 100));
    const things = thingsFor(deps, c.get("principal"), c.req.query("whose"));
    // A mission that ended more than `days` ago is out of the list unless asked for (`?all=1`, the CLI's); its record stays.
    const recent = listed(missions, { agent, limit, days: c.req.query("all") === "1" ? null : days });
    const rows = recent.filter((mission) => things.listed(thingOfMission(mission))).map((mission) => ({ ...view(missions, mission, things, deps.turns), ...openSaid(mission, things.reader), checklist: checklistOf(deps.notes, mission) }));
    rows.sort((a, b) => ORDER[a.seen] - ORDER[b.seen] || b.createdAt - a.createdAt);
    const elsewhere = things.elsewhere(recent.map(thingOfMission));
    return c.json({ missions: rows, ...(elsewhere ? { elsewhere } : {}) } satisfies { missions: MissionView[]; elsewhere?: number });
  });

  control.get("/missions/:id", (c) => {
    const missions = deps.missions;
    if (!missions) return c.json(unavailable, 501);
    const mission = missions.find(c.req.param("id"));
    const things = thingsFor(deps, c.get("principal"));
    if (!mission || !things.sees(thingOfMission(mission))) return c.json({ error: "no such mission" }, 404);
    const key = { agentId: mission.agentId, gatewayId: MISSION_GATEWAY_ID, chatId: mission.id };
    const plan = deps.notes?.plan(key);
    const parked = deps.approvals
      .pending(mission.agentId)
      .filter((request) => String(request.gateway) === MISSION_GATEWAY_ID && request.chatId === mission.id);
    // The job a run is of, by name — its id said nothing on the page (0.8.0); absent once the job is deleted.
    const job = mission.jobId ? deps.cron?.store.get(mission.jobId) : null;
    // The reviewer at work: minutes a pass, where "Running its checks" alone read as stuck (0.8.10).
    const reviewing = missions.reviewing(mission.id);
    return c.json({
      mission: view(missions, mission, things, deps.turns),
      // Its conversation, for the routes every conversation has: its turns, its notes.
      sessionId: sessionIdFor(key),
      // What its turns did, in steps as each turn's line counts them — "2 of 100" turns alone read as two actions (0.8.0).
      steps: deps.turns?.stepsIn(MISSION_GATEWAY_ID, mission.id) ?? 0,
      // Its brief, as written in its folder (0.8.11): read before a draft is started, and beside the work after — or the
      // one its goal names, inside its agent's own folder; and where it is, for the page to say.
      ...((brief) => ({ brief: brief?.text ?? null, briefPath: brief?.path ?? null }))(missions.brief(mission)),
      ...(job ? { jobName: job.name } : {}),
      // What it was given with its brief, by name: its draft's form lists them to take away.
      inputs: inputsShown(missions.inputs(mission)),
      ...(reviewing ? { reviewing } : {}),
      plan: plan ?? null,
      notes: deps.notes?.tasks(key) ?? [],
      parked,
    } satisfies MissionDetail);
  });

  control.post("/missions", async (c) => {
    const missions = deps.missions;
    if (!missions) return c.json(unavailable, 501);
    const principal = c.get("principal");
    if (!atLeast(principal, "operator")) return c.json({ error: "operator only" }, 403);
    const body = await jsonBody(c);
    if (!body || typeof body.agent !== "string" || typeof body.goal !== "string") return c.json({ error: "send { agent, goal }" }, 400);
    // Its own limits, the ones the form filled: one out of its bounds is refused here, in the page's words.
    const limits = ownLimitsOf(body.limits);
    if ("refused" in limits) return c.json({ error: limits.refused, plain: "The mission was not made. Check the limits you typed for it, and try again." }, 400);
    const chosen = await chosenFor(deps, missions, body.agent, body);
    if ("refused" in chosen) return c.json({ error: choiceRefused(chosen.refused), plain: choicePlain(chosen.refused) }, 400);
    const started = missions.start({ ...startOf(body as Record<string, unknown> & { agent: string; goal: string }, limits.own, chosen), startedBy: principal.user?.id ?? principal.actor, owner: principal.user ? `web:${principal.user.id}` : null });
    if ("refused" in started) return c.json({ error: started.refused, plain: saysMissionOff(started.refused) ? "This agent's mission tool is off, so it cannot be given a mission. Turn it on in its Tools tab." : "The mission was not started. Check its goal, its checks and its folder, and try again." }, 400);
    deps.audit.record({ action: body.draft === true ? "mission_drafted" : "mission_started", actor: principal.actor, agentId: started.mission.agentId, details: { mission: started.mission.id } });
    // Its brief is in its folder before the page that opens next reads it; one that could not be written is said.
    const briefFailed = started.drafted ? await started.drafted : null;
    const mission = view(missions, started.mission, thingsFor(deps, principal));
    if (briefFailed) {
      return c.json({ mission, briefFailed, note: `Its brief could not be written: ${briefFailed}.`, plain: "Saved, but its brief could not be written, so it has none for now. Whoever runs the server can see why." } satisfies { mission: MissionView; briefFailed?: string; note?: string; plain?: string }, 201);
    }
    return c.json({ mission } satisfies { mission: MissionView; briefFailed?: string; note?: string; plain?: string }, 201);
  });

  /**
   * A draft changed before it starts (0.8.11): the fields the new-mission form has, its limits
   * and its brief. A started mission is refused: its checks and goal stay its own. A POST, as every write here is — a
   * PATCH would have been the API's only one.
   */
  control.post("/missions/:id/edit", async (c) => {
    const missions = deps.missions;
    if (!missions) return c.json(unavailable, 501);
    const principal = c.get("principal");
    if (!atLeast(principal, "operator")) return c.json({ error: "operator only" }, 403);
    // Its owner's to change, or an admin's: another person's is not there for this reader.
    const things = thingsFor(deps, principal);
    const mine = missions.find(c.req.param("id"));
    if (mine && !things.changes(thingOfMission(mine))) return c.json(missing, 404);
    const body = await jsonBody(c);
    if (!body) return c.json({ error: "send the fields to change" }, 400);
    const edited = await missions.edit(c.req.param("id"), draftChangeOf(body), {});
    if ("refused" in edited) return c.json({ error: edited.refused, plain: "The draft was not changed. Reload it, check what you entered, and try again." }, 409);
    deps.audit.record({ action: "mission_edited", actor: principal.actor, agentId: edited.mission.agentId, details: { mission: edited.mission.id, changed: edited.changed } });
    // What changed is the chat's list (a folder by its path among it), and a brief's failure an exception's message: the
    // page says what it means (0.8.23), and the chat it began in has the list.
    const plain = edited.briefFailed ? "Saved, but its brief could not be written, so it has none for now. Whoever runs the server can see why." : "Saved. The chat it began in is told what changed.";
    return c.json({ mission: view(missions, edited.mission, things, deps.turns), changed: edited.changed, ...(edited.briefFailed ? { briefFailed: edited.briefFailed } : {}), plain } satisfies { mission: MissionView; changed: string[]; briefFailed?: string; plain?: string });
  });

  /**
   * An ended mission deleted (0.8.13): `Missions.delete` refuses one still open, and work in its folder nobody
   * committed unless `force=1`; then its conversation ends the way deleting one does — turns, notes, approvals.
   */
  control.delete("/missions/:id", async (c) => {
    const missions = deps.missions;
    if (!missions) return c.json(unavailable, 501);
    const principal = c.get("principal");
    if (!atLeast(principal, "operator")) return c.json({ error: "operator only" }, 403);
    const found = missions.find(c.req.param("id"));
    if (!found || !thingsFor(deps, principal).changes(thingOfMission(found))) return c.json({ error: `No mission ${c.req.param("id")}.` }, 404);
    const force = c.req.query("force") === "1";
    const deleted = await missions.delete(found.id, principal.user?.displayName?.trim() || principal.actor, { force });
    // The note is what gets past it, read by the CLI as its hint and by the page as a second, forced ask, whose words are
    // the plain one.
    if ("refused" in deleted) {
      return c.json(
        {
          error: deleted.refused,
          ...("unsaved" in deleted ? { note: "With force (`--force`, or Delete anyway on its page) that work is lost." } : {}),
          plain: refusedPlain(deleted, "delete"),
        },
        409,
      );
    }
    const { agentId, id } = deleted.mission;
    const { turns } = await deps.pipeline.endConversation(
      { agentId, gatewayId: MISSION_GATEWAY_ID, chatId: id, sessionId: sessionIdFor({ agentId, gatewayId: MISSION_GATEWAY_ID, chatId: id }) },
      "delete",
    );
    deps.audit.record({ action: "mission_deleted", actor: principal.actor, agentId, details: { mission: id, turns, ...(force ? { force } : {}) } });
    return c.json({ ok: true, mission: id, turns } satisfies { ok: true; mission: string; turns: number });
  });

  control.post("/missions/:id/:verb", async (c) => {
    const missions = deps.missions;
    if (!missions) return c.json(unavailable, 501);
    const principal = c.get("principal");
    if (!atLeast(principal, "operator")) return c.json({ error: "operator only" }, 403);
    const verb = c.req.param("verb");
    const id = c.req.param("id");
    const body = (await jsonBody(c)) ?? {};
    const text = typeof body.text === "string" ? body.text : undefined;
    const who: SaidBy = { name: principal.user?.displayName?.trim() || principal.actor, ...(principal.user ? { from: `web:${principal.user.id}` } : {}) };
    // Its owner's to tell, stop, answer and accept, or an admin's: another person's is not there for this reader. The
    // agent that passes a person's words on asks the same (`tools/builtins/mission-passed.ts`).
    const things = thingsFor(deps, principal);
    const mine = missions.find(id);
    if (mine && mayNotAct(deps, actorOf(principal, deps.ctx.config.people), mine)) return c.json(missing, 404);
    // Words for it while it works (0.8.10), with where they went — the dashboard says it as the toast.
    if (verb === "tell") {
      const told = missions.tell(id, text ?? "", who);
      if ("refused" in told) return c.json({ error: told.refused, plain: refusedPlain(told, "tell") }, 409);
      deps.audit.record({ action: "mission_tell", actor: principal.actor, agentId: told.mission.agentId, details: { mission: told.mission.id, chars: (text ?? "").trim().length } });
      return c.json({ mission: view(missions, told.mission, things, deps.turns), said: told.said, plain: toldPlain(told.where) } satisfies { mission: MissionView; said?: string; plain?: string });
    }
    const acted = said(missions, verb, id, who, { text, question: body.question, outside: body.outside, account: principal.user?.id });
    if (!acted) return c.json({ error: "stop, pause, continue, accept, answer or tell" }, 404);
    if ("refused" in acted) return c.json({ error: acted.refused, plain: refusedPlain(acted, verb) }, 409);
    deps.audit.record({ action: `mission_${verb}`, actor: principal.actor, agentId: acted.mission.agentId, details: { mission: acted.mission.id, ...(typeof body.outside === "string" ? { outside: body.outside } : {}) } });
    // An answer to one that went on working says where it went, as a `tell` does.
    if (acted.where) return c.json({ mission: view(missions, acted.mission, things, deps.turns), said: acted.said ?? "", plain: answeredPlain(acted.where) } satisfies { mission: MissionView; said?: string; plain?: string });
    return c.json({ mission: view(missions, acted.mission, things, deps.turns) } satisfies { mission: MissionView; said?: string; plain?: string });
  });
}
