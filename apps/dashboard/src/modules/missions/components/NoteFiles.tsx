/**
 * What came with a note or an answer, as chips under its words: a picture as a small picture, which opens the gallery;
 * a file, opened on the preview page where the dashboard shows its kind, else saved; a folder, by its name, opened in
 * Files where that has it. One that is no longer there says so and opens nothing, and a folder the mission's agent may
 * not open is said under them: naming it opened it to nobody.
 */

import { useMemo, useState } from "react";
import { Download, FileText, Folder, ImageIcon } from "lucide-react";
import type { MissionCame } from "@nouride/wire";
import { FilePath } from "@/commons/components/ui/FilePath";
import { Lightbox } from "@/commons/components/ui/Lightbox";
import { Leaving } from "@/commons/components/ui/OverPage";
import { ToView } from "@/commons/components/ui/ToView";
import { api } from "@/commons/lib/api";
import { formatBytes } from "@/commons/lib/format";
import { cn } from "@/commons/lib/utils";
import { SHOWN } from "./MissionResult";

/** One chip, a finger's height: here, and while a note is still being written. */
export const CHIP = "relative inline-flex min-h-11 max-w-full items-center gap-2 rounded-[14px] border border-base-content/20 px-3.5 text-sm font-medium";
export const CHIP_ICON = { picture: ImageIcon, file: FileText, folder: Folder } as const;
const PRESSED = "transition-colors hover:border-secondary";

export function NoteFiles({ missionId, of, files, agent }: { missionId: string; /** The note's id, or when the answered question was asked. */ of: string; files: readonly MissionCame[]; agent: string }) {
  /** Which of its pictures is open: they open as one set. */
  const [open, setOpen] = useState<number | null>(null);
  /** What the browser could not draw, by address: named as the file it is. */
  const [broken, setBroken] = useState<ReadonlySet<string>>(new Set());
  // One object while the same picture is asked for: `Leaving` keeps what it was given, and the first picture is 0.
  const opened = useMemo(() => (open === null ? null : { at: open }), [open]);
  if (files.length === 0) return null;

  const listed = files.map((file, index) => ({ ...file, address: api.missionCameUrl(missionId, of, index) }));
  const drawn = (file: (typeof listed)[number]) => file.kind === "picture" && !file.gone && !broken.has(file.address);
  const pictures = listed.filter(drawn);
  const closed = listed.filter((file) => file.closed && !file.gone);
  return (
    <div data-came>
      <ul className="mt-2.5 flex flex-wrap gap-2" aria-label="What came with it">
        {listed.map((file) => {
          const Icon = CHIP_ICON[file.kind];
          const size = file.size === undefined ? "" : formatBytes(file.size);
          const inside = (
            <>
              <Icon size={16} className="shrink-0 text-secondary" aria-hidden="true" />
              <span className="min-w-0 truncate">{file.name}</span>
            </>
          );
          return (
            <li key={file.address} className="max-w-full">
              {file.gone ? (
                <span className={cn(CHIP, "text-base-content/65")} title={`${file.name} is no longer there`}>
                  {inside}
                  <span className="shrink-0 text-xs">gone</span>
                </span>
              ) : drawn(file) ? (
                <button type="button" className={cn("block h-14 w-[88px] cursor-zoom-in overflow-hidden rounded-[14px] border border-base-content/20", PRESSED)} aria-label={`Open ${file.name}`} title={file.name} onClick={() => setOpen(pictures.indexOf(file))}>
                  <img src={file.address} alt="" className="size-full object-cover" onError={() => setBroken((now) => new Set(now).add(file.address))} />
                </button>
              ) : file.kind === "folder" ? (
                <span className={cn(CHIP, PRESSED)} title={file.path}>
                  <Folder size={16} className="shrink-0 text-secondary" aria-hidden="true" />
                  {/* The whole chip is pressed where Files has the folder; elsewhere it is its name and its place. */}
                  <FilePath text={file.path ?? file.name} link="min-w-0 truncate after:absolute after:inset-0 after:rounded-[14px]">
                    <span className="min-w-0 truncate">{file.name}</span>
                  </FilePath>
                </span>
              ) : SHOWN.test(file.name) ? (
                <ToView src={file.address} name={file.name} className={cn(CHIP, PRESSED)} title={size}>
                  {inside}
                </ToView>
              ) : (
                <a href={file.address} download={file.name} className={cn(CHIP, PRESSED)} title={size}>
                  {inside}
                  <Download size={14} className="shrink-0 text-base-content/65" aria-label="Download" />
                </a>
              )}
            </li>
          );
        })}
      </ul>
      {closed.length > 0 && (
        <p className="mt-1.5 text-[13px] text-base-content/65">
          {agent} may not open {closed.map((file) => file.name).join(", ")} yet, and asks you where the work needs it.
        </p>
      )}
      <Leaving value={pictures.length > 0 && opened}>{({ at }) => <Lightbox pictures={pictures.map(({ address, name }) => ({ src: address, name }))} at={at} onClose={() => setOpen(null)} />}</Leaving>
    </div>
  );
}
