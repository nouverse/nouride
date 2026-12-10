/**
 * The files given with a mission's brief, in its new mission form and its draft's: a button to pick them, a drop where
 * there is a pointer, and each listed with a way to take it away. Kept in the mission's folder and named in its brief
 * by the daemon (`missions/inputs.ts`); a screenshot sent with "make a mission to fix this" was never seen by it.
 */

import { useRef, useState } from "react";
import { Paperclip, X } from "lucide-react";
import { formatBytes } from "@/commons/lib/format";
import { cn } from "@/commons/lib/utils";

/** The most a draft is given, as the daemon holds it (`INPUTS_MAX`). */
const GIVEN_MAX = 10;

/**
 * Under its own heading, not a `Field`: that is a label, and a press anywhere in a label presses its first control,
 * which here is the file picker, so taking a file away opened the picker again.
 */
export function GivenFiles({ files, onAdd, onRemove, busy = false, hint }: { files: { name: string; size: number }[]; onAdd: (picked: File[]) => void; onRemove: (name: string) => void; busy?: boolean; hint: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const room = GIVEN_MAX - files.length;
  const take = (list: FileList | null) => {
    const picked = [...(list ?? [])].slice(0, Math.max(0, room));
    if (picked.length > 0) onAdd(picked);
  };
  return (
    <div className="space-y-1.5">
    <span className="block font-mono text-xs font-semibold uppercase tracking-wider text-base-content/85">Files</span>
    <div
      className={cn("space-y-2 rounded-xl border border-dashed border-base-content/15 p-3", over && "border-primary bg-primary/5")}
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        take(event.dataTransfer.files);
      }}
      data-given
    >
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-ghost btn-sm min-h-11 gap-1.5 rounded-xl border border-base-content/10 sm:min-h-8" disabled={busy || room <= 0} onClick={() => input.current?.click()}>
          {busy ? <span className="loading loading-spinner loading-xs" /> : <Paperclip size={13} aria-hidden="true" />} Add files
        </button>
        <span className="text-[11px] text-base-content/65 max-sm:hidden">or drop them here</span>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          onChange={(event) => {
            take(event.target.files);
            event.target.value = "";
          }}
        />
      </div>
      {files.length > 0 && (
        <ul className="flex flex-col gap-1">
          {files.map((file) => (
            <li key={file.name} className="flex min-w-0 items-center gap-2 font-mono text-[11px]" data-given-file={file.name}>
              <span className="min-w-0 flex-1 break-all">{file.name}</span>
              <span className="shrink-0 text-base-content/65">{formatBytes(file.size)}</span>
              <button type="button" className="btn btn-ghost btn-xs h-8 min-h-8 w-8 shrink-0 rounded-lg p-0" aria-label={`Take ${file.name} away`} disabled={busy} onClick={() => onRemove(file.name)}>
                <X size={13} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
    <span className="block text-xs leading-normal text-base-content/65">{hint}</span>
    </div>
  );
}
