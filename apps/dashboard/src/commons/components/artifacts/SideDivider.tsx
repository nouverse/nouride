/**
 * The line between a chat and the page beside it, which sets how wide the chat stands (`side-width.ts`): dragged, the
 * arrow keys once it has the focus, a double press for the chat's own width again. Drawn as nothing but the edge the two
 * already share until it is pointed at, focused or held; then a line in the dashboard's colour, and a resize cursor.
 *
 * While it is held a cover lies over the whole window, as over a floating chat's grip (`MoveGrip`): what is under the
 * pointer is then this document and never the artifact's frame, which in Chromium took a stray pointer from the line's
 * capture and never gave back the let-go.
 */

import { Leaving, overPage } from "@/commons/components/ui/OverPage";
import { cn } from "@/commons/lib/utils";
import type { useSideWidth } from "./side-width";

export function SideDivider({ sized, className }: { sized: ReturnType<typeof useSideWidth>; className?: string }) {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize the chat"
      aria-keyshortcuts="ArrowLeft ArrowRight"
      tabIndex={0}
      title="Drag to resize the chat; double-click for its own width"
      {...sized.handle}
      data-side-divider={sized.held ? "held" : ""}
      className={cn("group relative z-20 w-0 shrink-0 cursor-col-resize touch-none outline-none", className)}
    >
      {/* Wider than it looks, so a pointer finds it without hunting for a pixel. */}
      <span aria-hidden="true" className="absolute inset-y-0 -left-1.5 w-3" />
      <span aria-hidden="true" className={cn("pointer-events-none absolute inset-y-0 -left-px w-0.5 group-hover:bg-primary/40 group-focus-visible:bg-primary", sized.held && "bg-primary")} />
      <Leaving value={sized.held}>{() => <ResizeCover />}</Leaving>
    </div>
  );
}

/** The cover over the window while the line is held. */
function ResizeCover() {
  return overPage(<div aria-hidden="true" className="fixed inset-0 z-[70] cursor-col-resize touch-none" data-side-cover="" />);
}
