/**
 * An artifact's own page, full screen: the page edge to edge under a thin bar, and, opened from a conversation, a field
 * at its foot that asks that conversation's agent (`ArtifactView`, which is also the page beside a chat).
 */

import { useQuery } from "@tanstack/react-query";
import { ArtifactView } from "@/commons/components/artifacts/ArtifactView";
import { api } from "@/commons/lib/api";

export default function ArtifactPage({ agentId, path, from }: { agentId: string; path: string; from?: string }) {
  const status = useQuery({ queryKey: ["status"], queryFn: api.status, staleTime: 30_000 });
  const name = status.data?.agents.find((agent) => agent.id === agentId)?.displayName;
  return <ArtifactView at={{ agentId, path }} mode="full" {...(from ? { from } : {})} {...(name ? { agentName: name } : {})} />;
}
