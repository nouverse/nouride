/** The master switch as a button, where one app is being let in while all of them are paused. */

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ErrorNote } from "@/commons/components/ui/ui";
import { useSaved } from "@/commons/hooks/use-saved";
import { api } from "@/commons/lib/api";
import { CONNECTED_APPS } from "../hooks/use-connected-apps";

export function LetAppsIn({ className }: { className: string }) {
  const queryClient = useQueryClient();
  const saved = useSaved();
  const letIn = useMutation({
    mutationFn: () => api.setMcpServerEnabled(true),
    onSuccess: (answer) => {
      saved(answer, "Connected apps are let in");
      return queryClient.invalidateQueries({ queryKey: CONNECTED_APPS });
    },
  });
  return (
    <>
      <button type="button" className={className} disabled={letIn.isPending} onClick={() => letIn.mutate()}>
        Let connected apps in
      </button>
      {letIn.error ? <ErrorNote error={letIn.error} /> : null}
    </>
  );
}
