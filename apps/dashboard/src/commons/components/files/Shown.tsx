/**
 * A file that is not words, drawn as what it is: a picture, a video and a sound played where they stand, a PDF in the
 * page by the browser's own reader, and anything else said as what it is, with the way to keep it in its middle. One
 * drawing for the files of the data folder (`FileView`) and for the dashboard's preview page.
 */

import { useState, type ReactNode } from "react";
import { FileQuestion, FileText } from "lucide-react";
import { EmptyState } from "@/commons/components/ui/ui";

/** `keep`: the page's own way to download the file, as the main press where nothing else is offered. */
export function MediaShown({ kind, src, name, keep }: { kind: "picture" | "video" | "audio" | "pdf" | "other"; src: string; name: string; keep: (primary: boolean) => ReactNode }) {
  /** A video in a form this browser cannot play: the player sits there black, so the file is offered to keep. */
  const [unplayable, setUnplayable] = useState(false);
  /** What a page cannot show, with the way to it in the middle. */
  const offered = (icon: typeof FileQuestion, title: string, description: string, more?: ReactNode) => (
    <EmptyState
      icon={icon}
      title={title}
      description={description}
      className="py-8"
      action={
        <div className="flex flex-wrap items-center justify-center gap-2">
          {more}
          {keep(more === undefined)}
        </div>
      }
    />
  );
  if (kind === "picture") return <img src={src} alt={name} className="max-h-[70dvh] max-w-full rounded-xl border border-base-content/10 bg-base-200/40 lg:max-h-full" />;
  if (kind === "video" && !unplayable) {
    // `preload="metadata"`: its first frame and its length without the whole clip, which the daemon answers in ranges.
    return <video src={src} controls playsInline preload="metadata" onError={() => setUnplayable(true)} className="max-h-[70dvh] max-w-full rounded-xl bg-black lg:max-h-full" />;
  }
  if (kind === "video") return offered(FileQuestion, "This browser cannot play it", "The video is in a form this browser does not play. Download it to watch it with something that does.");
  if (kind === "audio") return <audio src={src} controls preload="metadata" className="w-full max-w-xl" />;
  if (kind === "pdf") {
    // Drawn here where the browser has a reader of its own; where it has none (a phone's, an app's own window), the
    // address is handed to the device, which opens it with what it has or keeps it.
    if (typeof navigator !== "undefined" && navigator.pdfViewerEnabled === true) {
      return <iframe src={src} title={name} data-pdf className="h-[75dvh] w-full rounded-xl border border-base-content/10 bg-white lg:h-full" />;
    }
    return offered(
      FileText,
      "A PDF",
      "This browser does not draw a PDF itself. Open it with what this device reads one with, or download it.",
      <a href={src} data-pdf-open className="btn btn-primary btn-sm gap-1.5 rounded-lg">
        <FileText size={14} aria-hidden="true" /> Open it
      </a>,
    );
  }
  return offered(FileQuestion, "Not something to show here", "This file is not text, a picture, a video or a sound. Download it to open it with something that can.");
}
