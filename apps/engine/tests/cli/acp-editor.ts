/** An editor for the tests of `nouride acp`: the protocol's own client on one side, the adapter on the other, over any door. */

import { AcpClient, type AcpServer, type ContentBlock, type PermissionOutcome, type RequestPermissionParams, type SessionUpdate, type StopReason } from "@nouride/acp";
import type { Door } from "../../../cli/src/acp/door.ts";
import { serveAcp } from "../../../cli/src/commands/acp.ts";

/** A line takes a turn of the event loop to the other side, as one through a pipe does. */
const later = (fn: () => void) => void setTimeout(fn, 0);
export const text = (words: string): ContentBlock => ({ type: "text", text: words });

export interface Editor {
  client: AcpClient;
  /** What a session opened again told, and whatever came outside a prompt. */
  told: SessionUpdate[];
  /** The questions put to the person at the editor. */
  asked: RequestPermissionParams[];
  /** What the newest prompt was shown so far. */
  shown: SessionUpdate[];
  /** What the adapter has been told, by its method. */
  heard: (string | undefined)[];
  /** A prompt, and what the editor was shown until it was answered. */
  prompt: (session: string, ...blocks: (ContentBlock | string)[]) => Promise<{ ended: StopReason; shown: SessionUpdate[] }>;
}

export interface EditorOptions {
  /** What the person at the editor answers a question; closed without an answer where none is given. */
  answer?: (request: RequestPermissionParams) => PermissionOutcome | Promise<PermissionOutcome>;
}

export function editor(door: Door, { answer: theirs }: EditorOptions = {}): Editor {
  const told: SessionUpdate[] = [];
  const asked: RequestPermissionParams[] = [];
  const heard: Editor["heard"] = [];
  let adapter!: AcpServer;
  const client = new AcpClient({
    transport: { send: (line) => later(() => (adapter.receive(line), heard.push((JSON.parse(line) as { method?: string }).method))) },
    clientInfo: { name: "zed", version: "0.201.0" },
    permission: async (request) => (asked.push(request), await (theirs?.(request) ?? { outcome: "cancelled" })),
    unclaimed: (_session, update) => void told.push(update),
  });
  adapter = serveAcp({ door, version: "0.0.0", send: (line) => later(() => client.receive(line)) });
  const made: Editor = {
    client,
    told,
    asked,
    heard,
    shown: [],
    prompt: async (session, ...blocks) => {
      const shown: SessionUpdate[] = (made.shown = []);
      const ended = await client.prompt(session, blocks.map((block) => (typeof block === "string" ? text(block) : block)), (update) => void shown.push(update));
      return { ended, shown };
    },
  };
  return made;
}

/** What an editor has for an answer in the end: its chunks put together. */
export const answer = (shown: readonly SessionUpdate[]): string => shown.map((update) => (update.sessionUpdate === "agent_message_chunk" && update.content.type === "text" ? update.content.text : "")).join("");

/** A session as an editor draws it: who said what, a tool by its id and how it went, a picture by its type. */
export function drawn(shown: readonly SessionUpdate[]): string[] {
  const lines: string[] = [];
  let last = "";
  for (const update of shown) {
    const kind = update.sessionUpdate;
    const said = kind === "agent_message_chunk" || kind === "user_message_chunk" ? (kind === "user_message_chunk" ? "person: " : "agent: ") : "";
    if (said && "content" in update && update.content && "type" in update.content && update.content.type === "text") {
      if (last === kind && kind === "agent_message_chunk") lines.push(`${lines.pop()}${update.content.text}`);
      else lines.push(`${said}${update.content.text}`);
    } else if (said && "content" in update && update.content && "mimeType" in update.content) lines.push(`${said}<${update.content.mimeType}>`);
    else if (kind === "tool_call") lines.push(`${update.toolCallId} begins`);
    else if (kind === "tool_call_update" && update.status) lines.push(`${update.toolCallId} ${update.status}`);
    last = kind;
  }
  return lines;
}
