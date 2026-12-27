/**
 * The missions on the control API (0.8.0) — what the dashboard's Missions page and `nouride mission` read
 * and do, each as the signed-in person or the control token's operator:
 *
 *   GET  /missions                      the list, *needs you* first, then working, then the rest — each with its checklist's count
 *   GET  /missions/:id                  one mission, with its checklist, its parked approvals and its conversation's id
 *   POST /missions                      start one { agent, goal, checks?, review?, noReview?, workdir?, after? }
 *   POST /missions/:id/stop|pause|continue|accept|answer   { text?, question?, outside? } — what a person says to it;
 *                                       continue opens an ended one again, the text saying what is missing;
 *                                       answer names its `question` by when it was asked; accept with `outside` closes
 *                                       it as done outside its checks, the note saying where (0.8.7)
 *   POST /missions/:id/tell             { text } — words for it while it works, answered with where they went (0.8.10)
 *                                       tell, answer and continue take files too, as a form or by `paths` (`mission-sent.ts`)
 *   POST /missions/:id/model            { model } — the model it works on, picked by a person (`mission-model.ts`)
 *   POST /missions/:id/limits           { hours?, turns?, tokens? } — its own limits while it is under way (`mission-limits.ts`)
 *   DELETE /missions/:id[?force=1]      an ended mission gone: its record, its conversation, its own folder (0.8.13)
 *
 * The limits every mission starts with are not set here: they are `[missions]`, a person's to set, and an agent's to ask
 * a person for by their key.
 */

import type { MissionDetail, MissionVerb, MissionView } from "@nouride/wire";
import { relative } from "@nouride/runtime";
import { missionLimitRefusal, sessionIdFor } from "@nouride/shared";
import { openQuestion } from "@/modules/missions/asking.ts";
import { choiceRefused, type ChoiceRefusal } from "@/modules/missions/choice.ts";
import { retryAt, stepsDone } from "@/modules/missions/decide.ts";
import { isDraft, type DraftChange } from "@/modules/missions/drafts.ts";
import { MISSION_GATEWAY_ID, MISSIONS_PAGE_CHAT } from "@/modules/missions/gateway.ts";
import type { Missions } from "@/modules/missions/missions.ts";
import { workedMs } from "@/modules/missions/page.ts";
import type { CameWith } from "@/modules/missions/note-keeping.ts";
import type { Acted } from "@/modules/missions/person.ts";
import { LIMIT_KEYS } from "@/modules/missions/start.ts";
import { isFinal, seenAs, type Mission, type SaidBy } from "@/modules/missions/types.ts";
import { LOCAL_GATEWAY_ID } from "@/modules/gateways/local.ts";
import { atLeast } from "@/modules/users/auth.ts";
import { jsonBody } from "../payloads.ts";
import { alsoPlain, notMadePlain, refusedPlain, toldPlain } from "../mission-plain.ts";
import { sentWords, type Sent } from "../mission-sent.ts";
import { choicePlain } from "../plain.ts";
import { leftOut } from "../system-files.ts";
import type { ControlApp, ControlDeps } from "../types.ts";
import { actorOf, mayNotAct, thingOfMission, thingsFor, type Things } from "../whose.ts";
import { inputsShown, registerMissionInputRoutes } from "./mission-inputs.ts";
import { openSaid, saidOf, settledOf } from "./mission-said.ts";
import { registerMissionLimitsRoute } from "./mission-limits.ts";
import { listedFirst, registerMissionModelRoute } from "./mission-model.ts";
import { registerMissionFileRoute } from "./mission-files.ts";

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
function view(missions: Missions, mission: Mission, things: Things, turns?: ControlDeps["turns"], said: (mission: Mission, reader: Things["reader"]) => Pick<MissionView, "answers" | "told"> = saidOf) {
  // Its owner goes out as the person, never as the id it is kept under.
  // Who paused it goes out as the name alone, while it is paused.
  const { owner: _owner, pausedBy, pausedByAgent: _pausedByAgent, again: _again, gist: _gist, wordOwedAt: _wordOwedAt, ...shown } = mission;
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
  return { ...shown, ...said(mission, things.reader), files, after, ...(queuedFor ? { queuedFor } : {}), ...(triesAt !== null ? { retryAt: triesAt } : {}), ...(pausedBy && mission.waitKind === "paused" ? { pausedBy } : {}), seen: seenAs(mission.status), workedMs: workedMs(mission, missions.now()), shown: missions.limitsShown(mission), ...(active !== undefined ? { activeAt: active } : {}), ...(worksOn ? { worksOn } : {}), ...things.said(thingOfMission(mission)) };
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

const VERBS: readonly MissionVerb[] = ["stop", "pause", "continue", "accept", "answer", "tell"];
/** The verbs that say something to its agent, which files go along with. */
const TAKES_FILES: ReadonlySet<MissionVerb> = new Set(["tell", "answer", "continue"]);

/** A person's word to a mission from the dashboard or the CLI, by its verb, with what `came` with it. */
function said(missions: Missions, verb: MissionVerb, id: string, who: SaidBy, sent: Sent, came: CameWith, account: string | undefined): Acted {
  const by = who.name;
  switch (verb) {
    case "stop":
      return missions.stop(id, by);
    case "pause":
      return missions.pause(id, by);
    case "continue":
      return missions.continueMission(id, who, { ...(sent.text === undefined ? {} : { note: sent.text }), ...came });
    case "answer":
      return missions.answer(id, sent.text ?? "", who, { ...(sent.question === undefined ? {} : { question: sent.question }), ...came });
    case "accept":
      if (sent.outside !== undefined) return missions.acceptOutside(id, sent.outside, by);
      // A yes to one an agent proposed on its own makes it the account's (`acceptMission`): said as them.
      return missions.accept(id, by, account ? { gatewayId: LOCAL_GATEWAY_ID, senderId: account } : undefined);
    case "tell":
      return missions.tell(id, sent.text ?? "", who, came);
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
    ...(typeof body.workdir === "string" && body.workdir.trim() ? { workdir: body.workdir.trim() } : {}),
    ...(typeof body.after === "string" && body.after.trim() ? { after: body.after.trim() } : {}),
    ...(Object.keys(limits).length > 0 ? { limits } : {}),
    ...(typeof body.brief === "string" && body.brief.trim() ? { brief: body.brief.trim() } : {}),
    ...chosen,
    // Saved to the backlog: a draft, which waits there until someone starts it.
    ...(body.draft === true ? { proposed: true } : {}),
    gatewayId: typeof body.gatewayId === "string" ? body.gatewayId : LOCAL_GATEWAY_ID,
    chatId: typeof body.chatId === "string" ? body.chatId : MISSIONS_PAGE_CHAT,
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
  for (const register of [registerMissionFileRoute, registerMissionModelRoute, registerMissionLimitsRoute, registerMissionInputRoutes]) register(control, deps);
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
    const rows = recent.filter((mission) => things.listed(thingOfMission(mission))).map((mission) => ({ ...view(missions, mission, things, deps.turns, openSaid), checklist: checklistOf(deps.notes, mission) }));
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
      // Ended and still in its folder: a person's Continue opens it again from there.
      ...(isFinal(mission.status) && mission.startedAt !== null && missions.folderKept(mission) ? { reopens: true as const } : {}),
      // A draft that would wait its turn were it started now, in the queue notice's words.
      ...((behind) => (behind ? { behind } : {}))(isDraft(mission) ? missions.behind(mission) : null),
      plan: plan ?? null,
      notes: deps.notes?.tasks(key) ?? [],
      parked,
      settled: settledOf(deps, mission, things.reader),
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
    if ("refused" in started) return c.json({ error: started.refused, plain: notMadePlain(started.refused, "start") }, 400);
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
    if ("refused" in edited) return c.json({ error: edited.refused, plain: notMadePlain(edited.refused, "edit") }, 409);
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

  /** Its owner's to tell, stop, answer and accept, or an admin's: another person's is not there for this reader. The agent that passes a person's words on asks the same (`tools/builtins/mission-passed.ts`). */
  control.post("/missions/:id/:verb", async (c) => {
    const missions = deps.missions;
    if (!missions) return c.json(unavailable, 501);
    const principal = c.get("principal");
    if (!atLeast(principal, "operator")) return c.json({ error: "operator only" }, 403);
    const verb = VERBS.find((one) => one === c.req.param("verb"));
    if (!verb) return c.json({ error: "stop, pause, continue, accept, answer or tell" }, 404);
    const mission = missions.find(c.req.param("id"));
    if (!mission || mayNotAct(deps, actorOf(principal, deps.ctx.config.people), mission)) return c.json(missing, 404);
    const sent = await sentWords(c, deps, { agentId: mission.agentId, admin: atLeast(principal, "admin") });
    if ("status" in sent) return c.json({ error: sent.error, plain: sent.plain }, sent.status);
    if (sent.given.length > 0 && !TAKES_FILES.has(verb)) return c.json({ error: `${verb} takes no files`, plain: "Files go with a note or an answer. Nothing was changed." }, 400);
    const who: SaidBy = { name: principal.user?.displayName?.trim() || principal.actor, ...(principal.user ? { from: `web:${principal.user.id}` } : {}) };
    let files: CameWith["files"];
    // The question open now is the one an answer is taken for, whether or not it names it.
    const answered = openQuestion(mission)?.at;
    // How it had ended, where this opens it again.
    const ended = isFinal(mission.status) ? mission.status : undefined;
    const acted = await missions.bringing(mission.id, sent.given, (came) => {
      files = came.files;
      return said(missions, verb, mission.id, who, sent, came, principal.user?.id);
    }, verb === "continue");
    if ("refused" in acted) return c.json({ error: acted.refused, plain: refusedPlain(acted, verb) }, 409);
    // A check replaced, or not, on this word: both commands and which, since a check is what "done" means.
    const change = verb === "answer" ? missions.get(mission.id)?.answers.find((one) => one.at === answered)?.check : undefined;
    deps.audit.record({ action: `mission_${verb}`, actor: principal.actor, agentId: acted.mission.agentId, details: { mission: acted.mission.id, ...(verb === "tell" ? { chars: (sent.text ?? "").trim().length } : {}), ...(change ? { check: change } : {}), ...(ended ? { ended } : {}), ...(sent.outside !== undefined ? { outside: sent.outside } : {}), ...(files?.length ? { files: files.length } : {}) } });
    // Where words to one that was not waiting for them went, which the dashboard says as the toast; and what about them
    // or what came with them changes what the person does next. The CLI prints the mission's own sentence of the same.
    const went = acted.where ? toldPlain(acted.where) : "";
    const also = alsoPlain(files, acted.masked === true);
    const plain = went && also ? `${went} ${also}` : went || also;
    return c.json({ mission: view(missions, acted.mission, thingsFor(deps, principal), deps.turns), ...(plain ? { said: acted.said ?? "", plain } : {}) } satisfies { mission: MissionView; said?: string; plain?: string });
  });
}
