/**
 * A mission: long work an agent finishes alone (0.8.0). One record and one conversation — the record says what the
 * work is, where it reports and where it stands; the conversation is where the agent does it, through the pipeline every
 * chat uses. The §-numbers in this module are the design's (MISSIONS); this file is its shape.
 */

import { ownerIdentity } from "@nouride/shared";
import type { MissionFile, MissionSeen, MissionStatus, MissionWaitKind } from "@nouride/wire";

const FINAL: readonly MissionStatus[] = ["done", "failed", "stopped"];

export function isFinal(status: MissionStatus): boolean {
  return FINAL.includes(status);
}

export function seenAs(status: MissionStatus): MissionSeen {
  if (status === "waiting") return "needs_you";
  if (status === "done") return "done";
  if (status === "failed" || status === "stopped") return "ended";
  return "working";
}

/**
 * A file or a folder that went with a note or an answer (`note-files.ts`). A picture and a file are copies in the
 * mission's own folder, so they are there after the chat or the page they came from lost them; a folder is named where
 * it is and never copied.
 */
export interface NoteFile {
  name: string;
  /** Where the mission's agent opens it. */
  path: string;
  kind: "picture" | "file" | "folder";
  /** Its size as it was copied; none for a folder. */
  size?: number;
  /** A folder the mission's agent could not open when it was named: naming one opens nothing. */
  closed?: true;
}

/**
 * Who says something to a mission: their name as the record writes it; the same person as People writes an id
 * (`web:<account id>`, `telegram:814…`), so a page says "You" by who they are and never by a name that matches; and the
 * agent that passed their words on from its chat, where one did.
 */
export interface SaidBy {
  name: string;
  from?: string;
  via?: string;
  /** An agent's own words, and no person's: its answer to a mission it started. */
  byAgent?: true;
}

/** What an agent's own answer to a mission is worth, said in its turn at work (`pipeline/steering.ts`) and on its page. */
export const AN_AGENTS_WORD = "It is that agent's own word, not the person's: the goal stands over it, and what needs the person's yes still does.";

/**
 * Why somebody may not act on a mission: their account may only read, or the mission is another person's. Decided in one
 * place (`web/control/whose.ts` `mayNotAct`), for its page and for the agent that passes a person's words on.
 */
export type MayNot = "reads-only" | "not-theirs";

/** Somebody in a chat, as what they say is kept: by the name that chat has for them, and who they are on its connection. */
export function inChat(name: string, who: { gatewayId: string; senderId: string }): SaidBy {
  const from = ownerIdentity(who.gatewayId, who.senderId);
  return { name, ...(from ? { from } : {}) };
}

/** What a note or an answer keeps of who said it: `by`, `from` and `via`, each where it is known, and that it was an agent. */
export function saidBy(who: SaidBy): Pick<Told, "by" | "from" | "via" | "byAgent"> {
  return { by: who.name, ...(who.from ? { from: who.from } : {}), ...(who.via ? { via: who.via } : {}), ...(who.byAgent ? { byAgent: true } : {}) };
}

/** One of its checks and the one its agent proposes in its place; `agreed` once its person has said (`check-change.ts`). */
export interface CheckChange {
  old: string;
  new: string;
  agreed?: boolean;
}

/** A question the mission asked, and the answer once there is one. */
export interface Answered {
  /** As the person reads it, with its options listed under it (`options.ts` `withOptions`), or the change it asks for. */
  question: string;
  /** The answers the agent offered to pick from, a button each; none for a free answer. */
  options?: string[];
  answer?: string;
  at: number;
  /**
   * Who answered (`SaidBy`), when, and the turn, by its number, the answer was handed to the model in: absent while no
   * turn has read it, and on an answer given before they were kept.
   */
  by?: string;
  from?: string;
  via?: string;
  byAgent?: true;
  answeredAt?: number;
  read?: number;
  /** What went with the answer. */
  files?: NoteFile[];
  /**
   * How it was asked, on every question since they leave at the call (`asking.ts`): the mission then waits, or works on
   * meanwhile (`keep_working`). Absent on one a mission of an earlier version asked, and on one closed unanswered.
   */
  asked?: "wait" | "meanwhile";
  /**
   * The mission said it was done while this was still open, and waits for the answer instead of going to its checks:
   * the answer may change the work. That `done` is not kept; the turn the answer starts is told to say it again. On a
   * change of a check, which changes none of the work, it is kept, and is what the new check judges.
   */
  finished?: true;
  /** It asks for a yes to one check in place of another: answered with `AGREE` or `REFUSE`, by the person alone. */
  check?: CheckChange;
}

/** A question's id, as a button and an agent's `answer` name it: when it was asked, in base 36. */
export function questionId(asked: Pick<Answered, "at">): string {
  return asked.at.toString(36);
}

/**
 * Words a person told a mission while it worked (`tell`, 0.8.10): followed over the goal's details, never a new goal. Recorded before
 * they are delivered, so a restart between the two loses nothing; `read` is the turn they were handed to the model in.
 */
export interface Told {
  id: string;
  /** Who said them: the person, whoever sent it for them (`via`). */
  by: string;
  at: number;
  text: string;
  /** Who they are, as People writes an id (`SaidBy`); absent from the command line, and on a note kept before it was. */
  from?: string;
  /**
   * The agent that sent it for them from its chat, when one did (`mission` action tell). For the record and the log: it
   * is the person's note either way, so neither the page nor what the mission reads names the agent.
   */
  via?: string;
  /** An agent's own words (`SaidBy`): the mission is told so, and never that they are its person's. */
  byAgent?: true;
  /** The turn, by its number, they were handed to the model in; absent while unread. */
  read?: number;
  /**
   * The question these words answer, by when it was asked: the answer is on that question, and this only takes it to the
   * turn at work. Read, it marks the answer read; and a page draws it under its question, never as a note.
   */
  answers?: number;
  /** What went with them. */
  files?: NoteFile[];
}

/** An ended mission a person opened again, until its first turn then is queued: who did, and how it had ended (`again.ts`). */
export interface OpenedAgain {
  by: string;
  was: "done" | "failed" | "stopped";
  /** Why it had ended so, where that says something of the work: why it failed, or that nobody's check had passed it. */
  why?: string;
}

export interface MissionLimits {
  hours: number;
  turns: number;
  tokens: number;
}

export interface Mission {
  id: string;
  agentId: string;
  /** The sender who started it, on `gatewayId`: whose approval level and People entry apply. */
  startedBy: string;
  /** The agent that started it on that person's behalf, when an agent did. */
  byAgent: string | null;
  /** The connected app it was drafted for, by its name: the app's own draft, or an agent's that works for it. */
  byApp: string | null;
  /**
   * Whose it is: a person, as People writes an id (`web:<account id>`, `telegram:814…`): whoever started it, or the
   * owner of the automation that did. Null is nobody's: started from the command line, or by an automation nobody owns.
   */
  owner: string | null;
  /** Where it reports: the chat it began in. */
  gatewayId: string;
  chatId: string;
  /**
   * Its name for a person, a few words: what the work is called. Every place that names a mission to a person shows
   * this and never the goal, which is an instruction to the agent. Given by the agent that starts one, taken from its
   * job by a scheduled run, and from the goal's first sentence where a person started it with none (`start.ts`).
   */
  title: string;
  goal: string;
  /**
   * What the work is, told to its person in their own language by the agent that drafted it: what its notice says, where
   * the goal is an instruction and in English. Null where no agent told it, and once the goal it was about has changed.
   */
  gist: string | null;
  checks: string[];
  /** The reviewer's criteria in words; null = the goal itself. */
  review: string | null;
  /** Whether the reviewer judges it once its checks pass: always for one with no checks (`start.ts`). */
  reviewOn: boolean;
  status: MissionStatus;
  waitKind: MissionWaitKind | null;
  /** What it waits for, or why it ended. */
  reason: string | null;
  /** Who paused it, as the other verbs name whoever acted ("Sam", "Nova"); null unless it is paused. */
  pausedBy: string | null;
  /** The agent that paused it through `mission`, which alone may go on with it by that tool; null for a person's pause. */
  pausedByAgent: string | null;
  /** Opened again after it had ended, and no turn of it queued since; null for every other (`again.ts`). */
  again: OpenedAgain | null;
  /** Since when its agent owes its person a word on how it stands now (`word.ts`); null once that turn starts, or none is owed. */
  wordOwedAt: number | null;
  /** The whole account of the work `done` or `fail` handed back: sent to its chat as `report.md`, never cut (0.8.11). */
  report: string | null;
  /** Its result, two or three sentences from `done`: the chat's text when it ends (0.8.11). Null before then. */
  summary: string | null;
  /**
   * What `done` or `fail` handed back, inside its folder: every one on its page, and those with `send` sent to its chat
   * as well, as its agent decided from what the person asked.
   */
  files: MissionFile[];
  /** The failed check's output, clipped — on the next turn's page. */
  lastCheck: string | null;
  answers: Answered[];
  /** What a person told it while it worked, oldest first (`tell.ts`). */
  told: Told[];
  workdir: string;
  /** The branch its worktree is made on, as named at start (0.8.7); null is `mission/<id>` (`worktree.ts` `branchOf`). */
  branch: string | null;
  parentId: string | null;
  /**
   * The mission it starts after, by its id, where it was told to follow one: queued until that one ends done, and its
   * person asked when that one fails or is stopped (`decide.ts` `follows`). Null for one that follows none, and from
   * the moment its person says to start it anyway.
   */
  after: string | null;
  untrusted: boolean;
  /** The scheduled job or webhook whose run this is (0.8.0): it ends at the reviewer, and reports to the job's chat. */
  jobId: string | null;
  /** The request body that started the run, when a webhook did — data on its page, never an instruction. */
  request: string | null;
  /** The reviewer passed it. What the done notice says, rather than that a review was asked for. */
  reviewed: boolean;
  limits: MissionLimits;
  turnsUsed: number;
  tokensUsed: number;
  /**
   * A coding CLI's turns, and how many of them reported no tokens: whether its tokens are known, a floor or unknown.
   * On the record, not in memory, so a restart says the same (`counts.ts`).
   */
  cliTurns: number;
  cliUnreported: number;
  /** Up to when its helpers' tokens are in `tokensUsed` — the last turn's end, or the reviewer's; null before the first. */
  helpersSince: number | null;
  resumes: number;
  waitedMs: number;
  waitingSince: number | null;
  warnedAt: number | null;
  followedUpAt: number | null;
  progressAt: number | null;
  progressDone: number;
  nudgedAt: number | null;
  createdAt: number;
  startedAt: number | null;
  updatedAt: number;
  endedAt: number | null;
}
