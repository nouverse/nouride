/**
 * A message's pictures and videos, two or more of them, as one album: a grid of square tiles, four at most, the last
 * one saying how many more there are. Every tile opens the gallery (`Lightbox`) where it is, and the rest are gone
 * through there.
 *
 * They were drawn one after another, each at its own size. On a phone that is one a row, so ten pictures were ten
 * screens to scroll past before the next message.
 */

import { Play } from "lucide-react";

/** How many tiles an album draws. One that holds more says so on its last tile. */
const ALBUM_TILES = 4;

export interface AlbumItem {
  src: string;
  name: string;
  video: boolean;
}

export function Album({
  items,
  align,
  onOpen,
  onBroken,
}: {
  items: AlbumItem[];
  align: "start" | "end";
  /** The tile pressed, by its place in `items`. */
  onOpen: (at: number) => void;
  /** A tile whose file the browser could not draw: its caller draws it as a file instead. */
  onBroken: (src: string) => void;
}) {
  const shown = items.slice(0, ALBUM_TILES);
  const more = items.length - shown.length;
  return (
    // A width of its own, since a tile holds nothing to be as wide as, and never wider than the message's column: held
    // to the window's width instead, it stood wider than a chat beside a page and scrolled the conversation sideways.
    <div className={`grid ${shown.length === 3 ? "grid-cols-3" : "grid-cols-2"} gap-1 w-[min(20rem,100%)] ${align === "end" ? "ml-auto" : ""}`} data-album={items.length}>
      {shown.map((item, index) => {
        const last = more > 0 && index === shown.length - 1;
        return (
          <button
            key={`${item.src}-${index}`}
            type="button"
            onClick={() => onOpen(index)}
            className="relative aspect-square overflow-hidden rounded-xl border border-base-content/[0.12] bg-base-200/50 hover:border-primary/40 transition-colors cursor-zoom-in"
            title={item.name}
            aria-label={last ? `${item.name}, and ${more} more` : item.name}
          >
            {item.video ? (
              // Its first frame, as a picture of it: the clip plays in the gallery. `#t` asks for a frame a little in,
              // which a phone draws where it draws nothing for the very start.
              <video src={`${item.src}#t=0.1`} preload="metadata" muted playsInline onError={() => onBroken(item.src)} className="size-full object-cover bg-black" />
            ) : (
              <img src={item.src} alt={item.name} loading="lazy" onError={() => onBroken(item.src)} className="size-full object-cover" />
            )}
            {item.video && !last && (
              <span className="absolute inset-0 grid place-items-center" data-album-video>
                <span className="grid size-9 place-items-center rounded-full bg-black/55 text-white">
                  <Play size={16} aria-hidden="true" />
                </span>
              </span>
            )}
            {last && (
              <span className="absolute inset-0 grid place-items-center bg-black/55 text-lg font-semibold text-white" data-album-more>
                +{more}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
