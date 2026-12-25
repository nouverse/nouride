/**
 * An agent's face: the head and shoulders of its own pixel cat, in the Look it wears in the Office, in a soft rounded
 * tile. The only thing that draws one, so an agent looks the same on every page, list, picker and card: its size is
 * picked here by name, and no page crops, scales or places a cat by itself. The Office, the Look tab and the greeting of
 * an empty chat show the whole cat. Every agent keeps its Look; the soft mascot is Nouride's, not an agent's.
 */

import { useLayoutEffect, useRef } from "react";
import type { Look } from "@/commons/cat/look";
import { faceSprite } from "@/commons/cat/sprite";
import { usePixelRatio } from "@/commons/hooks/use-pixel-ratio";
import { cn } from "@/commons/lib/utils";

/** Each tile, and how wide it is: the face is drawn for the very pixels it will stand on. */
const SIZES = {
  /** A stack, a line of words. */
  xxs: { width: 24, tile: "size-6 rounded-[8px]" },
  /** A chip, the head of a panel. */
  xs: { width: 32, tile: "size-8 rounded-[10px]" },
  /** Beside a reply: a little smaller on a phone, whose width is the words'. */
  reply: { width: 32, tile: "size-8 rounded-[10px] max-sm:size-7 max-sm:rounded-[9px]" },
  /** A row of a list. */
  sm: { width: 40, tile: "size-10 rounded-[12px]" },
  /** The round button of the floating chat, a thumb's width. */
  button: { width: 44, tile: "size-11 rounded-full" },
  /** A card. */
  md: { width: 56, tile: "size-14 rounded-[16px]" },
  /** The head of a mission's page: a card's, and a thumb's width where that page is a phone's. */
  head: { width: 56, tile: "size-14 rounded-[16px] @max-2xl/mission:size-11 @max-2xl/mission:rounded-[13px]" },
} as const;

export function AgentAvatar({
  look,
  name,
  size = "md",
  tint,
  className,
}: {
  look: Look;
  /** Empty where the name stands beside it. */
  name: string;
  size?: keyof typeof SIZES;
  /** The agent's own colour behind it, where a list tells its agents apart by theirs. */
  tint?: string | undefined;
  className?: string | undefined;
}) {
  const { width, tile } = SIZES[size];
  const pixels = Math.round(width * usePixelRatio());
  const canvas = useRef<HTMLCanvasElement>(null);
  // Before the browser paints: a row that is drawn again would otherwise blink empty.
  useLayoutEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, pixels, pixels);
    context.drawImage(faceSprite(look, pixels), 0, 0);
  }, [look, pixels]);
  return (
    <span className={cn("block shrink-0 overflow-hidden bg-secondary/10", tile, className)} style={tint ? { background: `color-mix(in oklab, ${tint} 24%, transparent)` } : undefined}>
      <canvas ref={canvas} width={pixels} height={pixels} {...(name ? { role: "img", "aria-label": name } : { "aria-hidden": true })} className="block size-full" />
    </span>
  );
}
