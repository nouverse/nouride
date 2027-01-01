/**
 * A folder of what Nouride keeps, to walk: where you are, then that folder's entries or the one file the path names,
 * with a file's download and what may be deleted. One component wherever files are shown: System's Files over all of
 * it, an agent's Workspace tab over that agent's own folder, the Workspace tab over the agents' workspace.
 *
 * `root` holds the view to one folder: it opens there, its way back ends there, and a path outside it is shown as the
 * folder itself. The server holds it too (`?root=`). `only` names the entries shown at the root alone: the Workspace
 * tab goes into `private` and `shared` and lists nothing else that happens to be kept beside them.
 */

import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Folder } from "lucide-react";
import { api } from "@/commons/lib/api";
import { ApiError } from "@/commons/lib/api.client";
import { showsError } from "@/commons/lib/held-read";
import { EmptyState, ErrorNote } from "@/commons/components/ui/ui";
import { ScrollArea } from "@/commons/components/ui/ScrollCard";
import { ListLoading } from "@/commons/components/ui/Spinner";
import { heldTo, parentOf, type FilesRoot } from "@/commons/lib/files/paths";
import { useFileActions } from "@/commons/lib/files/use-file-actions";
import { Crumbs } from "./Crumbs";
import { FileView } from "./FileView";
import { FolderList } from "./FolderList";
import { useFolderUpload } from "./FolderUpload";

export function FilesBrowser({ path: asked, onOpen, root, only }: { path: string; onOpen: (path: string) => void; root?: FilesRoot | undefined; only?: readonly string[] | undefined }) {
  const path = heldTo(asked, root);
  const listing = useQuery({ queryKey: ["system", "files", path, root?.path ?? ""], queryFn: () => api.systemFiles(path, root?.path), retry: false });
  // An open file that is deleted leaves nothing to show: back to the folder it was in. A row's stays where it is.
  const actions = useFileActions((entry) => {
    if (entry.path === path) onOpen(parentOf(entry.path));
  });
  const read = listing.data;
  const queryClient = useQueryClient();
  // What was just put here, marked in the listing for a moment.
  const [fresh, setFresh] = useState<string[]>([]);
  useEffect(() => {
    if (fresh.length === 0) return undefined;
    const timer = setTimeout(() => setFresh([]), 4000);
    return () => clearTimeout(timer);
  }, [fresh]);
  const upload = useFolderUpload(read && !read.file ? read : undefined, (names) => {
    setFresh(names);
    void queryClient.invalidateQueries({ queryKey: ["system", "files"] });
  });
  const [over, setOver] = useState(false);
  const top = root?.path ?? "";
  // At the folder the view is held to, only the entries it names; below it, everything there.
  const shown = read && only && read.path === top ? { ...read, entries: read.entries.filter((entry) => only.includes(entry.name)), more: 0 } : read;
  // The folder the view is held to, not made yet: an agent that has kept nothing has no folder of its own. It is
  // empty, not gone: "It is no longer there" was said of a folder that never was.
  const unmade = root !== undefined && path === top && listing.error instanceof ApiError && listing.error.server?.error === "missing";
  return (
    <div className="flex min-h-0 flex-col gap-4 lg:flex-1" data-files-browser>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
        <Crumbs path={read?.path ?? path} onOpen={onOpen} root={root} />
        {read && !read.file && read.upload ? upload.button : null}
      </div>
      {upload.progress}
      {unmade ? (
        <EmptyState icon={Folder} title="Nothing here yet" description="Nothing has been kept in this folder so far." className="py-8" />
      ) : showsError(listing) ? (
        <div className="space-y-3">
          <ErrorNote error={listing.error} />
          {path !== top ? (
            <button type="button" className="btn btn-ghost btn-sm gap-1.5 rounded-lg" onClick={() => onOpen(top)}>
              <ArrowLeft size={14} aria-hidden="true" /> Back to {root?.name ?? "Nouride's files"}
            </button>
          ) : null}
        </div>
      ) : !shown ? (
        <ListLoading />
      ) : shown.file ? (
        <FileView key={shown.file.path} entry={shown.file} actions={actions} onBack={() => onOpen(parentOf(shown.path))} />
      ) : (
        <ScrollArea className="lg:-mr-6 lg:pr-6">
          {/* Where there is a pointer, a drop onto the listing puts the files in this folder, which it shows while held. */}
          <div
            className={over && upload.open ? "rounded-xl outline-2 outline-dashed outline-primary/50" : undefined}
            onDragOver={(event) => {
              if (!upload.open) return;
              event.preventDefault();
              setOver(true);
            }}
            onDragLeave={(event) => {
              // From one row to the next is not out of the listing: taken for it, the line above came and went under a
              // held pointer, the rows moved with it, and a drop made then fell on nothing.
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
            }}
            onDrop={(event) => {
              setOver(false);
              upload.onDrop(event);
            }}
            data-drop
          >
            {over && upload.open ? <p className="px-1 pb-1 text-xs text-primary">Drop to put them in {shown.path.split("/").pop()}</p> : null}
            <FolderList listing={shown} onOpen={onOpen} actions={actions} fresh={fresh} />
          </div>
        </ScrollArea>
      )}
      {actions.dialog}
      {upload.dialog}
    </div>
  );
}
