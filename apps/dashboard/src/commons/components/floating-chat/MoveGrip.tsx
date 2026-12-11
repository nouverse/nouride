/**
 * The grip on a floating chat's header that moves it sideways along the window's foot (`foot-place.ts`): dragged, or
 * the arrow keys once it has the focus. Its own cursor, a hand that grabs, says it is held, not pressed.
 */

import { GripVertical } from "lucide-react";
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
    </button>
  );
}
