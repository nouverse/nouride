/**
 * A mission's notices as cards: its title, how it stands, what it says, and the way to its page.
 *
 * What a chat was sent was written to be answered by typing: the mission's id, its goal whole, the commands that take
 * the id, its brief and its report as files under it. Where the mission's page opens from that chat all of it is there,
 * and the chat keeps what a person takes in at a glance. Where the page does not open (no public address, a person with
 * no account), the notice in words is what goes, as before (`notices.ts`); `telling.ts` picks.
 *
 * A card names no id and no command: what is answered in the chat has a button or takes a plain reply, and the rest is
 * on the page.
 */

import { clip, cutAtWord } from "@nouride/shared";
import { escapeMarkdown } from "@nouride/gateways";
import type { MissionCard, MissionWaitKind, MissionWorksOn } from "@nouride/wire";
import { retryRhythm } from "./decide.ts";
import { called, GAP, howDone, leftLine, QUESTION_CHARS, type Left } from "./notices.ts";
import { shortId } from "./page.ts";
import type { Answered, Mission } from "./types.ts";
import { worksOnLine } from "./works-on.ts";

/** A card as it goes into a chat app: the sign its title wears there, and how it is answered there. */
export interface Card extends MissionCard {
  sign: string;
  /** Said under it, where it is answered in the chat: whether the chat draws its buttons decides how. "" for nothing. */
  answer?: (buttons: boolean) => string;
}

/** How much of a goal stands in for what its person is told of it, where nobody told them: the whole of it is on the page. */
const GOAL_CHARS = 400;
/** How much of a reason, or of what a reviewer said, a card carries. */
const WHY_CHARS = 600;

const titled = (mission: Pick<Mission, "id" | "title">): string => mission.title.trim() || `Mission ${shortId(mission.id)}`;

/** What a mission is about, as its card says it: its summary in its person's language, else its goal, which is an instruction and in English. */
export const aboutIt = (mission: Pick<Mission, "goal" | "gist">): string => mission.gist ?? cutAtWord(mission.goal.trim(), GOAL_CHARS);

/** A question's own way to be answered: a tap where it offers any, words either way. */
const inWords = (buttons: boolean): string => (buttons ? "Tap an answer, or reply to this in your own words." : "Reply to this in your own words.");
/** What only its page can take, where the chat draws no buttons. */
const onItsPage = (buttons: boolean): string => (buttons ? "" : "Answer it on its page.");
const agreeThere = (buttons: boolean): string => (buttons ? "" : "Agree or refuse on its page.");
/** A draft's, where nothing under it can be tapped: its agent passes the person's word on. */
const startOrDrop = (buttons: boolean): string => (buttons ? "" : "Reply here to start it or drop it.");

const paragraphs = (...parts: (string | null | undefined)[]): Pick<MissionCard, "words"> => {
  const words = parts.map((part) => part?.trim() ?? "").filter(Boolean).join(GAP);
  return words ? { words } : {};
};

/** A reason the daemon words for the middle of a line, as a sentence of its own. */
function sentence(reason: string): string {
  const said = reason.trim();
  return said ? `${said[0]!.toUpperCase()}${said.slice(1)}${/[.!?…)]$/.test(said) ? "" : "."}` : "";
}

/** A card in a chat app's words, with how it is answered there where it is. */
export function cardText(card: Pick<Card, "sign" | "title" | "state" | "words">, answer = ""): string {
  return [`${card.sign} **${escapeMarkdown(card.title)}**\n${escapeMarkdown(card.state)}`, card.words ?? "", answer].filter(Boolean).join(GAP);
}

/** A card as its agent reads it back (`chat-events/format.ts`): one line, with the id its tools take. */
export function cardKept(mission: Pick<Mission, "id" | "title">, card: Pick<Card, "sign" | "state" | "words">): string {
  return [`${card.sign} ${called(mission)}: ${sentence(card.state)}`, card.words ?? ""].filter(Boolean).join(GAP);
}

/** A draft, or one that changed: what it is about, and that nothing runs yet. All of it is read on its page. */
export function draftCard(mission: Pick<Mission, "id" | "title" | "goal" | "gist" | "agentId" | "byAgent" | "byApp">, nameOf: (agentId: string) => string, changed: readonly string[] = []): Card {
  const other = mission.byAgent && mission.byAgent !== mission.agentId ? ` by ${nameOf(mission.byAgent)} for ${nameOf(mission.agentId)}` : "";
  // The app is named: its person reads this in their own chat, where they asked for nothing.
  const app = mission.byApp ? `${other ? "," : ""} from ${mission.byApp}` : "";
  const state = changed.length > 0 ? `Draft changed: ${changed.join(", ")}. Not started` : `Draft${other}${app}, not started`;
  return { mark: "draft", sign: "📝", title: titled(mission), state, ...paragraphs(aboutIt(mission)), answer: startOrDrop };
}

/** A draft's change alone, for a chat whose card of it cannot be rewritten: what it is about was said when it was made, unless that is what changed (`retold`). */
export function draftChangedCard(draft: Card, retold: boolean): Card {
  if (retold) return draft;
  const { words: _words, ...card } = draft;
  return card;
}

/**
 * *Started*. `unseen`: no draft of it was read before, so what it is about is said; else its person started it, or typed
 * its goal, and knows. The model it works on is said either way: a stronger one costs more. `after`, the one it followed.
 */
export function startedCard(mission: Pick<Mission, "id" | "title" | "goal" | "gist">, worksOn: MissionWorksOn | null, after: Pick<Mission, "id" | "title"> | null, unseen: boolean): Card {
  return { mark: "working", sign: "▶", title: titled(mission), state: after ? `Started: ${titled(after)} is done` : "Started", ...paragraphs(unseen ? aboutIt(mission) : "", worksOn ? worksOnLine(worksOn) : "") };
}

/** On again after its end, or once its model answers after tries. */
export function goesOnCard(mission: Pick<Mission, "id" | "title">, why: string): Card {
  return { mark: "working", sign: "▶", title: titled(mission), state: `Goes on: ${why}` };
}

/** Near a limit, said once. */
export function warnCard(mission: Pick<Mission, "id" | "title">, what: string): Card {
  return { mark: "working", sign: "⚠", title: titled(mission), state: `Has used 80% of ${what}` };
}

/** Held for a slot or for its folder: behind what, in the dispatcher's words. */
export function queuedCard(mission: Pick<Mission, "id" | "title" | "again">, behind: string): Card {
  const { again } = mission;
  return { mark: "held", sign: "⏳", title: titled(mission), state: again ? `Queued to go on: ${again.by} opened it again` : "Queued", ...paragraphs(`${sentence(behind)} It ${again ? "goes on" : "starts"} by itself.`) };
}

/** A question as a card carries it: whole, or up to what one message holds, and then said where the rest is. */
function questionShown(question: string): string {
  const whole = question.trim();
  return whole.length > QUESTION_CHARS ? `${clip(whole, QUESTION_CHARS, QUESTION_CHARS)}\n(The question goes on: all of it is on its page.)` : whole;
}

/** What a mission asks its person. `meanwhile`: it works on with what does not depend on the answer. */
export function askCard(mission: Pick<Mission, "id" | "title">, question: string, meanwhile: boolean): Card {
  return { mark: "needs_you", sign: "❓", title: titled(mission), state: `Asks you${meanwhile ? ", and works on meanwhile" : ""}`, ...paragraphs(questionShown(question)), answer: inWords };
}

/** One check proposed in place of another, both whole: what is agreed to is never cut. No agent passes the word on, so no reply answers it. */
export function changeCard(mission: Pick<Mission, "id" | "title" | "jobId">, agent: string, question: string, meanwhile: boolean): Card {
  const run = mission.jobId ? "Agreed, it is replaced for this run. The automation keeps its own check for the next one." : "";
  return { mark: "needs_you", sign: "❓", title: titled(mission), state: `${agent} wants to replace a check${meanwhile ? ", and works on meanwhile" : ""}`, ...paragraphs(question, run), answer: agreeThere };
}

/** A question said again, cut to its start: its person was sent it, and its page has it whole. A change of a check is agreed to whole. */
function askedAgain(asked: Pick<Answered, "question" | "check">): Pick<Card, "words" | "answer"> {
  return asked.check ? { ...paragraphs(asked.question), answer: agreeThere } : { ...paragraphs(clip(asked.question.trim(), GOAL_CHARS)), answer: inWords };
}

/** Its turn ended with its question still open: it waits now. `finished`: it said it was done but for the answer. */
export function waitsOnCard(mission: Pick<Mission, "id" | "title">, asked: Pick<Answered, "question" | "check">, finished: boolean): Card {
  return { mark: "needs_you", sign: "⏸", title: titled(mission), state: finished ? "Has finished everything else, and waits for your answer" : "Has done what it could without your answer, and waits for it", ...askedAgain(asked) };
}

/** What a wait's card says beside its kind and its detail. */
interface Waiting {
  /** At a limit: what going on gives it. */
  gives?: string | undefined;
  /** The calls it has waiting for a yes. */
  parked?: readonly string[];
  /** Said once more, hours later. */
  still?: true;
}

/** What else a mission waits for, by its kind; `detail` as `Missions.wait` keeps it. */
export function waitCard(mission: Pick<Mission, "id" | "title" | "checks" | "summary">, kind: MissionWaitKind, detail: string, { gives, parked, still }: Waiting = {}): Card {
  // An approval's own prompt is in the chat, with its own way to say yes: its card adds none.
  const needs = { mark: "needs_you" as const, title: titled(mission), ...(kind === "approval" ? {} : { answer: onItsPage }) };
  const held = { mark: "held" as const, title: titled(mission), answer: onItsPage };
  const why = clip(detail.trim(), WHY_CHARS);
  const waits = still ? "still waits" : "waits";
  switch (kind) {
    case "input":
      return askCard(mission, detail, false);
    case "approval":
      return { ...needs, sign: "✋", state: `${still ? "Still waits" : "Waits"} for your yes`, ...paragraphs(`Nothing else can move until you answer:\n${(parked?.length ? parked : [detail]).map((call) => clip(call, WHY_CHARS)).join("\n")}`) };
    case "limit":
      return { ...needs, sign: "⏸", state: `Reached ${detail}, and ${waits}`, ...paragraphs(gives ? `Going on gives it ${gives}.` : "") };
    case "accept":
      return { ...needs, sign: "☑", state: `${mission.checks.length > 0 ? "Passed its checks" : "Is finished"}, and ${waits} for you to accept it`, ...paragraphs(mission.summary, why) };
    case "unknown_outcome":
      return { ...needs, sign: "⚠", state: `Cut off by a restart, and ${waits} for you`, ...paragraphs(`It was in the middle of ${detail}, and whether that ran is unknown. Look first, then let it go on or stop it.`) };
    case "stuck":
      return { ...needs, sign: "⚠", state: `Stuck, and ${waits} for you`, ...paragraphs(sentence(why)) };
    case "after":
      return { ...needs, sign: "⚠", state: still ? "Still not started" : "Not started", ...paragraphs(sentence(detail)) };
    case "retry":
      return { ...held, sign: "⏳", state: "Held up: its model could not answer", ...paragraphs(why, `It tries again by itself, ${retryRhythm()}, for about a day.`) };
    case "paused":
      return { ...held, sign: "⏸", state: sentence(detail).replace(/\.$/, ""), ...paragraphs("Its work so far and its folder are kept, and the time it is paused is not counted.") };
  }
}

/** A wait nobody answered for hours, said once more. `asked`: the question it waits on, where it is one. */
export function followUpCard(mission: Pick<Mission, "id" | "title" | "checks" | "summary" | "reason">, kind: MissionWaitKind, asked: Pick<Answered, "question" | "check"> | null, parked: readonly string[]): Card {
  if (kind !== "input" || !asked) return { ...waitCard(mission, kind, mission.reason ?? "", { parked, still: true }), sign: "⏰" };
  return { mark: "needs_you", sign: "⏰", title: titled(mission), state: "Still waits for your answer", ...askedAgain(asked) };
}

/** *Done*: how, its result, and what it left uncommitted with the day that goes. Its report, its files and its branch are on the page. */
export function doneCard(mission: Pick<Mission, "id" | "title" | "summary" | "reviewed" | "checks" | "reason" | "workdir" | "branch">, accepted: boolean, left: Left): Card {
  const { how, note } = howDone(mission, accepted);
  return { mark: "done", sign: "✓", title: titled(mission), state: `Done${how ? ` (${how})` : ""}`, ...paragraphs(note, mission.summary, leftLine(mission, left.files, left.goes)) };
}

/** *Ended*, failed or stopped: why, or by whom. A draft was dropped: nothing of it ran to be stopped. */
export function endedCard(mission: Pick<Mission, "id" | "title" | "status" | "startedAt" | "workdir" | "branch">, why: string, left: Left): Card {
  const by = mission.status === "stopped" ? /^stopped( by .+)$/.exec(why.trim())?.[1] : undefined;
  const verb = mission.status === "failed" ? "Failed" : mission.startedAt === null ? "Dropped" : "Stopped";
  return { mark: mission.status === "failed" ? "failed" : "stopped", sign: "✗", title: titled(mission), state: `${verb}${by ?? ""}`, ...paragraphs(by === undefined ? sentence(clip(why.trim(), WHY_CHARS)) : "", leftLine(mission, left.files, left.goes)) };
}

/** What a press did, in place of the card it was on: how it stands now, and what was asked where it was a question. */
export function pressedCard(mission: Pick<Mission, "id" | "title">, sign: string, state: string, words = ""): Pick<Card, "sign" | "title" | "state" | "words"> {
  return { sign, title: titled(mission), state, ...paragraphs(words) };
}
