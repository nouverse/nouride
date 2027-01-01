/**
 * Conversations (`routes/chat.ts`, `routes/conversations.ts`, `routes/rooms.ts`): sessions, transcripts, the live turn
 * and its steps, rooms, and what a chat says happened in it.
 */

import type { TurnEventData, TurnStepKind } from "@nouride/shared";
import type { UntaggedAnswer } from "./groups.ts";

/**
 * The page a message was written from, as `POST /chat/send` takes it in `page`: sent by the chat that floats over the
 * dashboard's pages and by nothing else. Optional, and a daemon older than it ignores it.
 */
export type { OpenPage } from "@nouride/shared";

/** What a page holds open for an agent to change in place, sent beside the page (`OpenPage.liveEdit`). */
export type { LiveEdit } from "@nouride/shared";

/**
 * A change an agent wrote to what a page holds open, as `GET /live-edits/<id>` answers it: which thing, by whom, and
 * the thing as it would be with the change made. Held in the daemon's memory: a restart forgets it, and the route
 * then answers 404.
 */
export interface LiveEditOffer {
  id: string;
  kind: string;
  /** Which one it changes; null for one being made. */
  target: string | null;
  value: unknown;
  /** The agent that wrote it. */
  by: string;
  at: number;
}

/** An automation with an agent's change made, as its page is handed it: the `value` of an offer of kind `automation`. */
export type { AutomationChange } from "@nouride/shared";

/**
 * A message another one answers: what a reply replied to, on a chat app or in the dashboard. A copy from when the reply was
 * sent, since the message itself may be gone by the time it is read.
 */
export interface QuotedMessage {
  /** Its id in the chat, where the one who sent the reply said it. */
  id?: string;
  /** Who wrote it, by the name the reply was sent with. */
  name?: string;
  /** The agent that wrote it, where the reply was written on the dashboard. */
  agentId?: string;
  /** Its words, the first 500 characters of them. */
  text: string;
}

export interface ChatMessageStep {
  name: string;
  text: string;
  at?: number;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  timestamp?: number;
  steps?: ChatMessageStep[];
}

export interface SessionSummary {
  id: string;
  agentId: string;
  chatId: string;
  gatewayId: string;
  updatedAt: number;
  /** A turn is running in it right now — what draws the spinner in the list. */
  running?: boolean;
  /** Its name: the one a person gave it, else a few words a model did after its first answer; until then the first thing asked in it. `web-1757003921` names nothing. */
  title?: string;
  /** What it is, which decides who reads it: a person's private chat, a group's or a room's, or a scheduled job's own. */
  kind?: "private" | "group" | "room" | "job";
  /** The person a private chat is with, by People: what an admin's Everyone sets it apart under. Absent for nobody's. */
  person?: { key: string; name: string };
  /** The connected app that began it, by name: its messages are the app's, for the person it is connected for. */
  app?: string;
}

/**
 * One thing the agent did, with how long it took.
 *
 * `kind` separates what it *said to itself* from what it *did*: `reasoning` is the model's own account
 * of what it is working out, `tool`/`tool_done` bracket a call, `waiting` is parked on a human, and
 * `note` is the daemon remarking on a call without being its result — a spilled output, which arrives
 * before the result and was read as one until it had a kind of its own.
 *
 * `steer` and `steer_reply` are said rather than done: a message sent while the turn worked, and what its
 * sender was told back at once. Drawn as the conversation inside the turn, never as steps of it.
 */
export interface TurnStep {
  seq: number;
  at: number;
  kind: TurnStepKind;
  text: string;
  /** Since the previous step, or since the turn began. Computed by the daemon from its own clock. */
  ms: number;
  /** The call a step pairs by, and the tool — absent on a turn recorded before 0.7.6. */
  callId?: string;
  name?: string;
  /** What a call is for, in its caller's own words: a coding CLI says one of the commands it runs (stream 1.13). */
  about?: string;
  /** A result's failure, and how — `exit` is a command answering no, the rest the call not doing its job. */
  error?: boolean;
  outcome?: TurnEventData["tool_done"]["outcome"];
  /** The dashboard page of what a finished call made or changed, a path under the dashboard (stream 1.9). */
  page?: string;
  /** In a transcript, where that page is an artifact's and is not there any more: its card asks the daemon nothing. */
  pageGone?: true;
  /** A change the call wrote to what the person has open on a page: its id, for `GET /live-edits/<id>` (stream 1.10). */
  liveEdit?: string;
  /** A `steer` that is a person's edit: the message it changes (stream 1.3). Absent from a daemon before it. */
  editOf?: string;
  /** A `steer`: the message it is, by its id, and what that one answers (stream 1.14). Absent from a daemon before it. */
  messageId?: string;
  quoted?: QuotedMessage[];
}

export type TurnStatus =
  /** In flight. The only status a client polls. */
  | "running"
  /** Finished and answered. */
  | "done"
  /** Threw. `error` carries what the person was told. */
  | "failed"
  /** Somebody pressed stop. */
  | "cancelled"
  /**
   * Cut short by a restart: a turn the shutdown could not wait for, or one a dead daemon left `running`,
   * which the next boot closes. What it did is in the conversation either way.
   */
  | "interrupted";

/**
 * Why a turn was started other than by a message as it was sent. The daemon's own reasons, for a turn nobody typed: the
 * chat headed one by matching the wake-up message's words — rewording a sentence there changed what the chat said had
 * happened — so the reason travels as data. And a person's edit (`EDITED`): the turn answers a message as edited.
 */
export interface TurnCause {
  /**
   * What pushed it: `job completion`, `job quiet`, `schedule` (`SCHEDULED` in the engine's `turns.store.ts`) — a cron
   * job's own run — or `edit` (`EDITED`). Or (0.7.26) `delegate` or `ask_agent`: a delegate's own turn, working in the
   * background as the job `job`. Or `sent message` (`SENT_MESSAGE`): what the agent sent here with `send`
   * from another chat, kept as its turn in a chat the dashboard draws.
   */
  via: string;
  job?: string;
  /** A delegate's own turn: the turn whose call started it — where its model calls and audit rows are counted. */
  parent?: string;
  /** The mission an agent says its own word on (`via` "mission word"): it ended, or it waits on its person. */
  mission?: string;
  /** How the job ended, for a completion; or how the mission stands, for a word on one. */
  outcome?: "finished" | "failed" | "stopped" | "interrupted" | "waiting";
  /** For an edit: the platform id of the message edited — the turn's own message when it was edited while it waited. */
  of?: string;
  /** The job was a helper `delegate` started in the background (0.7.15), whose report this turn gives. */
  helper?: true;
  /**
   * The job was an ask that moved to the background (0.7.19): the agent asked, whose answer this turn passes on. Or,
   * for `shown answer`, the agent that asked this one: the turn is its answer, said in the room it was asked in.
   */
  asked?: string;
  /**
   * The jobs of agents asked together in one call whose answers this turn passes on: a wake-up with several answers, or
   * a person's turn that took the ones in while the rest were at work (`via` "answers in" when nothing else caused it).
   */
  jobs?: string[];
  /**
   * A later word an asked agent sent with `tell_asker`: on the turn it woke (`via` "ask update"), and on the asked agent's
   * record of it (`via` "ask_agent"), the same name on both, which is how the chat draws one on the other.
   */
  update?: string;
}

/**
 * One exchange, as the daemon recorded it.
 *
 * The transcript is made of these rather than of chat messages, which is what makes a reload show the
 * same thing the live view showed: the steps, the clock and the reply all come from the daemon, and
 * none of them are reconstructed here.
 */
export interface ChatTurn {
  id: string;
  agentId: string;
  /** The chat inside the conversation — what a stop is addressed by. */
  chatId: string;
  /**
   * The session that owns this turn.
   *
   * A file URL has to name it: the route treats the session in the path as a permission and refuses
   * a turn belonging to another. Building those URLs from the conversation the page had open was
   * right in a one-to-one chat and wrong in a room, where it is one member's session — so every
   * attachment from any other member came back 404 and drew a broken image.
   */
  sessionId?: string;
  /**
   * The message it answers, by the id the send that carried it was answered with (`ChatSent`): how the page that sent it
   * knows its turn. By the words it could not, once a credential in them was kept as a handle.
   */
  messageId?: string;
  /** Nobody typed this: a background job finishing woke the agent. Not drawn as the operator's words. */
  system?: boolean;
  /**
   * Who asked, in a conversation on a chat app: their name under People, else the name their app shows. Absent in the
   * dashboard's own conversations, where the one asking is the person reading, and from a daemon older than the field.
   */
  senderName?: string;
  /** Why the daemon started it, as data — absent on a turn from before 0.7.8. */
  cause?: TurnCause;
  /** Files sent with the question. Metadata only — the bytes live in the agent's attachment store. */
  attachments?: TurnAttachment[];
  status: TurnStatus;
  prompt: string;
  /**
   * What the question answers, where it was sent as a reply: drawn over its words. More than one where several messages
   * became one question.
   */
  quoted?: QuotedMessage[];
  reply: string;
  error?: string;
  model?: string;
  toolCalls: number;
  /**
   * Model round trips.
   *
   * The number that decides what a turn cost: every round trip re-sends the whole conversation, so
   * five tool calls in one and five in five are the same work at very different prices.
   */
  iterations?: number;
  inputTokens?: number;
  outputTokens?: number;
  startedAt: number;
  endedAt?: number;
  durationMs?: number;
  steps: TurnStep[];
  /**
   * How many steps it took, where they were asked for folded (`?steps=fold`): `steps` then holds only what is drawn while
   * their list is closed, and `GET /turns/:id` has all of them for whoever opens it. Absent where `steps` is all of them.
   */
  folded?: number;
  /**
   * What the agents this turn asked (`ask_agent`) answered, oldest first: inside the asking turn for an answer it waited
   * for, and on the turn it woke for one that came back from the background. Absent when it asked nobody, and from a
   * daemon older than the field. Not one where the room read the answer as that agent's own message already.
   */
  answers?: AskAnswer[];
  /**
   * The question with choices the agent asked (`ask_choice`): its answer, drawn with a button for each choice. What the
   * agent said after it is not drawn, as on a chat app, where nothing more is sent. Absent from a daemon before it.
   */
  question?: ChatQuestion;
}

/** A question an agent asked with the choices to pick from. */
export interface ChatQuestion {
  text: string;
  choices: string[];
}

/** One asked agent's answer, as its own turn record keeps it. */
export interface AskAnswer {
  /** The asked agent's own turn: `GET /turns/:id` has its steps once it worked in the background. */
  turnId: string;
  agentId: string;
  /** What it was asked. */
  task: string;
  /** Its own words, as it handed them back. */
  text: string;
  status: Exclude<TurnStatus, "running">;
  /** Why it is short of an answer, when it is. */
  error?: string;
  endedAt: number;
  /** A word it sent before its answer (`tell_asker`), not the answer itself. */
  update?: true;
}

/** The running (or most recent) turn, plus the cursor to ask from next time. */
export interface LiveTurn extends ChatTurn {
  cursor: number;
  /** The newest line of output of a call the turn runs now, with the call it is of: drawn under that call's step. */
  output?: { callId: string; line: string };
  /**
   * In a room, that the turn is the reader's own and still reads what they send its agent, words alone: whoever else
   * tags the agent is told it is busy. Absent where it is not so, and in a chat with one agent.
   */
  readsYours?: boolean;
}

/**
 * A slash command the daemon handles itself, instead of an agent turn.
 *
 * `command` carries its leading slash, exactly as it is typed.
 */
export interface SlashCommand {
  command: string;
  description: string;
}

/** A file the daemon has taken and can attach to a turn. */
export interface UploadedFile {
  /** Where it landed. Only `/chat/send` accepts this, and only from the uploads directory. */
  path: string;
  name: string;
  mimeType: string;
  bytes: number;
}

/**
 * A file on a turn — sent by the person, or back by the agent.
 *
 * `url` is relative to the control API and addresses the file by its position on the turn; the daemon
 * is the only thing that knows where it lives on disk. Absent when the bytes were never saved (a
 * download that failed, or a file older than the retention sweep).
 */
export interface TurnAttachment {
  name: string;
  mimeType: string;
  kind: string;
  bytes?: number;
  direction: "in" | "out";
  /** What the agent wrote under a file it sent, in Markdown. Absent where it wrote nothing. */
  caption?: string;
  url?: string;
  /**
   * For a file an agent sent from one of its artifact's pages: that page, as a step's `page` names one
   * (`/artifacts/<agent>/<path>`). Where the same reply carries the artifact's card, the file is drawn there.
   */
  page?: string;
}

/**
 * What this conversation has running or waiting: work still running in the background of it, the agents and helpers a
 * turn asked and waits on, before their work moves there (`waited`), and the missions that report to it.
 */
export interface RunningJob {
  id: string;
  /**
   * `helper: <goal>` for a helper `delegate` started (0.7.15); `ask <agent>: <task>` for an ask that moved there
   * (0.7.19); a mission's name, as its page says it.
   */
  command: string;
  /** A mission's: when it started, or when it was drafted where it has not. */
  startedAt: number;
  /** Absent from a daemon before 0.7.15; `ask` from 0.7.19. A reader that does not know `mission` draws it as a command. */
  kind?: "command" | "helper" | "ask" | "mission";
  /** The agent asked; for a helper, the agent whose helper it is; a mission's own. Absent on a command, and from an older daemon. */
  agentId?: string;
  /** What it was asked, or the helper's goal, without the `command` form's prefix. */
  task?: string;
  /**
   * `needs you` while an approval of its waits in this chat, and for a mission that waits for a person. `done` and
   * `failed` only on one waited on that has ended while the turn still waits on another it asked. Absent from an older
   * daemon: working.
   */
  state?: WaitState;
  /**
   * Waited on by the turn that asked, not a job yet: stopped by `POST /waits/:id/stop`, a job by `/jobs/:id/kill`, a
   * mission by `/missions/:id/stop`.
   */
  waited?: true;
  /** A command started as a server: it serves until someone stops it. */
  service?: true;
  /**
   * A command the agent's coding CLI left running past its answer, by the CLI's name ("Claude Code"): the CLI's own,
   * with no page and no stop here. On a `helper`, one the CLI started itself that is at work in its background, as much
   * its own. Absent on every other row, and from an older daemon.
   */
  cli?: string;
  /** A mission nobody has started yet: it waits in the backlog for a person's start, and has no state besides. */
  draft?: true;
  /** The reader may not stop it: its stop would be refused. Absent where they may, and from a daemon before the field. */
  stoppable?: false;
  /** A mission's: how it stands and what its clock reads, as the daemon answered. Absent on other rows, and from a daemon before it. */
  mission?: MissionStanding;
}

/**
 * How a mission in a chat's strip stands, each its own mark: a draft, queued (after another, or for room), at work,
 * paused, held up for its model, waiting for a person, or ended done, failed or stopped.
 */
export type MissionRowState = "draft" | "queued" | "working" | "paused" | "held up" | "needs you" | "done" | "failed" | "stopped";

export interface MissionStanding {
  state: MissionRowState;
  /**
   * The time it has worked, waits on a person left out, when the daemon answered: the row's clock, which runs on from
   * there while it is at work and stands still otherwise. Absent on a draft and a mission queued before it ever began.
   */
  workedMs?: number;
  /** Held up: how long until it tries its model again, when the daemon answered. */
  retryInMs?: number;
  /** Queued: what holds it, in its queue notice's words ("waits for The gate"). */
  queuedFor?: string;
  /** It asked its person something that nobody has answered, whether it waits for that or works on meanwhile. */
  asks?: true;
}

/**
 * What a conversation has running, as its live read answers it: its own rows, and how many more things its agents
 * have running from other conversations. A number only: another chat's work is not named here.
 */
export interface RunningHere {
  jobs: RunningJob[];
  /** Absent with none, and from a daemon before the field. */
  elsewhere?: number;
  /** While a turn runs: the newest turn that ended after it began (a command's or a side question's answer), read from the transcript. */
  newer?: string;
  /**
   * The newest turn, where it is over and the read was for a page that has the history beside it (`brief`): which one it
   * is, and the next `after`. Then `turn` is null, since the history has every word of it.
   */
  over?: { id: string; cursor: number };
  /**
   * A side question (`/btw`) is being answered in this conversation now. Its answer is a turn only once it is written,
   * up to a minute later: a page that waits for its message to start a turn waits on while this is said. Absent
   * otherwise, and in a room's read.
   */
  aside?: true;
  /**
   * What was sent to a conversation with one agent and no turn has taken yet, the oldest first: it stands behind the
   * turn at work. Absent with none, and in a room, whose messages are on its own record as they come.
   */
  waiting?: WaitingMessage[];
  /**
   * What became part of a message sent after it, in the last minutes: each by its id, with the id it is on record under.
   * A burst of pictures, or a picture with no words and the `/btw` that asks about it. Absent with none, and in a room.
   */
  foldedInto?: Record<string, string>;
}

/** A message that no turn has taken yet. One sent into the turn at work is on that turn's record as well, by the same id. */
export interface WaitingMessage {
  id: string;
  /** Without the agent's name in front. Empty for files alone. */
  text: string;
  /** How many files came with it. */
  files?: number;
  /** What it answers. */
  quoted?: QuotedMessage[];
}

export type WaitState = "working" | "needs you" | "done" | "failed";

export interface ChatSession {
  id: string;
  agentId: string;
  chatId: string;
  gatewayId: string;
  updatedAt: number;
  /** False for a conversation that happened on Telegram, on Discord or in a connected app: readable here, answered there. */
  writable: boolean;
  /** Its name as the lists show it, where it is one a person can change (`PUT /sessions/:id/title`): not a room's, a group's or a mission's. */
  title?: string;
  /** The connected app that began it, by name (`SessionSummary.app`). */
  app?: string;
}

/**
 * What a one-to-one conversation is answered with: its agent's own model and effort, and what the conversation chose
 * over them (`/model`, `/effort`, or the picker on its page). A choice is the conversation's alone and ends with it:
 * the agent's own answers the next one.
 */
export interface ChatChoices {
  /** The agent's own model, and this conversation's where it chose one. */
  model: { own: string; chosen?: string };
  /**
   * How long the model thinks: the agent's own level where it sets one, and this conversation's. `refusedBy`: the
   * model that refused the chosen level, which is then sent none.
   */
  effort: { own?: string; chosen?: string; refusedBy?: string };
  /** The levels a conversation can choose. A coding CLI's are its own, for the model it is on. */
  efforts: string[];
  /** Where a coding CLI answers the agent: which, and the models it offers (none before its first session). */
  cli?: { id: string; name: string; models: { value: string; name?: string }[] };
}

/**
 * What happened in a chat, for the wording and the icon: a chat event's kind (`chat-events.store.ts` in the engine).
 *
 * A closed set rather than free text, because the dashboard renders each differently and an
 * unrecognised kind should be a compile error here rather than a blank pill there.
 */
export type ChatEventKind =
  /** An agent or a person was added to the room. */
  | "joined"
  | "left"
  /** The room's subject changed. */
  | "topic"
  /** The conversation moved to another gateway, or arrived from one. */
  | "moved"
  /** A message the daemon could not take — a full queue, a rate limit. */
  | "dropped"
  /** Somebody was tagged and the router could not tell who. */
  | "ambiguous"
  /** An agent-to-agent chain reached its hop budget and stopped. */
  | "hop_budget"
  /**
   * One agent in this room asked another to do something.
   *
   * Recorded only in a room that holds more than one agent, because the point of it is the agents
   * who are *not* involved: without it they see nothing, and a third agent can answer as though
   * nothing were in progress or start the same work again. In a one-to-one chat there is nobody to
   * tell, and the line would land in the prompt of the agent that wrote it.
   */
  | "delegated"
  /** The daemon restarted while this conversation was open. */
  | "restart"
  /** A credential a person sent was taken out of their message before anything kept it (`pipeline/chat-secrets.ts`). */
  | "secret"
  /** Anything a caller writes deliberately, with its own sentence. */
  | "note";

/**
 * Something that happened *to* a conversation, rather than something said in it.
 *
 * `audience` is what the daemon decides and this client only displays: `"agents"` means the sentence
 * was also composed into each agent's next prompt, `"ui"` means it never reaches a model. Shown
 * either way — the distinction is about the model's context, not about who may read it.
 */
export interface ChatEvent {
  id: string;
  gatewayId: string;
  chatId: string;
  audience: "agents" | "ui";
  kind:
    | "joined"
    | "left"
    | "topic"
    | "moved"
    | "dropped"
    | "ambiguous"
    | "hop_budget"
    /** One agent in this room asked another to take something on. */
    | "delegated"
    | "restart"
    /** A credential a person sent was taken out of their message before anything kept it. */
    | "secret"
    | "note";
  text: string;
  agentId?: string;
  actor?: string;
  details?: Record<string, unknown>;
  at: number;
}

/** What makes a room a topic of another: the room it was made in, the word it is filed under, and when it was done. */
export interface RoomTopic {
  of: string;
  tag?: string;
  doneAt?: number;
}

/** A message pinned in a room, with its words: they stay when the message has gone with the retention window. */
export interface RoomPin {
  /** The message's id, or the turn's an agent said it in. */
  id: string;
  /** The agent that said it. Absent for a person. */
  agentId?: string;
  /** The person that said it, as the chat had them. */
  name?: string;
  text: string;
  /** When it was said. */
  at: number;
}

/**
 * A conversation with one person and several agents in it.
 *
 * `title` absent means nobody named it and the client shows the member list — derived here rather
 * than stored, because a name built at creation stops being right the moment a member is added.
 */
export interface Room {
  gatewayId: string;
  chatId: string;
  title?: string;
  createdBy?: string;
  createdAt: number;
  /**
   * When it was last used — the newest of its creation, its messages and its turns.
   *
   * Derived by the daemon rather than stored, and it is what the sidebar sorts on: a room ordered by
   * its creation date sinks down the list while it is the one being used.
   */
  updatedAt?: number;
  /**
   * True while an agent is mid-turn in it.
   *
   * From the daemon, not from this tab's own state, so a turn somebody else started shows too — the
   * same rule the session list's `running` follows.
   */
  running?: boolean;
  /** Absent for a room that is no topic of another. */
  topic?: RoomTopic;
  members: { agentId: string; addedBy?: string; addedAt: number }[];
}

/** A room read by its id, with who answers there: it is opened by a link too, from no list the reader has. */
export type OpenRoom = Room & UntaggedAnswer;

/** What `POST /chat/send` answers: where the message went, its id, and its words as the daemon kept them. */
export interface ChatSent {
  sessionId: string;
  chatId: string;
  messageId: string;
  agentId: string;
  /** What was written, each credential in it a `$TMP_SECRET_…` handle: what the sender's bubble shows. */
  text: string;
}

/**
 * A file sent with a room's message. `url` is a path of the control API itself, from its `/`, since a message belongs to
 * no session. Absent where its bytes are not on this machine: swept with time, or a chat app's that no agent opened.
 */
export interface MessageFile {
  name: string;
  mimeType: string;
  kind: string;
  bytes?: number;
  url?: string;
}

export interface RoomMessage {
  id: string;
  gatewayId: string;
  chatId: string;
  senderId: string;
  senderName?: string;
  text: string;
  attachments?: MessageFile[];
  at: number;
  /** Its sender passed it on from another chat: the bubble says "Forwarded" above its words. */
  forwarded?: true;
  /** The message it answers, where it was sent as a reply: drawn over its words. */
  quoted?: QuotedMessage[];
}

export interface Transcript {
  session: ChatSession | null;
  /**
   * The conversation from before the oldest turn the daemon still keeps, read from the agent's own
   * session — messages only, no steps or timings. Always empty for a room.
   */
  earlier: ChatMessage[];
  turns: ChatTurn[];
  /**
   * Room events, newest first, for the whole chat rather than this agent's side of it.
   *
   * Their own list rather than folded into `turns`: a turn has a question, an answer and steps, and
   * an event has a sentence and a kind. One shape carrying both would make every field on a turn
   * optional and every reader of a turn check which of the two it received.
   */
  events?: ChatEvent[];
  /**
   * Set when these turns span a room rather than one agent's side of a conversation.
   *
   * Sent by the daemon rather than inferred from the member list, so the client and the router
   * cannot disagree about what kind of conversation this is.
   */
  room?: Room | null;
  /**
   * What people said in this room, whether or not anybody answered.
   *
   * Rooms only, and it is what makes a room a conversation rather than a list of answered questions:
   * an untagged message produces no turn, and its bubble comes from here. A message two agents
   * answered appears here once, with each reply attached by `messageId`.
   */
  messages?: RoomMessage[];
  /**
   * When this begins, where only the newest part was asked for (`?limit=`) and something older was left out of it: turns,
   * what was said, what happened. Absent when this is all there is.
   */
  more?: number;
  /** The turns left out of it that wrote a page, each with those steps alone: the conversation's artifacts are counted from them too. */
  made?: Pick<ChatTurn, "steps" | "startedAt" | "endedAt">[];
}
