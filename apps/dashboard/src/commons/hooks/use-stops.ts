/** The conversation's two stops, of what an agent is at and of one job it waits on, and what a refused one is said as. */

import { useCallback } from "react";
import { useMutation } from "@tanstack/react-query";
import type { RunningJob } from "@nouride/wire";
import { api } from "@/commons/lib/api";

export function useStops({ chatId, atWork, jobs, looked }: { chatId: string | undefined; atWork: boolean; jobs: readonly RunningJob[]; looked: () => void }) {
  const stopMutation = useMutation({
    mutationFn: (input: { chatId: string; agent?: string }) =>
      api.stop(input.chatId, input.agent),
  });
  const stop = useCallback(
    (agent?: string) => {
      if (chatId) stopMutation.mutate({ chatId, ...(agent ? { agent } : {}) });
    },
    [chatId, stopMutation],
  );

  const stopWaitingMutation = useMutation({
    mutationFn: (job: RunningJob): Promise<unknown> => (job.waited ? api.stopWaited(job.id) : api.stopJob(job.id)),
    // Looked at again at once: the row goes, or says it ended, without waiting for the next poll.
    onSettled: looked,
  });
  const stopWaiting = useCallback((job: RunningJob) => stopWaitingMutation.mutate(job), [stopWaitingMutation]);

  // A refused stop is said while what it was to stop is still here: once that has ended there is nothing left to say.
  const failed =
    (atWork && stopMutation.variables?.chatId === chatId ? stopMutation.error : null) ??
    (jobs.some((job) => job.id === stopWaitingMutation.variables?.id) ? stopWaitingMutation.error : null);

  return { stop, stopWaiting, failed };
}
