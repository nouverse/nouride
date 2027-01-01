/**
 * An artifact a reply's steps made or changed, as a card under the reply: a small page for a picture, its title, made
 * or changed and when, and Open. The daemon's, from the step that wrote it (`tool_done.page`), whatever the agent said:
 * an agent that could not give a link still made the page, and the chat had no way to it.
 *
 * Where the page's skill drew a picture of it (`preview.png` beside it), the card shows that picture over its line, in
 * a box of one shape whatever the picture's, so the chat does not move when it loads; a press on it opens the page as
 * Open does. A picture that does not load leaves the card as it is without one.
 *
 * Open shows it beside the chat on the Chats page from a laptop's width up (`OpenPaneContext`), else full screen
 * on its own address with the conversation it came from.
 *
 * A file the same reply sent that is one of the artifact's pages is named under its line, with how many pages the
 * artifact has, and is no row of its own in the chat (`use-sent-in-cards.ts`): a press on its name opens that page.
 */

import { useContext, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ApiError } from "@/commons/lib/api.client";
import { artifactPicture } from "@/commons/lib/api.artifacts";
import { ago } from "@/commons/lib/format";
import type { PageWritten, SentPage } from "@/commons/lib/conversation-artifacts";
import { showsError } from "@/commons/lib/held-read";
import { cardAbout } from "@/commons/hooks/use-sent-in-cards";
import { fileIconFor } from "@/commons/components/ui/FileDrop";
import { QueuedPicture } from "@/commons/components/ui/QueuedPicture";
import { OpenPaneContext } from "@/commons/components/pane/open";
import { ARTIFACT_KIND, artifactId, folderName, type ArtifactAt } from "./beside";

/** Open on a card in a chat: an artifact's, a mission's. */
export const OPEN = "btn btn-sm min-h-11 shrink-0 rounded-full border-0 bg-secondary/10 px-4 text-secondary hover:bg-secondary/20 sm:min-h-9";

/** A page, drawn small: a bar over three lines, the last in the accent of a button. */
export function PageMark() {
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

/** The picture as a way to the page for a pointer: Open is the one for the keyboard and a screen reader. */
function Opens({ at, sessionId, className, children }: { at: ArtifactAt; sessionId?: string; className: string; children: ReactNode }) {
  const openBeside = useContext(OpenPaneContext);
  return openBeside ? (
    <button type="button" tabIndex={-1} aria-hidden="true" className={className} onClick={() => openBeside({ kind: ARTIFACT_KIND, id: artifactId(at) })} data-artifact-picture>
      {children}
    </button>
  ) : (
    <Link to="/artifacts/$agentId/$" params={{ agentId: at.agentId, _splat: at.path }} search={sessionId ? { from: sessionId } : {}} tabIndex={-1} aria-hidden="true" className={className} data-artifact-picture>
      {children}
    </Link>
  );
}

/** Open: the page beside the chat where the page has room for it, else full screen on its own address. */
export function OpenArtifact({ at, sessionId, onOpen }: { at: ArtifactAt; sessionId?: string | undefined; /** Called as it is pressed: a list closes. */ onOpen?: () => void }) {
  const openBeside = useContext(OpenPaneContext);
  return openBeside ? (
    <button type="button" className={OPEN} onClick={() => { onOpen?.(); openBeside({ kind: ARTIFACT_KIND, id: artifactId(at) }); }} data-artifact-open>
      Open
    </button>
  ) : (
    <Link to="/artifacts/$agentId/$" params={{ agentId: at.agentId, _splat: at.path }} search={sessionId ? { from: sessionId } : {}} className={OPEN} onClick={onOpen} data-artifact-open>
      Open
    </Link>
  );
}

/** A file the reply sent, by its name: a press opens the artifact at the page it is, as the card's Open opens its first. */
function SentFile({ one, sessionId }: { one: SentPage; sessionId?: string | undefined }) {
  const openBeside = useContext(OpenPaneContext);
  const Icon = fileIconFor(one.file.mimeType);
  const drawn = (
    <>
      <Icon size={12} className="shrink-0" aria-hidden="true" />
      <span className="truncate">{one.file.name}</span>
    </>
  );
  const look = "btn btn-ghost btn-xs max-sm:btn-sm min-w-0 max-w-full gap-1.5 rounded-lg px-1.5 font-sans font-medium text-secondary";
  return openBeside ? (
    <button type="button" className={look} title={`Open ${one.file.name}`} onClick={() => openBeside({ kind: ARTIFACT_KIND, id: artifactId(one.at) })} data-artifact-sent={one.at.path}>
      {drawn}
    </button>
  ) : (
    <Link to="/artifacts/$agentId/$" params={{ agentId: one.at.agentId, _splat: one.at.path }} search={sessionId ? { from: sessionId } : {}} className={look} title={`Open ${one.file.name}`} data-artifact-sent={one.at.path}>
      {drawn}
    </Link>
  );
}

/** What a card and a list's row say of an artifact that is not there: the transcript said so (`gone`), or the daemon did when asked. */
export const REMOVED = "This artifact was removed";

export function ArtifactCard({ at, how, when, sessionId, sent = [], gone = false }: { at: ArtifactAt; how: PageWritten; /** When its turn wrote it. */ when: number; sessionId?: string; /** The files its reply sent that are pages of it. */ sent?: readonly SentPage[]; /** Removed since, by the transcript's word: nothing is asked about it, and there is nothing to open. */ gone?: boolean }) {
  const about = useQuery({ ...cardAbout(at), enabled: !gone });
  const pages = about.data?.pages.length;
  const [unloaded, setUnloaded] = useState<string | null>(null);
  const title = about.data?.title ?? folderName(at.path);
  const removed = gone || (about.error instanceof ApiError && about.error.status === 404);
  const line = removed ? REMOVED : showsError(about) ? "Could not be opened" : `${how} ${ago(when)}`;
  const picture = about.data?.picture && about.data.picture !== unloaded ? about.data.picture : null;
  return (
    <div className="w-full min-w-0 max-w-md overflow-hidden rounded-2xl border border-base-content/[0.12] bg-base-100" data-artifact-card={at.path} data-artifact-removed={removed ? "" : undefined}>
      {picture && (
        <Opens at={at} sessionId={sessionId} className="block aspect-[16/10] w-full cursor-pointer border-b border-base-content/[0.08] bg-base-200">
          <QueuedPicture src={artifactPicture(at.agentId, at.path, picture)} alt="" className="size-full object-contain" onError={() => setUnloaded(picture)} />
        </Opens>
      )}
      <div className="flex min-w-0 items-center gap-3 px-3 py-2.5">
        {!picture && <PageMark />}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-base-content">{title}</span>
          <span className="block truncate text-xs text-base-content/65">{line}</span>
        </span>
        {removed ? null : <OpenArtifact at={at} sessionId={sessionId} />}
      </div>
      {sent.length > 0 && (
        <div className="flex min-w-0 flex-wrap items-center gap-x-1 gap-y-0.5 border-t border-base-content/[0.08] px-3 py-1.5 text-xs text-base-content/65" data-artifact-sent-line>
          {pages === undefined ? null : <span className="shrink-0" data-artifact-pages>{`${pages} ${pages === 1 ? "page" : "pages"} ·`}</span>}
          {sent.map((one) => (
            <SentFile key={one.at.path} one={one} sessionId={sessionId} />
          ))}
        </div>
      )}
    </div>
  );
}
