/**
 * A message's pictures and videos, two or more of them, as one album: a grid of square tiles, four at most, the last
 * one saying how many more there are. Every tile opens the gallery (`Lightbox`) where it is, and the rest are gone
 * through there.
 *
 * They were drawn one after another, each at its own size. On a phone that is one a row, so ten pictures were ten
 * screens to scroll past before the next message.
 *
 * A page's own pictures (a mission's result) are the same album as one row: a page is wider than a message, and a
 * square of four there stood as tall as the report above it.
 */

import { Play } from "lucide-react";
import { QueuedPicture } from "@/commons/components/ui/QueuedPicture";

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
  row = false,
  onOpen,
  onBroken,
}: {
  items: AlbumItem[];
  align: "start" | "end";
  /** One row of tiles, each a quarter of it however many there are: a page's album, where a message's is a square. */
  row?: boolean;
  /** The tile pressed, by its place in `items`. */
  onOpen: (at: number) => void;
  /** A tile whose picture the browser could not draw: its caller draws it as a file instead. */
  onBroken: (src: string) => void;
}) {
  const shown = items.slice(0, ALBUM_TILES);
  const more = items.length - shown.length;
  return (
    // A width of its own, since a tile holds nothing to be as wide as, and never wider than the message's column: held
    // to the window's width instead, it stood wider than a chat beside a page and scrolled the conversation sideways.
    <div className={`grid ${row ? "grid-cols-4 gap-1.5 w-[min(32rem,100%)]" : `${shown.length === 3 ? "grid-cols-3" : "grid-cols-2"} gap-1 w-[min(20rem,100%)]`} ${align === "end" ? "ml-auto" : ""}`} data-album={items.length}>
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
              // By its name: nothing of a clip is fetched before it is played, which it is in the gallery.
              <span className="flex size-full items-end bg-black p-2 text-left text-[11px] text-white/85">
                <span className="truncate">{item.name}</span>
              </span>
            ) : (
              <QueuedPicture src={item.src} alt={item.name} isKept className="size-full object-cover" onError={() => onBroken(item.src)} />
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
