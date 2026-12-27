/** Pins a conversation in its agent's History for the account signed in, or takes it off, and reads the list again. */

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/commons/components/ui/toast";
import { api } from "@/commons/lib/api";

export function usePinConversation() {
  const queryClient = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: ({ id, pinned }: { id: string; pinned: boolean }) => (pinned ? api.pinSession(id) : api.unpinSession(id)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["sessions"] }),
    onError: (error: unknown, { pinned }) => toast.error(pinned ? "Could not pin the conversation" : "Could not unpin the conversation", error),
  });
}
