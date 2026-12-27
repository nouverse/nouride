/**
 * A room that is open is read again when its row in Chats moves.
 *
 * Its live feed holds the turns at work in it, and nothing else that is said there: words no agent is to answer, or a
 * command and its answer, written on another device or by somebody else, came into the open room only once the reader
 * looked away from the window and back. The row moves with each, and the list is asked every few seconds anyway.
 */

import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";

/** `at`: when the last thing in the room was said, as its row has it; undefined until the list is in. */
export function useRoomMoved(chatId: string | undefined, at: number | undefined): void {
  const queryClient = useQueryClient();
  const was = useRef<{ chatId?: string | undefined; at?: number | undefined }>({});
  useEffect(() => {
    // One being opened is read as it is: only what moves its row from there on is news.
    const open = was.current.chatId === chatId && was.current.at !== undefined;
    was.current = { chatId, at };
    if (open) void queryClient.invalidateQueries({ queryKey: ["transcript", "room", chatId] });
  }, [chatId, at, queryClient]);
}
