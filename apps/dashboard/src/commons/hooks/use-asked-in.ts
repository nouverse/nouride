/**
 * Whether somebody is asked for a yes in this chat now, by the list of open approvals the page keeps.
 *
 * Nothing on a turn's record says when the yes came: its line went on saying "waiting for approval" for as long as the
 * command it let run took. True until the list is known, and where it cannot be read: the record's word stands.
 */

import { useQuery } from "@tanstack/react-query";
import { api } from "@/commons/lib/api";
import { askedHere } from "@/commons/lib/asked-here";

export function useAskedIn(chatId: string, sessionId = ""): boolean {
  const { data } = useQuery({ queryKey: ["approvals"], queryFn: api.approvals, retry: false });
  // The conversation's connection, from the record the page that draws it has read; never asked for here.
  const record = useQuery({ queryKey: ["transcript", sessionId], queryFn: () => api.transcript(sessionId), enabled: false });
  return data === undefined || data.pending.some((request) => askedHere(request, chatId, record.data?.session?.gatewayId));
}
