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
 * — the fact that it *was* sent is part of the conversation — but it does not pretend to be openable.
 *
 * Two or more pictures and videos in one message are an album (`Album.tsx`), above its other files: a video plays in
 * the gallery then, where one alone plays in place.
 */

import { useMemo, useState } from "react";
import { ChevronRight, Download, ImageOff, LoaderCircle, Video } from "lucide-react";
import { api } from "@/commons/lib/api";
import type { TurnAttachment } from "@nouride/wire";
import { fileIconFor } from "@/commons/components/ui/FileDrop";
import { isMarkdownFile, MarkdownPreview } from "@/commons/components/ui/MarkdownPreview";
import { formatBytes } from "@/commons/lib/format";
import { Leaving } from "@/commons/components/ui/OverPage";
import { Lightbox } from "@/commons/components/ui/Lightbox";
import { ToView } from "@/commons/components/ui/ToView";
import { Album } from "./Album";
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

function ImageTile({ src, file, onOpen }: { src: string; file: TurnAttachment; onOpen: () => void }) {
  const [broken, setBroken] = useState(false);

  if (broken) {
    return (
      <ToView src={src} name={file.name} className="flex items-center gap-2 px-2 py-1.5 rounded-xl border border-base-content/[0.12] bg-base-100/80 text-[11px] text-base-content/70" title={`${file.name}: could not be displayed`}>
        <ImageOff size={13} className="text-base-content/40" />
        <span className="truncate max-w-[160px]">{file.name}</span>
      </ToView>
    );
  }

  return (
    <button
      type="button"
      onClick={onOpen}
      className="group relative rounded-xl overflow-hidden border border-base-content/[0.12] bg-base-200/50 hover:border-primary/40 transition-colors"
      title={`${file.name}${file.bytes === undefined ? "" : ` · ${formatBytes(file.bytes)}`}`}
    >
      <img
        src={src}
        alt={file.name}
        loading="lazy"
        onError={() => setBroken(true)}
        className="max-h-48 max-w-[260px] object-cover block cursor-zoom-in"
      />
      <span className="absolute inset-x-0 bottom-0 px-2 py-1 bg-black/55 text-white text-[10px] font-mono truncate opacity-0 group-hover:opacity-100 transition-opacity">
        {file.name}
      </span>
    </button>
  );
}

function AudioRow({ src, file }: { src: string; file: TurnAttachment }) {
  const Icon = fileIconFor(file.mimeType);
  return (
    <div className="flex flex-col gap-1.5 p-2 rounded-xl border border-base-content/[0.12] bg-base-100/80 max-w-[300px]">
      <span className="flex items-center gap-1.5 text-[10px] font-mono text-base-content/65">
        <Icon size={11} className="shrink-0 text-base-content/40" />
        <span className="truncate">{file.name}</span>
        {file.kind === "voice" && <span className="text-primary/70 shrink-0">voice note</span>}
      </span>
      {/* `preload="metadata"` so the duration shows without pulling the whole file for every message
          in a long transcript. */}
      <audio src={src} controls preload="metadata" className="w-full h-8" />
    </div>
  );
}

function VideoTile({ src, file }: { src: string; file: TurnAttachment }) {
  const [broken, setBroken] = useState(false);

  // A codec the browser does not have is the one failure a player cannot show for itself: the element
  // just sits there black. Falling back to the row at least says what the file is and opens it.
  if (broken) return <FileRow src={src} file={file} />;

  return (
    <div className="flex flex-col gap-1.5 p-2 rounded-xl border border-base-content/[0.12] bg-base-100/80 max-w-[320px]">
      <span className="flex items-center gap-1.5 text-[10px] font-mono text-base-content/65">
        <Video size={11} className="shrink-0 text-base-content/40" />
        <span className="truncate">{file.name}</span>
        {file.bytes !== undefined && (
          <span className="shrink-0 text-base-content/65">{formatBytes(file.bytes)}</span>
        )}
      </span>
      {/* `preload="metadata"` so the poster frame and duration appear without pulling the whole clip
          for every message in a long transcript — the daemon answers range requests, so this is one
          small read rather than the file. */}
      <video
        src={src}
        controls
        playsInline
        preload="metadata"
        onError={() => setBroken(true)}
        className="w-full max-h-64 rounded-lg bg-black"
      />
    </div>
  );
}

/** `onRead`: a file read in place — markdown, shown rendered — rather than opened on the preview page. */
function FileRow({ src, file, onRead }: { src: string | null; file: TurnAttachment; onRead?: () => void }) {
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
          {src ? "" : " · no longer on disk"}
        </span>
      </span>
      {src && <ChevronRight size={12} className="shrink-0 text-base-content/35" />}
    </>
  );

  const className =
    "flex items-center gap-2 pl-1.5 pr-2 py-1.5 rounded-xl border border-base-content/[0.12] bg-base-100/80 text-[11px] max-w-[260px] text-base-content/80";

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
  sessionId,
  files,
  align = "start",
}: {
  sessionId: string;
  files: TurnAttachment[];
  align?: "start" | "end";
}) {
  /** Which of the message's pictures is open: they open as one set, a gallery. */
  const [open, setOpen] = useState<number | null>(null);
  /** What an album could not draw, by address: drawn below it as the file it is. */
  const [broken, setBroken] = useState<ReadonlySet<string>>(new Set());
  /** A markdown file read in place (0.8.11) — a mission's `report.md` above all — not a download. */
  const [reading, setReading] = useState<{ src: string; name: string } | null>(null);
  // One object while the same picture is asked for: `Leaving` keeps what it was given, and the first picture is 0.
  const opened = useMemo(() => (open === null ? null : { at: open }), [open]);

  if (files.length === 0) return null;
  const media = files.flatMap((file) => {
    const src = api.attachmentUrl(sessionId, file);
    return src && !broken.has(src) && (isImage(file) || isVideo(file)) ? [{ src, name: file.name, video: !isImage(file) }] : [];
  });
  const album = media.length > 1;
  // The gallery is the album where there is one, and else the one picture: a video alone plays where it is.
  const pictures = album ? media : media.filter((one) => !one.video);
  const inAlbum = new Set(album ? media.map((one) => one.src) : []);
  const below = files.flatMap((file, index) => {
    const src = api.attachmentUrl(sessionId, file);
    return src && inAlbum.has(src) ? [] : [{ file, index, src }];
  });
  const kept = files.flatMap((file) => {
    const url = api.attachmentUrl(sessionId, file);
    return url ? [{ name: file.name, url }] : [];
  });

  return (
    <>
      {album && (
        <Album
          items={media}
          align={align}
          onOpen={setOpen}
          onBroken={(src) => setBroken((now) => new Set(now).add(src))}
        />
      )}
      {below.length > 0 && (
        <div
          className={`flex flex-wrap gap-2 ${align === "end" ? "justify-end" : "justify-start"} max-w-[85%] sm:max-w-[75%]`}
        >
          {below.map(({ file, index, src }) => {
            if (isImage(file) && src) {
              return (
                <ImageTile
                  key={`${file.name}-${index}`}
                  src={src}
                  file={file}
                  onOpen={() => setOpen(pictures.findIndex((picture) => picture.src === src))}
                />
              );
            }
            if (isAudio(file) && src) {
              return <AudioRow key={`${file.name}-${index}`} src={src} file={file} />;
            }
            if (isVideo(file) && src) {
              return <VideoTile key={`${file.name}-${index}`} src={src} file={file} />;
            }
            if (isMarkdownFile(file.name, file.mimeType) && src) {
              return <FileRow key={`${file.name}-${index}`} src={src} file={file} onRead={() => setReading({ src, name: file.name })} />;
            }
            return <FileRow key={`${file.name}-${index}`} src={src} file={file} />;
          })}
        </div>
      )}
      {kept.length > 1 && <DownloadAll files={kept} align={align} />}

      <Leaving value={pictures.length > 0 && opened}>{({ at }) => <Lightbox pictures={pictures} at={at} onClose={() => setOpen(null)} />}</Leaving>
      <Leaving value={reading}>{(file) => <MarkdownPreview name={file.name} url={file.src} onClose={() => setReading(null)} />}</Leaving>
    </>
  );
}
