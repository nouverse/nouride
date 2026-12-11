/**
 * The conversation's active page, in its header's ⋯ menu: its title, which opens it (beside the chat on the Chats page
 * from a laptop's width, full screen elsewhere), and Let go, for whoever may write in the chat. Nothing where the
 * conversation points at none. The agent is told the same in each turn (`active-artifact.ts`), and that is what the
 * pointer is for: "change the headline" needs no file named.
 *
 * It was a bar of its own over the conversation, with Open and a menu to switch to another page: a row on every chat
 * with a page, its Open the card's again, and its switch seldom used, the pointer moving by itself to the page the agent
 * writes. It moves, and lets go, without the person: another page written, its file deleted, `/new` or `/reset`.
 */

import { useContext } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { FileCode2, X } from "lucide-react";
import { OpenArtifactContext } from "@/commons/components/artifacts/beside";
import { api } from "@/commons/lib/api";
import { canWrite, useMe } from "@/commons/lib/session";

const ITEM = "min-h-11 gap-3 rounded-xl text-sm";

export function ActivePageItems({ sessionId, agentId, close }: { sessionId: string; agentId: string; close: () => void }) {
  const me = useMe();
  const queryClient = useQueryClient();
  const key = ["active-artifact", sessionId];
  const openBeside = useContext(OpenArtifactContext);
  const active = useQuery({ queryKey: key, queryFn: () => api.activeArtifact(sessionId), retry: false });
  const path = active.data?.path ?? null;
  const about = useQuery({ queryKey: ["artifact-about", agentId, path], queryFn: () => api.artifactAbout(agentId, path!), retry: false, staleTime: 30_000, enabled: Boolean(path) });
  const letGo = useMutation({
    mutationFn: () => api.pointArtifact(sessionId, null),
    onSuccess: (now) => queryClient.setQueryData(key, now),
  });
  if (!path) return null;
  const title = about.data?.title ?? active.data?.name ?? path;
  const label = (
    <>
      <FileCode2 size={16} aria-hidden="true" className="shrink-0" />
      <span className="min-w-0 text-start">
        <span className="block truncate font-medium text-base-content" data-active-title>{title}</span>
        <span className="block text-xs text-base-content/75">The page it is working on</span>
      </span>
    </>
  );
  return (
    <>
      <li>
        {openBeside ? (
          <button type="button" className={ITEM} title={path} onClick={() => { close(); openBeside({ agentId, path }); }} data-active-open>
            {label}
          </button>
        ) : (
          <Link to="/artifacts/$agentId/$" params={{ agentId, _splat: path }} search={{ from: sessionId }} className={ITEM} title={path} onClick={close} data-active-open>
            {label}
          </Link>
        )}
      </li>
      {canWrite(me.data ?? null) ? (
        <li>
          <button type="button" className={ITEM} disabled={letGo.isPending} onClick={() => { close(); letGo.mutate(); }} data-active-let-go>
            <X size={16} aria-hidden="true" /> Let go of this page
          </button>
        </li>
      ) : null}
      <li aria-hidden="true" className="pointer-events-none my-1 h-px bg-base-content/[0.08] p-0" />
    </>
  );
}
