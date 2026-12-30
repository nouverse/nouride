/**
 * An artifact's page that is not HTML, open to be looked at in the artifact's shell (`ArtifactShell`), drawn by what
 * the dashboard draws a file of its kind with everywhere: a markdown page by the chat's own reader (`Markdown`), and a
 * PDF, a picture, a video and a sound as the Files page shows one (`Shown.tsx`), which also says what a browser with no
 * PDF reader of its own is offered instead. A CSV or a TSV is a table (`TableShown`).
 *
 * Its buttons are its kind's. Every kind is shared and has its sources where its artifact names them. A markdown page
 * is edited as its file's own text (Preview and Edit, as an HTML page has them: Edit is the text in a field, saved over
 * the file) and asked about as a whole, which goes to the box of the conversation it came from as an HTML page's
 * picked elements do. Any other kind is downloaded. It has no width to switch and nothing to reload: it is drawn again
 * by itself when the agent writes its file.
 */

import { useState, type ReactNode, type RefObject } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import type { ArtifactPageKind } from "@nouride/wire";
import { api } from "@/commons/lib/api";
import { useChatAsks } from "@/commons/lib/chat-draft";
import { canWrite, isAdmin, useMe } from "@/commons/lib/session";
import { MediaShown } from "@/commons/components/files/Shown";
import { TableShown } from "@/commons/components/files/TableShown";
import { Markdown } from "@/commons/components/ui/Markdown";
import { PageChat, type ChatFoot } from "@/commons/components/pane/PageChat";
import { usePageChatState, useTurnRunning, useUnseen } from "@/commons/components/pane/use-page-chat";
import type { BarActions } from "./ArtifactBar";
import { ArtifactShell, PageNotes } from "./ArtifactShell";
import { folderName, type ArtifactAt } from "./beside";
import { SharePanel } from "./SharePanel";
import { useLeaveAsks } from "./use-leave-asks";
import { SourcesPanel } from "./SourcesPanel";
import { useShares } from "./use-shares";
import { useShownPage } from "./use-shown-page";
import { useSources } from "./use-sources";

type ShownKind = Exclude<ArtifactPageKind, "html">;
type Page = ReturnType<typeof useShownPage>;

const WAITS = "loading loading-spinner loading-sm self-center";

/** The strip under the bar while a markdown page's text is edited: what Save does, and Save and Discard once it changed. */
function TextEditBar({ who, draft }: { who: string; draft: NonNullable<Page["draft"]> }) {
  return (
    <div className="shrink-0 space-y-2 bg-base-200/50 px-3 py-2 text-sm" data-edit-bar>
      <p className="text-base-content/75">This is the page's own text. Save writes it to its file, and {who} reads what you changed before it writes the page again.</p>
      {draft.behind ? (
        <p className="rounded-lg border border-warning/40 bg-warning/10 px-2 py-1 text-base-content" data-page-changed>
          {who} changed this page while you were editing. Copy what you want to keep, then Discard to see it.
        </p>
      ) : null}
      {draft.changed ? (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-primary btn-sm min-h-11 rounded-full sm:min-h-8" disabled={draft.saving || draft.behind} onClick={draft.save} data-save>
            Save
          </button>
          <button type="button" className="btn btn-ghost btn-sm min-h-11 rounded-full sm:min-h-8" disabled={draft.saving} onClick={draft.end} data-discard>
            Discard
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** The page itself, by its kind. */
function Drawn({ kind, name, title, page }: { kind: ShownKind; name: string; title: string; page: Page }): ReactNode {
  const src = page.src;
  const keep = (primary: boolean) => (
    <a href={src ?? ""} download={name} className={primary ? "btn btn-primary btn-sm gap-1.5 rounded-lg" : "btn btn-ghost btn-sm gap-1.5 rounded-lg"} data-shown-keep>
      <Download size={14} aria-hidden="true" /> Download
    </a>
  );
  if (kind === "markdown" || kind === "table") {
    // Before the file's text: a new read of it that fails must not take the person's own words off the page.
    if (page.draft) {
      return <textarea className="textarea h-full min-h-0 w-full flex-1 resize-none rounded-none border-0 bg-base-100 p-4 font-mono text-base leading-relaxed focus:outline-none sm:text-sm" value={page.draft.text} onChange={(event) => page.draft?.type(event.target.value)} disabled={page.draft.saving} spellCheck={false} aria-label={`The text of ${title}`} data-artifact-text />;
    }
    if (!page.text) return page.failed ? null : <span className={WAITS} />;
    if (kind === "table") {
      return (
        <div className="flex min-h-0 w-full flex-1 flex-col p-3" data-artifact-words={kind} data-version={page.version}>
          <TableShown text={page.text.text} keep={src ? keep : undefined} fill />
        </div>
      );
    }
    return (
      <div className="min-h-0 w-full flex-1 overflow-auto overscroll-contain" data-artifact-words={kind} data-version={page.version}>
        <article className="mx-auto max-w-3xl px-5 py-6">
          <Markdown source={page.text.text} />
        </article>
      </div>
    );
  }
  if (!src) return page.failed ? null : <span className={WAITS} />;
  return (
    // A new address is a new file: its player starts over on it.
    <div key={src} className="flex min-h-0 w-full flex-1 items-center justify-center overflow-auto p-3" data-artifact-shown={kind} data-version={page.version}>
      <MediaShown kind={kind} src={src} name={name} keep={keep} />
    </div>
  );
}

export function ArtifactShown({ at, kind, mode, from, agentName, pages, unsaved }: { at: ArtifactAt; kind: ShownKind; mode: "beside" | "full"; from?: string | undefined; agentName?: string | undefined; /** The pages of its artifact, by path. */ pages: readonly string[]; unsaved: RefObject<boolean> }) {
  const { agentId, path } = at;
  const me = useMe();
  const writer = canWrite(me.data ?? null);
  const [error, setError] = useState<unknown>(null);
  const page = useShownPage({ agentId, path, words: kind === "markdown" || kind === "table", onError: setError });
  const asks = useChatAsks(from);
  const leaving = useLeaveAsks(Boolean(page.draft?.changed), unsaved);
  const chatted = mode === "full" && Boolean(from) && writer;
  const [chatState, setChatState] = usePageChatState();
  const [foot, setFoot] = useState<ChatFoot | null>(null);
  // The minimized field has no rows: with the page collected, the chat stands as the panel, whose box takes it.
  const chatShown = asks.rows.length > 0 && chatState === "minimized" ? "floating" : chatState;
  const unseen = useUnseen(from ?? "", chatted && chatState === "closed");
  const sources = useSources(agentId, path, page.version);
  const shares = useShares(agentId, path, page.version);
  /** The one panel beside the page: one of its kinds at a time, or none. */
  const [side, setSide] = useState<"sources" | "share" | null>(null);
  const toSide = (next: "sources" | "share") => setSide(side === next ? null : next);
  const check = useQuery({ queryKey: ["artifact-check", agentId, path], queryFn: () => api.artifactCheck(agentId, path), retry: false });
  const name = path.split("/").at(-1)!;
  const title = page.about?.title ?? folderName(path);
  const who = agentName ?? agentId;
  const text = kind === "markdown" && writer;
  // While its conversation's turn works on it, the person's words wait: saved meanwhile, the turn wrote over them.
  const working = useTurnRunning(from ?? "", text && !page.draft);
  const whole = `page:${path}`;
  const collected = asks.rows.some((row) => row.ref === whole);
  const askPage = () => {
    asks.add({ ref: whole, channel: "", page: path, id: null, tag: "The whole page", words: "", label: "", within: "", withinId: null, note: "" });
    if (chatted && chatState !== "expanded") setChatState("floating");
  };
  const editOff = working ? `${who} is still working on this page: Edit opens when it is done.` : page.text?.masked ? "This page holds a stored secret, hidden here: ask in the chat for a change to it." : !page.text ? true : undefined;

  const actions: BarActions = {
    folder: isAdmin(me.data ?? null),
    ...(text ? { mode: { editing: page.draft !== null, onSelect: (edit: boolean) => (edit ? page.begin() : page.draft?.end()), ...(editOff ? { editOff } : {}), ...(page.draft?.changed ? { previewOff: "Save or discard your changes first." } : {}) } } : {}),
    // Asked about as a whole, in the conversation it came from: opened with none, there is no box to collect it in.
    ...(text && from ? { ask: { onPress: askPage, ...(collected ? { off: "It is in the chat's box." } : {}) } } : {}),
    ...(sources.present ? { sources: { count: sources.count, open: side === "sources", onPress: () => toSide("sources") } } : {}),
    share: { live: shares.live, open: side === "share", onPress: () => toSide("share") },
    ...(kind !== "markdown" && page.src ? { download: { href: page.src, name } } : {}),
  };
  // On a phone the chat's field lies over the window's foot: the page ends above it.
  const under = chatted && chatShown === "minimized" && foot && !foot.card ? foot.height : 0;

  return (
    <ArtifactShell at={at} mode={mode} from={from} title={title} who={who} working={working} changedAt={page.changedAt} actions={actions} pages={pages} chat={chatted && chatState === "closed" ? { who, unseen, onOpen: () => setChatState("floating") } : undefined}>
      {page.draft ? <TextEditBar who={who} draft={page.draft} /> : null}
      {leaving}
      <PageNotes error={error ?? page.failed} findings={check.data?.findings ?? []} />
      <div className="flex min-h-0 flex-1 max-lg:flex-col" data-side-row="">
        <div className="relative flex min-h-0 min-w-0 flex-1 justify-center" {...(under > 0 ? { style: { paddingBottom: under } } : {})} data-frame-room={under}>
          <Drawn kind={kind} name={name} title={title} page={page} />
        </div>
        {chatted && from ? <PageChat from={from} agentId={agentId} who={who} title={title} shown={chatShown} onState={setChatState} onCovers={setFoot} /> : null}
        {side === "sources" ? <SourcesPanel agentId={agentId} path={path} version={page.version} onOutline={() => {}} onClose={() => setSide(null)} /> : null}
        {side === "share" ? <SharePanel agentId={agentId} path={path} version={page.version} runs={false} canWrite={writer} onClose={() => setSide(null)} /> : null}
      </div>
    </ArtifactShell>
  );
}
