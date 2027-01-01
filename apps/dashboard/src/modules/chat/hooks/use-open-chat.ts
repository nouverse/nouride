/**
 * Deleting what is open on the Chats page: a conversation with one agent, or a room. It refreshes the list beside the
 * chat, and leaves the page, since what was deleted was on screen: a topic for the room it was made in, where its bar
 * goes back to, and anything else for Chats.
 */

import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { OpenRoom } from "@nouride/wire";
import { api } from "@/commons/lib/api";
import { forgetBox } from "@/commons/lib/chat-box";
import { refreshChatLists } from "@/commons/lib/chat-lists";
import { forgetChat } from "@/commons/lib/device-copy";
import { useWho } from "@/commons/lib/session";
import { useToast } from "@/commons/components/ui/toast";
import { kindOf } from "../lib/topics";

export interface OpenChat {
  /** Nothing on a new chat, which is no conversation yet. */
  deleteConversation: () => void;
  deleteRoom: (room: OpenRoom) => void;
  deleting: boolean;
}

/** `onLeave`: for the room of that chat id, or for Chats where it is given none. */
export function useOpenChat({ sessionId, onLeave }: { sessionId: string | undefined; onLeave: (roomChatId?: string) => void }): OpenChat {
  const queryClient = useQueryClient();
  const toast = useToast();
  const who = useWho();

  const removeSession = useMutation({
    mutationFn: (id: string) => api.deleteSession(id),
    onSuccess: (_, id) => {
      forgetBox(who, { sessionId: id });
      forgetChat({ sessionId: id });
      refreshChatLists(queryClient);
      onLeave();
    },
    onError: (error: unknown) => toast.error("Could not delete the conversation", error),
  });

  /** A room takes its transcript, its events, its messages and every member's conversation in it. */
  const removeRoom = useMutation({
    mutationFn: ({ chatId }: OpenRoom) => api.deleteRoom(chatId),
    onSuccess: (result, room) => {
      forgetBox(who, { roomChatId: room.chatId });
      forgetChat({ roomChatId: room.chatId });
      refreshChatLists(queryClient, room.chatId);
      toast.success(room.topic ? "Topic deleted" : "Room deleted", `${result.turns} answer(s) and every member's conversation here went with it.`);
      onLeave(room.topic?.of);
    },
    onError: (error: unknown, room) => toast.error(`Could not delete the ${kindOf(room)}`, error),
  });

  return {
    deleteConversation: () => sessionId && removeSession.mutate(sessionId),
    deleteRoom: (room) => removeRoom.mutate(room),
    deleting: removeSession.isPending || removeRoom.isPending,
  };
}
