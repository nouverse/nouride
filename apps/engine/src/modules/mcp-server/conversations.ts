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
import { rateLimiter, retryAfterSeconds, type RateLimiter } from "@nouride/rate-limit";
import type { EventsPort } from "@/modules/events/events.store.ts";
import { appChats, type AppMessage, connectionOf, newAppChat } from "@/modules/gateways/app.ts";
import { idsOf } from "@/modules/people/match.ts";
import type { SessionsPort } from "@/modules/sessions/sessions.store.ts";
import type { TurnRecord, TurnsPort } from "@/modules/turns/turns.store.ts";
import { appNameOf } from "./app-name.ts";
import { type AppApproval, approvalAsked } from "./approval-asked.ts";
import { LINE_ROWS, linesOf, PROGRAM_ROWS, type ProgramRow, rowsOf, type StepLine } from "./conversation-steps.ts";
import { agentsOf, type AgentSource, type CallResult, refused } from "./tool-group.ts";
import type { McpToken } from "./tokens.store.ts";

const log = createLogger("mcp-server.conversations");

/** What the pipeline does for an app (`boot/mcp-surface.ts`). */
export interface AgentWork {
  /** What an agent does now, and why it could not work where it cannot. */
  status(agentId: string): AgentStatus;
  /** Its name and what it is for, in one line. */
  about(agentId: string): string;
  /** Whether its list of who may write to it has this person. */
  takesFrom(agentId: string, senderId: string): boolean;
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
  sessions: Pick<SessionsPort, "list" | "keepOpened">;
  turns: Pick<TurnsPort, "get" | "latestForSession" | "titles">;
  events: Pick<EventsPort, "list" | "latest" | "subscribe">;
  approvals: () => readonly ApprovalRequest[];
  limits: () => { messagesPerMinute: number; maxWaitSeconds: number };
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

export interface ReadHow {
  /** The `cursor` of the read before: only what came after it. */
  since?: number;
  waitSeconds: number;
  /** What ends the wait: the agent at rest, or anything new at all. */
  until: "answer" | "news";
  /** The event stream's own rows instead of lines. */
  events: boolean;
  signal: AbortSignal;
}

type At = { agentId: string; chatId: string };
type Asker = { id: string; name: string; ids: string[] };

const NOT_HERE = "There is no such conversation. conversations_list has the ones this app started.";
const NOT_TAKEN = "The message did not reach the agent. Send it again.";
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

const answered = (data: Record<string, unknown>): CallResult => ({ text: JSON.stringify(data), isError: false, structured: data });
const sessionOf = ({ agentId, chatId }: At): string => sessionIdFor({ agentId, gatewayId: APP_GATEWAY_ID, chatId });

export class AppConversations {
  private perMinute: RateLimiter<"token"> | undefined;
  /** How many calls of each connection wait now. */
  private readonly waits = new Map<string, number>();
  /** The questions each connection was told of, while they are asked: each ends a wait once. */
  private readonly told = new Map<string, Set<string>>();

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

  /** A new conversation with one agent, begun with this message. */
  async ask(token: McpToken, agent: unknown, message: unknown, how: { waitSeconds: number; signal: AbortSignal }): Promise<CallResult> {
    const agentId = this.agentNamed(token, agent);
    if (!agentId) return refused(`This app may ask ${agentsOf(token, this.from.agents).join(", ") || "no agent"}.`);
    return await this.write(token, { agentId, chatId: newAppChat(token.id) }, message, how);
  }

  /** One more message in a conversation of the app's: read by the turn at work, or a turn of its own. */
  async send(token: McpToken, conversation: unknown, message: unknown, how: { waitSeconds: number; signal: AbortSignal }): Promise<CallResult> {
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
    });
    return answered({ ...this.tell(token, at), ...this.page(at, since, how.events) });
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

  /** The person the connection asks for, by an account of theirs: the dashboard's where they have one. */
  private personOf(token: McpToken): Asker | null {
    const person = this.from.people().find((one) => one.key === token.person);
    const ids = person ? idsOf(person) : [];
    const id = ids.find((one) => one.startsWith("web:")) ?? ids[0];
    return person && id ? { id, name: person.name, ids } : null;
  }

  /** One of the connection's agents, by its id or the name people call it by. */
  private agentNamed(token: McpToken, asked: unknown): string | undefined {
    const wanted = typeof asked === "string" ? asked.trim().toLowerCase() : "";
    const mine = agentsOf(token, this.from.agents);
    return mine.find((id) => id.toLowerCase() === wanted) ?? mine.find((id) => this.from.agents.get(id)?.config.displayName?.toLowerCase() === wanted);
  }

  /** The conversation an id names, where it is this app's, its person's, and with an agent it still has. */
  private find(token: McpToken, conversation: unknown): At | null {
    const chatId = typeof conversation === "string" ? conversation.trim() : "";
    if (connectionOf(chatId) !== token.id) return null;
    const person = this.personOf(token);
    const row = person && this.from.sessions.list({ gateway: APP_GATEWAY_ID, chatId, openedBy: person.ids, limit: 1 })[0];
    return row && agentsOf(token, this.from.agents).includes(row.agentId) ? { agentId: row.agentId, chatId } : null;
  }

  /** Why an agent would not take a message now, where it would not: said before it is sent, for nobody would answer it. */
  private refusal(token: McpToken, person: Asker, agentId: string): string | null {
    const name = this.from.agents.get(agentId)?.config.displayName || agentId;
    const { activity, unavailable } = this.from.work.status(agentId);
    if (unavailable) return `${name} cannot work now: ${unavailable}.`;
    if (activity === "asleep") return `${name} is asleep, and takes no work until a person wakes it.`;
    if (!this.from.work.takesFrom(agentId, person.id)) return `${name} does not take messages from ${person.name}.`;
    this.perMinute ??= rateLimiter([{ by: "token", limit: this.from.limits().messagesPerMinute, window: "1m" }]);
    const verdict = this.perMinute.check({ token: token.id });
    return verdict.ok ? null : `Too many messages in a minute from this app. Try again in ${retryAfterSeconds(verdict)} seconds.`;
  }

  private async write(token: McpToken, at: At, message: unknown, how: { waitSeconds: number; signal: AbortSignal }): Promise<CallResult> {
    const text = typeof message === "string" ? message.trim() : "";
    if (!text) return refused("`message` is what to say to the agent.");
    if (text.length > LONGEST_MESSAGE) return refused(`That message is too long: at most ${LONGEST_MESSAGE} characters.`);
    const person = this.personOf(token);
    if (!person) return refused("The person this app asks for has no account in Nouride any more. Connect the app again.");
    const no = this.refusal(token, person, at.agentId);
    if (no) return refused(no);

    // Its opener before its first message: what is asked in it goes to that person's own chat from the first call on.
    this.from.sessions.keepOpened({ ...at, gatewayId: APP_GATEWAY_ID }, person.id);
    const cursor = this.from.events.latest();
    if (!this.from.work.dispatch({ ...at, person: { id: person.id, name: person.name }, app: appNameOf(token), text })) return refused(NOT_TAKEN);
    await this.wait(token, at, how, () => atRest(this.standing(at)));
    // The cursor from before the message, so a read after this one has every step of the answer to it.
    return answered({ ...this.tell(token, at), cursor });
  }

  /** What stands in a conversation now, from its newest turn, its inbox and the questions asked in it. */
  private standing(at: At): Standing {
    const base = { conversation: at.chatId, agent: at.agentId };
    const turn = this.from.turns.latestForSession(sessionOf(at));
    if (turn?.status === "running" || this.from.work.open(at.chatId)) {
      const approvals = this.asked(at).map(approvalAsked);
      return {
        ...base,
        state: approvals.length > 0 ? "waiting_for_approval" : "working",
        ...(turn?.status === "running" && turn.reply ? { partial: turn.reply } : {}),
        ...(approvals.length > 0 ? { approvals } : {}),
      };
    }
    const background = this.from.work.background(at.agentId, at.chatId);
    const beside = background > 0 ? { background } : {};
    // Nothing is at work, and the newest message came after the last turn ended: it never had one. An older answer is
    // not given as if it were that message's.
    const newest = this.from.work.newestAt(at.chatId);
    if (!turn || (newest !== null && (turn.endedAt ?? turn.startedAt) < newest)) {
      return { ...base, state: "failed", error: (newest !== null ? this.from.work.dropped(at.chatId, newest) : null) ?? NOT_TAKEN, ...beside };
    }
    return { ...base, ...endOf(turn), ...beside };
  }

  /** The questions waiting for the person that were asked in this conversation. */
  private asked(at: At): ApprovalRequest[] {
    return this.from.approvals().filter((request) => isAppChat({ gatewayId: request.gateway }) && request.chatId === at.chatId);
  }

  /** What stands now, for this connection to be told: a question in it ends no wait of its again. */
  private tell(token: McpToken, at: At): Standing {
    const now = this.standing(at);
    if (now.approvals) {
      const pending = new Set(this.from.approvals().map((request) => request.id));
      const before = [...(this.told.get(token.id) ?? [])].filter((id) => pending.has(id));
      this.told.set(token.id, new Set([...before, ...now.approvals.map((one) => one.id)]));
    }
    return now;
  }

  /** The steps after `since`, a page at a time; with none, the newest turn's. */
  private page(at: At, since: number | undefined, events: boolean): { steps: StepLine[] | ProgramRow[]; cursor: number; more?: true } {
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
    const own = new Map<string, boolean>();
    const mine = rows.filter(({ turnId }) => {
      if (turnId === null) return false;
      if (!own.has(turnId)) own.set(turnId, !isDelegated(this.from.turns.get(turnId)?.cause));
      return own.get(turnId);
    });
    return { steps: events ? rowsOf(mine) : linesOf(mine, newest?.id), cursor: cut ? rows.at(-1)!.seq : latest, ...(cut ? { more: true as const } : {}) };
  }

  /** Wait until `enough`, a question this connection was not told of, or the time asked for: at most the config's. */
  private async wait(token: McpToken, at: At, how: { waitSeconds: number; signal: AbortSignal }, enough: () => boolean): Promise<void> {
    // Told of a question by this call, waiting for it or not.
    this.from.work.watched();
    const waiting = this.waits.get(token.id) ?? 0;
    const ms = Math.min(how.waitSeconds, this.from.limits().maxWaitSeconds) * 1_000;
    if (ms <= 0 || waiting >= MOST_WAITS) return;
    const untold = () => this.asked(at).some((request) => !this.told.get(token.id)?.has(request.id));
    this.waits.set(token.id, waiting + 1);
    try {
      await this.until(at.chatId, () => enough() || untold(), ms, how.signal);
    } finally {
      const left = (this.waits.get(token.id) ?? 1) - 1;
      if (left > 0) this.waits.set(token.id, left);
      else this.waits.delete(token.id);
    }
  }

  /** Resolves once `ended`, the time is over or the client is gone. Looked at as rows come, and each second. */
  private async until(chatId: string, ended: () => boolean, ms: number, signal: AbortSignal): Promise<void> {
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

const atRest = (now: Standing): boolean => now.state !== "working" && now.state !== "waiting_for_approval";

/** How a turn that ended left its conversation. */
function endOf(turn: TurnRecord): Pick<Standing, "state" | "reply" | "error" | "question"> {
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
