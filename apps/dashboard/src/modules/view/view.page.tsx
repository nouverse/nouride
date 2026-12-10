/**
 * One file of Nouride's own, on a page of the dashboard: a chat's attachment, a picture opened from one, a page an
 * agent wrote. Above it, the way back, its name, its size and a copy to keep; under that, the file as what it is: a
 * picture, a video and a sound where they stand, markdown as a page (its source a press away), code in its colours,
 * a page of HTML in the preview's sandboxed frame, a PDF by the browser's own reader, and anything else said as what
 * it is with its download.
 *
 * Each of these opened the file itself in a new tab. In an app that keeps one window that was the window: a PDF
 * drawn bare, nothing of the dashboard around it and no way back.
 *
 * The file is named by its address under the control API (`?src=`), so who may read it is that route's to decide,
 * as it was in the tab. Back is the page it was opened from, or Home when the address was opened by itself.
 */

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { ArrowLeft, Download, FileQuestion, Scissors } from "lucide-react";
import { CodeBlock } from "@/commons/components/ui/CodeBlock";
import { MediaShown } from "@/commons/components/files/Shown";
import { Markdown } from "@/commons/components/ui/Markdown";
import { FILL_PAGE, ScrollArea } from "@/commons/components/ui/ScrollCard";
import { TextLoading } from "@/commons/components/ui/Skeleton";
import { Card, EmptyState, ErrorNote } from "@/commons/components/ui/ui";
import { formatBytes } from "@/commons/lib/format";
import { isMarkdown, languageOf } from "@/commons/lib/files/paths";
import { openFile, ownFile } from "@/commons/lib/view";

const ACTION = "btn btn-ghost btn-sm gap-1.5 rounded-lg";

export default function ViewPage({ src, name }: { src: string; name: string }) {
  const router = useRouter();
  const own = ownFile(src);
  const called = name || "A file";
  const file = useQuery({ queryKey: ["view", src, name], queryFn: () => openFile(src, name), enabled: own, retry: false });
  const [source, setSource] = useState(false);
  const read = file.data;
  const page = isMarkdown(name);
  // The page it was opened from, where there is one in this window's history; Home for an address opened by itself.
  const back = () => (router.history.canGoBack() ? router.history.back() : void router.navigate({ to: "/" }));
  const keep = (primary: boolean) => (
    <a href={src} download={called} data-keep className={primary ? "btn btn-primary btn-sm gap-1.5 rounded-lg" : ACTION}>
      <Download size={14} aria-hidden="true" /> Download
    </a>
  );

  return (
    <div className={FILL_PAGE} data-view-page={read?.kind ?? ""}>
      <Card className="lg:flex lg:min-h-[22rem] lg:flex-1 lg:flex-col" bodyClassName="flex min-h-0 flex-col gap-4 lg:flex-1">
        <div className="shrink-0 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
              <button type="button" className={`${ACTION} -ml-2`} onClick={back}>
                <ArrowLeft size={14} aria-hidden="true" /> Back
              </button>
              <h1 className="min-w-0 font-mono text-sm break-all text-base-content">{called}</h1>
              {read && read.bytes !== null ? <p className="text-xs text-base-content/65">{formatBytes(read.bytes)}</p> : null}
            </div>
            <div className="flex flex-wrap items-center gap-1">
              {read?.kind === "text" && page ? (
                <button type="button" className={ACTION} aria-pressed={source} onClick={() => setSource((was) => !was)}>
                  {source ? "Show as a page" : "Show its source"}
                </button>
              ) : null}
              {read ? keep(false) : null}
            </div>
          </div>
          {read?.cut ? (
            <p className="flex items-start gap-2 rounded-xl bg-base-200/50 px-3 py-2 text-xs text-base-content/65">
              <Scissors size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
              This is the beginning of the file: it is longer than what is shown here. Download it to read all of it.
            </p>
          ) : null}
        </div>
        <ScrollArea className="lg:-mr-6 lg:pr-6">
          {!own ? (
            <EmptyState icon={FileQuestion} title="Not a file of Nouride's" description="This page opens a file Nouride keeps: an attachment of a chat, a picture, a page an agent wrote. Its address names none of them." className="py-8" />
          ) : file.error ? (
            <ErrorNote error={file.error} />
          ) : !read ? (
            <TextLoading lines={8} />
          ) : read.kind === "page" ? (
            // Somebody else's page: sandboxed here and by the daemon's own policy for this address, as `HtmlPreview` frames it.
            <iframe src={src} title={`Preview of ${called}`} sandbox="allow-scripts" referrerPolicy="no-referrer" data-page className="h-[75dvh] w-full rounded-xl border border-base-content/10 bg-white lg:h-full" />
          ) : read.kind !== "text" ? (
            <MediaShown kind={read.kind} src={src} name={called} keep={keep} />
          ) : page && !source ? (
            <div className="rounded-xl border border-base-content/10 bg-base-100 p-4 text-sm leading-relaxed [overflow-wrap:anywhere]">
              <Markdown source={read.text ?? ""} />
            </div>
          ) : (
            <CodeBlock lang={page ? "markdown" : languageOf(name)} text={read.text ?? ""} />
          )}
        </ScrollArea>
      </Card>
    </div>
  );
}
