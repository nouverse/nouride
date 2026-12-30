/**
 * The folders an agent works in beside its own, on its Workspace tab. Each row says whether the agent reaches it, and
 * the daemon's own sentence where it does not, with the one way on (Fix lets the agent in again, Check looks again after
 * a switch in macOS). An admin adds and removes folders; anyone who sees the agent sees the list. A folder moved since
 * it was given is looked for by Remove; not found, the row asks where it is now, or whether it was deleted.
 */

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Folder, Plus } from "lucide-react";
import { api } from "@/commons/lib/api";
import { ApiError } from "@/commons/lib/api.client";
import type { AgentFolder } from "@nouride/wire";
import { Card, ErrorNote } from "@/commons/components/ui/ui";
import { useSaved } from "@/commons/hooks/use-saved";
import { AddFolderSheet } from "./AddFolderSheet";

const KIND_LINES = {
  shared: "Every agent here runs as Nouride's own user: a folder is ready when that user can open it.",
  container: "Nouride runs in a container here: a folder of this machine is added once it is mounted.",
} as const;

export function FoldersCard({ agentId, name }: { agentId: string; name?: string }) {
  const who = name || agentId;
  const queryClient = useQueryClient();
  const folders = useQuery({ queryKey: ["agent-folders", agentId], queryFn: () => api.agentFolders(agentId), retry: false });
  const [adding, setAdding] = useState(false);
  const saved = useSaved();
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["agent-folders", agentId] });

  const fix = useMutation({
    mutationFn: (folder: AgentFolder) => api.addAgentFolder(agentId, folder.path, folder.access),
    onSuccess: async (answer) => {
      saved(answer, answer.said);
      await refresh();
    },
  });
  // The folder whose Remove found it moved and not found, asked where it is now.
  const [asking, setAsking] = useState<string | null>(null);
  // The folder whose Remove found its drive not connected: asked whether that drive is gone for good.
  const [driveAway, setDriveAway] = useState<string | null>(null);
  const [where, setWhere] = useState("");
  const remove = useMutation({
    mutationFn: ({ folder, now }: { folder: AgentFolder; now?: { at: string } | { gone: true } | { driveGone: true } }) => api.removeAgentFolder(agentId, folder.path, now),
    onSuccess: async (answer) => {
      setAsking(null);
      setDriveAway(null);
      setWhere("");
      saved(answer, answer.said);
      await refresh();
    },
    onError: (error, { folder }) => {
      if (folder.state === "moved" && error instanceof ApiError && error.status === 409) setAsking(folder.path);
      if (folder.state === "offline" && error instanceof ApiError && error.status === 409) setDriveAway(folder.path);
    },
  });

  const editable = folders.data?.editable === true;
  const list = folders.data?.folders ?? [];
  const kind = folders.data?.kind;

  return (
    <Card title="Folders" description={`Folders ${who} works in, beside its own.`}>
      <div className="space-y-4">
        <ErrorNote error={folders.error ?? fix.error ?? remove.error} />
        {kind === "shared" || kind === "container" ? <p className="text-xs text-base-content/65">{KIND_LINES[kind]}</p> : null}
        {!folders.data ? null : list.length === 0 ? (
          <p className="text-sm text-base-content/65">{who} works in its own folder alone.</p>
        ) : (
          <ul className="divide-base-content/10 divide-y" aria-label="Folders">
            {list.map((folder) => (
              <li key={folder.path} className="flex flex-wrap items-start gap-3 py-3">
                <Folder size={16} className="mt-0.5 shrink-0 opacity-50" aria-hidden="true" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <span className="block font-mono text-sm [overflow-wrap:anywhere]">{folder.path}</span>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="badge badge-ghost badge-sm font-mono">{folder.access === "write" ? "Read and write" : "Read only"}</span>
                    {folder.state === "ready" ? (
                      <span className="flex items-center gap-1 text-success">
                        <Check size={13} aria-hidden="true" /> Ready
                      </span>
                    ) : (
                      <span className="text-base-content/70">{folder.said}</span>
                    )}
                  </div>
                </div>
                {editable || folder.fix === "check" ? (
                  <div className="flex shrink-0 items-center gap-1">
                    {folder.fix === "grant" && editable ? (
                      <button type="button" className="btn btn-outline btn-xs rounded-full" disabled={fix.isPending} onClick={() => fix.mutate(folder)} aria-label={`Fix ${folder.path}`}>
                        Fix
                      </button>
                    ) : null}
                    {folder.fix === "check" ? (
                      <button type="button" className="btn btn-outline btn-xs rounded-full" onClick={() => void refresh()} aria-label={`Check ${folder.path}`}>
                        Check
                      </button>
                    ) : null}
                    {editable ? (
                      <button type="button" className="btn btn-ghost btn-xs rounded-lg text-error hover:bg-error/10" disabled={remove.isPending} onClick={() => remove.mutate({ folder })} aria-label={`Remove ${folder.path}`}>
                        Remove
                      </button>
                    ) : null}
                  </div>
                ) : null}
                {asking === folder.path && editable ? (
                  <form
                    className="basis-full space-y-2 pl-7"
                    aria-label={`Where ${folder.path} is now`}
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (where.trim()) remove.mutate({ folder, now: { at: where.trim() } });
                    }}
                  >
                    <input
                      className="input input-sm w-full rounded-lg font-mono"
                      aria-label="Where it is now"
                      placeholder="Where it is now, from /"
                      value={where}
                      onChange={(event) => setWhere(event.target.value)}
                    />
                    <div className="flex flex-wrap gap-2">
                      <button type="submit" className="btn btn-outline btn-xs rounded-full" disabled={remove.isPending || !where.trim()}>
                        Remove from there
                      </button>
                      <button type="button" className="btn btn-ghost btn-xs rounded-lg" disabled={remove.isPending} onClick={() => remove.mutate({ folder, now: { gone: true } })}>
                        It was deleted
                      </button>
                    </div>
                  </form>
                ) : null}
                {driveAway === folder.path && editable ? (
                  <div className="basis-full space-y-2 pl-7" role="group" aria-label={`Whether the drive of ${folder.path} is gone for good`}>
                    <p className="text-xs text-base-content/70">Only if it died or was wiped. Back after all, the folder shows here again, {who}'s rights on it working, to be removed then.</p>
                    <button type="button" className="btn btn-outline btn-xs rounded-full" disabled={remove.isPending} onClick={() => remove.mutate({ folder, now: { driveGone: true } })}>
                      The drive is gone for good
                    </button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {editable ? (
          <>
            <button type="button" className="btn btn-primary btn-sm gap-1.5 rounded-xl" onClick={() => setAdding(true)}>
              <Plus size={14} aria-hidden="true" /> Add a folder
            </button>
            <AddFolderSheet open={adding} onClose={() => setAdding(false)} agentId={agentId} name={who} />
          </>
        ) : null}
      </div>
    </Card>
  );
}
