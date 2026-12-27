/**
 * What a mission handed back — its report and its files — across the page under its meters (0.8.8), folded to a
 * screenful until opened. It was a card in the side column, and a report of a few hundred words made that column a
 * scroll of its own, the questions and what decides "done" far below it.
 *
 * Every file it handed back is here, sent to its chat or not: a picture its report names drawn in place, its other
 * pictures as one album under it, the rest listed by name, each opened on the preview page or downloaded. Only what
 * was sent was shown before, so a mission told to screenshot its work named paths nobody could open.
 */

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Download, FileText, Send } from "lucide-react";
import type { MissionFile } from "@nouride/wire";
import { ToView } from "@/commons/components/ui/ToView";
import { dayOf } from "@/commons/lib/when";
import { api } from "@/commons/lib/api";
import { Markdown } from "@/commons/components/ui/Markdown";
import { OwnPictures } from "@/commons/components/ui/markdown/Picture";
import { MarkdownPreview } from "@/commons/components/ui/MarkdownPreview";
import { Lightbox } from "@/commons/components/ui/Lightbox";
import { Album } from "@/commons/components/chat/Album";
import { cn } from "@/commons/lib/utils";
import { inFolder } from "../lib/mission";
import { Leaving } from "@/commons/components/ui/OverPage";

/** The endings the daemon serves as a result's picture (`GET /missions/:id/files/:index`). */
const PICTURE = /\.(png|jpe?g|gif|webp)$/i;
/** What the daemon serves to be shown rather than downloaded (`routes/mission-files.ts`), a note's files too: opened on the preview page. */
export const SHOWN = /\.(png|jpe?g|gif|webp|pdf|txt|md|log|csv|json)$/i;
/** How long a mission's folder is kept after it ends (`missions/limits.ts` `KEEP_MS`): its files go with it. */
const KEPT_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Which of a mission's result files a report means by a picture's name: the file as its folder has it
 * (`charts/flow.png`), or its name alone (`flow.png`), with or without a leading `./`. The address to draw it from,
 * or null where the name is none of them or is no picture.
 */
export function ownPicture(missionId: string, files: readonly MissionFile[], workdir: string, name: string): string | null {
  // As written, or as a link writes a space: a name that does not decode is taken as it stands.
  let asked = name.trim();
  try {
    asked = decodeURIComponent(asked);
  } catch {
    /* as it stands */
  }
  asked = asked.replace(/^\.\//, "");
  const index = files.findIndex(({ path, held }) => !held && PICTURE.test(path) && (inFolder(path, workdir) === asked || path === asked || path.slice(path.lastIndexOf("/") + 1) === asked));
  return index < 0 ? null : api.missionFileUrl(missionId, index);
}

/** The pictures its report draws in place, by their place among its files: not listed again under it. */
function drawnIn(report: string | null, missionId: string, files: readonly MissionFile[], workdir: string): Set<string> {
  const drawn = new Set<string>();
  for (const [, name] of (report ?? "").matchAll(/!\[[^\]]*\]\(([^)\s]+)\)/g)) {
    const address = name ? ownPicture(missionId, files, workdir, name) : null;
    if (address) drawn.add(address);
  }
  return drawn;
}

export function MissionResult({ missionId, report, files, workdir, endedAt }: { missionId: string; report: string | null; files: MissionFile[]; workdir: string; endedAt: number | null }) {
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);
  /** `report.md` opened whole, as the chat received it (0.8.11). */
  const [reading, setReading] = useState(false);
  const body = useRef<HTMLDivElement>(null);

  // The press to open only where the fold cuts it, measured as a few lines of words are (`Clamped`).
  useLayoutEffect(() => {
    const shown = body.current;
    if (!shown || open) return;
    const measure = () => setCut(shown.scrollHeight > shown.clientHeight + 1);
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [report, open]);

  // A picture the report names among the mission's own result files is drawn in place, here and in the report opened whole.
  const pictures = (name: string) => ownPicture(missionId, files, workdir, name);
  return (
    <OwnPictures.Provider value={pictures}>
    <div className="space-y-3">
      {report && (
        <div className="relative">
          <div ref={body} className={cn("text-sm leading-relaxed [overflow-wrap:anywhere]", !open && "max-h-72 overflow-hidden")}>
            <Markdown source={report} />
          </div>
          {cut && !open && <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-base-100 to-transparent" />}
        </div>
      )}
      {report && (
        <div className="flex flex-wrap items-center gap-1 -ml-2">
          <button type="button" className="btn btn-ghost btn-xs gap-1 rounded-lg font-mono" onClick={() => setReading(true)}>
            <FileText size={12} aria-hidden="true" /> Full report
          </button>
          {(cut || open) && (
            <button type="button" className="btn btn-ghost btn-xs rounded-lg" aria-expanded={open} onClick={() => setOpen((was) => !was)}>
              {open ? "Show less" : "Show the whole result"}
            </button>
          )}
        </div>
      )}
      <Leaving value={reading && report}>{(source) => <MarkdownPreview name="report.md" source={source} onClose={() => setReading(false)} />}</Leaving>
      <FileList missionId={missionId} files={files} workdir={workdir} drawn={drawnIn(report, missionId, files, workdir)} goneOn={endedAt !== null && Date.now() > endedAt + KEPT_MS ? endedAt + KEPT_MS : null} />
    </div>
    </OwnPictures.Provider>
  );
}

/**
 * Every file it handed back but the pictures its report draws. Its pictures are one album, each tile opening the
 * gallery where it is: drawn one under another at their own size, eleven screenshots were a page to scroll past, the
 * report's fold above them folding nothing of it. The rest are names, each to open on the preview page where the
 * daemon shows its kind, else to download; marked where its chat was sent it. One whose name may hold credentials is
 * named and never opened, a picture too. Once its folder is removed, a week after it ended, they are all names, and
 * the page says since when.
 */
function FileList({ missionId, files, workdir, drawn, goneOn }: { missionId: string; files: MissionFile[]; workdir: string; drawn: Set<string>; goneOn: number | null }) {
  /** Which of the album's pictures is open: they open as one set, a gallery. */
  const [open, setOpen] = useState<number | null>(null);
  /** What the album could not draw, by address: named below it as the file it is. */
  const [broken, setBroken] = useState<ReadonlySet<string>>(new Set());
  // One object while the same picture is asked for: `Leaving` keeps what it was given, and the first picture is 0.
  const opened = useMemo(() => (open === null ? null : { at: open }), [open]);

  const listed = files.map((file, index) => ({ file, index, address: api.missionFileUrl(missionId, index), name: inFolder(file.path, workdir) })).filter(({ address }) => !drawn.has(address));
  if (listed.length === 0) return null;
  const pictured = ({ file, address }: (typeof listed)[number]) => goneOn === null && !file.held && PICTURE.test(file.path) && !broken.has(address);
  const album = listed.filter(pictured).map(({ address, name }) => ({ src: address, name, video: false }));
  const named = listed.filter((one) => !pictured(one));
  return (
    <div className="space-y-2" data-files>
      {goneOn !== null && <p className="text-xs text-base-content/65">Its folder was removed on {dayOf(goneOn)}, with these files.</p>}
      {album.length > 0 && <Album items={album} align="start" row onOpen={setOpen} onBroken={(src) => setBroken((now) => new Set(now).add(src))} />}
      {named.length > 0 && (
        <ul className="flex flex-col gap-1">
          {named.map(({ file, index, address, name }) => {
            const opens = goneOn === null && !file.held;
            return (
              <li key={index} className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px]" data-file={name}>
                <FileText size={12} className="shrink-0 text-base-content/60" aria-hidden="true" />
                {opens && SHOWN.test(file.path) ? (
                  <ToView src={address} name={name} className="link link-primary break-all">
                    {name}
                  </ToView>
                ) : (
                  <span className="break-all text-base-content/80">{name}</span>
                )}
                {opens && (
                  <a href={address} download={name} className="btn btn-ghost btn-xs gap-1 rounded-lg px-1.5" aria-label={`Download ${name}`}>
                    <Download size={12} aria-hidden="true" />
                  </a>
                )}
                {/* Held back, it was never sent, whatever its mission marked. */}
                {file.send && !file.held && (
                  <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-wider text-base-content/65" data-sent>
                    <Send size={10} aria-hidden="true" /> sent
                  </span>
                )}
                {file.held && <span className="text-[10px] text-base-content/65">its name says it may hold credentials, so it is not opened here</span>}
              </li>
            );
          })}
        </ul>
      )}
      <Leaving value={album.length > 0 && opened}>{({ at }) => <Lightbox pictures={album} at={at} onClose={() => setOpen(null)} />}</Leaving>
    </div>
  );
}
