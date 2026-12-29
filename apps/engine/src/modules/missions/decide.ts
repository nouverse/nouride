/**
 * The dispatcher's decisions, apart from what it does with them — pure, so each rule is one test.
 */

import { dirname, fileExistsSync, join, nearestThere } from "@nouride/runtime";
import type { MissionWaitKind } from "@nouride/wire";
import { plural } from "@nouride/shared";
import type { KeptPlan } from "@/modules/notes/store.ts";
import { IDLE_TURNS, RETRY_AFTER_MS, RETRY_ATTEMPTS, WARN_AT } from "./limits.ts";
import { hoursLimit, millions, workedMs } from "./page.ts";
import type { MissionsInForce } from "./slots.ts";
import { isFinal, type Mission } from "./types.ts";

/**
 * Where a mission's repository is: the nearest folder above its workdir holding `.git`, or the workdir itself. A
 * mission's worktree holds a `.git` of its own, so it is a repository apart, and two of them never share one. Of a folder
 * not made yet, what is not there holds none, so none of that is looked in.
 */
export function repositoryOf(workdir: string, exists: (path: string) => boolean = fileExistsSync): string {
  let dir = nearestThere(workdir, exists);
  for (;;) {
    if (exists(join(dir, ".git"))) return dir;
    const up = dirname(dir);
    if (up === dir) return workdir;
    dir = up;
  }
}

/**
 * The repository a folder's work belongs to (0.8.7): `repositoryOf`, followed out of a linked worktree to the repository
 * it was made from — a mission's worktree is a repository apart for the one-mission rule, and the same repository for
 * the person asking "is another mission already in this repo?". `readGit` reads a worktree's `.git` file; null for a
 * folder, where `.git` is the repository itself.
 */
export function sourceRepositoryOf(workdir: string, readGit: (path: string) => string | null, exists: (path: string) => boolean = fileExistsSync): string {
  const repo = repositoryOf(workdir, exists);
  const pointer = readGit(join(repo, ".git"))?.match(/^gitdir:(.*)$/m)?.[1]?.trim();
  const main = pointer?.match(/^(.*)\/\.git\/worktrees\/[^/]+$/)?.[1];
  return main ?? repo;
}

/** The same agent's other open missions in this one's repository — not its parent, nor one it handed out (0.8.7). */
export function openInSameRepository(mission: Mission, open: readonly Mission[], sourceOf: (workdir: string) => string): Mission[] {
  const me = mission.byAgent ?? mission.agentId;
  const own = (one: Mission) => one.agentId === me || one.byAgent === me;
  const repo = sourceOf(mission.workdir);
  return open.filter((one) => one.id !== mission.id && one.id !== mission.parentId && one.parentId !== mission.id && own(one) && sourceOf(one.workdir) === repo);
}

/** Whether one folder is the other or inside it — two missions there would write each other's files. */
function overlaps(a: string, b: string): boolean {
  const inside = (outer: string, inner: string) => inner === outer || inner.startsWith(`${outer.replace(/(?<!\/)\/+$/, "")}/`);
  return inside(a, b) || inside(b, a);
}

/**
 * How the mission a mission was told to start after stands, for the one that follows it: `open`, not ended, so the
 * follower waits; `done`, so it may start; `ended`, failed, stopped or deleted (`first` null), so it does not start
 * and its person is asked whether to start it anyway. `none` for a mission that follows nothing.
 */
export type Follows = { state: "none" } | { state: "open" | "done"; first: Mission } | { state: "ended"; first: Mission | null };

export function follows(mission: Pick<Mission, "after">, get: (id: string) => Mission | null): Follows {
  if (!mission.after) return { state: "none" };
  const first = get(mission.after);
  if (!first) return { state: "ended", first: null };
  if (first.status === "done") return { state: "done", first };
  return isFinal(first.status) ? { state: "ended", first } : { state: "open", first };
}

/** A mission as another's notice names it: its title, or its id where it has none. */
const named = (mission: Pick<Mission, "id" | "title">): string => mission.title.trim() || `mission ${mission.id.slice(0, 10)}`;

/** What a queued mission waits for when the one it follows is still open, by that one's name. */
function waitsFor(first: Pick<Mission, "id" | "title">): string {
  return `waits for ${named(first)}`;
}

/** Why the one it was to follow no longer leads to its start, as its person is told: it failed, was stopped, or is gone. */
function followedEnded(first: Pick<Mission, "id" | "title" | "status"> | null): string {
  if (!first) return "the mission it was to start after was deleted";
  return `${named(first)}, which it was to start after, ${first.status === "failed" ? "failed" : "was stopped"}`;
}

/**
 * What the mission it follows means for a queued mission's start, in the dispatcher's pass: `waits`, the queue
 * notice's words while that one is open; `ask`, why its start is now its person's to decide, since that one failed,
 * was stopped or was deleted; null where it follows none, or that one is done, and only slots and folders decide.
 */
export function heldByFirst(mission: Pick<Mission, "after">, get: (id: string) => Mission | null): { waits?: string; ask?: string } | null {
  const first = follows(mission, get);
  if (first.state === "open") return { waits: waitsFor(first.first) };
  return first.state === "ended" ? { ask: followedEnded(first.first) } : null;
}

/**
 * Each queued mission whose start is its person's to decide (`first` says why), asked through `wait`: read again
 * first, since the pass a wait before it started may have asked it already, and a mission is asked once.
 */
export function askEach(open: readonly Mission[], first: (mission: Mission) => { ask?: string } | null, get: (id: string) => Mission | null, wait: (mission: Mission, why: string) => void): void {
  for (const one of open.filter((mission) => mission.status === "queued")) {
    const why = first(one)?.ask;
    const mission = why ? get(one.id) : null;
    if (why && mission?.status === "queued") wait(mission, why);
  }
}

/**
 * Why a mission may not be told to start after `after`, or null: one that is not there, itself, one that follows it
 * (through any number of others), one that ended failed or stopped, and for a piece a parent handed out, any at all,
 * since several pieces of one work are their parent's to order. One already done is no refusal: it starts at once.
 */
export function afterRefusal(mission: Pick<Mission, "id" | "parentId">, after: string, get: (id: string) => Mission | null): string | null {
  const first = get(after);
  if (!first) return `There is no mission ${after} to start after.`;
  if (first.id === mission.id) return "A mission cannot start after itself.";
  if (mission.parentId) return "A mission handed out from inside another starts when it is handed out: its parent orders its pieces, so it follows none.";
  if (first.status === "failed" || first.status === "stopped") return `${named(first)} ended ${first.status}, so nothing can start after it. Start this one by itself, or after another.`;
  // The chain it would join: the one it follows, the one that one follows, and so on. Itself among them is a ring in
  // which none would ever start. A chain is as long as the missions there are; the count ends a ring already written.
  const seen = new Set<string>([first.id]);
  for (let at: Mission | null = first; at?.after; ) {
    if (at.after === mission.id) return `${named(first)} starts after this mission, directly or through another, so neither would ever start.`;
    if (seen.has(at.after)) break;
    seen.add(at.after);
    at = get(at.after);
  }
  return null;
}

/** The most missions a notice names: more are counted, since an agent runs as many as a person sets. */
const MOST_NAMED = 4;

/** Missions as a notice lists them, each by its name in quotes: "A", "B" and "C", or "A", "B", "C" and 7 more. */
function listed(missions: readonly Pick<Mission, "id" | "title">[]): string {
  const all = missions.map((one) => `"${named(one)}"`);
  const names = all.length > MOST_NAMED ? [...all.slice(0, MOST_NAMED - 1), `${all.length - MOST_NAMED + 1} more`] : all;
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : (names[0] ?? "");
}

/** How many missions at a time, in words: "one mission", "3 missions". */
const atATime = (count: number): string => (count === 1 ? "one mission" : `${count} missions`);

/**
 * Why a queued mission cannot start yet, said as the queue notice says it — or null when it may, against the missions
 * open. In a person's words: what it waits for by its name, and why in plain words, never a setting's name or an id
 * (it said "nova already runs msn_62f5d1 (per_agent 1)", which only the daemon's reader could act on). Slots count missions with a turn or a job: one waiting for a person holds none. One repository, one mission at
 * a time: its folder's repository against every one started and not ended — one waiting for a person still has
 * its work there, and counted with the slots, a second was started over it. One opened again and queued has ended once
 * and holds no folder yet: held against each other, two of them would both wait for good.
 *
 * Its own parent holds nothing against it: a parent takes no turn until the piece it handed out ends (`afterTurn`), so
 * a piece held behind its parent — handed to the parent's own agent at `per_agent` 1, or to any on a box that runs one
 * at once — stayed queued while its parent waited for it, and neither ever moved.
 *
 * Nor does any parent `resting`, with nothing at work but its pieces, hold a slot: two that each handed a piece to the
 * other's agent held the slot the other's piece waited for, until their time limits.
 */
export function blockedBy(
  mission: Mission,
  open: readonly Mission[],
  settings: Pick<MissionsInForce, "perAgent" | "maxRunning" | "slotsOf">,
  repoOf: (workdir: string) => string = repositoryOf,
  nameOf: (agentId: string) => string = (agentId) => agentId,
  resting: (other: Mission) => boolean = () => false,
): string | null {
  const others = open.filter((other) => other.id !== mission.parentId);
  const busy = others.filter((other) => other.status === "checking" || (other.status === "running" && !resting(other)));
  // An agent's own slot is its turns' (0.8.11): one being checked runs its checks and a reviewer, a helper, not the agent,
  // and held the slot — a fourth mission waited out msn_b97876's review on 2026-10-31. The box's count still has it.
  const mine = busy.filter((other) => other.agentId === mission.agentId && other.status === "running");
  // Its own number where its pack names one (0.8.11), the daemon's otherwise.
  const slots = settings.slotsOf?.(mission.agentId) ?? settings.perAgent;
  if (mine.length >= slots) {
    // Its name as people know it: "nova works on…" read as a word nobody uses for it.
    return `${nameOf(mission.agentId)} works on ${atATime(slots)} at a time and is on ${listed(mine)}`;
  }
  if (busy.length >= settings.maxRunning) {
    return `this machine runs ${atATime(settings.maxRunning)} at a time and is running ${listed(busy)}`;
  }
  const repo = repoOf(mission.workdir);
  const same = others.find((other) => other.startedAt !== null && other.status !== "queued" && !isFinal(other.status) && overlaps(repoOf(other.workdir), repo));
  if (same) return `${listed([same])} is working in the same folder (${repo})`;
  return null;
}

/**
 * What would hold a queued mission back now, in the queue notice's words, or null: the mission it follows, while that
 * one is open, before any slot or folder is counted, since it would not start with every slot free.
 */
export function heldBack(
  mission: Mission,
  open: readonly Mission[],
  settings: Pick<MissionsInForce, "perAgent" | "maxRunning" | "slotsOf">,
  get: (id: string) => Mission | null,
  nameOf?: (agentId: string) => string,
): string | null {
  return heldByFirst(mission, get)?.waits ?? blockedBy(mission, open, settings, undefined, nameOf);
}

/**
 * Which limits hold (0.8.7). A coding CLI's mission is held to time and tokens only: one of its turns is a whole prompt
 * the CLI may work on for tens of minutes, and counting those against fifty model turns measured nothing.
 */
export interface LimitsInForce {
  turns: boolean;
}

const ALL_LIMITS: LimitsInForce = { turns: true };

export type MissionLimit = keyof Mission["limits"];

/**
 * What a mission has spent that is not in its count yet (0.8.8, `counts.ts` `unsettled`): its helpers' tokens since the
 * last count, and its coding CLI's turn running now — an estimate until the turn ends and the CLI says what it spent.
 */
export interface Unsettled {
  helpers: number;
  running: number;
}

const SETTLED: Unsettled = { helpers: 0, running: 0 };

/** Each limit a mission has reached, of those in force: more than one can be at once. */
function limitsReached(mission: Mission, now: number, inForce: LimitsInForce = ALL_LIMITS, unsettled: Unsettled = SETTLED): MissionLimit[] {
  const reached: MissionLimit[] = [];
  if (inForce.turns && mission.turnsUsed >= mission.limits.turns) reached.push("turns");
  if (mission.tokensUsed + unsettled.helpers + unsettled.running >= mission.limits.tokens) reached.push("tokens");
  if (workedMs(mission, now) >= mission.limits.hours * 3_600_000) reached.push("hours");
  return reached;
}

/**
 * Each limit in force at 80% of itself or more — those it reached among them (0.8.8): what going on raises. Only the one
 * reached rose, and one at 99% beside it stopped the mission again a minute later (a review of 44ec0bc3); all three rose
 * before, and a token limit took msn_3d28e0's 100 turns, one used, to 101.
 */
export function limitsNear(mission: Mission, now: number, inForce: LimitsInForce = ALL_LIMITS, unsettled: Unsettled = SETTLED): MissionLimit[] {
  const near: MissionLimit[] = [];
  if (inForce.turns && mission.turnsUsed >= mission.limits.turns * WARN_AT) near.push("turns");
  if (mission.tokensUsed + unsettled.helpers + unsettled.running >= mission.limits.tokens * WARN_AT) near.push("tokens");
  if (workedMs(mission, now) >= mission.limits.hours * 3_600_000 * WARN_AT) near.push("hours");
  return near;
}

/** A mission's limits with each of `which` raised by its setting, counted from where the mission stands; any other as it was. */
export function raisedLimits(mission: Mission, which: readonly MissionLimit[], settings: { limitTurns: number; limitTokens: number; limitHours: number }, now: number): Mission["limits"] {
  return {
    turns: which.includes("turns") ? mission.turnsUsed + settings.limitTurns : mission.limits.turns,
    tokens: which.includes("tokens") ? mission.tokensUsed + settings.limitTokens : mission.limits.tokens,
    // Up to the minute: a limit is shown in minutes, so the one shown is the one it stops at.
    hours: which.includes("hours") ? Math.ceil(workedMs(mission, now) / 60_000 + settings.limitHours * 60) / 60 : mission.limits.hours,
  };
}

/**
 * The limit a mission has reached, in the words its notice uses — the first, where more than one is — or null. Reached
 * with a running CLI turn's estimate in it, the words say so: what the CLI spent is known only at the turn's end.
 */
export function limitReached(mission: Mission, now: number, inForce: LimitsInForce = ALL_LIMITS, unsettled: Unsettled = SETTLED): string | null {
  const reached = limitsReached(mission, now, inForce, unsettled)[0];
  if (reached === "turns") return `its turn limit (${mission.limits.turns} ${plural(mission.limits.turns, "turn")})`;
  if (reached === "tokens") {
    const so = unsettled.running > 0 ? `; about ${millions(mission.tokensUsed + unsettled.helpers + unsettled.running)} so far, by what its CLI said while it worked` : "";
    return `its token limit (${millions(mission.limits.tokens)} tokens${so})`;
  }
  if (reached === "hours") return `its time limit (${hoursLimit(mission.limits.hours)} of work)`;
  return null;
}

/**
 * What going on gives each limit it raises, in words (`person.ts` `continueMission`): its setting again, counted from
 * where it stands — "100M more tokens". The notice said "the same limits again", and a person read it as all three.
 */
export function continueGives(reached: readonly MissionLimit[], settings: { limitTurns: number; limitTokens: number; limitHours: number }): string {
  const more = reached.map((limit) =>
    limit === "turns" ? `${settings.limitTurns} more ${plural(settings.limitTurns, "turn")}` : limit === "tokens" ? `${millions(settings.limitTokens)} more tokens` : `${hoursLimit(settings.limitHours)} more of work`,
  );
  return more.join(" and ");
}

/**
 * The limit past 80% that the chat has not been told about, or null. Told once per mission. With what is not in its
 * count yet, as the limit itself is read (`limitsReached`): a coding CLI's turn is counted at its end, and a mission one
 * turn long was told nothing before the limit stopped it.
 */
export function nearLimit(mission: Mission, now: number, inForce: LimitsInForce = ALL_LIMITS, unsettled: Unsettled = SETTLED): string | null {
  if (mission.warnedAt !== null) return null;
  if (inForce.turns && mission.turnsUsed >= mission.limits.turns * WARN_AT) return `its ${mission.limits.turns} turns`;
  if (mission.tokensUsed + unsettled.helpers + unsettled.running >= mission.limits.tokens * WARN_AT) return `its ${millions(mission.limits.tokens)} tokens`;
  if (workedMs(mission, now) >= mission.limits.hours * 3_600_000 * WARN_AT) return `its ${hoursLimit(mission.limits.hours)} of work`;
  return null;
}

/** A checklist's state in a form that changes when any step does — what "moved a step" compares. */
export function planSignature(plan: KeptPlan | undefined): string {
  return plan ? JSON.stringify(plan.steps.map((step) => [step.text, step.state, step.note ?? ""])) : "";
}

export function stepsDone(plan: KeptPlan | undefined): number {
  return plan ? plan.steps.filter((step) => step.state === "done" || step.state === "skipped").length : 0;
}

/**
 * Whether a message into a waiting mission's conversation is what it waits for (its `via`): an approval answered, for a
 * wait on its approvals — or one of its jobs ending, which either wait may have been for. Not a job's still-going note,
 * nor a turn a restart or a provider takes up, nor an approval answered while it waits on its question: each resumed it
 * without what it waited for, and the person's `/mission answer` was then refused.
 */
export function answersWait(wait: MissionWaitKind | null, via: unknown): boolean {
  if (via === "job completion") return wait === "approval" || wait === "input";
  return via === "approval resumed" && wait === "approval";
}

/** What a mission does once a turn that claimed nothing has ended: go on, wait for a job, or need a person. */
export type Next =
  | { kind: "continue"; why: string }
  | { kind: "job" }
  | { kind: "retry"; attempt: number; reason: string }
  | { kind: "wait"; on: "approval" | "stuck"; reason: string };

/** How long a paused mission waits before its `attempt`-th try again (`RETRY_AFTER_MS`, its last repeated). */
export function retryAfter(attempt: number): number {
  return RETRY_AFTER_MS[Math.min(Math.max(attempt, 1), RETRY_AFTER_MS.length) - 1]!;
}

/**
 * When a mission held up for its model tries again by itself, on its `attempt`-th try: what the minute's check goes by
 * and what its page says, one rule for both. Null while it waits for nothing of the kind.
 */
export function retryAt(mission: Pick<Mission, "status" | "waitKind" | "waitingSince" | "updatedAt">, attempt: number): number | null {
  if (mission.status !== "waiting" || mission.waitKind !== "retry") return null;
  return (mission.waitingSince ?? mission.updatedAt) + retryAfter(attempt);
}

/**
 * Its failed turns in a row, this one counted. A turn that failed after getting something done is its model answering
 * and then stopping: held up anew, so it is said again and tried again from the shortest wait. msn_30d10c worked two
 * hours between two limits of its plan: the second was the fourth failure "in a row", told to nobody, its first try
 * an hour off.
 */
export function failuresAfter(before: number, outcome: { failed: boolean; worked: number }): number {
  if (!outcome.failed) return 0;
  return outcome.worked > 0 ? 1 : before + 1;
}

/**
 * When a mission held up for its model tries again, in words a person is told once (`RETRY_AFTER_MS`, its last
 * repeated): "after 2, 10 and 30 minutes, then every hour". Made from the numbers, so the words cannot say another
 * rhythm than the one kept. "Further apart each time" left a person asking whether it tried again at all.
 */
export function retryRhythm(): string {
  const minutes = RETRY_AFTER_MS.slice(0, -1).map((ms) => ms / 60_000);
  return `after ${minutes.slice(0, -1).join(", ")} and ${minutes.at(-1)} minutes, then every hour`;
}

/** Why a turn runs, with what jobs reported while none could. */
export function whyWith(why: string, missed: readonly string[]): string {
  return [why, ...missed.map((report) => `While no turn of yours could run, a job ended. What it reported:\n${report}`)].join("\n\n");
}

/**
 * What a mission is told once it has waited an hour for a job: which one, and the way on where it is one that never
 * ends. Said to its model, so the words carry the rule: stop it, start it again as a service, carry on.
 */
export function heldByJobText(jobs: readonly { id: string; command?: string }[]): string {
  const named = jobs.map((job) => `${job.id}${job.command ? ` (\`${job.command.replace(/\s+/g, " ").slice(0, 100)}\`)` : ""}`).join(", ");
  const one = jobs.length === 1;
  return (
    `you have waited an hour for ${one ? "a job" : "jobs"} still running: ${named}. ` +
    `If ${one ? "it serves" : "one of them serves"} until it is stopped (a server, a watcher), it never ends and this mission stands still behind it: ` +
    "stop it with `nouride jobs kill <id>`, start it again with `service: true`, and carry on. " +
    "If its result is still to come, end your turn: you are woken when it ends."
  );
}

/** Why a mission's next turn starts, after one whose replies were cut off while the model still thought. */
const OUT_OF_OUTPUT_WHY =
  "your last turn ended because your replies reached the output limit while you were still thinking, so nothing of them arrived. " +
  "Go on from your checklist, one small step in each reply.";

export function afterTurn(input: {
  /** Turns in a row that called no tool and moved no step, this one counted. */
  idle: number;
  /** Turns in a row that failed, this one counted. */
  failures: number;
  error?: string;
  /** Approvals it has parked and nobody has answered. */
  parked: number;
  /** This turn called no tool and moved no step. */
  stood: boolean;
  /** This turn finished a step of its checklist — done or skipped, not only a note changed. */
  finished: boolean;
  /** This turn ended with its replies cut off at the output limit while the model still thought (`TurnOutcome.outOfOutput`). */
  outOfOutput: boolean;
  /** One of its jobs is still running, or a mission it handed out is still open — its end wakes the mission. */
  jobRunning: boolean;
}): Next {
  // Its model could not answer: paused, tried again by itself, further apart each time (`RETRY_AFTER_MS`); a person
  // decides only after a day of it.
  if (input.failures > RETRY_ATTEMPTS) return { kind: "wait", on: "stuck", reason: `its model could not answer for ${RETRY_ATTEMPTS} tries over about a day (the last: ${input.error ?? "no answer"})` };
  if (input.failures > 0) return { kind: "retry", attempt: input.failures, reason: input.error ?? "no answer" };
  /**
   * With a call parked, a turn that finished no step waits for the person, whatever else it called: on the live box
   * each such turn read its approvals, found them pending, wrote "still pending" into a step's note and ended — and,
   * reading being a call that worked, the mission went on, a turn a minute.
   */
  if (input.parked > 0 && !input.finished) return { kind: "wait", on: "approval", reason: "the approvals it parked" };
  if (input.idle >= IDLE_TURNS) {
    const why = input.outOfOutput ? ": its replies reached the output limit while it was still thinking" : "";
    return { kind: "wait", on: "stuck", reason: `${IDLE_TURNS} turns in a row called no tool and moved no step${why}` };
  }
  if (input.jobRunning) return { kind: "job" };
  // The next turn starts fresh, from the page: this is the one place it can learn how the last one ended.
  if (input.outOfOutput) return { kind: "continue", why: OUT_OF_OUTPUT_WHY };
  return { kind: "continue", why: "continue with the next step." };
}
