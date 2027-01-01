/**
 * The chat over what is open full screen (`PageChat`): which of its four states it is in, kept by this browser,
 * and, while it is closed, whether something came in it the person has not seen.
 *
 * - floating: a panel at the foot of the window over the page, the default from a tablet's width;
 * - minimized: the field alone where the panel stood, the agent's answer in a line over it;
 * - expanded: a column docked on the side of the window the panel stood nearer, a sheet the height of a phone's screen;
 * - closed: nothing over the page, and a chat button on the page's bar.
 *
 * On a phone a page never opens with the chat floating: kept floating, it opens minimized, as a floating panel took
 * half a short phone's window and the page under the bar showed its first lines only. Expanded and closed are kept as
 * they are, and the panel floats again once the person opens it.
 */

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useKept } from "@/commons/hooks/use-kept";
import { useWide } from "@/commons/hooks/use-wide";
import { api } from "@/commons/lib/api";
import { askedHere } from "@/commons/lib/asked-here";

export type PageChatState = "floating" | "minimized" | "expanded" | "closed";

/** Where this browser keeps the state: one for every page, as the place along the foot is one (`foot-place.ts`). */
const PAGE_CHAT_KEY = "nouride-page-chat";
const STATES: readonly PageChatState[] = ["floating", "minimized", "expanded", "closed"];
const isState = (value: unknown): value is PageChatState => STATES.includes(value as PageChatState);

export function usePageChatState(): [PageChatState, (next: PageChatState) => void] {
  const wide = useWide();
  const [kept, keep] = useKept<PageChatState>(PAGE_CHAT_KEY, "floating", isState);
  const [chosen, setChosen] = useState(false);
  const shown = !wide && !chosen && kept === "floating" ? "minimized" : kept;
  return [
    shown,
    (next) => {
      setChosen(true);
      keep(next);
    },
  ];
}

/** How often a closed chat asks whether its conversation moved: often enough to say so while the person looks. */
const CLOSED_MS = 5_000;
/** How often a page asks whether its conversation's turn still works, for its Edit words. */
const RUNNING_MS = 3_000;

/**
 * Whether a turn of the page's conversation is at work now: its Edit words waits for it. A coding CLI's turn kept going
 * minutes after the page showed its first change, and wrote the page again over what the person had just saved.
 */
export function useTurnRunning(from: string, watching: boolean): boolean {
  const live = useQuery({ queryKey: ["page-chat-live", from, "running"], queryFn: () => api.live(from, 0), enabled: watching && from !== "", refetchInterval: watching ? RUNNING_MS : false, retry: false });
  const turn = live.data?.turn;
  return watching && Boolean(turn) && turn!.endedAt === undefined;
}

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
  const inChat = watching && turn ? (approvals.data?.pending ?? []).filter((request) => request.chatId === turn.chatId) : [];
  // The turn says its chat and not its connection, which the conversation's record does: read once a request is in that chat.
  const record = useQuery({ queryKey: ["transcript", from], queryFn: () => api.transcript(from), enabled: inChat.length > 0, retry: false });
  if (!watching || !turn) return null;
  if (!record.isLoading && inChat.some((request) => askedHere(request, turn.chatId, record.data?.session?.gatewayId))) return "waits";
  return turn.endedAt !== undefined && turn.endedAt > since ? "ended" : null;
}
