/**
 * A picture of a conversation, asked for at its turn (`hooks/use-queued.ts`). A quiet shape holds its place until it is
 * there, with what has come of it drawn over that.
 */

import { useLayoutEffect, useRef } from "react";
import { ImageIcon } from "lucide-react";
import { useQueued } from "@/commons/hooks/use-queued";
import { cn } from "@/commons/lib/utils";

interface QueuedPictureProps {
  src: string;
  alt: string;
  /** How the picture is drawn. */
  className: string;
  /** The size of its place until then: all there is around it, where that has a size of its own. */
  place?: string;
  /** Whether the browser keeps it: a turn's file, not the picture of a page. */
  isKept?: boolean;
  onError: () => void;
}

export function QueuedPicture({ src, alt, className, place, isKept = false, onError }: QueuedPictureProps) {
  const { at, stage, over } = useQueued<HTMLSpanElement>(src, isKept);
  const picture = useRef<HTMLImageElement>(null);
  // One the page has already is there as it is put in, and is drawn without its shape in between.
  useLayoutEffect(() => {
    if (stage === "asked" && picture.current?.complete && picture.current.naturalWidth > 0) over(true);
  }, [stage, over]);
  return (
    <span ref={at} className={cn("grid", !place && "size-full grid-cols-1 grid-rows-1")} data-queued={stage}>
      {stage === "there" ? null : (
        <span aria-hidden="true" className={cn("col-start-1 row-start-1 grid place-items-center bg-base-content/[0.06] text-base-content/30", place ?? "size-full")}>
          <ImageIcon size={18} />
        </span>
      )}
      {stage === "waits" ? null : (
        <img
          key={src}
          ref={picture}
          src={src}
          alt={alt}
          decoding="async"
          onLoad={() => over(true)}
          onError={() => {
            over(false);
            onError();
          }}
          // Its words are for who does not see it: some browsers write them in its place while it comes.
          className={cn("col-start-1 row-start-1 text-transparent", className)}
        />
      )}
    </span>
  );
}
