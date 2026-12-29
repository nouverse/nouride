/**
 * What a new mission is, and what refuses one — apart from the service that runs it, since both are
 * decisions about the request alone.
 */

import { basename } from "@nouride/runtime";
import { cutAtWord, MISSION_TITLE_MAX, missionLimitRefusal, ownerIdentity, titleFromGoal, type MissionLimitKey, type MissionsSection } from "@nouride/shared";
import { workTextIsEnglish, writeWorkInEnglish } from "@/modules/memory/index.ts";
import { AGENT_MISSIONS_PER_DAY, APP_DRAFTS_PER_DAY, CHECK_MAX, CHECKS_MAX, GIST_MAX, GOAL_MAX, REVIEW_MAX, WORKDIR_MAX } from "./limits.ts";
import type { MissionsPort } from "./missions.store.ts";
import { afterRefusal } from "./decide.ts";
import type { MissionsDeps } from "./deps.ts";
import type { Mission } from "./types.ts";

/** How a mission was asked for. */
export interface StartRequest {
  agentId: string;
  /** Its name for a person (`Mission.title`). An agent's start gives one; without one it is named from its goal. */
  title?: string;
  goal: string;
  /** What the work is, for its person and in their language (`Mission.gist`): what a draft's notice says. */
  gist?: string;
  checks?: readonly string[];
  /** The reviewer's criteria in words, or false for no reviewer, which only a mission with checks may go without. */
  review?: string | false;
  workdir?: string;
  /** The worktree's branch instead of `mission/<id>` — checked with git before it gets here (`Missions.branchRefusal`). */
  branch?: string;
  /** The sender it runs as, on `gatewayId` — the chat it reports to. */
  startedBy: string;
  gatewayId: string;
  chatId: string;
  /** The agent that started it on that person's behalf. */
  byAgent?: string;
  /** The connected app it is drafted for, by its name (`Mission.byApp`). */
  byApp?: string;
  /** Whose it is (`Mission.owner`), where that is not whoever starts it: an automation's owner, a parent mission's. */
  owner?: string | null;
  /** Started on the agent's own initiative: it waits for the person's yes before anything runs. */
  proposed?: boolean;
  parentId?: string;
  /** The mission it starts after, by its whole id (`Mission.after`): the caller finds it from what a person or an agent named. */
  after?: string;
  untrusted?: boolean;
  /** The scheduled job or webhook this is a run of (0.8.0) — it ends at the reviewer, nobody accepts each run. */
  jobId?: string;
  /** The request body that started it, when a webhook did: data on its page, and the mission marked untrusted. */
  request?: string;
  /** Its brief: written to `BRIEF.md` in its folder, as a draft is made (`drafts.ts`) or before a start's first turn (`brief-sent.ts`). */
  brief?: string;
  /**
   * Its own limits, each where it stops to ask the person whether to go on; one left out follows the setting. A draft's,
   * where the person's start is their yes to them and they are said in its notice (`ownLimits`), or those of a start a
   * person makes themselves. Work that starts with nobody's yes keeps the settings, which are a person's.
   */
  limits?: Partial<Mission["limits"]>;
  /**
   * A model and an effort for this mission alone, as sent (`choice.ts` reads them). Each left out is what it takes by
   * itself: its agent's stronger model, and that model's effort.
   */
  model?: string;
  effort?: string;
  /** The chat conversation the work came from, and the turn there that started it: its task moves into the mission (`carry.ts`). */
  from?: { agentId: string; gatewayId: string; chatId: string; turnId?: string };
}

const DAY_MS = 24 * 60 * 60_000;
/** A webhook's body as a run's page carries it: the cap a scheduled turn's prompt holds one to (`MAX_TRIGGER_BODY_CHARS`). */
const REQUEST_MAX = 8000;

/**
 * What an agent is told when its goal or review criteria are not in English. Both are read by the mission's model turn
 * after turn and by the reviewer, whatever the person speaks — judged as working text (`workTextIsEnglish`), as plan
 * steps are, so `du -sh /var/lib under 50G` is a goal. What a person types with `/mission` or on the dashboard is theirs
 * and is not judged.
 */
const WRITE_MISSION_IN_ENGLISH =
  "A mission's goal and review criteria are written in English, whatever language the person speaks. Write them again in English. Names, titles and quoted terms may stay as they are. Its brief and its report are in English too; only a question to the person is in their language.";

/**
 * "brief" as the thing named — "Full brief, read first:", "the brief at", "brief file" — not as a word about length: "a
 * brief summary of /home/rina/laporan.md" names the person's document, which is the work (0.8.8).
 */
const BRIEF_NOUN = /(?<!\b(?:it|be|keep|stay|and)\s+)\bbrief\b(?!\s+(?!(?:at|in|file|is|here|first|for|from|read)\b)[a-z])/i;

/** An absolute path in a goal, up to a space, a quote or a closing bracket. */
const PATH_IN_GOAL = /(?<=^|[\s("'`])\/[^\s"'`)]+/g;

/**
 * The brief files a goal points at (0.8.8): an absolute path whose file name says brief (BRIEF and its kin), or that the words
 * just before it call one ("Full brief, read first: /…"). A long goal points at a file since 0.8.7, and nothing read it:
 * the goal was checked for English and the brief it named was not. Only a brief: a goal may name a person's document in
 * their language to work on — "translate /docs/panduan.md" — and that file is the work, not the instruction.
 */
export function briefFilesOf(goal: string): string[] {
  const found = new Set<string>();
  let after = 0;
  for (const match of goal.matchAll(PATH_IN_GOAL)) {
    const path = match[0].replace(/(?<![.,;:!?])[.,;:!?]+$/, "");
    // The words before it in its own clause: from the last path or sentence's end, at most 40 characters back.
    const clause = goal.slice(Math.max(after, match.index - 40), match.index).split(/[.;!?\n]\s/).at(-1) ?? "";
    if (/(?:^|[^a-z])brief/i.test(basename(path)) || BRIEF_NOUN.test(clause)) found.add(path);
    after = match.index + match[0].length;
  }
  return [...found];
}

/**
 * Why a title cannot be a mission's name, or null. A name, so short: the goal was the name before, and a card of what
 * waits for the person was a paragraph of instructions in large type. An agent's start must give one, since a name
 * cut from its goal is the start of an instruction; a person's goal is in their own words, and names their mission.
 */
export function titleRefusal(title: string | undefined, byAgent: boolean): string | null {
  const name = title?.trim() ?? "";
  if (name.length > MISSION_TITLE_MAX) return `A mission's \`title\` is its name for the person, at most ${MISSION_TITLE_MAX} characters, and this one is ${name.length}: say what the work is called, and leave what to do to the goal.`;
  if (byAgent && !name) return `A mission needs a \`title\`: its name for the person, at most ${MISSION_TITLE_MAX} characters, saying what the work is called ("The viewers for 0.8.39"), not what to do. The goal stays the instruction.`;
  return null;
}

/**
 * Why a draft's brief cannot be kept as it is, or null (`drafts.ts`): read every turn, so an agent's is held to English
 * as its goal is. Its length is not held: it is a file in the mission's folder, which each turn is told the path of. A
 * person's is theirs.
 */
export function briefRefusal(text: string, byAgent: boolean): string | null {
  if (byAgent && !workTextIsEnglish(text)) return writeWorkInEnglish("The brief");
  return null;
}

/** A mission's three limits, in the order they are said. */
export const LIMIT_KEYS = ["hours", "turns", "tokens"] as const satisfies readonly MissionLimitKey[];

/** What a caller names each with: the settings' own keys, so an agent that knows `[missions] limit_hours` knows these. */
export const LIMIT_FIELDS = { hours: "limit_hours", turns: "limit_turns", tokens: "limit_tokens" } as const satisfies Record<MissionLimitKey, string>;

/**
 * Why a mission's own limits cannot be these, or null: each held to the bounds its setting keeps, and given only to a
 * draft, or to a start a person makes themselves (`yes`: the person's own yes is there). A piece handed out inside a
 * mission starts with nobody's yes, so an agent naming its limits there would be raising what bounds work nobody watches.
 */
function limitsRefusal(limits: StartRequest["limits"], yes: boolean): string | null {
  const named = LIMIT_KEYS.filter((key) => limits?.[key] !== undefined);
  if (named.length === 0) return null;
  if (!yes) return `${named.map((key) => `\`${LIMIT_FIELDS[key]}\``).join(", ")}: a mission's own limits are a draft's, which the person starts with them in front of them. This one starts without that, so it keeps the limits in the settings: call it again without them.`;
  for (const key of named) {
    const why = missionLimitRefusal(key, limits![key], `\`${LIMIT_FIELDS[key]}\``);
    if (why) return why;
  }
  return null;
}

/** The agent's name where its own list leaves `mission` out, so it can be given none; null where it holds it, or is not there. */
export function missionOffFor(agent: { config: { id: string; displayName?: string; tools: { enabled: readonly string[] } } } | undefined): string | null {
  return agent && !agent.config.tools.enabled.includes("mission") ? (agent.config.displayName ?? agent.config.id) : null;
}

const TURN_IT_ON = "so it cannot be given a mission. Turn it on in its Tools tab.";
/** What a person is told where an agent's `mission` tool is off: who, why nothing starts, and where it is turned on. */
export const missionOffRefusal = (name: string): string => `${name}'s \`mission\` tool is off, ${TURN_IT_ON}`;
/** Whether a refusal is that one. Its words are a person's to act on as they stand, so a page says them in place of its own. */
export const saysMissionOff = (refusal: string): boolean => refusal.endsWith(TURN_IT_ON);

/**
 * What is said of a mission with neither a check nor the reviewer: nothing would judge its result, and "done" would be
 * its agent's own word. An agent reads it and a page shows it, so it names no field.
 */
export const NOBODY_JUDGES = "A mission with no checks needs the reviewer: nothing else would judge its result. Add a check, or keep the reviewer.";

/**
 * What judges a check before it runs: whether it is a command at all, and whether it would run with nobody to ask. The
 * daemon's own ports of those names, handed on together: named one by one at each place, a mission's start was handed
 * one of them and not the other, and took a check that was a sentence.
 */
export type CheckJudges = Pick<MissionsDeps, "checkProse" | "checkRefusal">;

/** Why this command cannot be a mission's check, in words for whoever wrote it, or null. */
export function checkWrong(request: Pick<StartRequest, "agentId" | "workdir">, check: string, judges: CheckJudges): string | null {
  const prose = judges.checkProse?.(request, check);
  if (prose) return prose;
  const why = judges.checkRefusal?.(request, check);
  return why ? `The check \`${check}\` would not run: ${why}. Checks run with nobody to ask and none of your credentials, so each must only read what is here: a file, a local branch, tests in the worktree.` : null;
}

/** Why this request cannot be a mission, in words the caller passes on — or null. */
export function startRefusal(
  request: StartRequest,
  deps: {
    exists: (agentId: string) => boolean;
    /** The agent's name where its `mission` tool is off — `MissionsDeps.agents.missionOff`. */
    missionOff?: (agentId: string) => string | null;
    store: Pick<MissionsPort, "get" | "startedByAgentSince" | "draftedByAppSince">;
    now: number;
    judges: CheckJudges;
    /** A brief file's text, or null where it cannot be read — `MissionsDeps.readBrief`. */
    readBrief?: (path: string) => string | null;
  },
): string | null {
  if (!deps.exists(request.agentId)) return `There is no agent called ${request.agentId}.`;
  // An agent whose own list leaves `mission` out is given none, whoever asks: a person's start for it is refused here too.
  const off = deps.missionOff?.(request.agentId);
  if (off) return missionOffRefusal(off);
  const goal = request.goal.trim();
  if (!goal) return "A mission needs a goal: what should be true when it is done.";
  // The detail has one place, the brief, which the daemon keeps in the mission's folder and sends the person: told to
  // write a file and name its path, agents ended every goal with a path on the server that nobody could open from a chat.
  if (goal.length > GOAL_MAX) return `Keep the goal under ${GOAL_MAX} characters: say there what must be true when the work is done, and put the detail in the brief (\`brief\`), in English and whole, never in a file of your own that the goal points at.`;
  // A scheduled job's run is named by its job, whoever made it.
  const title = titleRefusal(request.title, Boolean(request.byAgent) && request.jobId === undefined);
  if (title) return title;
  const checks = request.checks ?? [];
  if (checks.length > CHECKS_MAX) return `A mission takes at most ${CHECKS_MAX} check commands.`;
  if (checks.some((check) => typeof check !== "string" || check.length > CHECK_MAX)) return `Each check is one command, under ${CHECK_MAX} characters.`;
  // A check that would ask a person never runs (`checks.ts`), and a mission cannot change its own: refused now, while
  // whoever wrote it is here to write another, not after the work is done.
  for (const check of checks) {
    const why = check.trim() ? checkWrong(request, check.trim(), deps.judges) : null;
    if (why) return why;
  }
  // A job's run is not refused for how its job was saved: it has the reviewer (`newMission`).
  if (request.review === false && request.jobId === undefined && checks.every((check) => !check.trim())) return NOBODY_JUDGES;
  if (typeof request.review === "string" && request.review.length > REVIEW_MAX) return `Keep the review criteria under ${REVIEW_MAX} characters.`;
  if (request.byAgent && (!workTextIsEnglish(goal) || (typeof request.review === "string" && !workTextIsEnglish(request.review)))) {
    return WRITE_MISSION_IN_ENGLISH;
  }
  const brief = request.brief === undefined ? null : briefRefusal(request.brief, Boolean(request.byAgent));
  if (brief) return brief;
  const limits = limitsRefusal(request.limits, request.proposed === true || request.byAgent === undefined);
  if (limits) return limits;
  if (request.workdir !== undefined && !request.workdir.startsWith("/")) return "`workdir` is an absolute path to a folder the agent can reach.";
  if ((request.workdir?.length ?? 0) > WORKDIR_MAX) return `\`workdir\` is a folder's path, at most ${WORKDIR_MAX} characters.`;
  // A worktree is made only for a folder given in a repository: the mission's own folder is never one.
  if (request.branch !== undefined && request.workdir === undefined) return "`branch` names the worktree's branch, so it needs a `workdir` in a git repository.";
  // An agent starting work is counted; a person starting it is not.
  if (request.byAgent && deps.store.startedByAgentSince(request.byAgent, deps.now - DAY_MS) >= AGENT_MISSIONS_PER_DAY) {
    return `${request.byAgent} has started ${AGENT_MISSIONS_PER_DAY} missions in the last day, the most an agent may. A person can still start one with /mission.`;
  }
  if (request.byApp && !request.byAgent && deps.store.draftedByAppSince(request.byApp, request.owner ?? "", deps.now - DAY_MS) >= APP_DRAFTS_PER_DAY) {
    return `${request.byApp} has drafted ${APP_DRAFTS_PER_DAY} missions in the last day, the most an app may.`;
  }
  // The brief a goal points at is read as the goal is, turn after turn and by the reviewer: judged the same way — after
  // the day's count, so a file is read for no start that would be refused anyway. One the daemon cannot read is left to
  // the mission, which says so when it opens it.
  for (const path of request.byAgent && deps.readBrief ? briefFilesOf(goal) : []) {
    const text = deps.readBrief!(path);
    if (text !== null && !workTextIsEnglish(text)) return writeWorkInEnglish(`The brief file ${path}, which the goal points at,`);
  }
  if (request.parentId) {
    const parent = deps.store.get(request.parentId);
    if (!parent) return "The mission this one would belong to is gone.";
    if (parent.parentId) return "A mission started inside another one starts none of its own: one level only.";
  }
  if (request.after !== undefined) {
    // Not made yet, so it is no mission another could already follow: itself and a ring cannot be.
    const why = afterRefusal({ id: "", parentId: request.parentId ?? null }, request.after, (id) => deps.store.get(id));
    if (why) return why;
  }
  return null;
}

/** A draft's summary for its person, as it is kept: up to what its notice says whole, cut at a word past that. */
export function gistOf(text: string | undefined): string | null {
  return cutAtWord(text?.trim() ?? "", GIST_MAX) || null;
}

/**
 * The row a request becomes: queued — or, proposed, waiting for the person's yes. Its limits are its own where the
 * request names them, and the settings now for the rest.
 */
export function newMission(
  request: StartRequest,
  at: { id: string; settings: MissionsSection; privateDir: string; now: number },
): Mission {
  const { id, settings, now } = at;
  const proposed = request.proposed === true;
  const checks = (request.checks ?? []).map((check) => check.trim()).filter(Boolean);
  return {
    id,
    agentId: request.agentId,
    startedBy: request.startedBy,
    byAgent: request.byAgent ?? null,
    byApp: request.byApp ?? null,
    owner: request.owner !== undefined ? request.owner : (ownerIdentity(request.gatewayId, request.startedBy) ?? null),
    gatewayId: request.gatewayId,
    chatId: request.chatId,
    title: request.title?.trim() || titleFromGoal(request.goal),
    goal: request.goal.trim(),
    gist: gistOf(request.gist),
    checks,
    review: typeof request.review === "string" && request.review.trim() ? request.review.trim() : null,
    reviewOn: request.review !== false || checks.length === 0,
    status: proposed ? "waiting" : "queued",
    waitKind: proposed ? "accept" : null,
    // A person's own draft (the dashboard's form) is nobody's proposal.
    reason: proposed ? (request.byAgent ? `proposed by ${request.byAgent}, not started` : "a draft, not started") : null,
    pausedBy: null,
    pausedByAgent: null,
    again: null,
    wordOwedAt: null,
    report: null,
    summary: null,
    files: [],
    lastCheck: null,
    answers: [],
    told: [],
    workdir: request.workdir ?? `${at.privateDir.replace(/(?<!\/)\/+$/, "")}/missions/${id}`,
    branch: request.branch ?? null,
    parentId: request.parentId ?? null,
    after: request.after ?? null,
    untrusted: request.untrusted === true || Boolean(request.request?.trim()),
    jobId: request.jobId ?? null,
    request: request.request?.trim() ? request.request.slice(0, REQUEST_MAX) : null,
    reviewed: false,
    limits: { hours: request.limits?.hours ?? settings.limitHours, turns: request.limits?.turns ?? settings.limitTurns, tokens: request.limits?.tokens ?? settings.limitTokens },
    turnsUsed: 0,
    tokensUsed: 0,
    cliTurns: 0,
    cliUnreported: 0,
    helpersSince: null,
    resumes: 0,
    waitedMs: 0,
    waitingSince: proposed ? now : null,
    warnedAt: null,
    followedUpAt: null,
    progressAt: null,
    progressDone: 0,
    nudgedAt: null,
    createdAt: now,
    startedAt: null,
    updatedAt: now,
    endedAt: null,
  };
}
