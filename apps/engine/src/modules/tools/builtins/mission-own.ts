/**
 * An agent's own missions, as `mission` reads and acts on them: the ones it works and the ones it started. Answered by
 * the daemon from its own table, scoped to the calling agent, and nothing reaches another agent's: an id that is not
 * the caller's reads as one that does not exist.
 *
 * One reach past its own: the orchestrator may pause any agent's mission. It is the agent a person asks to hold work
 * back ("pause whatever Nix is running"), and a pause loses nothing. It goes on only with a mission it paused itself: a
 * person's pause is a person's to end, and stopping stays each agent's own.
 *
 * These were actions of `work`, beside its jobs and approvals, where `start` started a draft and `mission`'s own
 * `start` drafted one: two tools for one thing, and one word for two acts. Starting a draft is `run` here.
 */

import { clip, type ToolContext, type ToolResult } from "@nouride/shared";
import type { AuditPort } from "@/commons/audit.store.ts";
import { pressRefusal } from "@/modules/missions/actions.ts";
import { openQuestion } from "@/modules/missions/asking.ts";
import { isDraft } from "@/modules/missions/drafts.ts";
import type { Missions } from "@/modules/missions/missions.ts";
import type { GivenToNote } from "@/modules/missions/note-keeping.ts";
import { doneWhen, shortId } from "@/modules/missions/page.ts";
import { isFinal, type MayNot, type Mission } from "@/modules/missions/types.ts";
import type { KeptPlan } from "@/modules/notes/store.ts";
import type { LinkFor } from "@/modules/web/links.ts";
import { passAnswer, passNote, questionShown, startedByAPerson, theirOwnWord, WHOSE } from "./mission-passed.ts";

export interface OwnMissionsDeps {
  missions: Pick<Missions, "ownedBy" | "stillOpen" | "find" | "stop" | "pause" | "continueMission" | "answer" | "acceptOutside" | "tell" | "bringing" | "now" | "limitsLine" | "accept"> & { words: Pick<Missions["words"], "saidIn"> };
  /** What a call's `attachments` names, opened (`mission-given.ts`): what goes with a note or an answer. */
  given: (value: unknown, ctx: ToolContext) => Promise<GivenToNote[] | ToolResult>;
  /** The orchestrator's id, where the install names one: the one agent that may pause a mission that is not its own. */
  orchestrator?: () => string | undefined;
  /** Who is speaking in the chat a turn answers: their name in People, if it has them, and whether they are an admin. */
  speaker?: (who: { gatewayId: string; senderId: string }) => { name?: string; admin: boolean };
  /** Why somebody in a chat may not act on this mission, by the rule of its page; null where they may (`mission-passed.ts`). */
  mayNot?: (who: { gatewayId: string; senderId: string }, mission: Mission) => MayNot | null;
  /** A mission's checklist, as its turns keep it: where it stands, step by step. */
  plan?: (mission: Mission) => KeptPlan | undefined;
  /** A dashboard link for this chat (`web/links.ts`): a mission's page. */
  linkFor?: LinkFor;
  /** Where what a person has their agent do here is recorded: a draft started, a note, an answer. */
  audit?: Pick<AuditPort, "record">;
}

/**
 * The words a person has for a mission, said where the tool that answers is read (asserted by a test). Asked "what is
 * in your backlog" or "how is that task going", an agent answered from its notes or its memory and never looked: the
 * board calls the drafts the Backlog, and people call a mission a task. Not every "task" is a
 * mission, the work of the chat at hand is not: so it says to look, not what to conclude.
 */
const BACKLOG_MEANS =
  'A person\'s "backlog" is your drafts not started yet, and by a "task" or a "to-do" they often mean a mission: asked what is ' +
  'in the backlog or how a task stands, look with "list" before you answer.';

/** What an agent does with its own missions, in the order the tool lists them. */
export const OWN_ACTIONS = ["list", "show", "run", "stop", "pause", "resume", "answer", "accept_outside", "tell"] as const;
export type OwnAction = (typeof OWN_ACTIONS)[number];

/** The two that pass a person's words on, which a mission's own turn has nobody to pass on from. */
export const FROM_A_CHAT: readonly OwnAction[] = ["run", "tell"];

/** The actions as a chat's `mission` says them, after how one is drafted. */
export const OWN_SAID =
  `${BACKLOG_MEANS} ` +
  '"list" lists yours; "show" shows one; "run" starts your draft when the person you ' +
  'are talking to says to; "stop" ends one; "pause" holds one where it is, its work kept, and ' +
  '"resume" goes on with one you paused yourself (the orchestrator may pause any agent\'s mission by its id; a pause a ' +
  'person made is theirs to end); "answer" answers its question; "accept_outside" closes one as done outside ' +
  'its checks, when the work landed another way, and is never the person\'s accept; "tell" sends one a note for the ' +
  "person you are talking to: what they asked, written out so that somebody who has not read this chat can do it (what " +
  "is wanted, the context, where to look), with the files it is about in `attachments`, and nothing they did not ask " +
  "for or agree to. Say in the chat what you sent. It is read before the mission's next step, and is never a new goal, " +
  "an answer or a yes.";

/** `text`, as each action that takes it reads it. */
export const OWN_TEXT = { type: "string", description: "tell: the note. answer: the answer. accept_outside: where it was done. run: the person's own words." } as const;

/** What names the question an `answer` is for: as "show" prints it, and the chat's own line of a mission that waits. */
export const QUESTION_ID = { type: "string", description: 'answer: its question\'s id, as "show" gives it.' } as const;

/** Whose answer it is, which only a chat has two of. */
export const ANSWER_WHOSE = { type: "string", enum: WHOSE, description: 'answer: "person" where the person you are talking to gave it in this turn, kept as theirs; "own" where it is yours.' } as const;

const LISTED = 20;

function ok(content: string): ToolResult {
  return { content, isError: false };
}

function refused(content: string): ToolResult {
  return { content, isError: true };
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** The caller's own: the mission it works, or one it started for someone. */
function ownsMission(mission: Mission, agentId: string): boolean {
  return mission.agentId === agentId || mission.byAgent === agentId;
}

/**
 * A draft says so, in the board's own words. It read "waiting for a person (accept)", which is also what a mission
 * whose work is done and waits for its sign-off reads: an agent asked what is in its backlog could not tell the two
 * apart, and called a mission nobody had started one that waited for an answer.
 */
function missionState(mission: Mission): string {
  if (isDraft(mission)) return "a draft, not started (in Backlog)";
  if (mission.status === "waiting" && mission.waitKind === "paused") return `paused by ${mission.pausedBy ?? "someone"}`;
  return mission.status === "waiting" ? `waiting for a person (${mission.waitKind ?? "?"})` : mission.status;
}

function missionLine(mission: Mission): string {
  const by = mission.agentId === mission.byAgent || mission.byAgent === null ? "" : ` · started by ${mission.byAgent}`;
  return `${shortId(mission.id)} · ${mission.agentId}${by} · ${missionState(mission)} · ${mission.title}`;
}

const STEP_MARK = { done: "✓", active: "●", skipped: "–", pending: "○" } as const;

/**
 * Its checklist, a line a step with what the step left. The chat agent was asked "how far is it?" on the live box and
 * could only say the checklist was in a folder its user cannot read.
 */
function checklist(plan: KeptPlan | undefined): string[] {
  if (!plan || plan.steps.length === 0) return ["Checklist: none written yet."];
  const done = plan.steps.filter((step) => step.state === "done" || step.state === "skipped").length;
  return [`Checklist: ${done} of ${plan.steps.length} steps done`, ...plan.steps.map((step, index) => `${STEP_MARK[step.state]} ${index + 1}. ${step.text}${step.note ? `: ${clip(step.note, 200)}` : ""}`)];
}

function missionDetail(mission: Mission, limits: string, plan: KeptPlan | undefined, page: string | null): string {
  const lines = [
    `${mission.id} · ${mission.agentId} · ${missionState(mission)}`,
    ...(page ? [`Page: ${page}`] : []),
    `Title: ${mission.title}`,
    `Goal: ${mission.goal}`,
    `Done when: ${doneWhen(mission)}.`,
    limits,
    `Folder: ${mission.workdir}`,
    ...checklist(plan),
  ];
  if (mission.parentId) lines.push(`Part of: ${shortId(mission.parentId)}`);
  if (mission.reason) lines.push(`${mission.status === "waiting" ? "Waiting for" : "Why"}: ${mission.reason}`);
  const asked = mission.answers.at(-1);
  if (asked?.check && openQuestion(mission)) lines.push(`It asks its person to replace a check, which only they can agree to: "${asked.question}" ${theirOwnWord(mission)}`);
  else if (asked && openQuestion(mission)) lines.push(`It asks, and waits for the answer: ${questionShown(asked)}`);
  else if (asked) lines.push(`Last question: "${asked.question}" → ${asked.answer ? `"${asked.answer}"` : "not answered"}`);
  if (mission.lastCheck) lines.push(`Last check failed:\n${mission.lastCheck}`);
  if (mission.report) lines.push(`Report: ${mission.report}`);
  return lines.join("\n");
}

/**
 * `pause` and `resume`. A pause reaches the caller's own missions, and any agent's where the caller is the
 * orchestrator; another agent's reads as one that is not there, as everywhere. A resume goes on only with the pause the
 * caller made itself: a person's pause, or another agent's, is theirs to end.
 */
function pauseOrResume(deps: OwnMissionsDeps, action: "pause" | "resume", id: string, ctx: ToolContext): ToolResult {
  const by = `agent ${ctx.agentId}`;
  const found = id ? deps.missions.find(id) : null;
  const reaches = found && (ownsMission(found, ctx.agentId) || (action === "pause" ? deps.orchestrator?.() === ctx.agentId : found.pausedByAgent === ctx.agentId));
  if (!found || !reaches) return refused(id ? `No mission ${id} of yours.` : "Name the mission: `id`.");
  if (action === "pause") {
    const acted = deps.missions.pause(found.id, by, ctx.agentId);
    if ("refused" in acted) return refused(acted.refused);
    return ok(`Mission ${shortId(found.id)} (${found.agentId}) is paused: its turn is cut, its background jobs are ended, and its work and folder are kept. \`resume\` goes on with it; its person can too.`);
  }
  if (found.status !== "waiting" || found.waitKind !== "paused") return refused(`Mission ${shortId(found.id)} is not paused: it is ${missionState(found)}.`);
  if (found.pausedByAgent !== ctx.agentId) return refused(`Mission ${shortId(found.id)} was paused by ${found.pausedBy ?? "someone else"}, not by you: going on with it is theirs to say.`);
  const acted = deps.missions.continueMission(found.id, { name: by });
  return "refused" in acted ? refused(acted.refused) : ok(`Mission ${shortId(found.id)} goes on from its checklist.`);
}

/** The agent's own missions, by action: what `mission` hands a call that names one of `OWN_ACTIONS`. */
export function ownMissions(deps: OwnMissionsDeps): (action: OwnAction, args: Record<string, unknown>, ctx: ToolContext) => Promise<ToolResult> {
  /** The caller's mission by id, or the refusal that says there is none — another agent's reads the same. */
  const ownMission = (id: string, ctx: ToolContext): Mission | ToolResult => {
    const mission = id ? deps.missions.find(id) : null;
    return mission && ownsMission(mission, ctx.agentId) ? mission : refused(id ? `No mission ${id} of yours.` : "Name the mission: `id`.");
  };

  return async (action, args, ctx) => {
    const id = text(args.id);
    const by = `agent ${ctx.agentId}`;
    switch (action) {
      case "list": {
        // Every open one however old, then the newest that ended. The newest twenty of both together lost a draft
        // kept in Backlog for a month behind twenty missions finished since: asked what waits there, the agent said none.
        const open = deps.missions.stillOpen().filter((mission) => ownsMission(mission, ctx.agentId));
        // The newest of its own are read past the open ones among them, so the ended ones shown are a full twenty.
        const ended = deps.missions.ownedBy(ctx.agentId, LISTED + open.length).filter((mission) => isFinal(mission.status)).slice(0, LISTED);
        if (open.length + ended.length === 0) return ok("You have no missions.");
        return ok([...open.map(missionLine), ...(ended.length ? ["Ended:", ...ended.map(missionLine)] : [])].join("\n"));
      }
      case "show": {
        const mission = ownMission(id, ctx);
        return "id" in mission ? ok(missionDetail(mission, deps.missions.limitsLine(mission), deps.plan?.(mission), deps.linkFor?.(ctx, { kind: "mission", id: mission.id }) ?? null)) : mission;
      }
      case "stop": {
        const mission = ownMission(id, ctx);
        if (!("id" in mission)) return mission;
        const acted = deps.missions.stop(mission.id, by);
        if ("refused" in acted) return refused(acted.refused);
        // This turn says it: the agent is not woken after it to say it again.
        deps.missions.words.saidIn(mission.id, ctx);
        return ok(`Mission ${shortId(mission.id)} stopped.`);
      }
      case "pause":
      case "resume":
        return pauseOrResume(deps, action, id, ctx);
      case "answer": {
        const mission = ownMission(id, ctx);
        return "id" in mission ? await passAnswer(deps, mission, args, ctx) : mission;
      }
      case "accept_outside": {
        const mission = ownMission(id, ctx);
        if (!("id" in mission)) return mission;
        const acted = deps.missions.acceptOutside(mission.id, text(args.text), by);
        if ("refused" in acted) return refused(acted.refused);
        deps.missions.words.saidIn(mission.id, ctx);
        return ok(`Mission ${shortId(mission.id)} closed as done outside its checks.`);
      }
      case "run": {
        // A draft started on the person's "go": their words, passed on in the turn their
        // own message started, under `tell`'s guards — never the agent's own decision, which is what a draft waits out.
        if (!startedByAPerson(ctx)) {
          return refused("A draft starts on a person's word, passed on in the turn their own message started, not from a mission's turn, another agent's ask or a scheduled run.");
        }
        const mission = ownMission(id, ctx);
        if (!("id" in mission)) return mission;
        if (!isDraft(mission)) return refused(`Mission ${shortId(mission.id)} is not a draft waiting to start: it is ${missionState(mission)}.`);
        const words = text(args.text);
        if (!words) return refused("`run` needs `text`: the person's own words that said to start it, as they wrote them.");
        const known = deps.speaker?.({ gatewayId: ctx.gatewayId, senderId: ctx.senderId });
        if (!known) return refused("Who is speaking cannot be told here. The person can tap Start it, or use /mission accept where the draft is.");
        const speaker = { ...known, name: known.name ?? ctx.senderName?.trim() ?? ctx.senderId };
        // Who may start it is who may tap its Start it: its own chat, and in a room the person who drafted it or an admin.
        const refusal = pressRefusal(mission, { gatewayId: ctx.gatewayId, chatId: ctx.chatId, chatType: ctx.chatType, senderId: ctx.senderId }, () => speaker.admin);
        if (refusal) return refused(refusal);
        const acted = deps.missions.accept(mission.id, speaker.name, { gatewayId: ctx.gatewayId, senderId: ctx.senderId });
        if ("refused" in acted) return refused(acted.refused);
        deps.audit?.record({ action: "mission_started", actor: speaker.name, agentId: mission.agentId, details: { mission: mission.id, via: `agent ${ctx.agentId}`, said: words } });
        return ok(`Mission ${shortId(mission.id)} started on ${speaker.name}'s word: "${words}". It runs on its own and reports to this chat; do not do the work here as well.`);
      }
      case "tell": {
        if (!startedByAPerson(ctx)) {
          return refused("Only a person's note is told to a mission, sent in the turn their own message started, not from a mission's turn, another agent's ask or a scheduled run.");
        }
        const mission = ownMission(id, ctx);
        return "id" in mission ? await passNote(deps, mission, args, ctx) : mission;
      }
    }
  };
}
