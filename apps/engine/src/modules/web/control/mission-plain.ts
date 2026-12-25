/**
 * A mission's answers to a person in its page's words: why a word to it was refused, where one went, and what is said of
 * what came with it. Each is worded here from what the mission says of it (`why`, `where`, `about`). Its sentences
 * (`refused`, `said`) are the chat's and the CLI's, with their `/mission` commands and flags, and stay theirs.
 */

import { NOTE_FILES_MAX, type NotKept } from "@/modules/missions/note-keeping.ts";
import type { Deleted, Refused } from "@/modules/missions/person.ts";
import { NOBODY_JUDGES, saysMissionOff } from "@/modules/missions/start.ts";
import type { TellAnswer, TellWhere } from "@/modules/missions/tell.ts";
import type { Mission, NoteFile } from "@/modules/missions/types.ts";

/** Why a person's word to a mission was refused. */
export function refusedPlain(refused: Refused | Exclude<Deleted, { mission: Mission }> | Exclude<TellAnswer, { mission: Mission }>, verb: string): string {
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
    case "agree-or-refuse":
      return "This one is answered with Agree or Refuse. Anything else you want it to know goes in the box below, as a note.";
    case "folder-gone":
      return "Its folder has been removed, so there is nothing left to go on from. Start a new mission instead: its brief and its report are still here to read.";
    case "what-missing":
      return "Write what is still missing first, so it knows what to do.";
    case "empty":
      return EMPTY[verb] ?? "Write your answer first.";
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
      return `That is ${refused.length} characters, and a message to a mission can be ${refused.max} at most. Make it shorter, or put the rest in a file and attach it.`;
    case "handle":
      return "This names a credential only the chat it was sent in can use. Keep it under Secrets first, then tell the mission its name there.";
    case "files":
      return filesPlain(refused);
  }
}

/** Why a mission was not made, or a draft of one not changed: the two a person can put right by name, or where to look. */
export function notMadePlain(refused: string, what: "start" | "edit"): string {
  if (saysMissionOff(refused)) return "This agent's mission tool is off, so it cannot be given a mission. Turn it on in its Tools tab.";
  if (refused === NOBODY_JUDGES) return "With no checks, the reviewer is what judges its result. Add a check, or keep the reviewer.";
  return what === "start" ? "The mission was not started. Check its goal, its checks and its folder, and try again." : "The draft was not changed. Reload it, check what you entered, and try again.";
}

/** What to write, by what was sent with nothing written. A Continue needs no words, but files do. */
const EMPTY: Record<string, string> = { accept: "Say where the work was done, then accept it.", tell: "Write what it should know first.", continue: "Write what the files are for first." };

/** Why what came with somebody's words was not taken. */
function filesPlain(refused: NotKept): string {
  switch (refused.about) {
    case "off":
      return "Files cannot be kept for a mission on this server.";
    case "many":
      return TOO_MANY;
    case "unnamed":
      return "One of the files has no name. Rename it, and try again.";
    case "held":
      return mayHoldPlain(refused.name ?? "One of the files");
    case "unkept":
      return "What you attached could not be kept, so nothing was sent. Try again, and if it goes on, whoever runs the server can see why.";
  }
}

export const TOO_MANY = `Attach ${NOTE_FILES_MAX} files and folders at most. Put the rest in one archive.`;

/** One whose name, or what is in it, says it holds a credential. */
export function mayHoldPlain(name: string): string {
  return `${name} may hold a password or a key, so nothing was sent. Keep that under Secrets, and tell the mission its name there.`;
}

/**
 * Said after where words went, for whoever sent them: a folder the mission's agent may not open, since attaching one
 * opens nothing, and that a credential was taken out of the words. Nothing where neither is so.
 */
export function alsoPlain(files: readonly NoteFile[] | undefined, masked: boolean): string {
  const closed = (files ?? []).filter((file) => file.closed).map((file) => file.path);
  const opens = closed.length > 0 ? `Its agent cannot open ${closed.join(" or ")} yet, and asks for it if the work needs it.` : "";
  const taken = masked ? "What looked like a password or a key in it was taken out. Keep that under Secrets, and tell the mission its name there." : "";
  return opens && taken ? `${opens} ${taken}` : opens || taken;
}

/**
 * Where a person's answer went, for a mission that asked and went on working: handed to the turn at work, or kept for
 * the next, as words told to it are.
 */
export function answeredPlain(where: TellWhere): string {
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

/** Where a person's words to a mission went, and which button moves it on where it waits. */
export function toldPlain(where: TellWhere): string {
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
