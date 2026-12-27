/**
 * A mission's record as its page has it (`/missions/:id`): asked for again every few seconds while it can change, and as
 * a slow net once it cannot; a hidden tab asks for none of it, the query client's rule for an interval. One query for
 * the page and for the panel it stands in beside a chat, whose bar says what it is called.
 */

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/commons/lib/api";
import { ApiError } from "@/commons/lib/api.client";

const OPEN_MS = 5_000;
const SETTLED_MS = 60_000;

const keyOf = (missionId: string) => ["missions", "detail", missionId] as const;

/** Whether the daemon said there is no such mission: it was deleted, or is not this reader's to see. */
export const noSuchMission = (error: unknown): boolean => error instanceof ApiError && error.status === 404;

export function useMission(missionId: string) {
  return useQuery({
    queryKey: keyOf(missionId),
    queryFn: () => api.mission(missionId),
    refetchInterval: (query) => {
      const seen = query.state.data?.mission.seen;
      return seen === "working" || seen === "needs_you" ? OPEN_MS : SETTLED_MS;
    },
    retry: (count, error) => !noSuchMission(error) && count < 2,
  });
}

/** Reads it again now: something on its page changed it, and the next interval is seconds away. */
export function useReadMissionAgain(missionId: string): () => void {
  const queryClient = useQueryClient();
  return () => void queryClient.invalidateQueries({ queryKey: keyOf(missionId) });
}
