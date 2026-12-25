/**
 * What the Missions pages decide about a mission, apart from drawing it: what a person sees it as, what they can say to
 * it now, how far it is against each limit, and why each of its turns started. Pure, so each decision is tested on its
 * own (`tests/missions-lib.test.ts`) — the daemon refuses a verb that does not apply with a 409, and a button offered
 * for one is a press that only ever fails.
 */

import { missionName } from "@/commons/lib/mission-name";
import { doneHow } from "@/commons/lib/mission-notices";
import { isHeldUp } from "@/commons/lib/mission-road";
import { isDraft } from "@/commons/lib/mission-waits";
import type { ChatTurn, MissionSeen, MissionView, MissionWaitKind } from "@nouride/wire";
import { asksLine, asksWhileWorking, openQuestion } from "@/commons/lib/mission-waits";
import { inTime } from "@/commons/lib/format";
import { systemHeading } from "@/commons/lib/turn-display";

export const capitalised = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** What a person sees, in their words. */
const SEEN_LABEL: Record<MissionSeen, string> = {
  working: "Working",
  needs_you: "Needs you",
  done: "Done",
  ended: "Ended",
};

/** What a waiting mission needs from a person — the second half of "Needs you · …". */
const NEEDS: Record<MissionWaitKind, string> = {
  approval: "approval",
  input: "a question",
  stuck: "stuck",
  unknown_outcome: "unknown outcome",
  limit: "a limit",
  accept: "accept",
  // Not "paused": that word is a mission someone paused, which does nothing until it is resumed.
  retry: "retrying",
  paused: "paused",
  // The one it was to start after did not end done: whether it starts anyway is asked.
  after: "start it?",
};

/** The badge's tone: blue is something working, the rest are states (the Nouverse design rules). */
const SEEN_TONE: Record<MissionSeen, string> = {
  working: "bg-primary/10 text-primary border-primary/25",
  needs_you: "bg-warning/15 text-warning border-warning/30",
  done: "bg-success/10 text-success border-success/25",
  ended: "bg-base-content/[0.06] text-base-content/70 border-base-content/15",
};

/**
 * Whether it waits for someone who is not the reader. One the reader only reads (it reports to a chat of theirs, and
 * is another person's) waits for its own person, or an admin: it is not "Needs you" to them, and nothing counts it as
 * waiting for them.
 */
export function waitsElsewhere(mission: Pick<MissionView, "seen" | "changeable">): boolean {
  return mission.seen === "needs_you" && mission.changeable === false;
}

/**
 * The model a mission works on and the effort it works at, in a sentence or two for its page: its agent's stronger
 * model, with that it costs more, or the agent's own, with why. Said of one still open, before it starts ("Will work on") and while it works.
 * Null for one that ended, whose turns each name the model they ran on, and where the server does not say.
 *
 * `agent`: what its agent is called on the page. `named`: a coding app's name for a model it offers, by the value it is
 * picked with: the picker lists "Haiku 5.5", and the line said "haiku", the value, after it was picked.
 */
export function worksOnSaid(mission: Pick<MissionView, "startedAt" | "worksOn">, agent: string, named: (value: string) => string | undefined = () => undefined): string | null {
  const on = mission.worksOn;
  if (!on) return null;
  const verb = mission.startedAt === null ? "Will work on" : "Works on";
  // The effort after the model's name, where one is asked for: a level picked for it alone is said as picked.
  const at = on.effort ? ` at ${on.effort}${on.effortChosen && !on.chosen ? " (chosen for this mission)" : ""}` : "";
  // A coding app's own default it has not named yet is said as that app's.
  const model = `${on.model ? (named(on.model) ?? on.model) : on.cli ? `${on.cli}'s default` : "its own model"}${at}`;
  const kept = on.kept ? (named(on.kept) ?? on.kept) : undefined;
  if (kept) return `${verb} ${model}, ${agent}'s own model. ${on.cli ?? "Its coding app"} could not switch this mission to ${on.chosen ? `${kept}, chosen for it` : `its stronger model, ${kept}`}.`;
  if (on.chosen) return `${verb} ${model}, chosen for this mission.`;

  if (on.stronger) return `${verb} ${model}, ${agent}'s stronger model. A stronger model costs more.`;
  return `${verb} ${model}, ${agent}'s own model. No stronger model is set for it.`;
}

/**
 * Paused by someone: its work cut where it was and kept, until someone resumes it. It stands with what needs the
 * reader, under its own word, since going on is theirs to say; nothing reminds them of a wait they chose.
 */
export function isPaused(mission: Pick<MissionView, "status" | "waitKind">): boolean {
  return mission.status === "waiting" && mission.waitKind === "paused";
}

/** A draft's tone, the Backlog's own: it waits to be started, which is no call on anybody. */
const DRAFT_TONE = "bg-secondary/12 text-secondary border-secondary/25";

/** The badge's colours: one that waits for someone else is as quiet as one that ended, since nothing is the reader's to do. */
export function seenTone(mission: Pick<MissionView, "seen" | "changeable" | "status" | "waitKind" | "startedAt"> & { answers?: MissionView["answers"] }, yeses = 0): string {
  // A pause is no call on anybody either: as quiet as one that ended.
  if (waitsElsewhere(mission) || isPaused(mission)) return SEEN_TONE.ended;
  if (isDraft(mission)) return DRAFT_TONE;
  // At work, and something of its waits for the reader: the colour of what needs them, as its words say.
  return mission.seen === "working" && (asksReader(mission) || yeses > 0) ? SEEN_TONE.needs_you : SEEN_TONE[mission.seen];
}

/**
 * The words on a mission's badge: "Needs you · a question", "Working", "Ended · failed". A mission waiting in the queue is
 * working as a person sees it, and says it is queued; one running its checks says so. A draft waits on the accept that
 * starts it and says "Draft", as its card on the board does: "Needs you · accept" read as a result to sign off, and
 * "Needs you · draft" as a call on the reader, which a draft in the backlog is not. One at work that asked a question
 * and went on says so: "Working" alone read as nothing for the person to do. `yeses`: how many approvals of its agent's
 * wait for the reader, which its page knows and a list does not.
 */
export function seenAs(mission: Pick<MissionView, "seen" | "status" | "waitKind" | "startedAt" | "changeable" | "person"> & { answers?: MissionView["answers"] }, yeses = 0): string {
  if (waitsElsewhere(mission)) return `Waiting for ${mission.person?.name ?? "an admin"}`;
  if (isDraft(mission)) return "Draft";
  if (isPaused(mission)) return "Paused";
  if (isHeldUp(mission)) return "Held up · tries again by itself";
  // A check it wants replaced takes a yes, not an answer: said as any other yes it waits for.
  const yes = openQuestion(mission)?.check !== undefined;
  if (mission.seen === "needs_you") return mission.waitKind ? `${SEEN_LABEL.needs_you} · ${yes ? "a yes" : NEEDS[mission.waitKind]}` : SEEN_LABEL.needs_you;
  if (mission.seen === "ended") return `${SEEN_LABEL.ended} · ${mission.status === "failed" ? "failed" : "stopped"}`;
  if (mission.status === "queued") return `${SEEN_LABEL.working} · queued`;
  if (mission.status === "checking") return `${SEEN_LABEL.working} · checking`;
  if (asksReader(mission)) return `${SEEN_LABEL.working} · ${yes ? "needs a yes" : "asked a question"}`;
  if (yeses > 0) return `${SEEN_LABEL.working} · needs a yes`;
  return SEEN_LABEL[mission.seen];
}

export type MissionAction = "stop" | "pause" | "resume" | "continue" | "startAnyway" | "accept" | "acceptAsIs" | "answer" | "delete";

/** Continue lets it go on past what stopped it — never past a question, which takes an answer. */
const CONTINUES: readonly MissionWaitKind[] = ["limit", "stuck", "unknown_outcome", "accept", "retry"];

/**
 * What a person can say to a mission now, in the order the page offers them. Each only when the daemon would take it:
 * Stop until it has ended; Continue while it waits on a limit, a loop, a call whose outcome a restart lost, or an
 * accept; Accept while it waits for one; Answer while it waits on its question, or works on with one open; and, waiting
 * on anything else, Accept as it is — closed as done without its checks passing (0.8.7), the way out of a mission stuck
 * on a check it can never pass. Pause while it runs or waits in the queue, the two the daemon pauses; and a paused one
 * has Resume and Stop alone.
 */
export function actionsFor(mission: Pick<MissionView, "status" | "waitKind"> & { answers?: MissionView["answers"] }): MissionAction[] {
  const actions: MissionAction[] = [];
  const waiting = mission.status === "waiting" ? mission.waitKind : null;
  if (waiting === "paused") return ["resume", "stop"];
  // Not started, as the one it was to follow did not end done: it starts by itself, or it is dropped.
  if (waiting === "after") return ["startAnyway", "stop"];

  if (waiting === "input" || asksWhileWorking(mission)) actions.push("answer");
  if (waiting === "accept") actions.push("accept");
  if (waiting && CONTINUES.includes(waiting)) actions.push("continue");
  if (waiting && waiting !== "accept") actions.push("acceptAsIs");
  if (mission.status === "running" || mission.status === "queued") actions.push("pause");
  if (mission.status !== "done" && mission.status !== "failed" && mission.status !== "stopped") actions.push("stop");
  // Only once it has ended (0.8.13): the daemon refuses one still open, and Stop is the step before.
  else actions.push("delete");
  return actions;
}

export interface Meter {
  label: string;
  /** How much is used, as written: "2 of 5", "1h 12m of 8h". */
  said: string;
  /** 0–1, for the bar; null when there is nothing to measure against yet. */
  share: number | null;
  /** At or past the share the daemon warns at (`WARN_AT`, 80%). */
  near: boolean;
  /** No bar at all: no limit holds, or the count is not known — an empty bar read as none used. */
  bar?: false;
}

/** At this share of a limit the daemon tells the chat, once — and the meter turns. */
const WARN_AT = 0.8;

function share(used: number, limit: number): number | null {
  return limit > 0 ? Math.min(1, Math.max(0, used / limit)) : null;
}

/**
 * `1h 05m`, `12m`: whole minutes, rounded as the chat's and the command line's are (`hoursAndMinutes`), so one mission has
 * one time. Work of less than one says so: a mission done in forty seconds read "0m".
 */
function hoursWorked(ms: number): string {
  if (ms > 0 && ms < 60_000) return "under 1m";
  const minutes = Math.max(0, Math.round(ms / 60_000));
  const h = Math.floor(minutes / 60);
  return h > 0 ? `${h}h ${String(minutes % 60).padStart(2, "0")}m` : `${minutes}m`;
}

/** `8h`, `1h 30m`, `45m` — a limit in hours and minutes: one raised from where a mission stood is no long float (0.8.8). */
function hoursLimit(hours: number): string {
  const minutes = Math.round(hours * 60);
  return minutes % 60 === 0 ? `${minutes / 60}h` : hoursWorked(minutes * 60_000);
}

/** `50M`, `1.2M`, `350k` — tokens at the scale a mission spends them. */
function tokens(n: number): string {
  if (n >= 1_000_000) return `${Number((n / 1_000_000).toFixed(1))}M`;
  if (n >= 1000) return `${Math.round(n / 1000)}k`;
  return String(n);
}

/**
 * The four meters a mission's page shows: its checklist, and each limit it stops at — turns, hours worked, tokens. The
 * checklist counts a skipped step as settled, as the daemon's progress line does. Turns say the steps they took: a turn
 * is a whole round of work, and "2 of 100" alone read as two actions (0.8.0).
 *
 * A coding CLI's mission is held to no turn limit, so its turns are a count with no bar — "2 turns · 215 steps", where
 * msn_53b16d read "2 of 100" — and its tokens are unknown where the CLI reports none, at least a count where it reported
 * for some turns only (0.8.8).
 */
export function meters(
  mission: Pick<MissionView, "turnsUsed" | "tokensUsed" | "workedMs" | "limits" | "shown">,
  plan: { steps: { state: string }[] } | null,
  steps?: number,
): Meter[] {
  const total = plan?.steps.length ?? 0;
  const settled = plan?.steps.filter((step) => step.state === "done" || step.state === "skipped").length ?? 0;
  const turns = share(mission.turnsUsed, mission.limits.turns);
  const hours = share(mission.workedMs, mission.limits.hours * 3_600_000);
  const spent = share(mission.tokensUsed, mission.limits.tokens);
  // What its coding CLI's turn at work has spent so far: in no count until the turn ends, so said as an estimate.
  const running = mission.shown.running ?? 0;
  const soFar = share(mission.tokensUsed + running, mission.limits.tokens);
  const stepsSaid = steps ? ` · ${steps} step${steps === 1 ? "" : "s"}` : "";
  return [
    { label: "Checklist", said: total > 0 ? `${settled} of ${total}` : "no checklist yet", share: total > 0 ? settled / total : null, near: false },
    mission.shown.turns
      ? { label: "Turns", said: `${mission.turnsUsed} of ${mission.limits.turns}${stepsSaid}`, share: turns, near: (turns ?? 0) >= WARN_AT }
      : { label: "Turns", said: `${mission.turnsUsed} turn${mission.turnsUsed === 1 ? "" : "s"}${stepsSaid}`, share: null, near: false, bar: false },
    { label: "Hours", said: `${hoursWorked(mission.workedMs)} of ${hoursLimit(mission.limits.hours)}`, share: hours, near: (hours ?? 0) >= WARN_AT },
    running > 0
      ? { label: "Tokens", said: `about ${tokens(mission.tokensUsed + running)} of ${tokens(mission.limits.tokens)} so far, an estimate`, share: soFar, near: (soFar ?? 0) >= WARN_AT } // plain-words-ok: tokens, the unit a model's use is billed in
      : mission.shown.tokens === "unknown"
      ? { label: "Tokens", said: `unknown of ${tokens(mission.limits.tokens)} (its coding CLI reports none)`, share: null, near: false, bar: false } // plain-words-ok: tokens, the unit a model's use is billed in
      : {
          label: "Tokens", // plain-words-ok: tokens, the unit a model's use is billed in
          said: `${mission.shown.tokens === "partial" ? "at least " : ""}${tokens(mission.tokensUsed)} of ${tokens(mission.limits.tokens)}`,
          share: spent,
          near: (spent ?? 0) >= WARN_AT,
        },
  ];
}

/** The limits a draft will stop at, in words: nothing of them is used yet, so there is no meter to draw. */
export function asksAfter(mission: Pick<MissionView, "limits" | "shown">): string {
  const { hours, turns, tokens: spent } = mission.limits;
  const first = [`${hoursLimit(hours)} of work`, ...(mission.shown.turns ? [`${turns} turns`] : [])].join(", ");
  return `It asks you whether to go on after ${first} or ${tokens(spent)} tokens, whichever comes first.`; // plain-words-ok: tokens, the unit a model's use is billed in
}

/** How far it is, in one line: the steps settled, and how long it has worked or the limit it is near. */
export interface Progress {
  /** "4 of 7 done"; null before it wrote a checklist. */
  steps: string | null;
  /** 0 to 1 of the checklist, for the bar, all of it once the mission is done; null with no checklist. */
  share: number | null;
  /** "3h 04m", or the limit it is near: "7h 10m of 8h". */
  spent: string;
  near: boolean;
}

/**
 * That line, over the page's tabs. A limit nearly reached takes the place of the time and its meter's colour: the
 * meters stand in Details, and the one that will stop the mission soon is what a person came to see. Once it has ended
 * no limit stops it.
 *
 * Done is done: steps its agent never ticked off are said as that. "4 of 9 done" beside "Done" read as a mission that
 * had stopped halfway.
 */
export function progressOf(mission: Pick<MissionView, "seen" | "turnsUsed" | "tokensUsed" | "workedMs" | "limits" | "shown">, plan: { steps: { state: string }[] } | null): Progress {
  const total = plan?.steps.length ?? 0;
  const settled = plan?.steps.filter((step) => step.state === "done" || step.state === "skipped").length ?? 0;
  const open = mission.seen === "working" || mission.seen === "needs_you";
  const spent = mission.tokensUsed + (mission.shown.running ?? 0);
  const limits = [
    { share: share(mission.workedMs, mission.limits.hours * 3_600_000), said: `${hoursWorked(mission.workedMs)} of ${hoursLimit(mission.limits.hours)}` },
    { share: mission.shown.turns ? share(mission.turnsUsed, mission.limits.turns) : null, said: `${mission.turnsUsed} of ${mission.limits.turns} turns` },
    { share: mission.shown.tokens === "unknown" ? null : share(spent, mission.limits.tokens), said: `${mission.shown.running ? "about " : ""}${tokens(spent)} of ${tokens(mission.limits.tokens)} tokens` }, // plain-words-ok: tokens, the unit a model's use is billed in
  ];
  const near = limits.filter((limit) => open && (limit.share ?? 0) >= WARN_AT).sort((one, other) => (other.share ?? 0) - (one.share ?? 0))[0];
  const done = mission.seen === "done";
  const steps = total === 0 ? null : done && settled < total ? `${settled} of ${total} steps ticked off` : `${settled} of ${total} done`;
  return { steps, share: done ? 1 : total > 0 ? settled / total : null, spent: near?.said ?? hoursWorked(mission.workedMs), near: near !== undefined };
}

/** How a mission stands and how far it is, where its page is not what is looked at: "Working · 4 of 7 done", "Done · 7 of 7". */
export function standingLine(mission: Parameters<typeof seenAs>[0] & Parameters<typeof progressOf>[0], plan: Parameters<typeof progressOf>[1], yeses = 0): string {
  const { steps } = progressOf(mission, plan);
  // "Done" is said of the whole of it already.
  const far = mission.seen === "done" ? steps?.replace(/ done$/, "") : steps;
  return far ? `${seenAs(mission, yeses)} · ${far}` : seenAs(mission, yeses);
}

/**
 * How it came to be done and in how long, under its result: "3 of 3 checks passed · reviewer agreed · 3h 26m". One a
 * person closed otherwise has that as its reason, and nothing is said of checks that did not pass.
 */
export function doneSaid(mission: Pick<MissionView, "checks" | "reviewed" | "reason" | "workedMs">): string {
  const n = mission.checks.length;
  const how = mission.reason ? [doneHow(mission)] : [n > 0 ? `${n} of ${n} check${n === 1 ? "" : "s"} passed` : "", mission.reviewed ? "reviewer agreed" : ""];
  return [...how, hoursWorked(mission.workedMs)].filter(Boolean).join(" · ");
}

/**
 * What refused its last result, over what that said: a check's output as it was printed, or its reviewer's words, which
 * the daemon keeps with their sayer in front ("Reviewer: …").
 */
export function refusedLast(lastCheck: string): { by: "check" | "reviewer"; title: string; said: string } {
  const [, late, found] = /^Reviewer(, out of time before it judged the work)?: ([\s\S]*)$/.exec(lastCheck) ?? [];
  if (found === undefined) return { by: "check", title: "Last check failed", said: lastCheck };
  return { by: "reviewer", title: late ? "What the reviewer found before its time ran out" : "Why the reviewer sent it back", said: found };
}

/**
 * Why a turn of a mission started. Each starts from the mission's page, whose `Why this turn:` line the daemon writes
 * from what woke it — the start, a *continue*, an answer, a failed check, a restart. A turn a job's end woke says so in
 * its cause, as a chat's would; and the page's line is read before it, being the more exact.
 */
export function whyStarted(turn: Pick<ChatTurn, "prompt" | "cause" | "system">): string {
  const line = /^Why this turn: (.+)$/m.exec(turn.prompt)?.[1]?.trim();
  // The page writes for the model, with tool names in backticks; a person reads them as words.
  if (line) return line.replace(/\.$/, "").replace(/`([^`]+)`/g, "$1");
  if (turn.cause && turn.cause.via !== "mission") return systemHeading(turn.cause);
  return "Nouride started this turn";
}

/** What holds a queued mission back, as its queue notice said it: the mission it follows by name, or a slot. */
export function queuedSaid(mission: Pick<MissionView, "queuedFor" | "reason">): string {
  return mission.queuedFor ?? mission.reason ?? "waits for a free slot";
}

/**
 * The mission it starts after, said on its page while that order still matters: before it starts, what it waits for;
 * once started, what it followed. Null where it follows none.
 */
export function afterSaid(mission: Pick<MissionView, "after" | "startedAt">): string | null {
  const first = mission.after;
  if (!first) return null;
  const name = first.title?.trim() || `mission ${shortId(first.id)}`;
  if (mission.startedAt !== null) return `Started after ${name}, once it was done.`;
  if (first.status === null) return `Was to start after ${name}, which was deleted.`;
  if (first.status === "done") return `Starts after ${name}, which is done.`;
  if (first.status === "failed" || first.status === "stopped") return `Was to start after ${name}, which ${first.status === "failed" ? "failed" : "was stopped"}.`;
  return `Starts after ${name}, once it is done.`;
}

/** What it is to do, where that is more than what it is called: the same words are said once. */
export function goalSaid(mission: Pick<MissionView, "title" | "goal">): string | null {
  return mission.goal.replace(/\s+/g, " ").trim() === missionName(mission) ? null : mission.goal;
}

/** The mission's id as people read it, and as `nouride mission` and `/mission` take it — `msn_3f2a91…`. */
export function shortId(id: string): string {
  return id.slice(0, 10);
}

/** At work with a question open that is the reader's to answer: not one they only read, which asks its own person. */
function asksReader(mission: Pick<MissionView, "status" | "waitKind" | "changeable"> & { answers?: MissionView["answers"] }): boolean {
  return asksWhileWorking(mission) && mission.changeable !== false;
}

/**
 * What the list's search looks in: the goal, the agent, the id as a chat names it (`msn_7ae26b`), and the line its row
 * shows — so the words of a report, of why it ended or of the question it waits on find it too.
 */
export function searchedIn(mission: MissionView): (string | null | undefined)[] {
  return [mission.title, mission.goal, mission.agentId, mission.id, rowLine(mission)?.text];
}

/** Whether anything here can still change — what decides how often the page asks again. */
export function anyOpen(missions: readonly Pick<MissionView, "seen">[]): boolean {
  return missions.some((m) => m.seen === "working" || m.seen === "needs_you");
}

/**
 * The list row's last line: the step it is on while it works, what it waits for while it needs you, its report or why
 * it ended once it has — or null when there is nothing worth a line.
 */
export function rowLine(mission: MissionView): { label: string; text: string } | null {
  if (waitsElsewhere(mission)) return { label: "Waiting", text: `Only ${mission.person?.name ?? "an admin"} can answer what it waits for.` };
  if (mission.seen === "needs_you") return { label: isHeldUp(mission) ? "Held up" : "Needs you", text: needsYouSaid(mission) };
  if (mission.seen === "working") {
    if (mission.status === "queued") return { label: "Queued", text: queuedSaid(mission) };
    if (mission.status === "checking") return { label: "Now", text: "running its checks" };
    // It asked and went on: the question is what the person can do something about, so it is the line.
    const asked = asksWhileWorking(mission) ? openQuestion(mission) : null;
    if (asked) return { label: "Asks", text: asksLine(asked) };
    const active = mission.checklist?.active;
    return { label: "Now", text: active ?? (mission.checklist ? "between steps" : "writing its checklist") };
  }
  if (mission.seen === "done") return mission.report ? { label: "Report", text: mission.report } : null;
  return mission.reason ? { label: "Why", text: mission.reason } : null;
}

/**
 * What a waiting mission needs from a person, in a sentence — the words its chat notice uses (`notices.ts` in the
 * engine), with the page's buttons where the chat names commands. `reason` is what the wait is about: the question,
 * the limit, the calls parked, the report.
 */
export function needsYouSaid(mission: Pick<MissionView, "status" | "waitKind" | "reason" | "startedAt" | "byAgent" | "agentId" | "checks" | "pausedBy" | "retryAt"> & { answers?: MissionView["answers"] }, now: number = Date.now()): string {
  const about = mission.reason?.trim() ?? "";
  switch (mission.waitKind) {
    case "input": {
      const asked = openQuestion(mission);
      if (asked?.check) return `It wants ${asksLine(asked)}`;
      return about ? `It asks: ${about}` : "It asked a question.";
    }
    case "approval":
      return `Nothing else can move until you answer ${about || "the calls it parked"}.`;
    case "limit":
      return `It reached ${about || "a limit"}. Continue raises that limit by what Limits sets for it; Stop ends it.`;
    case "accept":
      if (mission.startedAt === null) return `A draft by ${mission.byAgent ?? mission.agentId}: nothing runs until someone starts it.`;
      return `Its work is done${mission.checks.length > 0 ? " and its checks passed" : ""}. Accept the result, or Continue with what is missing.`;
    case "unknown_outcome":
      return `A restart cut it off in the middle of ${about || "a call"}, and whether that ran is unknown. Check, then Continue or Stop.`;
    case "stuck":
      return `It is stuck: ${about || "no step moved"}. Continue to try again, Stop to end it.`;
    case "after":
      return `It has not started: ${about || "the mission it was to start after did not end done"}. Work that needed that one may be wrong without it. Start it anyway, or Stop to drop it.`;
    case "paused":
      return `Paused by ${mission.pausedBy ?? "someone"}. Its work so far is kept, and the time it is paused is not counted. Resume lets it go on from its checklist, whenever you like.`;
    case "retry":
      // The reason is a sentence of its own more often than not ("… The operator has been told."): its own stop is kept.
      return `Its model could not answer${about ? `: ${about.replace(/[.!?]+$/, "")}` : ""}. ${triesAgain(mission.retryAt, now)} Continue tries now.`;
    default:
      return about || "It waits for a person.";
  }
}

/**
 * When a held-up mission tries again, as its page and card say it: the next try by the clock the daemon keeps, and how
 * it goes on after. "Further apart each time" named no moment, and a person could not tell a mission that would try in
 * ten minutes from one that had given up. A daemon that says no time gets the rhythm alone.
 */
export function triesAgain(retryAt: number | undefined, now: number = Date.now()): string {
  const rhythm = "an hour apart at most, for about a day";
  if (retryAt === undefined) return `It tries again by itself, ${rhythm}.`;
  return `It tries again by itself ${inTime(retryAt, now)}, then ${rhythm}.`;
}

/** The branch it works on, where its folder is a copy of a repository made for it; null where it works in a folder as it is. */
export function branchSaid(mission: Pick<MissionView, "id" | "workdir" | "branch">): string | null {
  return mission.workdir.includes(`/missions/${mission.id}/worktree`) ? (mission.branch ?? `mission/${mission.id}`) : null;
}

/** A result file as people read it: where it is in the mission's folder, not the whole path. */
export function inFolder(file: string, workdir: string): string {
  const folder = `${workdir.replace(/\/+$/, "")}/`;
  return file.startsWith(folder) ? file.slice(folder.length) : file;
}

/**
 * The Brief card's file and where it is (0.8.11): its own folder's `BRIEF.md`, or a file its goal names, so a brief
 * opens as a report does, by its file's name.
 */
export function briefShown(path: string | null | undefined, missionId: string): { name: string; said: string } {
  const own = !path || path.endsWith(`/missions/${missionId}/BRIEF.md`);
  const name = path?.split("/").pop() || "BRIEF.md";
  return own ? { name, said: "Kept in its folder: each turn starts from it, beside the goal." } : { name, said: `Named in its goal: ${path}` };
}
