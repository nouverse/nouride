/**
 * What is said goes into memory's archive as it is said (`memory-messages.store.ts`).
 *
 * The pipeline calls `said` where a message is said: a person's as it arrives (in a group as the room log keeps it, in
 * a direct chat once they are let in), an agent's answer as its turn ends, an asked agent's in the chat it was asked
 * from, a message an agent sends into another chat in that chat. Kept whole, never shortened.
 *
 * Left out, as memory has always left them out of its conversations: an open agent's chats (`public.ts`), a scheduled
 * job's own chat and a mission's, whose work is filed from its report. A write that fails is logged, never thrown: a
 * message is answered whether or not memory kept it.
 */

import { createLogger, placeOfMessage, type ChatType } from "@nouride/shared";
import { localTime } from "@/commons/clock.ts";
import { isMissionChat } from "@/modules/missions/gateway.ts";
import { memoryChatKey } from "./access.ts";
import type { MemoryMessagesPort } from "./memory-messages.store.ts";
import { ftsDoc } from "./terms.ts";

const log = createLogger("memory.archive");

/** A scheduled job's own chat (`cron/scheduler.ts`). */
const JOB_CHAT = /^cron:/;

/** One message, as the place that said it knows it. */
export interface Said {
  gatewayId: string;
  chatId: string;
  chatType: ChatType;
  at: number;
  /** What wrote it, once: `messageSource`, `turnSource`, … Written again under the same source, it is kept once. */
  source: string;
  text: string;
  by: { agent: string } | { person: string; name?: string };
  /** The agent it is said with: a direct chat's, or the one that asked. Nothing of an open agent's is kept. */
  with?: string;
  /** A person passed it on from another chat (`MessageEnvelope.forwarded`): a transcript names the line so. */
  forwarded?: boolean;
}

/** A person's message, by the platform's id for it in the chat the platform has it in: one source whichever of a moved chat's ids it is filed under. */
export const messageSource = (gatewayId: string, chatId: string, messageId: string) => {
  const at = placeOfMessage(chatId, messageId);
  return `msg:${gatewayId}:${at.chatId}:${at.messageId}`;
};
/** What a turn said: its question where no message id names it (`prompt`), its answer (`reply`), a line on the way (`line:<n>`), an asked agent's answer (`ask`), a command's reply (`note`). */
export const turnSource = (turnId: string, part: "prompt" | "reply" | "ask" | "note" | `line:${number}`) => `turn:${turnId}:${part}`;
/** A message an agent sent into a chat: `send`'s call, a scheduled job's delivery. */
export const sentSource = (id: string) => `sent:${id}`;

export interface ArchiveDeps {
  store: MemoryMessagesPort;
  timeZone: () => string;
  publicAgent?: (agentId: string) => boolean;
}

export function createArchive(deps: ArchiveDeps) {
  const open = (agentId: string | undefined) => agentId !== undefined && deps.publicAgent?.(agentId) === true;
  return {
    /** Keep one message. Its row id, or null when it was not kept: kept already, left out, or failed. */
    said(message: Said): number | null {
      if (!message.text.trim()) return null;
      if (JOB_CHAT.test(message.chatId) || isMissionChat(message)) return null;
      if (("agent" in message.by && open(message.by.agent)) || open(message.with)) return null;
      try {
        return deps.store.append(
          {
            chat: memoryChatKey(message.gatewayId, message.chatId),
            gateway: message.gatewayId,
            kind: message.chatType === "dm" ? "dm" : "group",
            day: localTime(message.at, deps.timeZone()).day,
            at: message.at,
            sender: "agent" in message.by ? message.by.agent : message.by.person,
            agent: "agent" in message.by,
            ...("person" in message.by && message.by.name ? { name: message.by.name } : {}),
            text: message.text,
            source: message.source,
            ...(message.forwarded ? { forwarded: true } : {}),
          },
          ftsDoc({ body: message.text }),
        );
      } catch (err) {
        log.warn("a message could not be kept in memory's archive", { source: message.source, error: String(err) });
        return null;
      }
    },

    /** A message said again in other words: a person's edit. Whether one was kept under `source`. */
    revised(source: string, text: string): boolean {
      try {
        return deps.store.revise(source, text, ftsDoc({ body: text }));
      } catch (err) {
        log.warn("an edit could not be kept in memory's archive", { source, error: String(err) });
        return false;
      }
    },
  };
}

export type Archive = ReturnType<typeof createArchive>;
