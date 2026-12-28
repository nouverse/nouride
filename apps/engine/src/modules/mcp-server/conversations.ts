/**
 * The conversations a connected app holds with its person's agents (`agents`): one started, followed, written to again,
 * stopped.
 *
 * A message goes in as any person's does (`gateways/app.ts`), so what comes of it is a turn like every other: queued,
 * steered, gated, journaled, metered. What is decided here is what the app may reach, asked on every call of the
 * connection as it stands now: its own conversations, which its person opened, with agents it still has. Every miss is
 * refused in the same words, so a conversation of somebody else's reads as one that never was.
 *
 * A call waits for an answer a bounded time, and the turn goes on without it: a client that lets go of its request, or
 * a proxy that ends a silent one, costs the agent's work nothing.
 */

import { type AgentStatus, APP_GATEWAY_ID, type ApprovalRequest, contained, createLogger, isAppChat, isDelegated, type Person, sessionIdFor } from "@nouride/shared";
import type { EventsPort } from "@/modules/events/events.store.ts";
import { appChatCalled, appChats, type AppMessage, connectionOf, newAppChat } from "@/modules/gateways/app.ts";
import type { SessionsPort } from "@/modules/sessions/sessions.store.ts";
import type { TurnRecord, TurnsPort } from "@/modules/turns/turns.store.ts";
import { type AnswerFile, fileId, filesOf, type FilesOut, handedOver, type KeptFile, keptFile, namedFile } from "./answer-files.ts";
import { appNameOf } from "./app-name.ts";
import { type AppPerson, appPerson, NO_PERSON } from "./app-person.ts";
import { type AppApproval, approvalAsked, WAITS_FOR_A_YES } from "./approval-asked.ts";
import { LINE_ROWS, linesOf, maskedAnswers, type PieceMasker, PROGRAM_ROWS, type ProgramRow, rowsOf, type StepLine, whole, written } from "./conversation-steps.ts";
import { FileLinks } from "./file-links.ts";
import { filesGiven, type FilesIn, letGoOf } from "./given-files.ts";
import type { Happened, News, Place } from "./news.ts";
import { agentNamed, agentsOf, type AgentSource, answered, type CallHow, type CallResult, can, refused, type Say } from "./tool-group.ts";
import type { McpToken } from "./tokens.store.ts";
import type { WorkDoor } from "./work-door.ts";

const log = createLogger("mcp-server.conversations");

/** What the pipeline does for an app (`boot/mcp-surface.ts`). */
export interface AgentWork {
  /** What an agent does now, and why it could not work where it cannot. */
  status(agentId: string): AgentStatus;
  /** Its name and what it is for, in one line. */
  about(agentId: string): string;
  /** Hand a message in; false where it was not kept, and so will not be answered. */
  dispatch(message: AppMessage): boolean;
  /** Whether a message of a conversation waits for a turn or is in one, and when the newest of them came. */
  open(chatId: string): boolean;
  newestAt(chatId: string): number | null;
  /** Why the newest message had no turn, as its person would have been told. */
  dropped(chatId: string, since: number): string | null;
  /** Stop a conversation's turn and what it has in the background: whether there was anything to stop. */
  stop(agentId: string, chatId: string): boolean;
  /** How much still runs for a conversation outside its turn: helpers, commands, missions. */
  background(agentId: string, chatId: string): number;
  /** Somebody reads what is asked here, if only through the app: a question is worth asking (`ApprovalReach`). */
  watched(): void;
}

export interface ConversationSources {
  people: () => readonly Person[];
  agents: AgentSource;
  work: AgentWork;
  /** Whether an agent takes a message now, and the count of them. */
  door: Pick<WorkDoor, "refusal">;
  sessions: Pick<SessionsPort, "list" | "keepOpened" | "openerOfChat">;
  turns: Pick<TurnsPort, "get" | "latestForSession" | "titles">;
  events: Pick<EventsPort, "list" | "latest" | "subscribe">;
  approvals: () => readonly ApprovalRequest[];
  /** The files that go with a message, and those an answer brings (`boot/app-files.ts`). */
  files: FilesIn & FilesOut;
  /** The longest one call waits for an answer (`[mcp_server] max_wait_seconds`). */
  maxWaitSeconds: () => number;
  /** Takes the credentials the daemon knows out of a text that comes in pieces (`commons/egress.ts`). */
  masker: () => PieceMasker;
}

export type ConversationState = "working" | "waiting_for_approval" | "done" | "failed" | "stopped" | "interrupted";

/** How a conversation stands. `reply` only at rest: while the agent works it is `partial`, what is written so far. */
export interface Standing {
  conversation: string;
  agent: string;
  state: ConversationState;
  reply?: string;
  partial?: string;
  error?: string;
  question?: { text: string; choices: string[] };
  approvals?: AppApproval[];
  background?: number;
}

export interface ReadHow extends CallHow {
  /** The `cursor` of the read before: only what came after it. */
  since?: number;
  waitSeconds: number;
  /** What ends the wait: the agent at rest, or anything new at all. */
  until: "answer" | "news";
  /** The event stream's own rows instead of lines. */
  events: boolean;
}

export interface AskHow extends SendHow {
  /** The id the app calls it by, where it keeps ids of its own. */
  conversation: unknown;
}

export interface SendHow extends CallHow {
  waitSeconds: number;
  /** The message's files, as the app gave them (`given-files.ts`). */
  files: unknown;
}

type At = { agentId: string; chatId: string };

const NOT_HERE = "There is no such conversation. conversations_list has the ones this app started.";
const NO_FILE = "There is no such file in this conversation. Its answers name the ones the agent sent, in `files`.";
const NOT_TAKEN = "The message did not reach the agent. Send it again.";
const NO_ID = "`conversation` is an id of your own, 8 to 64 letters, digits, `-` or `_`. Leave it out and the conversation is a new one.";
/** An id an app makes up for a conversation: longer than the words a model fills an optional field with. */
const OWN_ID = /^[A-Za-z0-9_-]{8,64}$/;
const LONGEST_MESSAGE = 100_000;
/** How many calls of one connection wait at a time; one more is answered at once. */
const MOST_WAITS = 16;
/** Rows come in bursts: what they changed is looked at once for each. */
const GATHER_MS = 100;
const LOOK_MS = 1_000;
/** How long a stop waits for the turn to close, so that its answer says what became of it. */
const STOP_MS = 3_000;
const LINES_A_READ = 50;
const ROWS_A_READ = 200;

const sessionOf = ({ agentId, chatId }: At): string => sessionIdFor({ agentId, gatewayId: APP_GATEWAY_ID, chatId });

const idOf = (conversation: unknown): string => (typeof conversation === "string" ? conversation.trim() : "");

/** The chat an id stands for: one this connection was given, or one its app calls so itself. Null for any other. */
function chatOf(token: McpToken, conversation: unknown): string | null {
  const id = idOf(conversation);
  const connection = connectionOf(id);
  if (connection) return connection === token.id ? id : null;
  return OWN_ID.test(id) ? appChatCalled(token.id, id) : null;
}

export class AppConversations {
  /** The calls that wait now: whose each is, and in which conversation. */
  private readonly waits = new Set<{ connection: string; chatId: string }>();
  /** The questions each connection was told of, while they are asked: each ends a wait once. */
  private readonly told = new Map<string, Set<string>>();
  private readonly links = new FileLinks();

  constructor(private readonly from: ConversationSources) {}

  /** The agents the connection may ask: what each is for, and what it does now. */
  agents(token: McpToken): CallResult {
    return answered({
      agents: agentsOf(token, this.from.agents).map((id) => {
        const { activity, unavailable } = this.from.work.status(id);
        return { agent: id, about: this.from.work.about(id), state: activity, ...(unavailable ? { unavailable } : {}) };
      }),
    });
  }

  /** A new conversation with one agent, begun with this message; or the one the app calls by an id of its own. */
  async ask(token: McpToken, agent: unknown, message: unknown, how: AskHow): Promise<CallResult> {
    const agents = agentsOf(token, this.from.agents);
    const agentId = agentNamed(agents, agent, this.from.agents);
    if (!agentId) return refused(`This app may ask ${agents.join(", ") || "no agent"}.`);
    const at = this.begun(token, agentId, how.conversation);
    return "refused" in at ? refused(at.refused) : await this.write(token, at, message, how);
  }

  /** One more message in a conversation of the app's: read by the turn at work, or a turn of its own. */
  async send(token: McpToken, conversation: unknown, message: unknown, how: SendHow): Promise<CallResult> {
    const at = this.find(token, conversation);
    return at ? await this.write(token, at, message, how) : refused(NOT_HERE);
  }

  async read(token: McpToken, conversation: unknown, how: ReadHow): Promise<CallResult> {
    const at = this.find(token, conversation);
    if (!at) return refused(NOT_HERE);
    // A cursor from before the database was put back from a copy points past its end: read from the beginning.
    const since = how.since !== undefined && how.since > this.from.events.latest() ? 0 : how.since;
    const after = since ?? this.from.events.latest();
    const kinds = how.events ? PROGRAM_ROWS : LINE_ROWS;
    const news = () => this.from.events.list({ gatewayId: APP_GATEWAY_ID, chatId: at.chatId, since: after, kinds, limit: 1 }).length > 0;
    const before = this.standing(at).state;
    await this.wait(token, at, how, () => {
      const now = this.standing(at);
      // A message nobody took ends with no row at all: how the conversation stands is news as well.
      if (how.until === "news") return news() || now.state !== before;
      // At rest with work of its own still going on in the background: only an answer not read yet is worth a return.
      return atRest(now) && (!now.background || since === undefined || news());
    }, how.events ? after : undefined);
    const { turns, ...page } = this.page(at, since, how.events);
    return answered({ ...this.tell(token, at, how.address, since === undefined ? [] : turns), ...page });
  }

  /** One file the agent sent, handed over itself: for a model to see, where its link would only be opened elsewhere. */
  async open(token: McpToken, conversation: unknown, file: unknown, address: string): Promise<CallResult> {
    const at = this.find(token, conversation);
    if (!at) return refused(NOT_HERE);
    const named = namedFile(file);
    const kept = named && this.sentIn(at, named.turn, named.at);
    if (!kept) return refused(NO_FILE);
    const link = this.linkTo(token, address, named.turn, named.at);
    const { part, cut } = await handedOver(kept, link);
    const note = !cut ? {} : { note: part ? "This is its beginning. All of it is behind its link." : "It is too large to be handed over here. Its link opens it." };
    return { ...answered({ conversation: at.chatId, file: fileId(named.turn, named.at), name: kept.name, type: kept.type, bytes: kept.size, link, ...note }), ...(part ? { part } : {}) };
  }

  /** The file a link opens, for as long as the connection it was given to could read it itself. */
  linked(ticket: string, connection: (id: string) => McpToken | null): (KeptFile & { token: McpToken; conversation: string }) | null {
    const named = this.links.read(ticket);
    const token = named && connection(named.connection);
    const at = token && can(token, "agents") ? this.find(token, this.from.turns.get(named.turn)?.chatId) : null;
    const kept = at && this.sentIn(at, named!.turn, named!.at);
    return kept ? { ...kept, token: token!, conversation: at.chatId } : null;
  }

  async stop(token: McpToken, conversation: unknown, signal: AbortSignal): Promise<CallResult> {
    const at = this.find(token, conversation);
    if (!at) return refused(NOT_HERE);
    const stopped = this.from.work.stop(at.agentId, at.chatId);
    if (stopped) await this.until(at.chatId, () => atRest(this.standing(at)), STOP_MS, signal);
    const { state } = this.standing(at);
    return answered({ conversation: at.chatId, agent: at.agentId, stopped, state });
  }

  /** The app's own conversations, the newest first. */
  list(token: McpToken, limit: number): CallResult {
    const person = this.personOf(token);
    const agents = agentsOf(token, this.from.agents);
    const rows = person ? this.from.sessions.list({ gateway: APP_GATEWAY_ID, chatPrefix: appChats(token.id), openedBy: person.ids, limit }) : [];
    return answered({
      conversations: rows
        .filter((row) => agents.includes(row.agentId))
        .map((row) => {
          const { state } = this.standing(row);
          const about = row.title ?? this.from.turns.titles(row.id).get(row.id);
          return { conversation: row.chatId, agent: row.agentId, state, ...(about ? { about: about.replace(/\s+/g, " ").trim().slice(0, 120) } : {}), updated: new Date(row.updatedAt).toISOString() };
        }),
    });
  }

  /** What a connection is told when a turn in a conversation of its ended, or a question came up in one. */
  news(token: McpToken, happened: Happened): News | null {
    if (happened.kind === "mission" || !isAppChat(happened.at)) return null;
    const at = this.find(token, happened.at.chatId);
    if (!at) return null;
    const name = this.from.agents.get(at.agentId)?.config.displayName || at.agentId;
    if (happened.kind === "question") {
      const asked = this.asked(at).find(({ id }) => id === happened.id);
      return asked ? { level: "notice", data: { event: "approval", text: `${name} waits for its owner's yes.`, approval: { ...approvalAsked(asked), conversation: at.chatId } } } : null;
    }
    const turn = this.from.turns.get(happened.turn);
    // A helper's turn, or an asked agent's, ends in the chat it works for and answers nobody there.
    if (!turn || isDelegated(turn.cause)) return null;
    const { state: ended, question } = endOf(turn);
    // How the conversation stands, which is at work again where one more message waited behind that turn.
    const { conversation, agent, state } = this.standing(at);
    return { level: ended === "done" ? "info" : "warning", data: { event: "conversation", text: `${name} ${question ? "asks something back" : ENDED[ended]}.`, conversation, agent, state } };
  }

  /** Whether a call of the connection's waits in that conversation now: it ends with whatever comes of it. */
  awaited(token: McpToken, { chatId }: Place): boolean {
    return [...this.waits].some((one) => one.connection === token.id && one.chatId === chatId);
  }

  /** Where a message to one agent begins a conversation, or goes on with the one its app calls so. */
  private begun(token: McpToken, agentId: string, called: unknown): At | { refused: string } {
    if (called === undefined || called === null || called === "") return { agentId, chatId: newAppChat(token.id) };
    const there = this.find(token, called);
    if (there) return there.agentId === agentId ? there : { refused: `That conversation is with ${there.agentId}. Begin another for ${agentId}.` };
    // An id Nouride gave names a conversation or nothing: none is begun under one.
    if (connectionOf(idOf(called))) return { refused: NOT_HERE };
    const chatId = chatOf(token, called);
    if (!chatId) return { refused: NO_ID };
    // Begun there for another person, or with an agent the app has no more: not this message's to go on with.
    return this.from.sessions.openerOfChat(APP_GATEWAY_ID, chatId) ? { refused: NOT_HERE } : { agentId, chatId };
  }

  private personOf(token: McpToken): AppPerson | null {
    return appPerson(this.from.people(), token);
  }

  /** The conversation an id names, where it is this app's, its person's, and with an agent it still has. */
  private find(token: McpToken, conversation: unknown): At | null {
    const chatId = chatOf(token, conversation);
    if (!chatId) return null;
    const person = this.personOf(token);
    const row = person && this.from.sessions.list({ gateway: APP_GATEWAY_ID, chatId, openedBy: person.ids, limit: 1 })[0];
    return row && agentsOf(token, this.from.agents).includes(row.agentId) ? { agentId: row.agentId, chatId } : null;
  }

  private async write(token: McpToken, at: At, message: unknown, how: SendHow): Promise<CallResult> {
    const text = typeof message === "string" ? message.trim() : "";
    if (text.length > LONGEST_MESSAGE) return refused(`That message is too long: at most ${LONGEST_MESSAGE} characters.`);
    const given = filesGiven(how.files, this.from.files.maxBytes());
    if ("refused" in given) return refused(given.refused);
    letGoOf(how.files);
    // A picture alone says something, as it does in a chat.
    if (!text && given.files.length === 0) return refused("`message` is what to say to the agent.");
    const person = this.personOf(token);
    if (!person) return refused(NO_PERSON);
    // Said before it is sent, for nobody would answer it; and counted before anything is fetched for it.
    const no = this.from.door.refusal(token.id, person, at.agentId, { answers: true });
    if (no) return refused(no);
    const brought = await this.from.files.take(given.files, how.signal);
    if ("refused" in brought) return refused(brought.refused);

    // Its opener before its first message: what is asked in it goes to that person's own chat from the first call on.
    this.from.sessions.keepOpened({ ...at, gatewayId: APP_GATEWAY_ID }, person.id);
    const cursor = this.from.events.latest();
    if (!this.from.work.dispatch({ ...at, person: { id: person.id, name: person.name }, app: appNameOf(token), text, files: brought.files })) return refused(NOT_TAKEN);
    await this.wait(token, at, how, () => atRest(this.standing(at)));
    // The cursor from before the message, so a read after this one has every step of the answer to it.
    return answered({ ...this.tell(token, at, how.address), cursor });
  }

  private standing(at: At): Standing {
    return this.look(at).now;
  }

  /**
   * What stands in a conversation now, from its newest turn, its inbox and the questions asked in it; and the turn that
   * speaks of: none while a message waits for its own, for the one before answered another.
   */
  private look(at: At): { now: Standing; turn?: TurnRecord } {
    const base = { conversation: at.chatId, agent: at.agentId };
    const turn = this.from.turns.latestForSession(sessionOf(at));
    if (turn?.status === "running" || this.from.work.open(at.chatId)) {
      const approvals = this.asked(at).map(approvalAsked);
      const running = turn?.status === "running" ? turn : undefined;
      const now: Standing = {
        ...base,
        state: approvals.length > 0 ? "waiting_for_approval" : "working",
        ...(running?.reply ? { partial: running.reply } : {}),
        ...(approvals.length > 0 ? { approvals } : {}),
      };
      return { now, ...(running ? { turn: running } : {}) };
    }
    const background = this.from.work.background(at.agentId, at.chatId);
    const beside = background > 0 ? { background } : {};
    // Nothing is at work, and the newest message came after the last turn ended: it never had one. An older answer is
    // not given as if it were that message's.
    const newest = this.from.work.newestAt(at.chatId);
    if (!turn || (newest !== null && (turn.endedAt ?? turn.startedAt) < newest)) {
      return { now: { ...base, state: "failed", error: (newest !== null ? this.from.work.dropped(at.chatId, newest) : null) ?? NOT_TAKEN, ...beside } };
    }
    return { now: { ...base, ...endOf(turn), ...beside }, turn };
  }

  /** The questions waiting for the person that were asked in this conversation. */
  private asked(at: At): ApprovalRequest[] {
    return this.from.approvals().filter((request) => isAppChat({ gatewayId: request.gateway }) && request.chatId === at.chatId);
  }

  /**
   * What stands now, for this connection to be told, with the files of the answer and of the turns before it that it is
   * told of too: a question in it ends no wait of its again.
   */
  private tell(token: McpToken, at: At, address: string, before: readonly string[] = []): Standing & { files?: AnswerFile[] } {
    const { now, turn } = this.look(at);
    if (now.approvals) {
      const pending = new Set(this.from.approvals().map((request) => request.id));
      const known = [...(this.told.get(token.id) ?? [])].filter((id) => pending.has(id));
      this.told.set(token.id, new Set([...known, ...now.approvals.map((one) => one.id)]));
    }
    const person = this.personOf(token);
    const files = [...new Set([...before, ...(turn ? [turn.id] : [])])].flatMap((id) => {
      const sent = this.from.turns.get(id);
      return sent ? filesOf(sent, { link: (place) => this.linkTo(token, address, id, place), page: (file) => (person ? this.from.files.page(person, file) : null) }) : [];
    });
    return files.length > 0 ? { ...now, files } : now;
  }

  /** A file a turn of that conversation sent, or null: another conversation's is not there for this one. */
  private sentIn(at: At, turn: string, place: number): KeptFile | null {
    const sent = this.from.turns.get(turn);
    return sent?.sessionId === sessionOf(at) ? keptFile(sent, place) : null;
  }

  private linkTo(token: McpToken, address: string, turn: string, at: number): string {
    return `${address}?file=${this.links.ticket({ connection: token.id, turn, at })}`;
  }

  /** The steps after `since`, a page at a time; with none, the newest turn's. `turns`: whose they are. */
  private page(at: At, since: number | undefined, events: boolean): { steps: StepLine[] | ProgramRow[]; turns: string[]; cursor: number; more?: true } {
    const kinds = events ? PROGRAM_ROWS : LINE_ROWS;
    const limit = events ? ROWS_A_READ : LINES_A_READ;
    const newest = this.from.turns.latestForSession(sessionOf(at));
    // Read before the rows: one written in between is in the next read, rather than in none.
    const latest = this.from.events.latest();
    const read =
      since === undefined
        ? newest
          ? this.from.events.list({ turnId: newest.id, kinds, limit, newest: true })
          : []
        : this.from.events.list({ gatewayId: APP_GATEWAY_ID, chatId: at.chatId, since, kinds, limit: limit + 1 });
    const cut = since !== undefined && read.length > limit;
    const rows = cut ? read.slice(0, limit) : read;
    // A helper's turn, or an asked agent's, runs in the chat it works for and is no turn of its conversation.
    const own = new Map<string, TurnRecord>();
    for (const id of new Set(rows.map((row) => row.turnId))) {
      const turn = id === null ? null : this.from.turns.get(id);
      if (turn && !isDelegated(turn.cause)) own.set(turn.id, turn);
    }
    const mine = rows.flatMap((row) => {
      const turn = own.get(row.turnId ?? "");
      return turn ? [whole(row, turn)] : [];
    });
    const turns = [...own.keys()];
    return { steps: events ? maskedAnswers(rowsOf(mine), (row) => this.answerBefore(row), this.from.masker) : linesOf(mine, newest?.id), turns, cursor: cut ? rows.at(-1)!.seq : latest, ...(cut ? { more: true as const } : {}) };
  }

  /** A turn's answer as the rows before this one left it. */
  private answerBefore({ turnId, seq }: ProgramRow): string {
    let answer = "";
    for (let since = 0; ; ) {
      const rows = this.from.events.list({ turnId: turnId!, kinds: ["reply"], since, limit: 1_000 }).filter((row) => row.seq < seq);
      if (rows.length === 0) return answer;
      for (const { from, text } of rows.map(written)) answer = answer.slice(0, from) + text;
      since = rows.at(-1)!.seq;
    }
  }

  /**
   * Wait until `enough`, a question this connection was not told of, or the time asked for: at most the config's. The
   * client hears what goes on meanwhile, where it asked to (`CallHow.say`); `rowsAfter`, the rows since then too.
   */
  private async wait(token: McpToken, at: At, how: CallHow & { waitSeconds: number }, enough: () => boolean, rowsAfter?: number): Promise<void> {
    // Told of a question by this call, waiting for it or not.
    this.from.work.watched();
    const ms = Math.min(how.waitSeconds, this.from.maxWaitSeconds()) * 1_000;
    if (ms <= 0 || [...this.waits].filter((one) => one.connection === token.id).length >= MOST_WAITS) return;
    const untold = () => this.asked(at).some((request) => !this.told.get(token.id)?.has(request.id));
    const meanwhile = how.say && this.telling(at, how.say, rowsAfter);
    const mine = { connection: token.id, chatId: at.chatId };
    this.waits.add(mine);
    try {
      await this.until(at.chatId, () => enough() || untold(), ms, how.signal, meanwhile);
    } finally {
      this.waits.delete(mine);
    }
  }

  /**
   * What a waiting call tells its client, at each look: the step the agent is at once it is another one, and a program
   * the rows since `after`, a page at a time. Its answer has those again, so one that lost some on the way misses nothing.
   */
  private telling(at: At, say: Say, after: number | undefined): () => void {
    let said: string | null = null;
    let heard = after;
    return () => {
      if (heard !== undefined) {
        const page = this.page(at, heard, true);
        heard = page.cursor;
        if (page.steps.length > 0) say(undefined, page.steps);
      }
      const now = this.doing(at);
      if (now && now !== said) say((said = now));
    };
  }

  /** What the agent is at, in a line: that it waits for a yes, or the step it began last. Null before its first. */
  private doing(at: At): string | null {
    const { now, turn } = this.look(at);
    if (now.approvals) return WAITS_FOR_A_YES;
    const steps = turn ? linesOf(this.from.events.list({ turnId: turn.id, kinds: LINE_ROWS, limit: LINES_A_READ, newest: true }), turn.id) : [];
    return steps.findLast(({ kind }) => kind !== "tool_done")?.text ?? null;
  }

  /** Resolves once `ended`, the time is over or the client is gone. Looked at as rows come, and each second. */
  private async until(chatId: string, ended: () => boolean, ms: number, signal: AbortSignal, meanwhile?: () => void): Promise<void> {
    if (signal.aborted || ended()) return;
    await new Promise<void>((resolve) => {
      let soon: ReturnType<typeof setTimeout> | undefined;
      const stop = contained(log, "could not end a wait", () => {
        unsubscribe();
        clearInterval(every);
        clearTimeout(over);
        clearTimeout(soon);
        signal.removeEventListener("abort", stop);
        resolve();
      });
      const look = contained(log, "could not look at a conversation an app waits on", () => {
        soon = undefined;
        this.from.work.watched();
        if (ended()) stop();
        else meanwhile?.();
      });
      const unsubscribe = this.from.events.subscribe({ gatewayId: APP_GATEWAY_ID, chatId }, () => {
        soon ??= setTimeout(look, GATHER_MS);
      });
      const every = setInterval(look, LOOK_MS);
      const over = setTimeout(stop, ms);
      signal.addEventListener("abort", stop, { once: true });
    });
  }
}

type Ended = Exclude<ConversationState, "working" | "waiting_for_approval">;

/** A turn's end, as an app that listens is told it. */
const ENDED: Record<Ended, string> = {
  done: "is done",
  failed: "could not finish",
  stopped: "was stopped",
  interrupted: "was cut off before it finished",
};

const atRest = (now: Standing): boolean => now.state !== "working" && now.state !== "waiting_for_approval";

/** How a turn that ended left its conversation. */
function endOf(turn: TurnRecord): Pick<Standing, "reply" | "error" | "question"> & { state: Ended } {
  const said = turn.reply ? { reply: turn.reply } : {};
  switch (turn.status) {
    case "cancelled":
      return { state: "stopped", ...said };
    case "interrupted":
      return { state: "interrupted", ...said, error: turn.error ?? "It was cut off before it finished. Write to it again to go on." };
    case "failed":
      return { state: "failed", ...said, error: turn.error ?? "It failed." };
    default:
      return { state: "done", reply: turn.reply, ...(turn.question ? { question: turn.question } : {}) };
  }
}
