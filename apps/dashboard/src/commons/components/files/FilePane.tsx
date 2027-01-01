/**
 * A conversation's file as a kind of the pane (`pane/Pane.tsx`): one a person attached or an agent sent, by its turn
 * and its place among the turn's files (`chat-file.ts`). It only shows: the file as what it is (`OpenedFile`, the
 * preview page's own drawing), under a bar with its name, what it is, its size, who sent it and when, Download, and
 * Open in a tab, which is the dashboard's preview page of it. As the whole screen (a phone) it has no Open in a tab:
 * the file has the screen already, and the bar there is one row. Nothing of it is edited, shared or sourced.
 *
 * The files of one message page together. When the agent sends a file of the same name again while this one is open,
 * the pane shows the new one and says who changed it.
 */

import { useEffect, useRef, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { Download, ExternalLink, FileQuestion } from "lucide-react";
import { OlderLine } from "@/commons/components/chat/OlderLine";
import { PANE_PILL, PANE_ROUND, PaneFrame, usePane } from "@/commons/components/pane/Pane";
import { TextLoading } from "@/commons/components/ui/Skeleton";
import { EmptyState, ErrorNote } from "@/commons/components/ui/ui";
import { useChatAgents } from "@/commons/hooks/use-chat-agents";
import { useOlderTurns } from "@/commons/hooks/use-older-turns";
import { api } from "@/commons/lib/api";
import { FILE_KIND, fileIn, sentAgain, shownAs, type FoundFile } from "@/commons/lib/chat-file";
import { isMarkdown } from "@/commons/lib/files/paths";
import { isTableFile } from "@/commons/lib/files/table";
import { ago, formatBytes } from "@/commons/lib/format";
import { openFile, viewPage } from "@/commons/lib/view";
import { CutNote, OpenedFile } from "./Opened";
import { showsError } from "@/commons/lib/held-read";

/** What a file is, in a word, for its bar. */
const WORDS = { picture: "Picture", video: "Video", audio: "Sound", pdf: "PDF", text: "Text", other: "File" } as const;

/** Files an agent sent again while the one before was open, by the new one's id: who sent it, and when it was seen. */
const changed = new Map<string, { by: string; at: number }>();

function Missing({ title, description }: { title: string; description: string }) {
  return (
    <PaneFrame title={title}>
      <EmptyState icon={FileQuestion} title="Nothing to show here" description={description} className="py-8" />
    </PaneFrame>
  );
}

function Opened({ id, found, src }: { id: string; found: FoundFile; src: string }) {
  const router = useRouter();
  const pane = usePane();
  const agents = useChatAgents();
  const { file, turn, pages } = found;
  const read = useQuery({ queryKey: ["view", src, file.name], queryFn: () => openFile(src, file.name), retry: false });
  const agent = agents.nameOf(turn.agentId);
  const sent = file.direction === "out";
  const what = isMarkdown(file.name) ? "Markdown" : isTableFile(file.name) ? "Table" : WORDS[read.data?.kind === "page" ? "text" : (read.data?.kind ?? shownAs(file))];
  const size = read.data?.bytes ?? file.bytes;
  const line = [what, size === undefined || size === null ? null : formatBytes(size), sent ? agent : (turn.senderName ?? "You"), ago(sent ? (turn.endedAt ?? turn.startedAt) : turn.startedAt)].filter(Boolean).join(" · ");
  const keep = (primary: boolean): ReactNode => (
    <a href={src} download={file.name} className={primary ? "btn btn-primary btn-sm gap-1.5 rounded-lg" : "btn btn-ghost btn-sm gap-1.5 rounded-lg"} data-shown-keep>
      <Download size={14} aria-hidden="true" /> Download
    </a>
  );
  const buttons = (
    <>
      <a href={src} download={file.name} className={PANE_PILL} title="Download" data-file-download>
        <Download size={14} aria-hidden="true" />
        <span className="@max-md/bar:sr-only">Download</span>
      </a>
      {pane.mode === "beside" ? (
        <a href={`${router.basepath.replace(/\/+$/, "")}${viewPage(src, file.name)}`} target="_blank" rel="noopener" className={PANE_ROUND} aria-label="Open in a tab" title="Open in a tab" data-file-tab>
          <ExternalLink size={14} aria-hidden="true" />
        </a>
      ) : null}
    </>
  );
  const words = read.data?.kind === "text";
  // A table scrolls in a box of its own, which takes the pane's height: its header stays where it is.
  const table = words && isTableFile(file.name);
  return (
    <PaneFrame title={file.name} line={line} pages={pages} buttons={buttons} changed={changed.get(id) ?? null} chat={{ agentId: turn.agentId, who: agent }} tag={{ "data-file-pane": id }}>
      <div className={table ? "flex min-h-0 min-w-0 flex-1 flex-col gap-3 p-3" : words ? "min-h-0 min-w-0 flex-1 space-y-3 overflow-auto overscroll-contain p-3" : "flex min-h-0 min-w-0 flex-1 items-center justify-center overflow-auto p-3"} data-file-shown={read.data?.kind ?? ""}>
        {showsError(read) ? <ErrorNote error={read.error} /> : !read.data ? <TextLoading lines={6} /> : (
          <>
            {read.data.cut ? <CutNote /> : null}
            <OpenedFile src={src} name={file.name} read={read.data} keep={keep} fill />
          </>
        )}
      </div>
    </PaneFrame>
  );
}

export function FilePane({ id }: { id: string }) {
  const pane = usePane();
  const agents = useChatAgents();
  // The conversation's own turns, as it holds them: read again when a turn ends, which is when a file sent is there.
  const transcript = useQuery({ queryKey: ["transcript", pane.from], queryFn: () => api.transcript(pane.from), staleTime: 30_000 });
  // One of a turn older than the newest is in what is read for it.
  const beforeNewest = transcript.data !== undefined && !fileIn(transcript.data.turns, id);
  const { whole: [whole], older } = useOlderTurns(pane.from, [{ place: { sessionId: pane.from }, newest: transcript.data }], beforeNewest);
  const turns = whole?.turns;
  const ended = turns ? fileIn(turns, id) : null;
  // The transcript holds finished turns only: what the person attached to the turn still running is in `/live`, and
  // its file was not there to open until that turn ended.
  const running = useQuery({ queryKey: ["file-pane-live", pane.from], queryFn: () => api.live(pane.from, 0), enabled: turns !== undefined && !ended, staleTime: 5_000 });
  const found = ended ?? (running.data?.turn ? fileIn([running.data.turn], id) : null);
  const again = turns ? sentAgain(turns, id) : null;
  /** The newest file of this name when this one was opened: a person who opens an older one is left looking at it. */
  const newest = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!turns) return;
    const now = again?.id ?? null;
    if (newest.current === undefined || now === null || now === newest.current) {
      newest.current = now;
      return;
    }
    newest.current = now;
    changed.set(now, { by: agents.nameOf(again!.turn.agentId), at: Date.now() });
    pane.onOpen({ kind: FILE_KIND, id: now });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- by the newest file's id alone: `pane` and `agents` are new each render
  }, [turns, again?.id]);

  if (showsError(transcript)) {
    return (
      <PaneFrame title="Not opened">
        <div className="p-3">
          <ErrorNote error={transcript.error} />
        </div>
      </PaneFrame>
    );
  }
  if (!found && older.failed) {
    return (
      <PaneFrame title="Not opened">
        <OlderLine older={older} />
      </PaneFrame>
    );
  }
  if (transcript.isPending || (!found && (running.isPending || older.left))) {
    return (
      <PaneFrame title="Opening…">
        <span className="loading loading-spinner loading-sm m-auto" />
      </PaneFrame>
    );
  }
  const src = found ? api.attachmentUrl(found.turn.sessionId ?? pane.from, found.file) : null;
  if (!found || !src) return <Missing title="Not a file of this conversation" description="This address names no file sent or attached here, or one whose bytes are no longer kept." />;
  return <Opened id={id} found={found} src={src} />;
}
