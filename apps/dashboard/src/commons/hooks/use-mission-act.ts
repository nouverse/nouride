/**
 * What a person says to a mission — stop, pause, continue, accept, answer, tell — and what the page then says back: a toast that
 * outlives the button, the daemon's own sentence when it refused (a 409: it ended meanwhile, it is not waiting for
 * that), and the mission read again either way, since the answer changes what it is.
 */

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/commons/lib/api";
import type { MissionWords } from "@/commons/lib/api.missions";
import type { MissionVerb } from "@nouride/wire";
import { useToast } from "@/commons/components/ui/toast";

const DONE: Record<MissionVerb, string> = {
  stop: "Mission stopped",
  continue: "Mission goes on",
  accept: "Mission accepted",
  answer: "Answer sent",
  tell: "Told",
  pause: "Mission paused",
};

export function useMissionAct(id: string) {
  const queryClient = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: ({ verb, ...words }: { verb: MissionVerb } & MissionWords) => api.actOnMission(id, verb, words),
    // Under it, what the daemon has to add in the page's words: where a note or an answer went (into the turn at work, or
    // kept for the next and what moves it), and what to know about what went along, a folder its agent may not open yet.
    // That is said of a Continue too. `said` is the chat's own sentence, with its `/mission` commands.
    onSuccess: (answer, { verb }) => toast.success(DONE[verb], answer.plain),
    onError: (error, { verb }) => toast.error(`Could not ${verb} it`, error),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["missions"] }),
  });
}
