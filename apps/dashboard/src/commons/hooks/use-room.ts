/**
 * The room open on the page, read by its id rather than out of its transcript: its bar has to be right before anybody
 * has spoken, and a room made a second ago has no turns and no sessions, only its name and its members.
 */

import { useQuery } from "@tanstack/react-query";
import type { OpenRoom } from "@nouride/wire";
import { api, ApiError } from "@/commons/lib/api";

const notThere = (error: unknown): boolean => error instanceof ApiError && error.status === 404;

/** `gone`: this account has no such room. It was deleted, before it was opened or since, or it is somebody else's. */
export function useRoom(chatId: string | undefined): { room: OpenRoom | null; gone: boolean } {
  const read = useQuery({
    queryKey: ["rooms", chatId],
    queryFn: () => api.room(chatId!),
    enabled: Boolean(chatId),
    // What is not there is not there on the fourth ask either.
    retry: (count, error) => !notThere(error) && count < 3,
  });
  return { room: read.data?.room ?? null, gone: notThere(read.error) };
}
