/**
 * The chat over an artifact's page full screen (`PageChat`): which of its four states it is in, kept by this browser,
 * and, while it is closed, whether something came in it the person has not seen.
 *
 * - floating: a panel at the foot of the window over the page, the default;
 * - minimized: the field alone where the panel stood, the agent's answer in a line over it;
 * - expanded: a column docked on the side of the window the panel stood nearer, a sheet the height of a phone's screen;
 * - closed: nothing over the page, and a chat button on the page's bar.
 */

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useKept } from "@/commons/hooks/use-kept";
import { api } from "@/commons/lib/api";

export type PageChatState = "floating" | "minimized" | "expanded" | "closed";

/** Where this browser keeps the state: one for every page, as the place along the foot is one (`foot-place.ts`). */
const PAGE_CHAT_KEY = "nouride-page-chat";
const STATES: readonly PageChatState[] = ["floating", "minimized", "expanded", "closed"];
const isState = (value: unknown): value is PageChatState => STATES.includes(value as PageChatState);

export function usePageChatState(): [PageChatState, (next: PageChatState) => void] {
  return useKept<PageChatState>(PAGE_CHAT_KEY, "floating", isState);
}

/** How often a closed chat asks whether its conversation moved: often enough to say so while the person looks. */
const CLOSED_MS = 5_000;

/**
 * What the chat button on the bar says while the chat is closed: the agent waits for a yes in that conversation
 * (`waits`), or a turn of it ended since the chat was closed (`ended`), or nothing. Read only while it is closed: open,
 * the conversation itself is drawn and says both.
 */
export function useUnseen(from: string, closed: boolean): "waits" | "ended" | null {
  // Since when: set as the chat closes, while it is drawn closed, so an answer read before it closed is no dot.
  const [since, setSince] = useState<number | null>(() => (closed ? Date.now() : null));
  if (closed && since === null) setSince(Date.now());
  if (!closed && since !== null) setSince(null);
  const watching = closed && since !== null;
  const live = useQuery({ queryKey: ["page-chat-live", from, since], queryFn: () => api.live(from, 0), enabled: watching, refetchInterval: watching ? CLOSED_MS : false, retry: false });
  const approvals = useQuery({ queryKey: ["approvals"], queryFn: api.approvals, enabled: watching, refetchInterval: watching ? CLOSED_MS : false, retry: false });
  const turn = live.data?.turn;
  if (!watching || !turn) return null;
  if ((approvals.data?.pending ?? []).some((request) => request.chatId === turn.chatId)) return "waits";
  return turn.endedAt !== undefined && turn.endedAt > since ? "ended" : null;
}
