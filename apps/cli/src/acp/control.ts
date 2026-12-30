/**
 * An editor's conversations with this machine's daemon, reached as every command reaches it: its control API, with its
 * token, so whoever runs this is an admin of it.
 *
 * A session is a conversation on the local connection, chat `acp-<uuid>`; a prompt is `POST /message`, which answers
 * once the agent is done. What the turn does is read off the chat's event stream meanwhile, and what the stream had not
 * brought by the answer is read after it. The editor's files and terminal are not borrowed: the agent works in its own
 * folders. It is told which one the editor has open. Where that is not one of its own it asks for it, as for any folder
 * it needs, so a chat app that opens its sessions in a folder of the app's is answered all the same.
 */

import { AcpError, INTERNAL_ERROR, INVALID_PARAMS, type PermissionOption, type SessionChannel } from "@nouride/acp";
import type { ApprovalsResponse, Client, MessageResponse, StatusResponse, TurnInspection } from "@nouride/cli-kit";
import { askedAtEveryLevel } from "@nouride/policy";
import { resolve } from "@nouride/runtime";
import { adminOnly, askedAbout, asksInWords, LOCAL_GATEWAY_ID, writtenOut } from "@nouride/shared";
import type { UploadedFile } from "@nouride/wire";
import { readFrames } from "../commands/events.ts";
import { type Asking, callAsked, type Door, notFound, type Prompt, trouble, waitsForYou } from "./door.ts";
import { seen } from "../seen.ts";
import { messageOf, type PromptFile } from "./prompt.ts";
import { DRAWN, type Picture, type Row, type SentFile, Telling } from "./telling.ts";
import type { WaitingCall } from "./updates.ts";

/** What of the daemon's client this needs: none of it ends the process. */
export type Daemon = Pick<Client, "baseUrl" | "softGet" | "softPost" | "open">;

/**
 * How often a running prompt asks for the pending approvals. The local connection counts as someone to ask only while
 * something polls them (`tools/reachability.ts`, a 30-second window): without it, every call that needs a person was
 * refused "nobody to ask" in an editor on a box with no chat connected — found running it against a sandbox daemon.
 */
const WATCH_MS = 10_000;
/** A prompt called off is stopped again this often until it is answered: its turn may not have begun at the first. */
const STOP_MS = 1_000;
const REOPEN_MS = 1_000;
const PAGE = 500;
/** A picture past this is a link and no more. */
const MOST_PICTURE = 3 * 1024 * 1024;

interface Place {
  /** The one the app has open, its agent's or not. */
  folder: string;
  /** All those its agent works in. */
  folders: readonly string[];
  /** Where its person opens the dashboard: a browser that is signed in at one address is not at another. */
  site: string;
}

interface Session extends Place {
  telling: Telling;
  /** The one that answers it; the orchestrator where none was named. */
  agent?: string;
}

export function controlDoor({ daemon, agent }: { daemon: Daemon; agent?: string }): Door {
  const sessions = new Map<string, Session>();

  const standing = (): Promise<StatusResponse> => daemon.softGet<StatusResponse>("/status");

  /** The folder a session is in, and its agent's. Where none is named that is the orchestrator, which answers the local connection then. */
  function placeOf(status: StatusResponse, cwd: string, named?: string): Place {
    const id = named ?? status.orchestrator;
    const found = status.agents.find((entry) => entry.id === id);
    if (!found) throw new AcpError(INVALID_PARAMS, named ? `no agent "${named}" on this daemon` : "this daemon has no orchestrator to answer the editor: run nouride acp --agent <id>");
    return { folder: resolve(cwd), folders: [...(found.ownFolders ?? []), ...found.workspaceRoots.map((root) => root.path)].map((path) => resolve(path)), site: siteOf(status) };
  }

  const siteOf = ({ publicUrl }: StatusResponse): string => publicUrl ?? daemon.baseUrl;

  const events = (chat: string, more: Record<string, string>): string => new URLSearchParams({ chat, gateway: LOCAL_GATEWAY_ID, ...more }).toString();

  /** The rows after `since`, a page at a time. */
  async function* pages(chat: string, since: number): AsyncGenerator<(Row & { agentId: string | null })[]> {
    for (;;) {
      const page = await daemon.softGet<{ events: (Row & { agentId: string | null })[]; next: number }>(`/events?${events(chat, { since: String(since), limit: String(PAGE) })}`);
      if (page.events.length === 0) return;
      yield page.events;
      since = page.next;
    }
  }

  /** A row with all its turn's record has of it: a long text whole, the question it ended on, and the files it sent. */
  async function whole(row: Row, site: string): Promise<{ row: Row; files: SentFile[] }> {
    const { kind, turnId, data } = row;
    if (kind !== "turn" || !turnId || (data.phase === "start" && data.truncated !== true)) return { row, files: [] };
    const kept = (await daemon.softGet<TurnInspection>(`/turns/${turnId}`).catch(() => null))?.turn;
    if (!kept) return { row, files: [] };
    const { prompt, reply, question } = kept;
    return { row: { ...row, data: { ...data, prompt, reply, ...(question ? { question } : {}) } }, files: sent(kept, site) };
  }

  function sent({ id: turn, sessionId, attachments = [] }: TurnInspection["turn"], site: string): SentFile[] {
    return attachments.flatMap((file, at): SentFile[] => {
      if (file.direction !== "out") return [];
      const path = `/sessions/${encodeURIComponent(sessionId)}/turns/${turn}/files/${at}`;
      return [
        {
          id: `${turn}.${at}`,
          turn,
          name: file.name,
          ...(file.caption ? { said: file.caption } : {}),
          ...(file.path ? { link: `${site}/api/control${path}` } : {}),
          ...(file.page ? { page: `${site}/dashboard${file.page}` } : {}),
          ...(file.path && DRAWN.has(file.mimeType) && (file.bytes ?? 0) <= MOST_PICTURE ? { picture: () => picture(path, file.mimeType) } : {}),
        },
      ];
    });
  }

  /** What is in a picture; null for one that is there no more, which its link says too. */
  async function picture(path: string, mimeType: string): Promise<Picture | null> {
    const body = await daemon.open(path).catch(() => null);
    return body && { data: Buffer.from(await new Response(body).arrayBuffer()).toString("base64"), mimeType };
  }

  async function uploaded(files: PromptFile[]): Promise<{ path: string; mimeType: string; filename: string }[]> {
    if (files.length === 0) return [];
    const form = new FormData();
    for (const { name, type, bytes } of files) form.append("files", new File([bytes as Uint8Array<ArrayBuffer>], name, { type }));
    const kept = await daemon.softPost<{ files: UploadedFile[] }>("/chat/upload", form);
    return kept.files.map(({ path, name, mimeType }) => ({ path, mimeType, filename: name }));
  }

  /**
   * Put a parked call to the person at the editor, with Nouride's decisions as their options: it keeps no standing no.
   * Never what every level of approvals asks a person, or only an admin answers: an app may be set to say yes to all it
   * is asked, with nobody reading it, as a connected one may (`mcp-server/approval-asked.ts`). They answer it elsewhere.
   */
  async function askEditor(waiting: WaitingCall, here: Telling, channel: SessionChannel): Promise<void> {
    const listed = await daemon.softGet<ApprovalsResponse>("/approvals").catch(() => null);
    const request = listed?.pending.find((entry) => entry.id === waiting.approvalId);
    // Answered in the meantime, on the dashboard or in a chat.
    if (listed && !request) return;
    const asked: Asking = { tool: request?.tool ?? waiting.name ?? "a tool", what: request ? askedAbout(request) : "", ...(request?.reason && asksInWords(request) ? { question: request.reason } : {}) };
    // One that could not be looked at may be such a one.
    if (!request || adminOnly(request) || askedAtEveryLevel(request.hardlineClass)) return await here.aside(waitsForYou(asked, "Answer it on the dashboard, or with `nouride approvals`."), channel);
    const options: PermissionOption[] = [
      { optionId: "allow-once", name: "Allow once", kind: "allow_once" },
      // Offered only where it would remember something: an always on a call that cannot be granted runs once.
      ...(request.grantable ? [{ optionId: "allow-always", name: "Always allow", kind: "allow_always" as const }] : []),
      { optionId: "deny", name: "Deny", kind: "reject_once" },
    ];
    const why = request.reason ? { content: [{ type: "content" as const, content: { type: "text" as const, text: writtenOut(request.reason) } }] } : {};
    const outcome = await channel.requestPermission({ toolCallId: waiting.callId ?? waiting.approvalId, title: callAsked(asked), rawInput: seen(request.params), ...why }, options);
    // Closed without an answer, or the prompt ended: left pending, it expires as a denial.
    if (outcome.outcome === "selected" && options.some(({ optionId }) => optionId === outcome.optionId)) await daemon.softPost(`/approvals/${waiting.approvalId}/${outcome.optionId}`);
  }

  return {
    async open(session, cwd) {
      sessions.set(session, { telling: new Telling(), ...placeOf(await standing(), cwd, agent), ...(agent ? { agent } : {}) });
    },

    async again(session, cwd, channel) {
      const told: Row[] = [];
      const files: SentFile[] = [];
      const status = await standing();
      let its: string | null | undefined;
      for await (const page of pages(session, 0)) {
        for (const one of await Promise.all(page.map((row) => whole(row, siteOf(status))))) {
          told.push(one.row);
          files.push(...one.files);
        }
        // Whose turn it began with; one that agent handed to another is a turn of theirs.
        its ??= page.find(({ kind, data }) => kind === "turn" && data.phase === "start" && data.via === undefined)?.agentId;
      }
      if (told.length === 0) throw notFound(session);
      its ??= agent;
      if (agent && its && its !== agent) throw notFound(session, { its, asked: agent });
      const place = placeOf(status, cwd, its);
      const here = new Telling();
      sessions.set(session, { telling: here, ...place, ...(its ? { agent: its } : {}) });
      await here.history(told, channel, files);
    },

    async prompt({ session, blocks, channel, signal }: Prompt) {
      const { telling: here, folder, folders, site, agent: its } = sessions.get(session)!;
      const named = its ? { agent: its } : {};
      const { text, files } = await messageOf(blocks, { folders });
      const attachments = await uploaded(files);
      const { latest } = await daemon.softGet<{ latest: number }>(`/events?${events(session, { limit: "1" })}`);
      signal.throwIfAborted();
      here.asked(latest);
      const take = async (row: Row): Promise<void> => {
        const told = await whole(row, site);
        for (const waiting of await here.rows([told.row], channel, told.files)) void askEditor(waiting, here, channel).catch(trouble);
      };

      const over = [repeated(() => daemon.softGet("/approvals"), WATCH_MS)];
      // The route the dashboard's Stop uses.
      const stop = (): void => void over.push(repeated(() => daemon.softPost("/stop", { chatId: session, gateway: LOCAL_GATEWAY_ID, ...named }), STOP_MS));
      signal.addEventListener("abort", stop, { once: true });
      const stream = following(() => daemon.open(`/events/stream?${events(session, { since: String(here.seen ?? 0) })}`), take);
      let answer: MessageResponse;
      try {
        answer = await daemon.softPost<MessageResponse>("/message", { text, chatId: session, openFolder: folder, ...named, ...(attachments.length > 0 ? { attachments } : {}) }, { wait: true });
      } finally {
        signal.removeEventListener("abort", stop);
        for (const end of over) end();
        await stream.stop();
      }
      for await (const page of pages(session, here.seen ?? 0)) for (const row of page) await take(row);

      const end = here.ended && here.ended.seq > latest ? here.ended : null;
      // What came back holds every message this chat was sent, those told of as rows among them: it is told only where
      // the message had no turn and was no command, so that no row says why.
      if (!end && answer.replies.length > 0) await here.aside(answer.replies.join("\n\n"), channel);
      if (!answer.answered && answer.note) await here.aside(answer.note, channel);
      if (end?.status === "cancelled" || end?.status === "interrupted") return "cancelled";
      if (end?.status === "failed" && !end.reply) throw new AcpError(INTERNAL_ERROR, end.error ?? "the turn failed");
      return "end_turn";
    },
  };
}

/** The rows of a stream as they come, until stopped. One that drops is opened again: `open` asks from where it was. */
function following(open: () => Promise<ReadableStream<Uint8Array>>, take: (row: Row) => Promise<void>): { stop(): Promise<void> } {
  let stopped = false;
  let reader: { cancel(): Promise<void> } | null = null;
  let wake = (): void => {};
  const run = async (): Promise<void> => {
    while (!stopped) {
      try {
        const opened = (await open()).getReader();
        reader = opened;
        // Through a reader of its own, which `stop` can end: the parser holds the response locked.
        const read = new ReadableStream<Uint8Array>({ pull: async (into) => { const { done, value } = await opened.read(); if (done) into.close(); else into.enqueue(value); }, cancel: () => opened.cancel() });
        if (stopped) return void (await opened.cancel());
        for await (const { row } of readFrames(read)) {
          if (row) await take(row);
          if (stopped) return;
        }
      } catch (err) {
        // Refused rather than dropped: asking again would ask the same for the rest of the turn.
        const { status = 0 } = err as { status?: number };
        if (stopped || (status >= 400 && status < 500)) return;
      }
      if (!stopped) await new Promise<void>((over) => { wake = over; setTimeout(over, REOPEN_MS); });
    }
  };
  const ran = run().catch(trouble);
  return {
    stop: async () => {
      stopped = true;
      wake();
      await reader?.cancel().catch(() => {});
      await ran;
    },
  };
}

/** Asked now and every `ms` after, until ended. One that fails is the next one's to ask. */
function repeated(ask: () => Promise<unknown>, ms: number): () => void {
  const once = (): void => void ask().catch(() => {});
  once();
  const timer = setInterval(() => {
    try {
      once();
    } catch {
      // A request that could not even be made.
    }
  }, ms);
  return () => clearInterval(timer);
}
