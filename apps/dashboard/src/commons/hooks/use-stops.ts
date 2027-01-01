/** The conversation's two stops, of what an agent is at and of one job it waits on, and what a refused one is said as. */

import { useCallback } from "react";
import { useMutation } from "@tanstack/react-query";
import type { RunningJob } from "@nouride/wire";
import { api } from "@/commons/lib/api";

/** `working` is the turns that run here now, by id. */
export function useStops({ chatId, working, jobs, looked }: { chatId: string | undefined; working: readonly string[]; jobs: readonly RunningJob[]; looked: () => void }) {
  const stopMutation = useMutation({
    mutationFn: (input: { chatId: string; agent?: string; pressedOn: readonly string[] }) =>
      api.stop(input.chatId, input.agent),
  });
  const stop = useCallback(
    (agent?: string) => {
      if (chatId) stopMutation.mutate({ chatId, pressedOn: working, ...(agent ? { agent } : {}) });
    },
    [chatId, working, stopMutation],
  );

  const stopWaitingMutation = useMutation({
    mutationFn: (job: RunningJob): Promise<unknown> => (job.waited ? api.stopWaited(job.id) : api.stopJob(job.id)),
    // Looked at again at once: the row goes, or says it ended, without waiting for the next poll.
    onSettled: looked,
  });
  const stopWaiting = useCallback((job: RunningJob) => stopWaitingMutation.mutate(job), [stopWaitingMutation]);

  // A refused stop is said while what it was to stop is still here: once that has ended there is nothing left to say,
  // and nothing of the turn after it, which nobody has tried to stop.
  const failed =
    (working.some((turn) => stopMutation.variables?.pressedOn.includes(turn)) ? stopMutation.error : null) ??
    (jobs.some((job) => job.id === stopWaitingMutation.variables?.id) ? stopWaitingMutation.error : null);

  return { stop, stopWaiting, failed };
}
