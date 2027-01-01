/**
 * What a conversation's artifacts are, for its header: the ones its turns made or changed (`artifactsIn`, read from the
 * transcript the conversation already holds, which names what its older turns made too: `Transcript.made`) and the one
 * it points at now (`active-artifact`). One count, one list, one Let go: nothing is kept for them.
 *
 * The transcript is read as the conversation left it and never fetched from here: it is read again when a turn ends,
 * and so is the active page, which is when a page written is counted.
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/commons/components/ui/toast";
import { api } from "@/commons/lib/api";
import { artifactsIn, keyOf, type MadeArtifact } from "@/commons/lib/conversation-artifacts";

export interface ListedArtifact {
  key: string;
  at: MadeArtifact["at"];
  /** Null for the one the conversation points at that no turn in its transcript wrote. */
  made: Pick<MadeArtifact, "how" | "when"> | null;
  active: boolean;
  /** Removed since its turn wrote it (`MadeArtifact.gone`): listed as that, and not asked about. */
  gone: boolean;
}

export function useConversationArtifacts(sessionId: string | undefined, agentId: string) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const key = ["active-artifact", sessionId];
  const transcript = useQuery({ queryKey: ["transcript", sessionId], queryFn: () => api.transcript(sessionId!), enabled: false });
  const pointed = useQuery({ queryKey: key, queryFn: () => api.activeArtifact(sessionId!), enabled: Boolean(sessionId), retry: false });
  const letGo = useMutation({
    mutationFn: () => api.pointArtifact(sessionId!, null),
    onSuccess: (now) => queryClient.setQueryData(key, now),
    onError: (error) => toast.error("Could not let go of the page", error),
  });

  const path = pointed.data?.path ?? null;
  const pointedKey = path === null ? null : keyOf({ agentId, path });
  const wrote = [...(transcript.data?.made ?? []), ...(transcript.data?.turns ?? [])];
  const items: ListedArtifact[] = artifactsIn(wrote).map((one) => ({ key: one.key, at: one.at, made: { how: one.how, when: one.when }, active: one.key === pointedKey, gone: one.gone }));
  // Pointed at, and written by no turn the transcript holds (an older one, a page opened from elsewhere): still listed,
  // so it can be let go of.
  if (path !== null && pointedKey !== null && !items.some((one) => one.active)) items.push({ key: pointedKey, at: { agentId, path }, made: null, active: true, gone: false });
  return { items, count: items.length, letGo: () => letGo.mutate(), letting: letGo.isPending };
}
