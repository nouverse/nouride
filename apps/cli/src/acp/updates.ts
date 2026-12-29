/**
 * A conversation's event rows as an editor's ACP `session/update`s, for `nouride acp`. Pure: a row in,
 * what to send out — so the table is tested as a table, apart from any stream or editor.
 *
 * Paired by `callId`, never by order or name. What an agent writes arrives as `reply` rows, each an offset and the text
 * from there (`reply.from`): all it said in the turn, a word before a tool included. An editor takes chunks it appends,
 * so what extends what was sent is sent. The turn's own reply is the end of it, as a rule, and said already; an answer
 * the daemon rewrote under a part already sent is put right once, at the end. Each turn's answer is a text of its own,
 * and so is what this program adds to it (`aside`). A delegate's own turn — a helper in the background, an `ask_agent`
 * moved there — is no turn of this conversation, and is left out, as `nouride chat` leaves it out.
 */

import type { SessionUpdate, ToolKind } from "@nouride/acp";
import { SYSTEM_SENDER } from "@nouride/shared";

/** A row of the stream as read off it — any kind, a newer one included, whose `data` is read field by field. */
export interface EventRow {
  turnId: string | null;
  kind: string;
  data: Record<string, unknown>;
}

/** What a person said, where a row has it: at a turn's start, to one at work, or as a command. Empty where nobody did. */
export function askedIn({ kind, data }: EventRow): string {
  // What the daemon said to the agent itself, that its job is over or its mission ended, is no words of the person's.
  const begins = kind === "turn" && data.phase !== "end" && data.via === undefined && data.senderId !== SYSTEM_SENDER;
  const said = kind === "steer" ? data.text : begins ? data.prompt : "";
  return typeof said === "string" ? said : "";
}

/** A tool as the protocol's coarser word, which an editor draws an icon by: by its name, or for a coding CLI's own by what it is like. */
const KINDS: Readonly<Record<string, ToolKind>> = {
  read: "read",
  read_image: "read",
  attachment_read: "read",
  search: "search",
  glob: "search",
  grep: "search",
  web_search: "search",
  memory: "search",
  write: "edit",
  edit: "edit",
  exec: "execute",
  session: "execute",
  web_fetch: "fetch",
};

/** A parked call the editor is asked about: the request it answers at `/approvals/:id/:decision`. */
export interface WaitingCall {
  approvalId: string;
  callId?: string;
  name?: string;
  text: string;
}

/** How a turn ended. `question`: what the agent asked back, with the answers it offered, instead of a reply. */
export interface TurnEnd {
  status: string;
  reply?: string;
  error?: string;
  question?: { text: string; choices: string[] };
}

export interface RowResult {
  updates: SessionUpdate[];
  waiting?: WaitingCall;
  ended?: TurnEnd;
}

const text = (value: string) => ({ type: "text" as const, text: value });

/** What one session's rows go through, from its first prompt to its last. A row that holds the beginning of a long text is given whole. */
export class TurnUpdates {
  /** The turn whose answer is being written, that answer as the daemon now has it, and how much of it the editor has. */
  private turnId: string | null = null;
  private answer = "";
  private sent = "";
  /** How the answer the editor is being given ends so far, and whether what comes next in it is a text of its own. */
  private tail = "";
  private apart = false;
  /** The turns a helper of this conversation has of its own: one may work on through the prompts after the one it is of. */
  private readonly delegated = new Set<string>();

  /** What comes from here on answers the editor's next prompt. */
  next(): void {
    this.tail = "";
    this.apart = false;
  }

  read(row: EventRow): RowResult {
    const { data } = row;
    if (row.turnId && this.delegated.has(row.turnId)) return { updates: [] };
    const said = typeof data.text === "string" ? data.text : "";
    switch (row.kind) {
      case "turn": {
        if (data.phase === "start" && row.turnId && typeof data.via === "string") this.delegated.add(row.turnId);
        if (data.phase === "start") return { updates: [] };
        // Its end; or a command, whose answer is in the one row it has.
        const ended: TurnEnd = {
          status: typeof data.status === "string" ? data.status : "done",
          ...(typeof data.reply === "string" ? { reply: data.reply } : {}),
          ...(typeof data.error === "string" ? { error: data.error } : {}),
          ...(data.question ? { question: data.question as NonNullable<TurnEnd["question"]> } : {}),
        };
        return { updates: [...this.finish(ended.reply ?? "", row.turnId, ended.status), ...(ended.question ? this.aside(listed(ended.question)) : [])], ended };
      }
      case "reply": {
        this.turn(row.turnId);
        const from = typeof data.from === "number" ? data.from : this.answer.length;
        this.answer = `${this.answer.slice(0, from)}${said}`;
        return { updates: this.extend() };
      }
      case "reasoning":
      case "note":
      case "retry":
      case "compact":
      case "steer_reply":
        // The daemon talking about the turn, not the agent acting.
        return { updates: said ? [{ sessionUpdate: "agent_thought_chunk", content: text(said) }] : [] };
      case "tool": {
        const callId = typeof data.callId === "string" ? data.callId : "";
        if (!callId) return { updates: [] };
        const name = typeof data.name === "string" ? data.name : "";
        const like = typeof data.like === "string" ? data.like : "";
        return { updates: [{ sessionUpdate: "tool_call", toolCallId: callId, title: said || name, kind: KINDS[name] ?? KINDS[like] ?? "other", status: "in_progress" }] };
      }
      case "audit": {
        const callId = typeof data.callId === "string" ? data.callId : "";
        return { updates: callId ? [{ sessionUpdate: "tool_call_update", toolCallId: callId, rawInput: data.args }] : [] };
      }
      case "tool_done": {
        const callId = typeof data.callId === "string" ? data.callId : "";
        if (!callId) return { updates: [] };
        return { updates: [{ sessionUpdate: "tool_call_update", toolCallId: callId, status: data.error === true ? "failed" : "completed", content: [{ type: "content", content: text(said) }] }] };
      }
      case "waiting":
        if (typeof data.approvalId !== "string") return { updates: [] };
        return {
          updates: [],
          waiting: {
            approvalId: data.approvalId,
            text: said,
            ...(typeof data.callId === "string" ? { callId: data.callId } : {}),
            ...(typeof data.name === "string" ? { name: data.name } : {}),
          },
        };
      default:
        return { updates: [] };
    }
  }

  /**
   * The answer as the turn ended with it — the end's `reply`, or what `/message` returned where no row told one. What the
   * editor lacks of it is sent; one that is not what was written is sent whole after it, marked, since an editor cannot
   * take back a chunk. A turn that did not get done ends on words about that, which correct nothing.
   */
  finish(reply: string, turnId: string | null = this.turnId, status = "done"): SessionUpdate[] {
    this.turn(turnId);
    // Nothing, or what was written already.
    if (bare(this.sent).endsWith(bare(reply))) return [];
    const had = begun(this.sent, reply);
    this.answer = had !== null ? `${this.sent.slice(0, had)}${reply}` : `${this.sent}\n\n${status === "done" ? "(corrected)\n" : ""}${reply}`;
    return this.extend();
  }

  /** Something the agent did not write, in its answer: a file it sent, a question that waits elsewhere. A paragraph of its own. */
  aside(said: string): SessionUpdate[] {
    this.apart = true;
    const update = this.say(said);
    this.apart = true;
    return update;
  }

  /** What comes next is this turn's: another one's answer is over. */
  private turn(turnId: string | null): void {
    if (turnId === this.turnId) return;
    this.apart = true;
    this.turnId = turnId;
    this.answer = this.sent = "";
  }

  private extend(): SessionUpdate[] {
    if (!this.answer.startsWith(this.sent) || this.answer.length === this.sent.length) return [];
    const chunk = this.answer.slice(this.sent.length);
    this.sent = this.answer;
    return this.say(chunk);
  }

  private say(chunk: string): SessionUpdate[] {
    const lines = /(?<!\n)\n*$/.exec(this.tail)![0].length + /^\n*/.exec(chunk)![0].length;
    const between = this.apart && this.tail ? "\n".repeat(Math.max(0, 2 - lines)) : "";
    this.apart = false;
    const said = `${between}${chunk}`;
    this.tail = `${this.tail}${said}`.slice(-2);
    return [{ sessionUpdate: "agent_message_chunk", content: text(said) }];
  }
}

/** A question with its answers numbered under it, as a chat without buttons has it: a number is answer enough. */
const listed = ({ text: asked, choices }: NonNullable<TurnEnd["question"]>): string => `${asked.trim()}\n\n${choices.map((choice, index) => `${index + 1}. ${choice}`).join("\n")}`;

/** A text without its spaces and line breaks: written with others of them, it is the same text. */
const bare = (value: string): string => value.replace(/\s+/g, "");

/** Where in what was sent the reply begins, as far as it was sent: at its start, or in a paragraph after it. Null: nowhere. */
function begun(sent: string, reply: string): number | null {
  const starts = [0, ...[...sent.matchAll(/\n\n/g)].map(({ index }) => index + 2)];
  return starts.find((at) => reply.startsWith(sent.slice(at))) ?? null;
}
