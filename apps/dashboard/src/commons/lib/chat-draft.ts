/**
 * A message put in a conversation's box by a button beside it (an artifact's Share), for the person to read, change
 * and send: never sent from here, as the dashboard's Ask buttons put theirs in the floating chat (`floating-chat.ts`).
 * Share sent its ask at once, and the person had no say in its words. Kept by the conversation's id until a box of
 * that conversation takes it (`useDraft`): beside the page on Chats, or over it full screen, wherever it is drawn.
 */

import { useCallback, useSyncExternalStore } from "react";

const drafts = new Map<string, string>();
const listeners = new Set<() => void>();

function changed(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Put `text` in the box of conversation `sessionId`, in place of what it held, once it is drawn. */
export function putInChat(sessionId: string, text: string): void {
  drafts.set(sessionId, text);
  changed();
}

/** What a box of this conversation is to take, and how it lets go of it: `Conversation`'s `draft`. */
export function useChatDraft(sessionId: string | undefined): { text: string | undefined; onTaken: () => void } {
  const text = useSyncExternalStore(subscribe, () => (sessionId ? drafts.get(sessionId) : undefined), () => undefined);
  const onTaken = useCallback(() => {
    if (sessionId && drafts.delete(sessionId)) changed();
  }, [sessionId]);
  return { text, onTaken };
}
