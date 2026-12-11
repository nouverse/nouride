/**
 * The grip on a floating chat's header that moves it sideways along the window's foot (`foot-place.ts`): dragged, or
 * the arrow keys once it has the focus. Its own cursor, a hand that grabs, says it is held, not pressed.
 *
 * While it is held, a cover lies over the whole window, drawn at the body: what is under the pointer is then this
 * document and never an artifact's frame, which took a stray pointer from Chromium's capture and never gave back the
 * let-go. Its pointer events reach the grip's own handlers through the component tree (a portal's events do). Drawn
 * over the page as every such thing is, through `Leaving`: let go, it stays a moment `inert`, which a press goes through.
 */

import { GripVertical } from "lucide-react";
import { Leaving, overPage } from "@/commons/components/ui/OverPage";
import { cn } from "@/commons/lib/utils";
import type { FootGrip } from "./foot-place";

export function MoveGrip({ grip, moving, className }: { grip: FootGrip; moving: boolean; className?: string }) {
  return (
    <button
      type="button"
      {...grip}
      aria-label="Move the chat sideways"
      aria-keyshortcuts="ArrowLeft ArrowRight"
      title="Drag to move it along the foot of the window"
      data-move-grip={moving ? "moving" : ""}
      className={cn(
        "btn btn-ghost btn-square size-9 shrink-0 touch-none rounded-[12px] text-base-content/65 hover:text-base-content",
        moving ? "cursor-grabbing" : "cursor-grab",
        className,
      )}
    >
      <GripVertical size={16} aria-hidden="true" />
      <Leaving value={moving}>{() => <DragCover />}</Leaving>
    </button>
  );
}

/** The cover over the window while the grip is held. */
function DragCover() {
  return overPage(<div aria-hidden="true" className="fixed inset-0 z-[70] cursor-grabbing touch-none" data-move-cover="" />);
}
