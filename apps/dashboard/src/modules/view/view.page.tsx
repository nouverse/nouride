/**
 * One file of Nouride's own, on a page of the dashboard: a chat's attachment, a picture opened from one, a page an
 * agent wrote. Above it, the way back, its name, its size and a copy to keep; under that, the file as what it is
 * (`OpenedFile`): a picture, a video and a sound where they stand, markdown as a page (its source a press away), code
 * in its colours, a page of HTML in the preview's sandboxed frame, a PDF by the browser's own reader, and anything
 * else said as what it is with its download.
 *
 * Each of these opened the file itself in a new tab. In an app that keeps one window that was the window: a PDF
 * drawn bare, nothing of the dashboard around it and no way back.
 *
 * The file is named by its address under the control API (`?src=`), so who may read it is that route's to decide,
 * as it was in the tab. Back is the page it was opened from, or Home when the address was opened by itself.
 */

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { ArrowLeft, Download, FileQuestion, Maximize2, Minimize2 } from "lucide-react";
import { CutNote, OpenedFile } from "@/commons/components/files/Opened";
import { readsPdfHere } from "@/commons/components/files/Shown";
import { FILL_PAGE, ScrollArea } from "@/commons/components/ui/ScrollCard";
import { TextLoading } from "@/commons/components/ui/Skeleton";
import { Card, EmptyState, ErrorNote } from "@/commons/components/ui/ui";
import { useLaptop } from "@/commons/hooks/use-wide";
import { formatBytes } from "@/commons/lib/format";
import { cn } from "@/commons/lib/utils";
import { drawsFrame, useViewFull } from "@/commons/lib/view-full";
import { isMarkdown } from "@/commons/lib/files/paths";
import { openFile, ownFile } from "@/commons/lib/view";
import { showsError } from "@/commons/lib/held-read";

const ACTION = "btn btn-ghost btn-sm gap-1.5 rounded-lg";

export default function ViewPage({ src, name }: { src: string; name: string }) {
  const router = useRouter();
  const own = ownFile(src);
  const called = name || "A file";
  const file = useQuery({ queryKey: ["view", src, name], queryFn: () => openFile(src, name), enabled: own, retry: false });
  const [source, setSource] = useState(false);
  const read = file.data;
  const page = isMarkdown(name);
  // Full screen is for what is drawn in a frame, from a laptop up: a phone's page is the screen's width already.
  const laptop = useLaptop();
  const framed = laptop && (read?.kind === "page" || (read?.kind === "pdf" && readsPdfHere()));
  const { full, choose } = useViewFull();
  useEffect(() => {
    drawsFrame(framed);
    return () => drawsFrame(false);
  }, [framed]);
  useEffect(() => {
    if (!full) return;
    // Esc leaves it while the page has the keys; inside the browser's PDF reader the keys are the reader's.
    const leave = (event: KeyboardEvent) => event.key === "Escape" && choose(false);
    window.addEventListener("keydown", leave);
    return () => window.removeEventListener("keydown", leave);
  }, [full, choose]);
  // The page it was opened from, where there is one in this window's history; Home for an address opened by itself.
  const back = () => (router.history.canGoBack() ? router.history.back() : void router.navigate({ to: "/" }));
  const keep = (primary: boolean) => (
    <a href={src} download={called} data-keep className={primary ? "btn btn-primary btn-sm gap-1.5 rounded-lg" : ACTION}>
      <Download size={14} aria-hidden="true" /> Download
    </a>
  );

  return (
    <div className={FILL_PAGE} data-view-page={read?.kind ?? ""} data-full={full ? "" : undefined}>
      <Card className={cn("lg:flex lg:min-h-[22rem] lg:flex-1 lg:flex-col", full && "lg:rounded-none lg:border-0 lg:shadow-none")} bodyClassName={cn("flex min-h-0 flex-col gap-4 lg:flex-1", full && "lg:gap-2 lg:px-4 lg:pt-2 lg:pb-0")}>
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
              {framed ? (
                <button type="button" className={cn(ACTION, full && "bg-secondary/10 text-secondary")} aria-pressed={full} onClick={() => choose(!full)} data-full-screen>
                  {full ? <Minimize2 size={14} aria-hidden="true" /> : <Maximize2 size={14} aria-hidden="true" />} {full ? "Exit full screen" : "Full screen"}
                </button>
              ) : null}
              {read ? keep(false) : null}
            </div>
          </div>
          {read?.cut ? <CutNote /> : null}
        </div>
        {/* Full screen, the file runs to the window's foot: the room kept there for the floating chat's button is the file's. */}
        <ScrollArea className={cn("lg:-mr-6 lg:pr-6", full && "lg:pb-0")}>
          {!own ? (
            <EmptyState icon={FileQuestion} title="Not a file of Nouride's" description="This page opens a file Nouride keeps: an attachment of a chat, a picture, a page an agent wrote. Its address names none of them." className="py-8" />
          ) : showsError(file) ? (
            <ErrorNote error={file.error} />
          ) : !read ? (
            <TextLoading lines={8} />
          ) : (
            <OpenedFile src={src} name={called} read={read} source={source} keep={keep} />
          )}
        </ScrollArea>
      </Card>
    </div>
  );
}
