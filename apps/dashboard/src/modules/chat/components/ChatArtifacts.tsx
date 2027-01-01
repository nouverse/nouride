/**
 * A conversation's artifacts, in its header beside the model: a button with a page's icon and how many it made or
 * changed (an artifact once, however many pages it has or times it was changed), and the list it opens, newest first.
 * Each row has its picture, its title, when it was made or last changed, and Open, which is a card's Open. The one the
 * conversation points at is marked and has Let go, for whoever may write in the chat. With none, no button.
 *
 * The agent is told the marked one in each turn (`active-artifact.ts`), which is what "change the headline" leans on;
 * it moves, and lets go, without the person: another page written, its file deleted, `/new` or `/reset`.
 */

import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileCode2 } from "lucide-react";
import { OpenArtifact, PageMark, REMOVED } from "@/commons/components/artifacts/ArtifactCard";
import { folderName } from "@/commons/components/artifacts/beside";
import { PopoverSheet } from "@/commons/components/ui/PopoverSheet";
import { QueuedPicture } from "@/commons/components/ui/QueuedPicture";
import { useConversationArtifacts, type ListedArtifact } from "@/commons/hooks/use-conversation-artifacts";
import { api } from "@/commons/lib/api";
import { ApiError } from "@/commons/lib/api.client";
import { artifactPicture } from "@/commons/lib/api.artifacts";
import { ago } from "@/commons/lib/format";
import { canWrite, useMe } from "@/commons/lib/session";
import { cn } from "@/commons/lib/utils";
import { showsError } from "@/commons/lib/held-read";

function Row({ item, agentId, sessionId, mayLetGo, letGo, letting, close }: { item: ListedArtifact; agentId: string; sessionId: string; mayLetGo: boolean; letGo: () => void; letting: boolean; close: () => void }) {
  // One the transcript says was removed is not asked about: the same question the reply's card asks, and does not ask.
  const about = useQuery({ queryKey: ["artifact-about", agentId, item.at.path], queryFn: () => api.artifactAbout(agentId, item.at.path), retry: false, staleTime: 30_000, enabled: !item.gone });
  const [unloaded, setUnloaded] = useState<string | null>(null);
  const picture = about.data?.picture && about.data.picture !== unloaded ? about.data.picture : null;
  const removed = item.gone || (about.error instanceof ApiError && about.error.status === 404);
  const line = removed ? REMOVED : showsError(about) ? "Could not be opened" : item.made ? `${item.made.how} ${ago(item.made.when)}` : null;
  return (
    <li className={cn("grid grid-cols-[3.5rem_minmax(0,1fr)_auto] items-center gap-3 rounded-2xl px-2.5 py-2 sm:grid-cols-[4rem_minmax(0,1fr)_auto]", item.active && "bg-secondary/[0.08]")} data-chat-artifact={item.at.path} data-active={item.active ? "" : undefined}>
      {picture ? (
        <span className="block h-11 w-14 overflow-hidden rounded-lg border border-base-content/10 bg-base-200 sm:w-16">
          <QueuedPicture src={artifactPicture(agentId, item.at.path, picture)} alt="" className="size-full object-cover" onError={() => setUnloaded(picture)} />
        </span>
      ) : (
        <PageMark />
      )}
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold text-base-content" title={item.at.path}>{about.data?.title ?? folderName(item.at.path)}</span>
        {line ? <span className="block truncate text-xs text-base-content/65">{line}</span> : null}
        {item.active ? (
          <span className="flex flex-wrap items-center gap-x-2 text-xs">
            <span className="font-semibold text-success" data-active-mark>The page it is working on</span>
            {mayLetGo ? (
              <button type="button" className="-my-1 min-h-11 min-w-11 px-2 text-base-content/65 underline disabled:opacity-50 sm:min-h-9" disabled={letting} onClick={letGo} data-active-let-go>
                Let go
              </button>
            ) : null}
          </span>
        ) : null}
      </span>
      {removed ? null : <OpenArtifact at={item.at} sessionId={sessionId} onOpen={close} />}
    </li>
  );
}

export function ChatArtifacts({ sessionId, agentId, name, buttonClassName, wordClassName }: { sessionId: string; agentId: string; name: string; buttonClassName: string; /** Where the button keeps its word and where it keeps only its icon and number. */ wordClassName: string }) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const me = useMe();
  const { items, count, letGo, letting } = useConversationArtifacts(sessionId, agentId);
  if (count === 0) return null;
  const word = count === 1 ? "artifact" : "artifacts";
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={cn(buttonClassName, "gap-2 bg-secondary/10 text-secondary hover:bg-secondary/20", "max-sm:w-auto max-sm:px-3 bar-icons:w-auto bar-icons:px-3 sm:bar-packed:w-auto sm:bar-packed:px-2")}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`${count} ${word} in this conversation`}
        onClick={() => setOpen((was) => !was)}
        data-chat-artifacts-button
      >
        <FileCode2 size={17} aria-hidden="true" />
        <span className="grid h-5 min-w-5 place-items-center rounded-full bg-secondary px-1.5 text-xs font-extrabold text-secondary-content" data-chat-artifacts-count>{count}</span>
        <span className={wordClassName}>{word}</span>
      </button>

      <PopoverSheet open={open} onClose={() => setOpen(false)} anchor={anchor} label="Artifacts in this conversation" title="Artifacts" width={400}>
        <div className="p-2" data-chat-artifacts>
          <p className="flex justify-between px-2.5 pt-1.5 pb-2 text-xs font-bold text-base-content/65 max-md:hidden">
            <span>In this conversation</span>
            <span>newest first</span>
          </p>
          <ul className="flex flex-col gap-0.5">
            {items.map((item) => (
              <Row key={item.key} item={item} agentId={agentId} sessionId={sessionId} mayLetGo={canWrite(me.data ?? null)} letGo={letGo} letting={letting} close={() => setOpen(false)} />
            ))}
          </ul>
          <p className="mt-1.5 border-t border-base-content/[0.08] px-2.5 pt-2.5 pb-1 text-xs leading-relaxed text-base-content/65">
            What {name} made or changed here. The marked one is what it reads when you say "this page"; Let go if you do not want one.
          </p>
        </div>
      </PopoverSheet>
    </>
  );
}
