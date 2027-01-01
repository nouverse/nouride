/**
 * Files in the conversation, in both directions.
 *
 * The rule is the one a person expects and no chat UI explains: **media plays or shows where it is,
 * everything else is something you open.** An image gets a thumbnail that grows into a popup, audio
 * and video get a player in place, and a file gets a row you click to open on the dashboard's preview
 * page (`modules/view`), which shows it as what it is or offers it to keep. Never in a tab of its own:
 * in an app that keeps one window that is the window, with no way back.
 *
 * The rule used to say "an image is something you look at, everything else is something you open",
 * and both halves of the media case were bolted on afterwards — audio first, then video, which until
 * then rendered as a file row nobody recognised as a video. Rewritten rather than amended, because a
 * stated rule with two exceptions is not the rule anybody is following.
 *
 * A file with no `url` is one whose bytes were never saved, or were swept by retention. It still shows
 * — the fact that it *was* sent is part of the conversation — but it does not pretend to be openable, and says no
 * more than that they are not on the server: a chat app's that no agent opened never were.
 *
 * Two or more pictures and videos in one message are an album (`Album.tsx`), above its other files: a video plays in
 * the gallery then, where one alone plays in place.
 *
 * Where the page has a pane beside the conversation (`OpenPaneContext`, the Chats page), every file the dashboard can
 * draw has **Open** and opens there as the pane's `file` kind (`chat-file.ts`): a picture and an album's tile by a
 * press on it, a sound and a video by the Open beside their name, any other by its row. A file it cannot draw is a
 * row that downloads it. Without a pane (the floating chat, a room) each opens as above, full screen.
 *
 * What the agent wrote under a file it sent stands under that file, as in a chat app; an album's under the album.
 */

import { type ReactNode, useContext, useEffect, useMemo, useState } from "react";
import { ChevronRight, Download, ImageOff, LoaderCircle, Video } from "lucide-react";
import { api } from "@/commons/lib/api";
import type { TurnAttachment } from "@nouride/wire";
import { fileIconFor } from "@/commons/components/ui/FileDrop";
import { Markdown } from "@/commons/components/ui/Markdown";
import { QueuedPicture } from "@/commons/components/ui/QueuedPicture";
import { isMarkdownFile, MarkdownPreview } from "@/commons/components/ui/MarkdownPreview";
import { formatBytes } from "@/commons/lib/format";
import { Leaving } from "@/commons/components/ui/OverPage";
import { Lightbox } from "@/commons/components/ui/Lightbox";
import { ToView } from "@/commons/components/ui/ToView";
import { Album } from "./Album";
import { OpenPaneContext } from "@/commons/components/pane/open";
import { useQueued } from "@/commons/hooks/use-queued";
import { FILE_KIND, fileIdOf, opensInPane } from "@/commons/lib/chat-file";
import { archiveName, archiveOf, saveAs } from "@/commons/lib/download-all";

function isImage(file: TurnAttachment): boolean {
  return file.mimeType.startsWith("image/") || file.kind === "image";
}

/**
 * Audio, including a voice note.
 *
 * Both get a player rather than a download row, because the thing you do with a voice note is listen
 * to it — and a row that has to be opened in a new tab to be heard is a row nobody plays twice. The
 * daemon serves these inline for the same reason.
 */
function isAudio(file: TurnAttachment): boolean {
  return file.mimeType.startsWith("audio/") || file.kind === "audio" || file.kind === "voice";
}

/**
 * Video.
 *
 * `kind` as well as the MIME type, and it matters more here than for the others: a clip that arrives
 * from a chat platform can carry `application/octet-stream` when the platform did not sniff it, and
 * an agent-produced screen capture is exactly the file most worth showing.
 */
function isVideo(file: TurnAttachment): boolean {
  return file.mimeType.startsWith("video/") || file.kind === "video";
}

/**
 * A picture of a message, not one of an album: it opens on the preview page, as a PDF or any other file does. It opened a
 * lightbox first, and only that box's "open" reached the page with the picture's name, size and download.
 */
function ImageTile({ src, file, onOpen }: { src: string; file: TurnAttachment; /** Opens it in the pane, where there is one. */ onOpen?: (() => void) | undefined }) {
  const [broken, setBroken] = useState(false);
  const TILE = "group relative rounded-xl overflow-hidden border border-base-content/[0.12] bg-base-200/50 hover:border-primary/40 transition-colors";
  const drawn = (
    <>
      {/* Its place is a photograph's until it is there: four wide and three high, as tall as one is drawn. */}
      <QueuedPicture src={src} alt={file.name} isKept place="h-48 w-64" className="block max-h-48 max-w-[260px] object-cover" onError={() => setBroken(true)} />
      <span className="absolute inset-x-0 bottom-0 px-2 py-1 bg-black/55 text-white text-[10px] font-mono truncate opacity-0 group-hover:opacity-100 transition-opacity">
        {file.name}
      </span>
    </>
  );
  if (onOpen && !broken) {
    return (
      <button type="button" onClick={onOpen} className={`${TILE} cursor-pointer`} title={`Open ${file.name}`} aria-label={`Open ${file.name}`} data-file-open>
        {drawn}
      </button>
    );
  }

  if (broken) {
    return (
      <ToView src={src} name={file.name} className="flex items-center gap-2 px-2 py-1.5 rounded-xl border border-base-content/[0.12] bg-base-100/80 text-[11px] text-base-content/70" title={`${file.name}: could not be displayed`}>
        <ImageOff size={13} className="text-base-content/40" />
        <span className="truncate max-w-[160px]">{file.name}</span>
      </ToView>
    );
  }

  return (
    <ToView src={src} name={file.name} className={TILE} title={`${file.name}${file.bytes === undefined ? "" : ` · ${formatBytes(file.bytes)}`}`}>
      {drawn}
    </ToView>
  );
}

/** Open, beside the name of a file that plays where it stands. */
function OpenBeside({ name, onOpen }: { name: string; onOpen: () => void }) {
  return (
    <button type="button" className="btn btn-ghost btn-xs max-sm:btn-sm ml-auto shrink-0 rounded-lg font-sans text-secondary" onClick={onOpen} title={`Open ${name}`} data-file-open>
      Open
    </button>
  );
}

/** A sound up to this is asked how long it is before it is played, which a browser mostly reads all of it for. */
const SHORT_BYTES = 1_000_000;

/**
 * A width of its own, up to the reply's: with none the row was as wide as the file's name, and the browser's player in
 * it had room for its play button alone, with no time and no line to move along.
 *
 * A voice note says how long it is before it is played, read at its turn among the pictures. A longer sound is fetched
 * by whoever plays it.
 */
function AudioRow({ src, file, onOpen }: { src: string; file: TurnAttachment; onOpen?: (() => void) | undefined }) {
  const isShort = file.bytes !== undefined && file.bytes <= SHORT_BYTES;
  const { at, stage, over } = useQueued<HTMLAudioElement>(isShort ? src : null, true);
  // A browser told to save data reads none of it, and does not say so: the next one is not held up for that.
  useEffect(() => {
    if (stage !== "asked") return undefined;
    const waits = setTimeout(() => over(false), 5_000);
    return () => clearTimeout(waits);
  }, [stage, over]);
  const Icon = fileIconFor(file.mimeType);
  return (
    <div className="flex w-[300px] max-w-full flex-col gap-1.5 p-2 rounded-xl border border-base-content/[0.12] bg-base-100/80" data-audio-row>
      <span className="flex items-center gap-1.5 text-[10px] font-mono text-base-content/65">
        <Icon size={11} className="shrink-0 text-base-content/40" />
        <span className="truncate">{file.name}</span>
        {file.kind === "voice" && <span className="text-primary/70 shrink-0">voice note</span>}
        {onOpen ? <OpenBeside name={file.name} onOpen={onOpen} /> : null}
      </span>
      <audio ref={at} src={src} controls preload={stage === "waits" ? "none" : "metadata"} onLoadedMetadata={() => over(true)} onError={() => over(false)} className="w-full h-8" />
    </div>
  );
}

function VideoTile({ src, file, onOpen }: { src: string; file: TurnAttachment; onOpen?: (() => void) | undefined }) {
  const [broken, setBroken] = useState(false);

  // A codec the browser does not have is the one failure a player cannot show for itself: the element
  // just sits there black. Falling back to the row at least says what the file is and opens it.
  if (broken) return <FileRow src={src} file={file} onOpen={onOpen} />;

  return (
    <div className="flex flex-col gap-1.5 p-2 rounded-xl border border-base-content/[0.12] bg-base-100/80 max-w-[320px]">
      <span className="flex items-center gap-1.5 text-[10px] font-mono text-base-content/65">
        <Video size={11} className="shrink-0 text-base-content/40" />
        <span className="truncate">{file.name}</span>
        {file.bytes !== undefined && (
          <span className="shrink-0 text-base-content/65">{formatBytes(file.bytes)}</span>
        )}
        {onOpen ? <OpenBeside name={file.name} onOpen={onOpen} /> : null}
      </span>
      {/* Nothing of it until it is played. A browser asked for its first frame and its length alone reads hundreds of
          kilobytes of each clip, and of one that says its length at its end, all of it. */}
      <video
        src={src}
        controls
        playsInline
        preload="none"
        onError={() => setBroken(true)}
        // As wide and high as most clips until it says what it is: its place grew under the finger that played it.
        className="aspect-[auto_16/9] w-full max-h-64 rounded-lg bg-black"
      />
    </div>
  );
}

/**
 * `onRead`: a file read in place — markdown, shown rendered — rather than opened on the preview page. `onOpen`: opened
 * in the pane, where there is one. `keeps`: a file the pane cannot draw, beside one: its row downloads it.
 */
function FileRow({ src, file, onRead, onOpen, keeps = false }: { src: string | null; file: TurnAttachment; onRead?: () => void; onOpen?: (() => void) | undefined; keeps?: boolean }) {
  const Icon = fileIconFor(file.mimeType);
  const body = (
    <>
      <span className="size-8 rounded-lg bg-base-200/70 grid place-items-center shrink-0">
        <Icon size={14} className="text-base-content/50" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{file.name}</span>
        <span className="block text-[10px] text-base-content/65 font-mono">
          {file.bytes === undefined ? file.mimeType : formatBytes(file.bytes)}
          {src ? "" : " · not on this server"}
        </span>
      </span>
      {src && onOpen ? <span className="shrink-0 font-semibold text-secondary">Open</span> : src && keeps ? <Download size={13} className="shrink-0 text-base-content/50" aria-hidden="true" /> : src ? <ChevronRight size={12} className="shrink-0 text-base-content/35" /> : null}
    </>
  );

  const className =
    "flex items-center gap-2 pl-1.5 pr-2 py-1.5 rounded-xl border border-base-content/[0.12] bg-base-100/80 text-[11px] max-w-[260px] text-base-content/80";

  if (src && onOpen) {
    return (
      <button type="button" onClick={onOpen} className={`${className} text-left hover:border-primary/40 transition-colors`} title={`Open ${file.name}`} data-file-open>
        {body}
      </button>
    );
  }
  if (src && keeps) {
    return (
      <a href={src} download={file.name} className={`${className} hover:border-primary/40 transition-colors`} title={`Download ${file.name}`} data-file-download>
        {body}
      </a>
    );
  }
  if (src && onRead) {
    return (
      <button type="button" onClick={onRead} className={`${className} text-left hover:border-primary/40 transition-colors`} title={`Read ${file.name}`}>
        {body}
      </button>
    );
  }

  // A file with nothing behind it is not a link. A dead link that looks live is worse than a label.
  return src ? (
    <ToView src={src} name={file.name} className={`${className} hover:border-primary/40 transition-colors`} title={`Open ${file.name}`}>
      {body}
    </ToView>
  ) : (
    <span className={`${className} text-base-content/65`}>{body}</span>
  );
}

/** A file with the words under it, in a column no wider than a file is drawn; a file with none is itself alone. */
function Captioned({ words, children }: { words: string | undefined; children: ReactNode }) {
  if (!words) return children;
  return (
    <div className="flex min-w-0 max-w-[min(20rem,100%)] flex-col items-start gap-1.5">
      {children}
      <Caption words={words} />
    </div>
  );
}

function Caption({ words }: { words: string }) {
  return (
    <div className="w-fit max-w-[min(20rem,100%)] text-base-content/80" data-file-caption>
      <Markdown source={words} compact />
    </div>
  );
}

/**
 * "Download all": a message's files as one archive, built in the browser (`commons/lib/download-all.ts`), for a set
 * of two or more that are still on disk. It says how far it is while it fetches, and which file stopped it.
 */
function DownloadAll({ files, align }: { files: { name: string; url: string }[]; align: "start" | "end" }) {
  const [state, setState] = useState<{ done: number } | { failed: string } | null>(null);
  const busy = state !== null && "done" in state;
  const run = async () => {
    setState({ done: 0 });
    try {
      const archive = await archiveOf(files, (done) => setState({ done }));
      saveAs(archive, archiveName(files.map((file) => file.name)));
      setState(null);
    } catch (err) {
      setState({ failed: err instanceof Error ? err.message : String(err) });
    }
  };
  return (
    <div className={`flex flex-wrap items-center gap-2 text-[11px] ${align === "end" ? "justify-end" : "justify-start"}`}>
      <button type="button" className="btn btn-ghost btn-xs max-sm:btn-sm gap-1 rounded-lg text-base-content/75" onClick={() => void run()} disabled={busy}>
        {busy ? <LoaderCircle size={12} className="animate-spin" aria-hidden="true" /> : <Download size={12} aria-hidden="true" />}
        {busy ? `Getting ${state.done} of ${files.length}…` : `Download all (${files.length})`}
      </button>
      {state !== null && "failed" in state && <span className="text-error">Not downloaded: {state.failed}.</span>}
    </div>
  );
}

export function AttachmentList({
  sessionId = "",
  files,
  align = "start",
}: {
  /** Whose files they are, a turn's: a room message's say where they are themselves (`api.attachmentUrl`). */
  sessionId?: string;
  files: TurnAttachment[];
  align?: "start" | "end";
}) {
  /** Which of the message's pictures is open: they open as one set, a gallery. */
  const [open, setOpen] = useState<number | null>(null);
  /** What an album could not draw, by address: drawn below it as the file it is. */
  const [broken, setBroken] = useState<ReadonlySet<string>>(new Set());
  /** A markdown file read in place (0.8.11) — a mission's `report.md` above all — not a download. */
  const [reading, setReading] = useState<{ src: string; name: string } | null>(null);
  const openPane = useContext(OpenPaneContext);
  /** The way a file opens in the pane; none where there is no pane, or the file is not one it draws. */
  const opens = (file: TurnAttachment) => (openPane && opensInPane(file) ? () => openPane({ kind: FILE_KIND, id: fileIdOf(file)! }) : undefined);
  // One object while the same picture is asked for: `Leaving` keeps what it was given, and the first picture is 0.
  const opened = useMemo(() => (open === null ? null : { at: open }), [open]);

  if (files.length === 0) return null;
  const media = files.flatMap((file) => {
    const src = api.attachmentUrl(sessionId, file);
    return src && !broken.has(src) && (isImage(file) || isVideo(file)) ? [{ src, name: file.name, video: !isImage(file), file }] : [];
  });
  const album = media.length > 1;
  // The gallery is the album's: a picture alone opens on the preview page, and a video alone plays where it is.
  const pictures = album ? media : [];
  const inAlbum = new Set(album ? media.map((one) => one.src) : []);
  const below = files.flatMap((file, index) => {
    const src = api.attachmentUrl(sessionId, file);
    return src && inAlbum.has(src) ? [] : [{ file, index, src }];
  });
  const kept = files.flatMap((file) => {
    const url = api.attachmentUrl(sessionId, file);
    return url ? [{ name: file.name, url }] : [];
  });
  /** A file on its own, as what it is. */
  const drawn = (file: TurnAttachment, src: string | null) => {
    if (isImage(file) && src) return <ImageTile src={src} file={file} onOpen={opens(file)} />;
    if (isAudio(file) && src) return <AudioRow src={src} file={file} onOpen={opens(file)} />;
    if (isVideo(file) && src) return <VideoTile src={src} file={file} onOpen={opens(file)} />;
    if (openPane) return <FileRow src={src} file={file} onOpen={opens(file)} keeps />;
    if (isMarkdownFile(file.name, file.mimeType) && src) return <FileRow src={src} file={file} onRead={() => setReading({ src, name: file.name })} />;
    return <FileRow src={src} file={file} />;
  };

  return (
    <>
      {album && (
        <Album
          items={media}
          align={align}
          // Beside the conversation where there is a pane, each a page of the message's files; else the gallery.
          onOpen={(at) => (opens(media[at]!.file) ?? (() => setOpen(at)))()}
          onBroken={(src) => setBroken((now) => new Set(now).add(src))}
        />
      )}
      {album && media.map(({ src, file }) => (file.caption ? <Caption key={src} words={file.caption} /> : null))}
      {below.length > 0 && (
        // Each as tall as itself: stretched to the row's height, a file's row beside a tall picture was a tall empty box.
        <div
          className={`flex flex-wrap items-start gap-2 ${align === "end" ? "justify-end" : "justify-start"} max-w-[85%] sm:max-w-[75%]`}
          data-file-rows
        >
          {below.map(({ file, index, src }) => (
            <Captioned key={`${file.name}-${index}`} words={file.caption}>
              {drawn(file, src)}
            </Captioned>
          ))}
        </div>
      )}
      {kept.length > 1 && <DownloadAll files={kept} align={align} />}

      <Leaving value={pictures.length > 0 && opened}>{({ at }) => <Lightbox pictures={pictures} at={at} onClose={() => setOpen(null)} />}</Leaving>
      <Leaving value={reading}>{(file) => <MarkdownPreview name={file.name} url={file.src} onClose={() => setReading(null)} />}</Leaving>
    </>
  );
}
