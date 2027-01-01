/**
 * One request for everything a page of Chats reads as it opens (`GET /chat/open`).
 *
 * Each read is a round trip, and an open made sixteen: from away the conversation waited for the slowest of them, six at
 * a time. They are asked for together here, before the page is drawn, each with the mark of what the page holds of it
 * (`answers.ts`). The reads themselves stay where they are, and each finds its answer on its way.
 *
 * Where the daemon does not answer at all, each of them fails as it would have by itself. Where it answers with anything
 * else than an open (one older than the route, in the minutes of an update), each asks for its own.
 */

import type { QueryClient } from "@tanstack/react-query";
import type { ChatOpenPayload } from "@nouride/wire";
import { askedSince, bringAnswer, followAnswers, heldAnswer, holdAnswer, type Brought, type HeldAnswer } from "./answers";
import { ApiError, control, notAnswering, request } from "./api.client";
import { AROUND, askedOf, placeAt, WHO, type AskedPart, type ChatPlace } from "./chat-parts";
import { openStream } from "./chat-stream";
import { fillFromDevice, toAsk } from "./device-copy";
import { keepOf } from "./device-store";
import { lastSession } from "./last-session";

const open = (place: ChatPlace, since: string): Promise<ChatOpenPayload> => {
  const which = place.roomChatId ? `room=${encodeURIComponent(place.roomChatId)}&` : place.sessionId ? `session=${encodeURIComponent(place.sessionId)}&` : "";
  return request<ChatOpenPayload>(`${control}/chat/open?${which}since=${since}`);
};

/** What an open says of one part: what the page holds, as the daemon says it is the same; what came; or nothing. */
function said({ same, parts }: Partial<ChatOpenPayload>, { name, path }: AskedPart, had: HeldAnswer | undefined): Brought | null {
  if (had && same?.includes(name)) {
    holdAnswer(path, had.data, had.mark);
    return { status: 200, data: had.data };
  }
  const part = parts?.[name];
  if (!part) return null;
  if (part.status === 200) holdAnswer(path, part.data, part.mark);
  return part;
}

function ask(place: ChatPlace, parts: readonly AskedPart[]): void {
  followAnswers(parts.map(({ path }) => path));
  const had = new Map(parts.map((part) => [part, heldAnswer(part.path)]));
  const askedAt = Date.now();
  const answered = open(place, parts.map((part) => [part.name, had.get(part)?.mark].filter(Boolean).join(".")).join(",")).catch((error: unknown) => {
    if (error instanceof ApiError && (notAnswering(error.status) || error.status === 401)) throw error;
    return {};
  });
  for (const part of parts) bringAnswer(part.path, answered.then((payload) => said(payload, part, had.get(part))), askedAt);
  const keepEpoch = ({ epoch }: Partial<ChatOpenPayload>) => void (epoch && keepOf({ epoch }));
  answered.then(keepEpoch, () => {});
}

/**
 * As the page itself opens, on Chats, once what this device keeps is on it: all that it reads, and its conversation's
 * events. Here and below, not where nobody was signed in here last: who is comes first then, and the sign-in page reads
 * nothing of this.
 */
export function openWithPage(pathname: string, queryClient: QueryClient): void {
  const place = placeAt(pathname);
  const session = lastSession();
  if (!place || !session) return;
  const around = AROUND.filter((part) => !part.operators || session.principal.role !== "viewer");
  ask(place, [...WHO, ...around, ...askedOf(place)]);
  openStream(queryClient, place);
}

/** A conversation gone to: what this device keeps of it is put on the page, and the rest is asked for at once. */
export async function openChat(place: ChatPlace): Promise<void> {
  await fillFromDevice([place], { frame: true });
  const parts = askedOf(place);
  // Not where the page's own opening asks for it already, nor where it is on the page and only something beside it is opened.
  if (parts[0] && lastSession() && askedSince(parts[0].path) === undefined && toAsk(place)) ask(place, parts);
}
