/**
 * The lists a conversation is a row of (the chat list, an agent's History, the rooms) asked to catch up now rather than
 * at their next tick: a conversation just started has a row at once, and one just deleted has none.
 */

import type { QueryClient } from "@tanstack/react-query";

export function refreshChatLists(queryClient: QueryClient, deletedRoom?: string): void {
  void queryClient.invalidateQueries({ queryKey: ["chat-list"] });
  void queryClient.invalidateQueries({ queryKey: ["sessions"] });
  // A room just deleted is on screen until the page has left it: asked for again, it would only be not found.
  void queryClient.invalidateQueries({ queryKey: ["rooms"], predicate: ({ queryKey }) => queryKey[1] !== deletedRoom });
}
