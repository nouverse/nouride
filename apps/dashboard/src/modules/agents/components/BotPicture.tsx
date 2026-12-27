/**
 * The picture a bot is given, as its chat app shows one: its agent's cat on a solid ground, in a circle. Drawn for the
 * width it stands at, as a face in a list is (`AgentAvatar`), so what is seen here is what people see there. The words
 * beside it say what it is, so nobody needs it read out.
 */

import { useLayoutEffect, useRef } from "react";
import type { Look } from "@/commons/cat/look";
import { drawPicture } from "@/commons/cat/picture";
import { useOwnWidth } from "@/commons/hooks/use-own-width";
import { usePixelRatio } from "@/commons/hooks/use-pixel-ratio";
import { cn } from "@/commons/lib/utils";

/** Its width until it is measured, which is before it is seen. */
const UNMEASURED = 144;

export function BotPicture({ look, className }: { look: Look; className: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const width = useOwnWidth(canvas, (own) => own) ?? UNMEASURED;
  const pixels = Math.round(width * usePixelRatio());
  useLayoutEffect(() => {
    if (canvas.current) drawPicture(canvas.current, look);
  }, [look, pixels]);
  return <canvas ref={canvas} width={pixels} height={pixels} aria-hidden="true" className={cn("block shrink-0 rounded-full", className)} />;
}
