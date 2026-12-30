/**
 * A file attached to the message being written, as a kind of the pane (`draft-file.ts`): what the person picked,
 * drawn as a sent file is (`OpenedFile`) before it goes, under a bar that says it is not sent yet. Once it is sent or
 * taken out of the message, the pane says it is no longer waiting.
 */

import { useQuery } from "@tanstack/react-query";
import { FileQuestion } from "lucide-react";
import { PaneFrame } from "@/commons/components/pane/Pane";
import { TextLoading } from "@/commons/components/ui/Skeleton";
import { EmptyState, ErrorNote } from "@/commons/components/ui/ui";
import { useDraft } from "@/commons/lib/draft-file";
import { isTableFile } from "@/commons/lib/files/table";
import { formatBytes } from "@/commons/lib/format";
import { openPicked } from "@/commons/lib/view";
import { CutNote, OpenedFile } from "./Opened";
import { showsError } from "@/commons/lib/held-read";

export function DraftPane({ id }: { id: string }) {
  const draft = useDraft(id);
  const read = useQuery({ queryKey: ["draft", id, draft?.url], queryFn: () => openPicked(draft!.file), enabled: draft !== null, retry: false });
  if (!draft) {
    return (
      <PaneFrame title="Not waiting to be sent">
        <EmptyState icon={FileQuestion} title="Nothing to show here" description="This file was sent, or taken out of the message." className="py-8" />
      </PaneFrame>
    );
  }
  const { file, url } = draft;
  const words = read.data?.kind === "text";
  // A table scrolls in a box of its own, as beside a sent file (`FilePane`): its header stays where it is.
  const table = words && isTableFile(file.name);
  return (
    <PaneFrame title={file.name} line={`${formatBytes(file.size)} · Not sent yet`} tag={{ "data-draft-pane": id }}>
      <div className={table ? "flex min-h-0 min-w-0 flex-1 flex-col gap-3 p-3" : words ? "min-h-0 min-w-0 flex-1 space-y-3 overflow-auto overscroll-contain p-3" : "flex min-h-0 min-w-0 flex-1 items-center justify-center overflow-auto p-3"} data-file-shown={read.data?.kind ?? ""}>
        {showsError(read) ? <ErrorNote error={read.error} /> : !read.data ? <TextLoading lines={6} /> : (
          <>
            {read.data.cut ? <CutNote /> : null}
            <OpenedFile src={url} name={file.name} read={read.data} keep={() => null} fill />
          </>
        )}
      </div>
    </PaneFrame>
  );
}
