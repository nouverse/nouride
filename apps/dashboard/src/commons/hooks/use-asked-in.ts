/**
 * Whether somebody is asked for a yes in this chat now, by the list of open approvals the page keeps.
 *
 * Nothing on a turn's record says when the yes came: its line went on saying "waiting for approval" for as long as the
 * command it let run took. True until the list is known, and where it cannot be read: the record's word stands.
 */

import { useQuery } from "@tanstack/react-query";
import { api } from "@/commons/lib/api";

export function useAskedIn(chatId: string): boolean {
  const { data } = useQuery({ queryKey: ["approvals"], queryFn: api.approvals, retry: false });
  return data === undefined || data.pending.some((request) => request.chatId === chatId);
}
