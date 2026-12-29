/**
 * What the missions need from the daemon (`missions.ts`): their store and settings, the agents, the pipeline's queue,
 * the chat a mission reports to, and the helpers that check and review its work — each handed in at boot
 * (`boot/missions.ts`), so a mission is tested without a daemon.
 */

import type { ApprovalStatus, Attachment, ImageRefPart, MessageButton, MessageEnvelope } from "@nouride/shared";
import type { MissionCard, MissionWorksOn } from "@nouride/wire";
import type { NotesPort } from "@/modules/notes/store.ts";
import type { Review } from "./checking.ts";
import type { CheckResult } from "./checks.ts";
import type { MissionChoice, Offered } from "./choice.ts";
import type { MissionsPort } from "./missions.store.ts";
import type { Parked } from "./page.ts";
import type { MissionsInForce } from "./slots.ts";
import type { AnswerReach } from "./asking.ts";
import type { SteerOutcome } from "./tell.ts";
import type { KeptInput } from "./inputs.ts";
import type { Mission, Told } from "./types.ts";
import type { MissionWord } from "./word.ts";

/** A running job of an agent, as a mission reads it. */
export interface MissionJob {
  id: string;
  gatewayId: string;
  chatId: string;
  /** Started to serve until it is stopped: it never ends by itself. */
  service?: boolean;
  /** What it runs, for telling the agent which job is meant. */
  command?: string;
}

/** What goes with a mission's words into its chat. */
export interface Telling {
  /** Under them, where the chat draws buttons: a question's options, or what can be done about a wait. */
  buttons?: MessageButton[];
  /** The words where it draws them: how the mission is answered reads differently then. */
  buttoned?: string;
  /** The mission's page, which they open. */
  link?: string;
  /** The words as the conversation keeps them, for the agent to read back; the ones sent, where this is unsaid. */
  kept?: string;
  /** The notice as the dashboard draws it in that conversation. */
  card?: MissionCard;
}

/** A mission's words for its chat, with what goes with them. */
export interface Said extends Telling {
  text: string;
}

export interface MissionsDeps {
  store: MissionsPort;
  /** `[missions]`, read when it matters — a change from the dashboard reaches the next decision — the slots resolved. */
  settings: () => MissionsInForce;
  /**
   * The agents: whether one exists, whether it is asleep, its own folder, its name as people know it (`nameOf`),
   * (`missionOff`) its name where its own list leaves `mission` out, so it is given none (`start.ts`), and (`asksOthers`)
   * whether its turns hold `ask_agent`, which its page then speaks of.
   */
  agents: { exists(agentId: string): boolean; asleep(agentId: string): boolean; privateDir(agentId: string): string; nameOf?(agentId: string): string; missionOff?(agentId: string): string | null; asksOthers?(agentId: string): boolean };
  /** The conversations' work notes: a mission's checklist, and the chat task it was started from (`carry.ts`). */
  notes?: NotesPort;
  /**
   * A mission's running jobs — its commands and helpers report to its conversation — and stopping one. `service`: one
   * that serves until it is stopped (a dev server, a tunnel), whose end a mission does not wait for.
   */
  jobs?: { running(agentId: string): MissionJob[]; kill(id: string, why: string): boolean };
  /** The approvals a mission has parked and nobody has answered yet. */
  parked: (mission: Mission) => Parked[];
  /** How its approvals settled since a moment: answered by a person — approved or denied — or expired unanswered. */
  settled?: (mission: Mission, since: number) => readonly ApprovalStatus[];
  /**
   * Withdraw them, when it ends: a stopped mission's question was kept across a restart on the live box and asked
   * again in the chat, where answering it would only have woken nothing.
   */
  withdraw?: (mission: Mission) => void;
  /**
   * An external agent's CLI session for the mission let go when it ends: kept, it was in the sessions file for good and
   * open in the CLI until the CLI stopped — a session a mission long, for every mission (0.8.1).
   */
  letGoCli?: (mission: Mission) => void;
  /**
   * End what its commands left running in their own process groups, and tell its chat what was ended
   * (`left-running.ts`): its jobs end with it, and what a command started and did not wait for was nobody's. Never
   * throws.
   */
  endLeft?: (mission: Mission) => void;
  /** Say something in the chat a mission reports to, as its agent. A notice of it goes through `telling.ts`. Never throws. */
  tell: (mission: Mission, text: string, how?: Telling) => Promise<void>;
  /**
   * A draft's notice: `whole` sent when it is made (`line` null), and when it changes that message rewritten in place
   * where the chat can, `line` said where it cannot (`draft-notices.ts`). Absent, `tell` says it whole each time.
   */
  tellDraft?: (mission: Mission, whole: Said, line: Said | null) => Promise<void>;
  /**
   * One that had not started is started or dropped: its notice as a draft says so in place of its buttons, where the
   * chat can rewrite one. `on`: the message it was pressed on, which the answer to the press rewrites. `alone`: said as
   * a message of its own where no notice says it, as an end is; a start has a notice of its own. Absent: `tell`.
   */
  draftOver?: (mission: Mission, said: Said, how: { on?: string; alone: boolean }) => Promise<void>;
  /** Whether the chat it reports to draws buttons under what it is sent. Absent: it does. */
  drawsButtons?: (mission: Pick<Mission, "agentId" | "gatewayId" | "chatId">) => boolean;
  /**
   * A progress line (0.8.7): where the chat can edit what it was sent, the mission's one progress message is rewritten
   * rather than a new one sent each time. Absent: `tell`.
   */
  progress?: (mission: Mission, text: string) => Promise<void>;
  /**
   * The agent its person talks with, woken in that chat to say in its own words how the mission stands (`word.ts`):
   * `made`, asked for the agent that speaks there once it is free, is what it is woken with, or null where there is
   * nothing to say by then. Absent: nobody is.
   */
  word?: (mission: Mission, made: (agentId: string) => MissionWord | null) => void;
  /** The model a mission's work runs on, from its agent as set up now (`works-on.ts`); null for an agent that is gone. */
  worksOn?: (mission: Mission) => MissionWorksOn | null;
  /**
   * A model and an effort chosen for one mission (`choice.ts`): kept on its own conversation, where its turns read
   * them before the tier they take. Absent where no turn machine is in reach: a choice is then refused.
   */
  choose?: (mission: { id: string; agentId: string }, choice: MissionChoice) => void;
  /** What an agent's coding CLI offers, for a choice to be held to; nothing listed where no CLI answers it. */
  offered?: (agentId: string) => Offered;
  /** A turn of a mission's conversation, into the pipeline's queue. False when it could not be queued. */
  queueTurn: (envelope: MessageEnvelope) => boolean;
  /** Stop a mission's turn that is running now. */
  stopTurn: (mission: Mission) => void;
  /**
   * A person's words (`tell`, 0.8.10) into the mission's turn at work, read before its next step — or why not: no turn
   * at work, past what one turn reads, past its last step. `pictures`: what came with them, as that turn is handed a
   * picture (`picturesFor`). Absent: kept for the next turn.
   */
  steerTurn?: (mission: Mission, told: Told, pictures?: readonly ImageRefPart[]) => SteerOutcome;
  /**
   * Pictures with their bytes in hand, as the mission's turn at work is handed one: the daemon's own copies. None where
   * its agent is shown no pictures; the words name each by its path either way.
   */
  picturesFor?: (mission: Mission, pictures: readonly Attachment[]) => Promise<ImageRefPart[]>;
  /**
   * How words for its turn at work reach it: an agent on a model before its next step, a coding CLI into its prompt, or
   * only after the prompt where the CLI takes none while it works. What `ask` with `keep_working` tells the agent of the
   * answer it goes on without. Null where no turn machine is in reach.
   */
  answerReach?: (mission: Mission) => AnswerReach | null;
  /**
   * Why a start's `branch` cannot be its worktree's in the repository `workdir` is in, as its agent's git says — or
   * null (`worktree.ts` `branchRefusal`).
   */
  branchRefusal: (request: { agentId: string; workdir: string; branch: string }) => Promise<string | null>;
  /** Make a mission's folder, as its agent — and, where it moved into a worktree of its own, where it now works. */
  prepare: (mission: Mission, cutOff?: boolean) => Promise<string | void>;
  /** Run a mission's checks in its folder, as its agent. */
  check: (mission: Mission, signal: AbortSignal) => Promise<CheckResult>;
  /** Why a check would not run unattended, as the gate answers for its agent — or null. Asked at the start (`start.ts`). */
  checkRefusal?: (request: { agentId: string; workdir?: string }, command: string) => string | null;
  /** Why a check is a sentence, not a command, its first word looked for on its agent's PATH — or null (`checks.ts` `proseCheck`). */
  checkProse?: (request: { agentId: string }, command: string) => string | null;
  /** A brief file's text as the daemon reads it, for the English check at start (0.8.8); null where it cannot. */
  readBrief?: (path: string) => string | null;
  /** A mission's own `BRIEF.md` read whole, whatever its length: the daemon wrote it, so it is not read to a cap. */
  readOwnBrief?: (path: string) => string | null;
  /** A mission changed status — the event stream's row (`mission`). */
  changed?: (mission: Mission) => void;
  /** What lasts of a mission that ended, filed once as an episode of its agent's memory, from its report. */
  remember?: (mission: Mission) => Promise<void>;
  /** A mission ended done: skill learning looks at it once, from its goal and its report (`ReflectionEngine.observeMission`). */
  learn?: (mission: Mission) => void;
  /** A mission another agent started has ended: kept, so both agents are told of it in their own chats (`pipeline/work-done.ts`). */
  helped?: (mission: Mission) => void;
  /**
   * Remove an ended mission's own folder, past `KEEP_MS` — only ever the folder the daemon made for it, whatever is in
   * it. `keepUnsaved`, for a removal before that day: not where a worktree in it holds work nobody committed — those
   * worktrees are named, and nothing is removed. Null: it had no folder of its own there, so nothing was removed and
   * nothing is said to have been.
   */
  remove?: (mission: Mission, how?: { keepUnsaved: boolean }) => Promise<string[] | null>;
  /** Whether its own folder is still there, and the one it works in where that is inside it: what an ended mission is opened again from. */
  folderKept?: (mission: Mission) => boolean;
  /**
   * The files in its own folder nobody committed, by name, read and nothing else: what the notice of its end names,
   * with the day the folder goes. Empty where it has no folder of its own, or all of it is committed.
   */
  leftBehind?: (mission: Mission) => Promise<string[]>;
  /** A moment's day as the install's clock has it, year, month and day: the day a notice names. The day in UTC without it. */
  dayOf?: (at: number) => string;
  /**
   * The worktrees in its own folder that hold work nobody committed, read and nothing else: what the notice of a mission
   * that stopped or failed names. Empty where it has no folder of its own, or all of it is committed.
   */
  unsaved?: (mission: Mission) => Promise<string[]>;
  /**
   * Every agent's missions' own folders, by the mission each is named for, with when it last changed: among them the
   * ones no mission's record names any more (`MissionTimers.sweepLeft`).
   */
  folders?: () => { agentId: string; id: string; changedAt: number }[];
  /** Remove such a folder as `remove` does an ended mission's, never over work nobody committed: those worktrees are named. */
  removeLeft?: (agentId: string, missionId: string, how?: { keepUnsaved: boolean }) => Promise<string[] | null>;
  /**
   * When this install first ran with a mission's own folder a workbench, and whether that is this run. A folder kept
   * before then for work nobody committed was said to be kept while the work was there: it has a week from that
   * moment, and its chat is told once, in the run that began it. Without it, no folder is from before.
   */
  workbenchSince?: () => { at: number; first: boolean };
  /**
   * The free megabytes where missions work, when they are below the daemon's disk warning — null when there is room or
   * it cannot be read. Low, an ended mission's folder goes an hour after it ended instead of a week.
   */
  diskLow?: () => number | null;
  /**
   * When it ends (0.8.7): the worktrees it made itself inside its folder removed — not the daemon's own, which stay
   * with its branch. What holds uncommitted work is kept and named.
   */
  tidy?: (mission: Mission) => Promise<{ removed: string[]; kept: string[] }>;
  /** Whether an agent's turns are a coding CLI's (0.8.7): its missions are held to time and tokens, not turns. */
  runsOnCli?: (agentId: string) => boolean;
  /** Whether nothing asks before the agent deletes (0.8.8): a coding CLI in the `folder` preset. Its page says so. */
  freeToDelete?: (agentId: string) => boolean;
  /** Tokens the mission's helpers spent since a moment, metered under its conversation (0.8.7). */
  helperTokens?: (mission: Mission, since: number) => number;
  /**
   * What its coding CLI's turn running now has spent so far, estimated from what the CLI says of its context (0.8.8) —
   * 0 where none runs. Counted at the turn's end as the CLI reports it; until then, what its token limit reads.
   */
  runningTokens?: (mission: Mission) => number;
  /**
   * What the person it runs for last wrote in the chat it reports to (0.8.8) — its page quotes it, so what reaches them
   * is in their language. Null where they wrote nothing there: a webhook's, a job's.
   */
  personSaid?: (mission: Mission) => string | null;
  /** When a turn started — the chat's turn that started a mission, whose work alone moves into it (`carry.ts`). */
  turnStartedAt?: (turnId: string) => number | null;
  /** The repository a folder's work belongs to, a worktree followed to its source (`decide.ts` `sourceRepositoryOf`). */
  sourceRepository?: (workdir: string) => string;
  /**
   * The result files of a mission that is done, sent to its chat as files; the names of those that could not be. What
   * git tracks in its worktree stays on its branch (0.8.11).
   */
  deliver?: (mission: Mission, files: readonly { path: string; caption: string }[]) => Promise<string[]>;
  /** A file given with a draft, written into its own folder's `inputs/` as its agent (`missions/inputs.ts`). */
  keepInput?: (mission: Mission, name: string, bytes: Uint8Array) => Promise<void>;
  /** One taken away again; false where it was given none of that name. */
  dropInput?: (mission: Mission, name: string) => Promise<boolean>;
  /** What it was given, as kept in `inputs/`, by name. */
  inputsOf?: (mission: Mission) => KeptInput[];
  /** A file's bytes, only while it lies in the mission's own folder, is no link and is at most `max`; null else. */
  ownBytes?: (mission: Pick<Mission, "agentId" | "id">, path: string, max: number) => Uint8Array | null;
  /**
   * A file that came with a person's note, written as the mission's agent into a folder of the note's own inside the
   * mission's folder (`note-keeping.ts`): its path there.
   */
  keepNoteFile?: (mission: Mission, note: string, name: string, bytes: Uint8Array) => Promise<string>;
  /** That folder taken away again: the note it was for was refused. */
  dropNote?: (mission: Mission, note: string) => Promise<void>;
  /** Whether the mission's agent opens a folder: one it may use, and its own user can read. */
  opensFolder?: (mission: Mission, path: string) => Promise<boolean>;
  /** A file it handed back whose name says it may hold credentials (the files listing's `leftOut`): named, never sent. */
  heldBack?: (mission: Mission, path: string) => boolean;
  /**
   * A draft's folder made as its agent, and its brief written there as `BRIEF.md` when one is given (0.8.11,
   * `drafts.ts`): whether the brief is there now. Its worktree waits for the start, as before.
   */
  draftFolder?: (mission: Mission, brief?: string) => Promise<boolean>;
  /** Its `BRIEF.md`, where there is one: the path a turn's page names, and the dashboard shows (0.8.11). */
  briefOf?: (mission: Mission) => string | null;
  /** A brief its goal names, inside its agent's own folder — the dashboard's, where it has no `BRIEF.md` (`goalBrief`). */
  goalBriefOf?: (mission: Mission) => string | null;
  /**
   * Its page, where it opens from the chat the mission reports to: with its address for a chat app a link may go into
   * (`web/links.ts`), and with none in the dashboard's own chat, whose card has its own way in. Null where it does not
   * open from there.
   */
  pageOf?: (mission: Pick<Mission, "id" | "gatewayId" | "chatId" | "startedBy">) => { link?: string } | null;
  /** Its report sent to its chat as `report.md` (0.8.11): null once sent, else why it was not. */
  sendReport?: (mission: Mission) => Promise<string | null>;
  /** Its brief sent to its chat as `BRIEF.md`, the way its report goes (`brief-sent.ts`): null once sent, else why not. */
  sendBrief?: (mission: Mission, text: string) => Promise<string | null>;
  /** What a person allowed a job's runs to send without asking again (`Job.allowed`'s keys) — a job's mission reads it each turn. */
  jobAllowed?: (jobId: string) => readonly string[];
  /** The reviewer: a fresh context on the agent's high tier, holding only the tools that read (`checking.ts`); `earlier`, the notes of a pass that ran out of time. */
  review: (mission: Mission, signal: AbortSignal, earlier?: string) => Promise<Review>;
  now?: () => number;
}
