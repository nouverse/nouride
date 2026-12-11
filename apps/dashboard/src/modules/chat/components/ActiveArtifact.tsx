/**
 * The conversation's active artifact, one line under its header: "Active artifact: <name>" with Open, which opens the
 * page beside the chat (or full screen on a phone, `OpenArtifactContext`), and, for whoever may write in the chat, a
 * menu to switch to another of the agent's pages or clear it. Nothing where the conversation points at none. The agent
 * is told the same in each turn (`active-artifact.ts`). Read again when a turn of the chat ends (`use-conversation.ts`):
 * it was read once, as the chat opened, and the page an agent made in it never showed.
 */

import { useContext, useState } from "react";
import { OpenArtifactContext } from "@/commons/components/artifacts/beside";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { FileCode2 } from "lucide-react";
import { api } from "@/commons/lib/api";
import { canWrite, useMe } from "@/commons/lib/session";

const CLEAR = "\u0000clear";

export function ActiveArtifactChip({ sessionId, agentId }: { sessionId: string; agentId: string }) {
  const me = useMe();
  const queryClient = useQueryClient();
  const key = ["active-artifact", sessionId];
  // Cut to one line at a phone's width; pressed, its whole path.
  const [whole, setWhole] = useState(false);
  const openBeside = useContext(OpenArtifactContext);
  const active = useQuery({ queryKey: key, queryFn: () => api.activeArtifact(sessionId), retry: false });
  const point = useMutation({
    mutationFn: (path: string | null) => api.pointArtifact(sessionId, path),
    onSuccess: (now) => queryClient.setQueryData(key, now),
  });
  const now = active.data;
  if (!now?.path) return null;
  const writer = canWrite(me.data ?? null);
  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-base-content/[0.06] bg-base-100/70 px-3 py-1.5 text-sm sm:px-5" data-active-chip data-active-artifact={now.path}>
      <FileCode2 size={14} className="shrink-0 text-base-content/65" aria-hidden="true" />
      <button type="button" className={`min-w-0 text-start text-base-content/80 ${whole ? "break-all" : "truncate"}`} title={now.path} aria-expanded={whole} onClick={() => setWhole((was) => !was)} data-active-name>
        Active artifact: <span className="font-medium text-base-content">{whole ? now.path : now.name}</span>
      </button>
      {openBeside ? (
        <button type="button" onClick={() => openBeside({ agentId, path: now.path ?? "" })} className="btn btn-ghost btn-sm min-h-11 shrink-0 rounded-lg sm:min-h-8" data-active-open>
          Open
        </button>
      ) : (
        <Link to="/artifacts/$agentId/$" params={{ agentId, _splat: now.path }} search={{ from: sessionId }} className="btn btn-ghost btn-sm min-h-11 shrink-0 rounded-lg sm:min-h-8" data-active-open>
          Open
        </Link>
      )}
      {writer ? (
        // `appearance-none`: drawn as a customizable select (`base-select`), a name longer than the menu ran under its
        // arrow instead of ending in "…".
        <select
          className="select select-sm ml-auto w-auto max-w-40 shrink rounded-lg appearance-none"
          aria-label="Switch the active artifact"
          value={now.path}
          disabled={point.isPending}
          onChange={(event) => point.mutate(event.target.value === CLEAR ? null : event.target.value)}
          data-active-switch
        >
          {now.choices.map((one) => (
            <option key={one.path} value={one.path}>
              {one.path.replace(/^artifacts\//, "")}
            </option>
          ))}
          <option value={CLEAR}>Clear</option>
        </select>
      ) : null}
    </div>
  );
}
