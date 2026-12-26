/**
 * Deleting the conversation open on the Chats page: the room when one is open, else the conversation. It refreshes the
 * list beside the chat, and leaves the page, since what was deleted was on screen.
 */

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/commons/lib/api";
import { forgetBox } from "@/commons/lib/chat-box";
import { refreshChatLists } from "@/commons/lib/chat-lists";
import { useWho } from "@/commons/lib/session";
import { useToast } from "@/commons/components/ui/toast";

export type RoomKind = "room" | "topic";

export interface OpenChat {
  /** Deletes what is on screen: the room when one is open, said as the `kind` it is, else the conversation. Nothing on a new chat. */
  deleteOnScreen: (kind?: RoomKind) => void;
  deleting: boolean;
}

export function useOpenChat(input: { sessionId?: string; roomChatId?: string; onLeave: () => void }): OpenChat {
  const queryClient = useQueryClient();
  const toast = useToast();
  const who = useWho();
  const { sessionId, roomChatId, onLeave } = input;

  const removeSession = useMutation({
    mutationFn: (id: string) => api.deleteSession(id),
    onSuccess: (_, id) => {
      forgetBox(who, { sessionId: id });
      refreshChatLists(queryClient);
      onLeave();
    },
    onError: (error: unknown) => toast.error("Could not delete the conversation", error),
  });

  /** A room takes its transcript, its events, its messages and every member's conversation in it. */
  const removeRoom = useMutation({
    mutationFn: ({ chatId }: { chatId: string; kind: RoomKind }) => api.deleteRoom(chatId),
    onSuccess: (result, { chatId, kind }) => {
      forgetBox(who, { roomChatId: chatId });
      refreshChatLists(queryClient);
      toast.success(kind === "topic" ? "Topic deleted" : "Room deleted", `${result.turns} answer(s) and every member's conversation here went with it.`);
      onLeave();
    },
    onError: (error: unknown, { kind }) => toast.error(`Could not delete the ${kind}`, error),
  });

  return {
    deleteOnScreen: (kind = "room") => {
      if (roomChatId) removeRoom.mutate({ chatId: roomChatId, kind });
      else if (sessionId) removeSession.mutate(sessionId);
    },
    deleting: removeSession.isPending || removeRoom.isPending,
  };
}
