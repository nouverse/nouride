/**
 * The events of a conversation (`/events/stream`), and those of the one a page opens on, asked for as the page opens.
 *
 * A stream names its conversation's chat, which a page knows from the transcript: it was opened last, once the first
 * message was drawn. Where this device keeps the conversation (`device-copy.ts`) its chat is known before anything is
 * drawn, so its stream is asked for with the page's first answers, and the conversation takes it over as it is drawn
 * (`use-event-stream.ts`), with whatever it has said by then.
 */

import type { QueryClient } from "@tanstack/react-query";
import type { Transcript } from "@nouride/wire";
import { api } from "./api";
import { transcriptKey, type ChatPlace } from "./chat-parts";

/**
 * Whose events a conversation is kept current by. A room's stream names its gateway, as a one-to-one conversation's
 * does: a chat id alone is that chat on every connection.
 */
export const streamOf = (roomChatId: string | undefined, transcript: Transcript | undefined) => ({
  chatId: roomChatId ?? transcript?.session?.chatId,
  gatewayId: roomChatId ? transcript?.room?.gatewayId : transcript?.session?.gatewayId,
});

/** A stream, and the frames it has said that nobody has heard. */
interface Opened {
  source: EventSource;
  said: string[];
}

/** The one opened with the page, until the conversation is drawn. */
let early: (Opened & { url: string }) | null = null;

/** Nobody has drawn its conversation by then: closed, or it would hold one of the few connections a browser gives a host. */
const UNTAKEN_MS = 10_000;

/** Asked for as the page opens on a conversation this device keeps. Of one it does not, the chat is not known yet. */
export function openStream(queryClient: QueryClient, place: ChatPlace): void {
  const { chatId, gatewayId } = streamOf(place.roomChatId, queryClient.getQueryData<Transcript>(transcriptKey(place)));
  // As for a stream opened later: not in a tab nobody looks at (`use-event-stream.ts`).
  if (!chatId || !gatewayId || typeof EventSource === "undefined" || document.visibilityState === "hidden") return;
  const url = api.eventStreamUrl({ chatId, gatewayId });
  const mine = { url, source: new EventSource(url), said: [] as string[] };
  mine.source.onmessage = (event) => void mine.said.push(event.data as string);
  early = mine;
  // Taken over by then, it is no longer this one's to close.
  const close = () => void (early === mine && takeStream());
  setTimeout(close, UNTAKEN_MS);
  window.addEventListener("pagehide", close, { once: true });
  document.addEventListener("visibilitychange", close, { once: true });
}

/** The stream opened with the page, where it is this one and was not refused. Any other is closed, and there is none. */
function takeStream(url?: string): Opened | null {
  const had = early;
  early = null;
  if (had?.url === url && had?.source.readyState !== EventSource.CLOSED) return had;
  had?.source.close();
  return null;
}

/** The stream at this address: the one opened with the page, once, else a new one. */
export const streamAt = (url: string): Opened => takeStream(url) ?? { source: new EventSource(url), said: [] };
