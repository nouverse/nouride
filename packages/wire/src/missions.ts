/**
 * Missions (`routes/missions.ts`, `routes/mission-settings.ts`): long work an agent finishes alone, its record, and the
 * limits it runs under.
 */

import type { ApprovalPreview, ApprovalRequest } from "./approvals.ts";
import type { NotesPlan, NotesTask } from "./notes.ts";

/** Seven for the page, the CLI and the event stream; people see four (`seenAs`). */
export type MissionStatus = "queued" | "running" | "waiting" | "checking" | "done" | "failed" | "stopped";

/**
 * Why a waiting mission waits: approvals parked and nothing else left to do, a question it asked, a loop it cannot get
 * out of, a call a restart cut off whose outcome is unknown, a limit reached, or checks that passed and a person who
 * accepts — each needing a person — or (0.8.7) its model could not answer, and it tries again by itself (`retry`). Or
 * someone paused it (`paused`): its turn cut, its jobs ended, its folder kept, until someone says to go on. Or the
 * mission it was told to start after failed, was stopped or was deleted (`after`): it has not started, and a person
 * says whether it starts anyway. A reader that does not know a kind shows the mission as waiting for a person, which
 * each of them but `retry` is.
 */
export type MissionWaitKind = "approval" | "input" | "stuck" | "unknown_outcome" | "limit" | "accept" | "retry" | "paused" | "after";

/** What a person sees: working, needs you, done, ended. */
export type MissionSeen = "working" | "needs_you" | "done" | "ended";

/**
 * What came with a note or an answer: a picture or a file, kept in the mission's folder and read by its place here
 * (`GET /missions/:id/came/:key/:index`), or a folder, which is named where it lies and never copied.
 */
export interface MissionCame {
  name: string;
  kind: "picture" | "file" | "folder";
  /** A picture's or a file's, in bytes. */
  size?: number;
  /** A folder's whole path on the machine Nouride runs on. */
  path?: string;
  /** The mission's agent may not open this folder: it asks for it if the work needs it. */
  closed?: true;
  /** No longer on disk. Said on the mission's own page alone. */
  gone?: true;
}

/** How a mission stands in a notice of it, for the mark that notice wears: `held`, waiting for nothing its person does. */
export type MissionMark = "draft" | "working" | "needs_you" | "held" | "done" | "failed" | "stopped";

/**
 * What a mission told its chat, as a card: its name, how it stands, and what it says under that (its question, its
 * result, what a draft is about), in markdown. Kept with the event it is told by (`ChatEventView.details.card`), which
 * names the mission (`details.mission`), so the card opens its page.
 */
export interface MissionCard {
  mark: MissionMark;
  title: string;
  state: string;
  words?: string;
}

/** One of its checks and the one its agent proposes in its place; `agreed` once a person has said. */
export interface MissionCheckChange {
  old: string;
  new: string;
  agreed?: boolean;
}

/** A question the mission asked, and the answer once there is one. */
export interface MissionAnswered {
  /** The question alone: what it offers to pick from is beside it. */
  question: string;
  options?: string[];
  answer?: string;
  /** When it was asked, which is also what an answer names it by. */
  at: number;
  /** Who answered, by the name they go by. Absent on an answer given before that was kept. */
  by?: string;
  /** Whoever reads this answered it: said by who they are, never by a name that matches. */
  mine?: true;
  /** When it was answered. Absent on an answer given before that was kept, and nothing is known then of whether it was read. */
  answeredAt?: number;
  /** The turn that read the answer. Absent while none has. */
  read?: number;
  /** What came with the answer. */
  files?: MissionCame[];
  /** How it was asked: the mission waits for the answer, or works on meanwhile. Absent from a daemon that asks at a turn's end. */
  asked?: "wait" | "meanwhile";
  /** The mission finished everything else and waits for this answer before it says it is done. Absent otherwise. */
  finished?: true;
  /**
   * It asks for a yes to one check in place of another, and `question` is why. Its two `options` are Agree and Refuse,
   * and it is answered with one of them. The check that stands is among the mission's own once agreed.
   */
  check?: MissionCheckChange;
}

/** A note to it: what a person told it, and the turn it read it in, absent while unread. */
export interface MissionTold {
  id: string;
  by: string;
  /** Whoever reads this wrote it, themselves or through an agent they asked: said by who they are, never by a name. */
  mine?: true;
  at: number;
  text: string;
  read?: number;
  /** What came with it. */
  files?: MissionCame[];
}

/** Whether a mission's tokens are known: all reported, none — a CLI that reports none — or some, a floor (0.8.7). */
export type MissionTokens = "known" | "unknown" | "partial";

/**
 * The model a mission's work runs on: its agent's stronger model where one is set, since nobody reads along as a
 * mission works, else the agent's own. Read from the agent as it is set up now, so it is said of a mission still open.
 */
export interface MissionWorksOn {
  /** The model by the name its provider or its coding CLI takes. Absent: the coding CLI's own default, which it has not named yet. */
  model?: string;
  /** The coding CLI that answers the agent, by its name. Absent for an agent on a model. */
  cli?: string;
  /** `model` is the agent's stronger model, set for hard work: it costs more than the one its chats are on. */
  stronger: boolean;
  /** The model its coding CLI could not switch this mission to: it works on the agent's own (`model`) instead. */
  kept?: string;
  /** `model` was chosen for this mission by a person, on its page. Absent: the model it takes by itself. */
  chosen?: boolean;
  /** With `chosen`: the model it would take by itself, the agent's stronger or its own; absent where its CLI has not named it. */
  own?: string;
  /**
   * The effort its turns ask for: one chosen for it, else its agent's stronger model's, else the agent's own. Absent:
   * none is asked for, and the model thinks as its provider or its coding CLI has it.
   */
  effort?: string;
  /** `effort` was chosen for this mission. Absent: the effort it takes by itself. */
  effortChosen?: boolean;
  /** With `effortChosen`: the effort it would take by itself; absent where it would ask for none. */
  ownEffort?: string;
}

/**
 * A file a mission handed back: its path inside the mission's folder, and whether its chat was sent it. `held`: its
 * name says it may hold credentials, so it is named on the page and never sent or served.
 */
export interface MissionFile {
  path: string;
  send: boolean;
  held?: boolean;
}

/** A file given with a mission's brief, as its draft's form lists it: by name and size, never by its path on the server. */
export interface MissionInput {
  name: string;
  size: number;
}

/** What a draft's files answer, given or taken away: all it was given now, the CLI's words and the page's. */
export interface MissionInputs {
  inputs: MissionInput[];
  note: string;
  plain: string;
}

/** The mission another starts after, as that one's page names it. */
export interface MissionAfter {
  id: string;
  title: string | null;
  status: MissionStatus | null;
}

/** A mission as the daemon's routes answer it: the record, what a person sees it as, and the time it has worked. */
export interface MissionView {
  id: string;
  agentId: string;
  /** Who started it, on `gatewayId` — whose approval level applies. */
  startedBy: string;
  /** The agent that started it on that person's behalf, when an agent did. */
  byAgent: string | null;
  /** The connected app it was drafted for, by its name: the app's own draft, or an agent's that works for it. Absent from a daemon before the field. */
  byApp?: string | null;
  /** The person it is for, by People: what an admin's Everyone sets it apart under. Absent for nobody's. */
  person?: { key: string; name: string };
  /**
   * Whether whoever asked may change it: whoever started it, or an admin. One that only reports to a chat of theirs
   * is theirs to read. Absent from a daemon older than the field, where everyone changed everything.
   */
  changeable?: boolean;
  /** Where it reports: the chat it began in. */
  gatewayId: string;
  chatId: string;
  /** Its name for a person, a few words: what the work is called. Absent from a daemon whose missions have none. */
  title?: string;
  goal: string;
  checks: string[];
  /** The reviewer's criteria; null is the goal itself. */
  review: string | null;
  /** Whether the reviewer judges it once its checks pass: always for one with no checks. */
  reviewOn: boolean;
  status: MissionStatus;
  waitKind: MissionWaitKind | null;
  /** What it waits for, or why it ended. */
  reason: string | null;
  /** When it tries its model again by itself, while it is held up because its model could not answer. Absent otherwise, and from a daemon before the field. */
  retryAt?: number;
  /** Who paused it, while it is paused: a person's name, or "agent <id>". Absent otherwise. */
  pausedBy?: string;
  report: string | null;
  /** What `done` or `fail` handed back, inside its folder: all on its page, those with `send` sent to its chat too. */
  files: MissionFile[];
  /** The failed check's output, clipped. */
  lastCheck: string | null;
  answers: MissionAnswered[];
  told: MissionTold[];
  workdir: string;
  /** The branch its worktree was named at start; null is `mission/<id>`. */
  branch: string | null;
  /**
   * The mission it starts after, where it was told to follow one: queued until that one ends done. `title` and `status`
   * are null once that one is deleted. Absent from a daemon before the field.
   */
  after?: MissionAfter | null;
  /** What holds it in the queue, as its queue notice said it ("waits for The gate"). Absent while nothing does. */
  queuedFor?: string;
  limits: { hours: number; turns: number; tokens: number };
  turnsUsed: number;
  tokensUsed: number;
  createdAt: number;
  startedAt: number | null;
  updatedAt: number;
  endedAt: number | null;
  seen: MissionSeen;
  /** Time it has worked, waits on a person left out — what the hours limit measures. */
  workedMs: number;
  /**
   * Which limits hold and whether its tokens are known (0.8.8): a coding CLI's mission is held to no turn limit, and its
   * tokens are unknown where the CLI reports none — a floor where it reported for some turns only.
   */
  shown: { turns: boolean; tokens: MissionTokens; /** What its coding CLI's turn at work has spent so far, an estimate; absent with none at work. */ running?: number };
  /** When its turn at work last did something: its newest step, or the turn's start. Absent with no turn at work. */
  activeAt?: number;
  /** The model its work runs on, while it is open. Absent once it has ended (each turn says its own), and from a daemon before the field. */
  worksOn?: MissionWorksOn;
  /** The scheduled job or webhook whose run this is (0.8.0): it ends at the reviewer. Absent from a daemon before it. */
  jobId?: string | null;
  /** The request body that started the run, when a webhook did. */
  request?: string | null;
  /** The reviewer passed it. */
  reviewed?: boolean;
  /** On the list only: how far along its checklist is, null before it wrote one. */
  checklist?: { done: number; total: number; active: string | null } | null;
}

/** A yes its agent asked a person for on the way, and what became of it: for the history on its page. */
export interface MissionSettled {
  id: string;
  /** The tool it was for. */
  tool: string;
  /** What it was about, on one line: the command, the file. Absent where its question says all of it. */
  about?: string;
  /** What it was to do, whichever tool or coding CLI was to do it: `about` is then that command, or that file. */
  kind?: ApprovalPreview["kind"];
  /** Why it was asked; for a folder or a copy of a sign-in, the whole question. */
  reason?: string;
  /** The entry of the fixed list it was asked under, as a waiting one has it (`ApprovalRequest`). */
  hardlineClass?: string;
  askedAt: number;
  /** When it was answered, or stopped waiting. */
  at: number;
  /** `once` and `always` are a yes. `nobody`: its time ran out, or what asked had ended. */
  answer: "once" | "always" | "no" | "nobody";
  /** Who answered, by the name they go by. Absent where only a chat's own id of theirs is known, and for `nobody`. */
  by?: string;
  /** Whoever reads this answered it: said by who they are, never by a name. */
  mine?: true;
}

/** One mission, as its page reads it. */
export interface MissionDetail {
  mission: MissionView;
  /** Its conversation's session: its turns, its live steps, its notes. */
  sessionId: string;
  plan: NotesPlan | null;
  notes: NotesTask[];
  /** Calls it parked for a person, answerable for a day. */
  parked: ApprovalRequest[];
  /** The ones that no longer wait, newest first, from the approvals' own record. */
  settled: MissionSettled[];
  /** The steps its turns took, as each turn's line counts them: a call, or a wait on a person (0.8.0). */
  steps?: number;
  /** The name of the job it is a run of, while that job exists. */
  jobName?: string;
  /** The reviewer at work (0.8.10): which pass, of how many, since when — absent when none is. */
  reviewing?: Reviewing;
  /** Its `BRIEF.md` as written in its folder (0.8.11): what the work is, what to read, what done means. */
  brief?: string | null;
  /** Where that brief is: its own folder's `BRIEF.md`, or a file its goal names, in its agent's folder (0.8.11). */
  briefPath?: string | null;
  /** The files it was given with its brief, kept in its folder's `inputs/`. Absent from a daemon before them. */
  inputs?: MissionInput[];
  /**
   * It has ended and its folder is still kept, so `continue` with what is missing opens it again there. Absent while it
   * is open, once the folder is gone, and from a daemon that opens none again.
   */
  reopens?: true;
  /** A draft: what it would wait for were it started now, as its notice says it. Absent where it would start at once. */
  behind?: string;
}

/** A draft's change from the dashboard (0.8.11): what is sent changes, what is not stays. `workdir: null` is its own folder. */
export interface MissionEdit {
  title?: string;
  goal?: string;
  checks?: string[];
  review?: string;
  noReview?: boolean;
  workdir?: string | null;
  branch?: string | null;
  /** The mission it starts after, by its whole id; null for none. */
  after?: string | null;
  limits?: { hours?: number; turns?: number; tokens?: number };
  brief?: string;
}

/** The limits of a mission under way, changed on its page: the ones sent change, the others stay. */
export type MissionLimitsChange = NonNullable<MissionEdit["limits"]>;

/** A mission's limits as a change left them. `goesOn`: it waited at one, and works again. */
export interface MissionLimitsAnswer {
  limits: MissionView["limits"];
  goesOn: boolean;
  note: string;
  plain: string;
}

/** The reviewer at work on a mission: minutes a pass, where "Running its checks" alone read as stuck. */
export interface Reviewing {
  pass: number;
  of: number;
  since: number;
}

export interface MissionStart {
  agent: string;
  /** Its name; left out, it is named from its goal's first sentence. */
  title?: string;
  goal: string;
  checks?: string[];
  review?: string;
  /** No reviewer: its checks alone, so one with no checks is refused with it. */
  noReview?: boolean;
  workdir?: string;
  /** The mission it starts after, by its whole id: queued until that one is done. */
  after?: string;
  /** Its brief, kept in its folder: what the work is, why, what to read, what done means. */
  brief?: string;
  /** Its own limits, where it stops to ask whether to go on: each left out is the setting's. Tokens whole, not in millions. */
  limits?: { hours?: number; turns?: number; tokens?: number };
  /** A model and an effort for this mission alone. Each left out: its agent's stronger model, and that model's effort. */
  model?: string;
  effort?: string;
  /** Saved to the backlog: a draft that waits until someone starts it. Left out, it starts at once. */
  draft?: boolean;
}

/** What a person says to a mission. */
export type MissionVerb = "stop" | "continue" | "accept" | "answer" | "tell" | "pause";

/** The five `[missions]` settings by name. */
export interface MissionLimits {
  perAgent: number;
  maxRunning: number;
  limitHours: number;
  limitTurns: number;
  limitTokens: number;
}

/**
 * `[missions]`: the values in force, each one's default, and the bounds each keeps — the schema's, so the form and the
 * loader agree. The slots on the box follow the machine while unset (`auto`), held to what the agents that are on could
 * run: their default and their most are worked out from both. `room`: how many missions the machine has room for, which
 * a number that is set may be past. `following`: how many of the agents that are on have no number of their own, so go by
 * `perAgent`: the most of `maxRunning` moves by as many for each one more there.
 */
export interface MissionSettings extends MissionLimits {
  auto: boolean;
  room: number;
  following: number;
  defaults: MissionLimits;
  bounds: Record<keyof MissionLimits, { min: number; max?: number; integer: boolean }>;
  editable: boolean;
}

/** `null` takes a key out of the file — back to its default. */
export type MissionSettingsPatch = Partial<Record<keyof MissionLimits, number | null>>;
