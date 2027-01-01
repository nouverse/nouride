/**
 * An artifact's HTML page open to be looked at, in the artifact's shell (`ArtifactShell`): its page in a frame of no
 * origin, with the chat of the conversation it came from over it full screen (`PageChat`), for whoever may write.
 *
 * It opens in Preview: the page as the agent wrote it, running, with no edit marks. Edit is the same page stopped (its
 * clicks, links and scripts do nothing), where an element is picked to Ask about or to Edit words of (`use-editing.ts`);
 * what is asked is collected in the box of the conversation the page came from (`chat-draft.ts`), with a numbered pin on
 * each element. The bar's zoom draws the frame smaller or larger, in both (`use-frame-zoom.ts`). It loads again by itself when its file changes (`usePageVersion`; in Edit, `useEditFollows`), so a
 * change asked for in the chat is seen without a reload. Where it names its sources, Sources opens them in the one panel beside the page (under it on a
 * phone), and a calculation chosen there is outlined on the page itself. Opened by a signed-in member, the daemon is first asked (a POST) to give each text element an
 * id, so an edit names the element it changes.
 */

import { useState, type RefObject } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "@/commons/lib/api";
import type { ArtifactEdit } from "@/commons/lib/api.artifacts";
import { useChatAsks } from "@/commons/lib/chat-draft";
import { canWrite, isAdmin, useMe } from "@/commons/lib/session";
import { useToast } from "@/commons/components/ui/toast";
import { cn } from "@/commons/lib/utils";
import { PageChat } from "@/commons/components/pane/PageChat";
import { usePageChatState, useTurnRunning, useUnseen } from "@/commons/components/pane/use-page-chat";
import type { BarActions } from "./ArtifactBar";
import { ArtifactShell, PageNotes } from "./ArtifactShell";
import { folderName, type ArtifactAt } from "./beside";
import { EditBar } from "./EditBar";
import { SharePanel } from "./SharePanel";
import { SourcesPanel } from "./SourcesPanel";
import { useChatCovers } from "./use-chat-covers";
import { useEditFollows } from "./use-edit-follows";
import { useLeaveAsks } from "./use-leave-asks";
import { useLetGoOutside } from "./use-let-go-outside";
import { usePageTold } from "./use-page-told";
import { useEditing } from "./use-editing";
import { frameZoomStyle, useFrameZoom, zoomBoxStyle } from "./use-frame-zoom";
import { usePageVersion } from "./use-page-version";
import { usePreviewFrame } from "./use-preview-frame";
import { useShares } from "./use-shares";
import { useSources } from "./use-sources";

export function ArtifactHtml({ at, mode, from, agentName, pages, unsaved }: { at: ArtifactAt; mode: "beside" | "full"; from?: string | undefined; agentName?: string | undefined; /** The pages of its artifact, by path. */ pages: readonly string[]; unsaved: RefObject<boolean> }) {
  const { agentId, path } = at;
  const me = useMe();
  const toast = useToast();
  const writer = canWrite(me.data ?? null);
  const [phone, setPhone] = useState(false);
  const zoom = useFrameZoom(at);
  const [error, setError] = useState<unknown>(null);
  /** A person's words a save refused: the frame shows the page as it is now, and these beside it. */
  const [lost, setLost] = useState<string[]>([]);
  const asks = useChatAsks(from);
  const chatted = mode === "full" && Boolean(from) && writer;
  const [chatState, setChatState] = usePageChatState();
  const editing = useEditing(agentId, path, {
    onError: setError,
    // In the box, not sent: the chat beside the page, or over it full screen, shown to take it.
    onAsk: (ask, page, channel) => {
      asks.add({ ...ask, page, channel, note: "" });
      if (chatted && chatState !== "expanded") setChatState("floating");
    },
  });
  // The minimized field has no rows: with elements picked, the chat stands as the panel, whose box takes them.
  const chatShown = asks.rows.length > 0 && chatState === "minimized" ? "floating" : chatState;
  const unseen = useUnseen(from ?? "", chatted && chatState === "closed");
  const save = useMutation({
    mutationFn: (edits: ArtifactEdit[]) => api.artifactEdit({ agent: agentId, path: editing.editPage ?? path, edits }),
    onSuccess: (done) => {
      toast.success(done.plain);
      took(done.sha256);
      setLost([]);
      setError(null);
      editing.end();
    },
    onError: (err: unknown, edits) => {
      setError(err);
      setLost(edits.map((edit) => edit.after.join("")));
      editing.end();
    },
  });
  const { about, ready, version, changedAt, took } = usePageVersion({ agentId, path, giveIds: writer, signingIn: me.isLoading, saving: save.isPending, onError: setError });
  const changes = [...editing.pending.values()];
  const leaving = useLeaveAsks(changes.length > 0, unsaved);
  useLetGoOutside(editing.frame, editing.channel);
  const behind = useEditFollows({ agentId, channel: editing.channel, editPage: editing.editPage, openedOn: editing.openedOn, unsaved: changes.length > 0, saving: save.isPending, reopen: editing.reopen });
  // Preview's address is asked for once the page's ids are given.
  const { src, reload } = usePreviewFrame({ agentId, editing, version, unsaved: changes.length > 0, enabled: ready, onError: setError });
  const sources = useSources(agentId, path, version);
  /** The one panel beside the page: one of its kinds at a time, or none. */
  const [side, setSide] = useState<"sources" | "share" | null>(null);
  const toSide = (kind: "sources" | "share") => setSide(side === kind ? null : kind);
  const shares = useShares(agentId, path, version);
  const chatFoot = useChatCovers({ frame: editing.frame, channel: editing.channel, started: editing.editable !== null, laid: `${chatShown} ${side}`, level: zoom.level });
  // On a phone the chat's field lies over the window's foot: the frame ends above it, or a page's last lines could
  // not be scrolled out from under it. A panel beside the page leaves the foot as it is, and a sheet lies over both.
  const underFrame = chatShown === "minimized" ? chatFoot.height : 0;
  const check = useQuery({ queryKey: ["artifact-check", agentId, path], queryFn: () => api.artifactCheck(agentId, path), retry: false, enabled: ready });
  const title = about?.title ?? folderName(path);
  const who = agentName ?? agentId;
  // While its conversation's turn works on it, the person's words wait: saved meanwhile, the turn wrote over them.
  const working = useTurnRunning(from ?? "", writer && !editing.channel);
  const waits = working ? `${who} is still working on this page: Edit opens when it is done.` : undefined;

  const actions: BarActions = {
    width: { phone, setPhone }, zoom, folder: isAdmin(me.data ?? null),
    // Drawn where the artifact names its sources, right or wrong: a page with none has no entry for them.
    ...(sources.present ? { sources: { count: sources.count, open: side === "sources", onPress: () => toSide("sources") } } : {}),
    // The page's live guest links are counted in the bar; whoever may only read sees them, and makes none.
    share: { live: shares.live, open: side === "share", onPress: () => toSide("share") },
    reload,
    ...(writer
      ? {
          mode: {
            editing: Boolean(editing.channel),
            onSelect: (edit: boolean) => (edit ? void editing.begin() : editing.end()),
            ...(waits ? { editOff: waits } : !ready || working || editing.opening ? { editOff: true as const } : {}),
            ...(changes.length > 0 ? { previewOff: "Save or discard your changes first." } : {}),
          },
        }
      : {}),
  };

  // A row from another load (kept across a reload) has no element here, and keeps its number.
  const refs = asks.rows.map((row) => (row.channel === editing.channel ? row.ref : ""));
  usePageTold(editing.frame, editing.channel, editing.editable, refs.join(","), from, zoom.level);

  const body = (
    <>
      {editing.channel ? (
        <EditBar who={who} asking={Boolean(from)} editable={editing.editable} computed={editing.computed} note={editing.note} behind={behind} changes={changes} saving={save.isPending} onSave={() => save.mutate(changes.map(({ id, before, after }) => ({ id, before, after })))} onDiscard={editing.end} />
      ) : null}
      {leaving}
      <PageNotes error={error} findings={check.data?.findings ?? []} lost={lost} />
      {/* The page, and the chat docked beside it when expanded from a laptop's width (`PageChat`); over it otherwise. */}
      <div className="flex min-h-0 flex-1 max-lg:flex-col" data-side-row="">
        <div className={cn("relative flex min-h-0 min-w-0 flex-1 justify-center", phone && "bg-base-200/60 py-3")} {...(underFrame > 0 ? { style: { paddingBottom: underFrame } } : {})} data-frame-room={underFrame}>
          {ready && src ? (
            // The frame's box: the frame is laid out larger or smaller than it and drawn to fill it (`frameZoomStyle`).
            <div className={cn("h-full overflow-hidden", phone ? "max-w-full rounded-xl border border-base-content/10" : "w-full")} style={zoomBoxStyle(zoom.level, phone)} data-zoom-box={zoom.level}>
              <iframe
                ref={editing.frame}
                key={src}
                src={src}
                onLoad={editing.onLoad}
                // What is typed while a Save is on its way went with the page's reload, unsaved and unsaid.
                inert={save.isPending}
                title={`Artifact ${title}`}
                // A page may save a file (a link to one of its folder, a table it exports); its policy holds Edit to none.
                sandbox="allow-scripts allow-downloads"
                // The frame holds no cookie or storage of the dashboard's, whatever origin the page is served from.
                {...{ credentialless: "" }}
                referrerPolicy="no-referrer"
                data-artifact-frame={editing.channel ? "edit" : "view"}
                data-version={version}
                className="block bg-white"
                style={frameZoomStyle(zoom.level)}
              />
            </div>
          ) : (
            <span className="loading loading-spinner loading-sm self-center" />
          )}
        </div>
        {chatted && from ? <PageChat from={from} agentId={agentId} who={who} title={title} shown={chatShown} onState={setChatState} onCovers={chatFoot.setFoot} /> : null}
        {side === "sources" ? <SourcesPanel agentId={agentId} path={path} version={version} onOutline={editing.outline} onClose={() => setSide(null)} /> : null}
        {side === "share" ? <SharePanel agentId={agentId} path={path} version={version} runs canWrite={writer} onClose={() => setSide(null)} /> : null}
      </div>
    </>
  );

  return (
    <ArtifactShell at={at} mode={mode} from={from} title={title} who={who} working={working} changedAt={changedAt} actions={actions} pages={pages} chat={chatted && chatState === "closed" ? { who, unseen, onOpen: () => setChatState("floating") } : undefined}>
      {body}
    </ArtifactShell>
  );
}
