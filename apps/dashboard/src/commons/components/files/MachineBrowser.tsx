/**
 * The folders of the machine Nouride runs on, as Nouride's own user sees them, and their files where a file may be
 * picked too: where it is, the way up, and what is in it. Pressing a row picks it, and the arrow beside a folder goes
 * into it. An agent's folder is picked with it, and what goes along with a note to a mission.
 */

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronRight, CornerLeftUp, FileText, Folder } from "lucide-react";
import { api } from "@/commons/lib/api";
import { formatBytes } from "@/commons/lib/format";
import { ErrorNote } from "@/commons/components/ui/ui";
import { cn } from "@/commons/lib/utils";

/** One place picked. */
export interface MachinePlace {
  name: string;
  path: string;
  kind: "folder" | "file";
}

/** The parts of a path as breadcrumb steps, each with the path it goes to. */
function crumbs(path: string): { name: string; path: string }[] {
  const parts = path.split("/").filter(Boolean);
  return parts.map((name, index) => ({ name, path: `/${parts.slice(0, index + 1).join("/")}` }));
}

const ROW = "flex w-full min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left hover:bg-base-200/60 max-sm:min-h-11";

export function MachineBrowser({ picked, onPick, files = false }: { picked: readonly string[]; onPick: (place: MachinePlace) => void; /** Its files are listed too, each to pick. */ files?: boolean }) {
  const [at, setAt] = useState("/");
  const listing = useQuery({ queryKey: ["folder-browse", at, files], queryFn: () => api.browseFolders(at, files), retry: false });
  const here = listing.data;
  const steps = crumbs(here?.path ?? at);
  const isPicked = (path: string) => picked.includes(path);
  // Where several can be picked the row says so by a mark as well: a shade alone is a colour, and says nothing aloud.
  const mark = (path: string) => (files && isPicked(path) ? <Check size={15} className="ml-auto shrink-0 text-secondary" aria-hidden="true" /> : null);

  return (
    <div className="space-y-2">
      <nav aria-label="Where you are" className="flex flex-wrap items-center gap-1 font-mono text-xs text-base-content/65">
        <button type="button" className="btn btn-ghost btn-xs rounded-lg font-mono" onClick={() => setAt("/")}>
          /
        </button>
        {steps.map((step) => (
          <span key={step.path} className="flex items-center gap-1">
            <ChevronRight size={12} aria-hidden="true" />
            <button type="button" className="btn btn-ghost btn-xs rounded-lg font-mono" onClick={() => setAt(step.path)}>
              {step.name}
            </button>
          </span>
        ))}
      </nav>
      <ErrorNote error={listing.error} />
      <ul aria-label={files ? "Files and folders" : "Folders"} className="divide-base-content/10 border-base-content/10 max-h-56 divide-y overflow-y-auto rounded-xl border">
        {here?.parent != null ? (
          <li>
            <button type="button" className={cn(ROW, "text-sm")} onClick={() => setAt(here.parent!)}>
              <CornerLeftUp size={15} className="shrink-0 opacity-50" aria-hidden="true" />
              Up one folder
            </button>
          </li>
        ) : null}
        {(here?.folders ?? []).map((folder) => (
          <li key={folder.path} className={cn("flex items-center", isPicked(folder.path) && "bg-primary/10")}>
            <button type="button" aria-pressed={isPicked(folder.path)} className={ROW} onClick={() => onPick({ ...folder, kind: "folder" })}>
              <Folder size={15} className="shrink-0 opacity-50" aria-hidden="true" />
              <span className="truncate font-mono text-sm">{folder.name}</span>
              {mark(folder.path)}
            </button>
            <button type="button" className="btn btn-ghost btn-xs mr-1 rounded-lg max-sm:size-11" aria-label={`Open ${folder.name}`} onClick={() => setAt(folder.path)}>
              <ChevronRight size={14} aria-hidden="true" />
            </button>
          </li>
        ))}
        {(here?.files ?? []).map((file) => (
          <li key={file.path} className={cn("flex items-center", isPicked(file.path) && "bg-primary/10")}>
            <button type="button" aria-pressed={isPicked(file.path)} className={ROW} onClick={() => onPick({ name: file.name, path: file.path, kind: "file" })}>
              <FileText size={15} className="shrink-0 opacity-50" aria-hidden="true" />
              <span className="truncate font-mono text-sm">{file.name}</span>
              <span className="shrink-0 font-mono text-[11px] text-base-content/65">{formatBytes(file.size)}</span>
              {mark(file.path)}
            </button>
          </li>
        ))}
      </ul>
      {here?.said ? <p className="text-xs text-base-content/65">{here.said}</p> : null}
      {files && here?.more ? <p className="text-xs text-base-content/65">{here.more} more are not listed here. Paste the path of the one you mean.</p> : null}
    </div>
  );
}
