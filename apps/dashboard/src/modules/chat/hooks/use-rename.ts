/**
 * Giving a conversation a name, from its row in History or its own menu: sent, and what shows it read again (the lists
 * it is a row of, and its own page, whose menu opens on the name it has).
 */

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/commons/components/ui/toast";
import { api } from "@/commons/lib/api";
import { refreshChatLists } from "@/commons/lib/chat-lists";

/** What an emptied name comes to, said in the field it was emptied in. */
export const AUTOMATIC_NAME = "Named automatically";

export function useRename(onNamed: (title: string, id: string) => void) {
  const queryClient = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: ({ id, title }: { id: string; title: string | null }) => api.renameSession(id, title),
    onSuccess: (named, { id }) => {
      refreshChatLists(queryClient);
      void queryClient.invalidateQueries({ queryKey: ["transcript", id] });
      onNamed(named.title, id);
    },
    onError: (error: unknown) => toast.error("Could not rename the conversation", error),
  });
}
