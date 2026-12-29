/**
 * `tell` (0.8.10): a person's words for a mission while it works. A mission could be stopped,
 * answered, let go on and accepted, and told nothing: a person who saw it go the wrong way stopped it and started again,
 * or waited hours for it to ask. msn_3d28e0 worked 3h41m in three turns, one prompt 2h42m long.
 *
 * Recorded on the mission first, then delivered where it stands: into the turn at work, read before its next step — a
 * coding CLI's through `_session/steering` (`external-agents/steering.ts`) — or kept for its next turn, whose page shows
 * it. Never a change to the goal, the checks or the limits, and never a resume: what moves a waiting mission is still a
 * person's answer, continue or accept, and the reply says which.
 */

import { createLogger, newId, type ImageRefPart } from "@nouride/shared";
import type { Missions } from "./missions.ts";
import type { MissionsDeps } from "./deps.ts";
import { TELL_MAX, TOLD_KEPT } from "./limits.ts";
import type { CameWith } from "./note-keeping.ts";
import { alsoSaid } from "./note-files.ts";
import { keptWords, type HandleInIt } from "./note-words.ts";
import { shortId } from "./page.ts";
import { isFinal, saidBy, type Mission, type SaidBy, type Told } from "./types.ts";

const log = createLogger("missions");

/** Where words taken into a running turn go: its next step, its coding CLI's prompt, or after that prompt ends. */
export type SteerOutcome = { taken: true; when: "next_step" | "into_cli" | "after_prompt" } | { taken: false; why: "full" | "ending" | "none" };

/**
 * Where a person's words went (0.8.23): into the turn at work, kept for the next and what that waits on. `said` is it in
 * the chat's words, with the `/mission` command that moves it; the dashboard's route words it from this, for a page whose
 * buttons do what those commands do.
 */
export type TellWhere =
  | "next_step"
  | "into_cli"
  | "after_prompt"
  | "turn_full"
  | "next_turn"
  | "queued"
  | "checks_then_turn"
  | "answer"
  | "limit"
  | "unstarted"
  | "accept"
  | "approval"
  | "stuck"
  | "unknown_outcome"
  | "retry"
  | "paused"
  | "kept";

/**
 * `why` a tell was refused, for the dashboard's words at its route (0.8.20); `length` and `max` for one too long.
 * `masked`: what looked like a credential in it was taken out, which `said` says too, after what went with the words.
 */
export type TellAnswer =
  | { mission: Mission; said: string; where: TellWhere; masked?: true }
  | { refused: string; why: "missing" | "ended" | "empty" }
  | HandleInIt
  | { refused: string; why: "long"; length: number; max: number };

/** What a note may bring beside its words: what came with it, and the question it answers (`Told`). */
export type NoteMore = Pick<Told, "answers" | "files">;

/** Tell a mission something, with what `came` with the words. Answered with where they went, for the person. */
export function tellMission(missions: Missions, deps: MissionsDeps, id: string, text: string, who: SaidBy, came: CameWith = {}): TellAnswer {
  const mission = missions.find(id);
  if (!mission) return { refused: `No mission ${id}.`, why: "missing" };
  if (isFinal(mission.status)) {
    // Words alone never open it again: that is a person's to say, by its own name.
    const again = missions.folderKept(mission) ? ` To open it again with what is missing: /mission continue ${shortId(mission.id)} <what is missing>.` : "";
    return { refused: `Mission ${shortId(mission.id)} has already ended (${mission.status}): nothing would read it now.${again}`, why: "ended" };
  }
  if (!text.trim()) return { refused: `Tell it what? /mission tell ${shortId(mission.id)} <what it should know>`, why: "empty" };
  const kept = keptWords(text);
  if ("refused" in kept) return kept;
  const { words, masked } = kept;
  if (words.length > TELL_MAX) return tooLong(words.length);
  if (came.outside) mission.untrusted = true;
  const { where, said } = handOver(deps, mission, words, who, filesOf(came), came.pictures);
  log.info("a person told a mission", { mission: mission.id, by: who.name, ...(who.via ? { via: who.via } : {}), status: mission.status, chars: words.length, files: came.files?.length ?? 0, ...(masked ? { masked } : {}) });
  const also = alsoSaid(came.files, masked);
  return { mission: deps.store.get(mission.id) ?? mission, said: also ? `${said} ${also}` : said, where, ...(masked ? { masked } : {}) };
}

/** What came with somebody's words, as the record keeps it: nothing where nothing did. */
export function filesOf(came: CameWith): Pick<NoteMore, "files"> {
  return came.files?.length ? { files: [...came.files] } : {};
}

/** Words past what one note takes. */
export function tooLong(length: number): { refused: string; why: "long"; length: number; max: number } {
  return { refused: `That is ${length} characters, and a note is ${TELL_MAX} at most: put the rest in a file and tell it where.`, why: "long", length, max: TELL_MAX };
}

/**
 * A person's words put on the mission's record as a note no turn has read; whoever calls saves it. What keeps them:
 * a `tell`, an answer to a question it went on without, and what somebody says as they let it go on.
 */
export function keepNote(mission: Mission, words: string, who: SaidBy, at: number, more: NoteMore = {}): Told {
  const told: Told = { id: newId("tel"), ...saidBy(who), at, text: words, ...more };
  mission.told = [...mission.told, told].slice(-TOLD_KEPT);
  return told;
}

/**
 * Words put on the mission's record and handed to it where it stands: a `tell`, and the answer to a question it asked
 * while it went on working (`person.ts` `answerMission`). Saved before they are handed over: a restart in between leaves
 * them unread, and the next turn's page carries them. `pictures`: what came with them, for a turn at work.
 */
export function handOver(deps: MissionsDeps, mission: Mission, words: string, who: SaidBy, more: NoteMore = {}, pictures?: readonly ImageRefPart[]): { where: TellWhere; said: string } {
  const now = (deps.now ?? Date.now)();
  const told = keepNote(mission, words, who, now, more);
  mission.updatedAt = now;
  deps.store.save(mission);
  deps.changed?.(mission);
  const where = delivered(mission, told, deps, pictures);
  return { where, said: chatWords(where, shortId(mission.id)) };
}

/** Into its turn when one is at work; otherwise where it is kept, by what moves the mission. */
function delivered(mission: Mission, told: Told, deps: MissionsDeps, pictures?: readonly ImageRefPart[]): TellWhere {
  if (mission.status === "running") {
    const steered = deps.steerTurn?.(mission, told, pictures) ?? { taken: false, why: "none" };
    if (steered.taken) return steered.when;
    return steered.why === "full" ? "turn_full" : "next_turn";
  }
  // Held back unstarted, the one it was to follow not done: its first turn reads them, as a queued one's does. One opened
  // again after its end has started before, and waits for its turn.
  if (mission.status === "queued" || mission.waitKind === "after") return mission.startedAt === null ? "queued" : "next_turn";
  if (mission.status === "checking") return "checks_then_turn";
  switch (mission.waitKind) {
    case "input":
      return "answer";
    case "limit":
      return "limit";
    case "accept":
      return mission.startedAt === null ? "unstarted" : "accept";
    case "approval":
    case "stuck":
    case "unknown_outcome":
    case "retry":
    case "paused":
      return mission.waitKind;
    default:
      return "kept";
  }
}

/** Where the words went, said for the person in a chat: with the `/mission` command that moves it on, where one does. */
function chatWords(where: TellWhere, id: string): string {
  switch (where) {
    case "next_step":
      return "Told. It reads this before its next step.";
    case "into_cli":
      return "Told. It is given this while it works: at once, or when the command it is running ends.";
    case "after_prompt":
      return "Told. It reads this when it is done with what it is working on now.";
    case "turn_full":
      return "Kept for its next turn: the turn at work has read all it reads in one turn.";
    case "next_turn":
      return "Kept for its next turn, which reads it first.";
    case "queued":
      return "Kept: it has not started yet, and its first turn reads this.";
    case "checks_then_turn":
      return "Kept: its checks are running. If they fail, its next turn reads this; if they pass, it goes one more turn to read this before it ends.";
    case "answer":
      return `Kept for its next turn. It is waiting for your answer: /mission answer ${id} <your answer>.`;
    case "limit":
      return `Kept for its next turn. It is waiting at its limit: /mission continue ${id} lets it go on.`;
    case "unstarted":
      return `Kept: it has not started. /mission accept ${id} starts it, and its first turn reads this.`;
    case "accept":
      return `Kept. It is waiting for your accept: /mission accept ${id} takes it as it is, /mission continue ${id} has it work on what you said.`;
    case "approval":
      return "Kept for its next turn. It is waiting for an approval to be answered, and goes on with this once it is.";
    case "stuck":
      return `Kept for its next turn. It is stuck: /mission continue ${id} lets it try again with this.`;
    case "unknown_outcome":
      return `Kept for its next turn. It waits for you to say whether to go on: /mission continue ${id}.`;
    case "retry":
      return "Kept for its next turn: its model could not answer, and it tries again by itself.";
    case "paused":
      return `Kept for its next turn. It is paused: /mission continue ${id} lets it go on, with this read first.`;
    case "kept":
      return "Kept for its next turn.";
  }
}

/** What it was told and has not read. */
export function unreadTold(mission: Pick<Mission, "told">): Told[] {
  return mission.told.filter((one) => one.read === undefined);
}

/** The turn running now, by its number: the one after the turns it has finished. */
const turnNow = (mission: Pick<Mission, "turnsUsed">): number => mission.turnsUsed + 1;

/** Marked read in the turn running now, and with a note that carried an answer, the answer. True where any was unread. */
export function markRead(mission: Mission, ids: readonly string[]): boolean {
  const read = mission.told.filter((one) => one.read === undefined && ids.includes(one.id));
  if (read.length === 0) return false;
  mission.told = mission.told.map((one) => (read.includes(one) ? { ...one, read: turnNow(mission) } : one));
  readAnswers(mission, (answer) => read.some((one) => one.answers === answer.at));
  return true;
}

/** `markRead` taken back: the turn running now was handed them and read none. True where any was marked in it. */
export function markUnread(mission: Mission, ids: readonly string[]): boolean {
  const back = mission.told.filter((one) => one.read === turnNow(mission) && ids.includes(one.id));
  if (back.length === 0) return false;
  mission.told = mission.told.map((one) => (back.includes(one) ? { ...one, read: undefined } : one));
  mission.answers = mission.answers.map((answer) => (answer.read === turnNow(mission) && back.some((one) => one.answers === answer.at) ? { ...answer, read: undefined } : answer));
  return true;
}

/**
 * All of it read by a turn that starts: its notes, whose words are on the page it starts from, and an answer the
 * mission waited for, which is why the turn runs. True where any was unread.
 */
export function readAtStart(mission: Mission): boolean {
  const notes = markRead(mission, unreadTold(mission).map((one) => one.id));
  return readAnswers(mission, () => true) || notes;
}

/** Answers given and not read, marked read: the ones `which` names. Not one given before when it was given was kept. */
function readAnswers(mission: Mission, which: (answer: Mission["answers"][number]) => boolean): boolean {
  const owed = mission.answers.filter((one) => one.answeredAt !== undefined && one.read === undefined && which(one));
  if (owed.length > 0) mission.answers = mission.answers.map((one) => (owed.includes(one) ? { ...one, read: turnNow(mission) } : one));
  return owed.length > 0;
}
