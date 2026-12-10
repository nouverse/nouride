/**
 * An artifact a reply's steps made or changed, as a card under the reply: a small page for a picture, its title, made
 * or changed and when, and Open. The daemon's, from the step that wrote it (`tool_done.page`), whatever the agent said:
 * an agent that could not give a link still made the page, and the chat had no way to it.
 *
 * Open shows it beside the chat on the Chats page from a laptop's width up (`OpenArtifactContext`), else full screen
 * on its own address with the conversation it came from.
 */

import { useContext } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/commons/lib/api";
import { ago } from "@/commons/lib/format";
import { folderName, OpenArtifactContext, type ArtifactAt } from "./beside";

const OPEN = "btn btn-sm min-h-11 shrink-0 rounded-full border-0 bg-secondary/10 px-4 text-secondary hover:bg-secondary/20 sm:min-h-9";

/** A page, drawn small: a bar over three lines, the last in the accent of a button. */
function PageMark() {
  return (
    <span aria-hidden="true" className="flex h-11 w-14 shrink-0 flex-col overflow-hidden rounded-lg border border-base-content/10 bg-base-200">
      <span className="h-2 bg-base-content/25" />
      <span className="flex flex-1 flex-col justify-center gap-1 px-2">
        <span className="h-1 w-8 rounded-full bg-base-content/30" />
        <span className="h-1 w-6 rounded-full bg-base-content/30" />
        <span className="h-1 w-7 rounded-full bg-primary/70" />
      </span>
    </span>
  );
}

/** How its step wrote it, as the card says: whole by a write, in place by an edit, or by a command, which says neither. */
export type PageWritten = "Made" | "Changed" | "Written";

export function ArtifactCard({ at, how, when, sessionId }: { at: ArtifactAt; how: PageWritten; /** When its turn wrote it. */ when: number; sessionId?: string }) {
  const openBeside = useContext(OpenArtifactContext);
  const about = useQuery({ queryKey: ["artifact-about", at.agentId, at.path], queryFn: () => api.artifactAbout(at.agentId, at.path), retry: false, staleTime: 30_000 });
  const title = about.data?.title ?? folderName(at.path);
  const line = `${how} ${ago(when)}`;
  return (
    <div className="flex w-full min-w-0 max-w-md items-center gap-3 rounded-2xl border border-base-content/[0.12] bg-base-100 px-3 py-2.5" data-artifact-card={at.path}>
      <PageMark />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-base-content">{title}</span>
        <span className="block truncate text-xs text-base-content/65">{about.isError ? "Not there any more" : line}</span>
      </span>
      {openBeside ? (
        <button type="button" className={OPEN} onClick={() => openBeside(at)} data-artifact-open>
          Open
        </button>
      ) : (
        <Link to="/artifacts/$agentId/$" params={{ agentId: at.agentId, _splat: at.path }} search={sessionId ? { from: sessionId } : {}} className={OPEN} data-artifact-open>
          Open
        </Link>
      )}
    </div>
  );
}
