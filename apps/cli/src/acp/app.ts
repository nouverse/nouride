/**
 * An editor's conversations in a Nouride anywhere, with the key of an app connected there (`docs/SPEC.md` §7.7): held
 * for that connection's person, with its agents, under its permissions.
 *
 * A session is a conversation the connection calls by the session's own id, so an editor finds it again after a restart
 * of either side. What an agent does is read as it does it, and read again from where it was after a line that dropped:
 * the work goes on without anybody reading it.
 */

import { AcpError, INTERNAL_ERROR, INVALID_PARAMS, type PermissionOption, type SessionChannel, type StopReason } from "@nouride/acp";
import { type AppLine, Lost, Refused } from "./app-line.ts";
import { type Door, notFound, type Prompt, trouble } from "./door.ts";
import { fenced, messageOf } from "./prompt.ts";
import { DRAWN, type Row, type SentFile, Telling } from "./telling.ts";
import type { WaitingCall } from "./updates.ts";

/** A question an agent put to the person, as an app is told it. */
interface Asked {
  id: string;
  tool: string;
  what?: string;
  why?: string;
  only_they_answer?: true;
}

/** How a conversation stands, as `conversation_read` answers a program. */
interface Standing {
  agent: string;
  state: "working" | "waiting_for_approval" | "done" | "failed" | "stopped" | "interrupted";
  reply?: string;
  error?: string;
  approvals?: Asked[];
  background?: number;
  files?: { file: string; name: string; type: string; said?: string; link?: string; page?: string }[];
  steps: Row[];
  cursor: number;
  more?: true;
}

interface Session {
  /** The one that answers it. */
  agent?: string;
  telling: Telling;
  /** The calls that wait for a yes, as their rows had them, and the questions put to the person already. */
  waiting: Map<string, WaitingCall>;
  asked: Set<string>;
  /** How much was at work in the background when it was last said. */
  background: number;
}

/** How long this waits for what, in milliseconds. */
export interface Patience {
  /** One read, for the agent; it is asked again after it. Within what a proxy leaves a quiet request open. */
  read: number;
  /** Work that was cut off, to be taken up again. */
  takenUp: number;
  /** A line that dropped: as long as Nouride may take to start anew. */
  lost: number;
  /** Between two reads, where the first came back at once. */
  pause: number;
}
const PATIENCE: Patience = { read: 30_000, takenUp: 3_000, lost: 120_000, pause: 1_000 };

/** A yes for one call, or a no: an app may never give a standing one. */
const OPTIONS: PermissionOption[] = [
  { optionId: "allow", name: "Allow once", kind: "allow_once" },
  { optionId: "deny", name: "Deny", kind: "reject_once" },
];

const atRest = ({ state }: Standing): boolean => state !== "working" && state !== "waiting_for_approval";
const pause = (ms: number): Promise<void> => new Promise((wake) => setTimeout(wake, ms));

/** `agent`: the one asked for on the command line; the connection's first where none was. */
export function appDoor({ line, agent: wanted, patience }: { line: AppLine; agent?: string; patience?: Partial<Patience> }): Door {
  const waits: Patience = { ...PATIENCE, ...patience };
  const sessions = new Map<string, Session>();
  const begun = (agent?: string): Session => ({ ...(agent ? { agent } : {}), telling: new Telling(), waiting: new Map(), asked: new Set(), background: 0 });

  /** The agent a new conversation is with, asked for at once: an editor shows why there is none before anything is typed. */
  async function agentAsked(): Promise<string> {
    const { data } = await line.call<{ agents: { agent: string }[] }>("agents_list", {});
    const agents = data.agents.map(({ agent }) => agent);
    if (wanted && !agents.includes(wanted)) throw new AcpError(INVALID_PARAMS, `This key may not ask ${wanted}. It may ask ${agents.join(", ") || "no agent"}.`);
    const agent = wanted ?? agents[0];
    if (!agent) throw new AcpError(INVALID_PARAMS, "This key may ask no agent. Choose one for it on Nouride's Connected apps page.");
    return agent;
  }

  const sent = (session: string, files: Standing["files"] = []): SentFile[] =>
    files.map(({ file, name, type, said, link, page }) => ({
      id: file,
      turn: file.slice(0, file.lastIndexOf(".")),
      name,
      ...(said ? { said } : {}),
      ...(link ? { link } : {}),
      ...(page ? { page } : {}),
      // One that cannot be had is still told of, by its name and its link.
      ...(link && DRAWN.has(type) ? { picture: async () => (await line.call("conversation_read", { conversation: session, file }).catch(() => null))?.pictures[0] ?? null } : {}),
    }));

  /** One look at a conversation, with all that is new in it told. */
  async function read(session: string, here: Session, channel: SessionChannel, { waitMs, ...how }: { waitMs: number; until?: "news" }, signal?: AbortSignal): Promise<Standing> {
    const tell = async (rows: Row[], files: SentFile[] = []): Promise<void> => {
      for (const call of await here.telling.rows(rows, channel, files)) here.waiting.set(call.approvalId, call);
    };
    // As they come, and in the answer again: whatever was lost on the way is told then.
    const hear = (rows: unknown[]): void => void tell(rows as Row[]).catch(trouble);
    const { data } = await line.call<Standing>("conversation_read", { conversation: session, since: here.telling.seen ?? 0, events: true, wait: waitMs / 1_000, ...how }, { hear, ...(signal ? { signal } : {}) });
    await tell(data.steps, sent(session, data.files));
    here.telling.seen = Math.max(here.telling.seen ?? 0, data.cursor);
    for (const asked of data.approvals ?? []) {
      if (here.asked.has(asked.id)) continue;
      here.asked.add(asked.id);
      // Not waited for: the agent goes on as soon as anybody answers, wherever they do.
      void ask(asked, here, channel).catch(trouble);
    }
    return data;
  }

  /** Everything that comes of a message, told as it comes, until the agent is at rest or was stopped. */
  async function follow(session: string, here: Session, channel: SessionChannel, signal: AbortSignal): Promise<Standing> {
    let lostAt: number | null = null;
    for (let more = false; ; ) {
      const calledOff = signal.aborted;
      const began = Date.now();
      try {
        // Each time round: a message sent the moment before may begin its turn only now.
        if (calledOff) await line.call("conversation_stop", { conversation: session });
        const now = await read(session, here, channel, { waitMs: more ? 0 : calledOff ? waits.pause : waits.read }, calledOff ? undefined : signal);
        lostAt = null;
        more = now.more === true;
        if (atRest(now) && !more) return now;
      } catch (err) {
        if (signal.aborted && !calledOff) continue;
        if (calledOff || !(err instanceof Lost)) throw err;
        lostAt ??= began;
        if (Date.now() - lostAt > waits.lost) throw err;
      }
      // Answered sooner than asked, or not at all: a daemon that holds no call open, and a line that is down.
      if (!more && Date.now() - began < waits.pause) await pause(waits.pause);
    }
  }

  /** Put a question to the person at the editor where this key may answer for them; otherwise say where they answer it. */
  async function ask({ id, tool, what, why, only_they_answer: theirs }: Asked, here: Session, channel: SessionChannel): Promise<void> {
    if (theirs || !(await line.tools()).includes("approval_answer")) {
      return await here.telling.aside(`Waiting for your yes in Nouride, to use ${tool}.${what ? `\n\n${fenced(what)}\n\n` : " "}Answer it in your chat there, or on the dashboard.`, channel);
    }
    const toolCallId = here.waiting.get(id)?.callId ?? id;
    const outcome = await channel.requestPermission({ toolCallId, title: what ? `${tool}: ${what}` : tool, ...(why ? { content: [{ type: "content", content: { type: "text", text: why } }] } : {}) }, OPTIONS);
    // Closed without an answer: it is asked in Nouride too, and waits there.
    if (outcome.outcome === "selected") await line.call("approval_answer", { approval: id, answer: outcome.optionId });
  }

  async function ending(now: Standing, here: Session, channel: SessionChannel): Promise<StopReason> {
    switch (now.state) {
      case "failed":
        // A turn that failed said so in its answer; a message that never had one is told of here alone.
        if (!now.reply) throw new AcpError(INTERNAL_ERROR, now.error ?? "The message was not answered.");
        return "end_turn";
      case "stopped":
        return "cancelled";
      case "interrupted":
        if (now.error) await here.telling.aside(now.error, channel);
        return "cancelled";
      default: {
        const { background = 0 } = now;
        if (background > here.background) await here.telling.aside("Work goes on in the background. What comes of it is shown here with your next message.", channel);
        here.background = background;
        return "end_turn";
      }
    }
  }

  return {
    from: (editor) => line.from(editor),

    async open(session) {
      const here = begun(await agentAsked());
      // From its beginning: also what comes of a message whose taking was not heard of, for the line dropped just then.
      here.telling.seen = 0;
      sessions.set(session, here);
    },

    async again(session, _cwd, channel) {
      await agentAsked();
      const rows: Row[] = [];
      const files: SentFile[] = [];
      let now: Standing | undefined;
      do {
        try {
          ({ data: now } = await line.call<Standing>("conversation_read", { conversation: session, since: now?.cursor ?? 0, events: true }));
        } catch (err) {
          throw err instanceof Refused ? notFound(session) : err;
        }
        if (wanted && now.agent !== wanted) throw notFound(session, { its: now.agent, asked: wanted });
        rows.push(...now.steps);
        files.push(...sent(session, now.files));
      } while (now.more);
      const here = begun(now.agent);
      sessions.set(session, here);
      await here.telling.history(rows, channel, files);
    },

    async prompt({ session, blocks, channel, signal }: Prompt) {
      const here = sessions.get(session) ?? begun();
      sessions.set(session, here);
      here.agent ??= await agentAsked();
      const { text, files } = await messageOf(blocks, { folders: null });
      signal.throwIfAborted();
      // Once, whatever becomes of the line: asked again, it could be a second message.
      const { data } = await line.call<{ cursor: number }>("agent_ask", {
        agent: here.agent,
        conversation: session,
        message: text,
        files: files.map(({ name, type, bytes }) => ({ name, type, data: Buffer.from(bytes).toString("base64") })),
        wait: 0,
      });
      here.telling.asked(data.cursor);
      for (;;) {
        const now = await follow(session, here, channel, signal);
        if (!signal.aborted && (now.state === "interrupted" || now.state === "stopped")) {
          // Cut off by a restart, or by its own clock: where the work is taken up again, that is a moment later.
          const next = await read(session, here, channel, { waitMs: waits.takenUp, until: "news" }, signal);
          if (next.steps.length > 0 || !atRest(next)) continue;
        }
        return await ending(now, here, channel);
      }
    },
  };
}
