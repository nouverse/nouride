/**
 * One file, shown as what it is: a page of markdown drawn as a page (with its source a press away), a CSV or a TSV as
 * a table (`TableShown.tsx`, with its text a press away), code in its
 * colours with a button that copies it, a picture drawn, a video and a sound played where they stand, a PDF drawn in
 * the page by the browser's own reader, and anything else said as what it is with a button in its middle that
 * downloads it (`Shown.tsx`, which the dashboard's preview page draws with too). Above it, what the file is and what can be done with it: a copy to keep, and, for what agents and
 * chats left behind, a delete. What was hidden in its words and where they were cut short are said there too.
 *
 * From a laptop's width up the file scrolls inside the card, under its own bar, which stays; on a phone the page
 * scrolls as a document.
 */

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Download, Eye, EyeOff, Pencil, Scissors, Trash2 } from "lucide-react";
import { Link } from "@tanstack/react-router";
import type { SystemFileEntry } from "@nouride/wire";
import { api } from "@/commons/lib/api";
import { CodeBlock } from "@/commons/components/ui/CodeBlock";
import { HtmlPreview } from "@/commons/components/ui/HtmlPreview";
import { Leaving } from "@/commons/components/ui/OverPage";
import { Markdown } from "@/commons/components/ui/Markdown";
import { ScrollArea } from "@/commons/components/ui/ScrollCard";
import { TextLoading } from "@/commons/components/ui/Skeleton";
import { Spinner } from "@/commons/components/ui/Spinner";
import { ErrorNote } from "@/commons/components/ui/ui";
import { ago, formatBytes } from "@/commons/lib/format";
import { isMarkdown, languageOf } from "@/commons/lib/files/paths";
import { isTableFile } from "@/commons/lib/files/table";
import { fileHtmlPreview, isHtmlFile } from "@/commons/lib/html-preview";
import type { FileActions } from "@/commons/lib/files/use-file-actions";
import { MediaShown } from "./Shown";
import { TableShown } from "./TableShown";
import { showsError } from "@/commons/lib/held-read";

const NOTE = "flex items-start gap-2 rounded-xl bg-base-200/50 px-3 py-2 text-xs text-base-content/65";
const ACTION = "btn btn-ghost btn-sm gap-1.5 rounded-lg";

export function FileView({ entry, actions, onBack }: { entry: SystemFileEntry; actions: FileActions; onBack: () => void }) {
  const file = useQuery({ queryKey: ["system", "file", entry.path], queryFn: () => api.systemFile(entry.path), retry: false });
  const [source, setSource] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const read = file.data;
  const page = isMarkdown(entry.name);
  const media = api.systemMedia(entry.path);
  // A copy is the bytes as they are, which would undo what was hidden in its words.
  const keepable = read !== undefined && !(read.kind === "text" && read.masked);
  const downloading = actions.busy?.path === entry.path && actions.busy.doing === "download";
  const deleting = actions.busy?.path === entry.path && actions.busy.doing === "delete";

  const inAgent = /^workspace\/private\/([^/]+)\/(.+\.html?)$/i.exec(entry.path);
  const artifact = inAgent ? { agent: inAgent[1]!, path: inAgent[2]! } : null;
  const download = (primary: boolean) => (
    <button type="button" className={primary ? "btn btn-primary btn-sm gap-1.5 rounded-lg" : ACTION} disabled={actions.busy !== null} onClick={() => void actions.download(entry)}>
      {downloading ? <Spinner /> : <Download size={14} aria-hidden="true" />} Download
    </button>
  );

  return (
    <>
      <div className="shrink-0 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <button type="button" className={`${ACTION} -ml-2`} onClick={onBack}>
              <ArrowLeft size={14} aria-hidden="true" /> Back to its folder
            </button>
            <p className="text-xs text-base-content/65">
              {entry.sizeBytes === null ? null : formatBytes(entry.sizeBytes)}
              {entry.modifiedAt === null ? null : ` · changed ${ago(entry.modifiedAt)}`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {read?.kind === "text" && page ? (
              <button type="button" className={ACTION} aria-pressed={source} onClick={() => setSource((was) => !was)}>
                {source ? "Show as a page" : "Show its source"}
              </button>
            ) : null}
            {/* A page is read here as its source, and looked at in a frame of its own, on a press. */}
            {read?.kind === "text" && isHtmlFile(entry.name) ? (
              <button type="button" className={ACTION} onClick={() => setPreviewing(true)}>
                <Eye size={14} aria-hidden="true" /> Preview
              </button>
            ) : null}
            {/* A page in an agent's own folder is an artifact: its page shows it at a phone's width too, and edits its words. */}
            {artifact ? (
              <Link to="/artifacts/$agentId/$" params={{ agentId: artifact.agent, _splat: artifact.path }} className={ACTION} data-artifact-link>
                <Pencil size={14} aria-hidden="true" /> Open its page
              </Link>
            ) : null}
            {keepable ? download(false) : null}
            {entry.removable ? (
              <button type="button" className={`${ACTION} text-error hover:bg-error/10`} disabled={actions.busy !== null} onClick={() => void actions.remove(entry)}>
                {deleting ? <Spinner /> : <Trash2 size={14} aria-hidden="true" />} Delete
              </button>
            ) : null}
          </div>
        </div>
        {actions.failed?.path === entry.path ? <ErrorNote error={actions.failed.error} /> : null}
        {read?.kind === "text" && read.masked ? (
          <p className={NOTE}>
            <EyeOff size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
            Something in this file looked like a credential, and is hidden where it was. A file like this is read here, and not downloaded.
          </p>
        ) : null}
        {read?.kind === "text" && read.truncated ? (
          <p className={NOTE}>
            <Scissors size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
            This is the beginning of the file: it is longer than what is shown here.
          </p>
        ) : null}
      </div>
      <ScrollArea className="lg:-mr-6 lg:pr-6">
        {showsError(file) ? (
          <ErrorNote error={file.error} />
        ) : !read ? (
          <TextLoading lines={8} />
        ) : read.kind !== "text" ? (
          <MediaShown kind={read.kind} src={media} name={entry.name} keep={download} />
        ) : page && !source ? (
          <div className="rounded-xl border border-base-content/10 bg-base-100 p-4 text-sm leading-relaxed [overflow-wrap:anywhere]">
            <Markdown source={read.text ?? ""} />
          </div>
        ) : isTableFile(entry.name) ? (
          <TableShown text={read.text ?? ""} cut={read.truncated} keep={keepable ? download : undefined} />
        ) : (
          <CodeBlock lang={page ? "markdown" : languageOf(entry.name)} text={read.text ?? ""} />
        )}
      </ScrollArea>
      <Leaving value={previewing}>{() => <HtmlPreview src={fileHtmlPreview(entry.path)} name={entry.name} onClose={() => setPreviewing(false)} />}</Leaving>
    </>
  );
}
