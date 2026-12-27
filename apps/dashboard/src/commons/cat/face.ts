/**
 * A cat's face: its head and shoulders, set a little to the right. An agent's avatar shows it (`AgentAvatar`), and so
 * does whatever else stands for that agent alone: one crop, so an agent is recognised wherever it is met.
 *
 * Its 22 squares go a whole number of times into no tile, so a pixel of the picture takes what it covers of them, by how
 * much of each. Drawn at the nearest, some of the cat's own pixels would be wider than others; brought down by the
 * browser, how that looks is each browser's own.
 */

import { compose, type Grid } from "./compose";
import type { Look } from "./look";

/** The part of the whole cat's 32 by 32 that is its face. */
export const FACE = { x: 2, y: 1, size: 22 } as const;

export function faceGrid(look: Look): Grid {
  return compose(look, "stand")
    .slice(FACE.y, FACE.y + FACE.size)
    .map((row) => row.slice(FACE.x, FACE.x + FACE.size));
}

/**
 * Which of the grid's squares each pixel along one side covers, and how much of that pixel is each one's. Measured in a
 * unit that `pixels` of make a square and `squares` of make a pixel, so every edge of both is a whole number.
 */
function covered(squares: number, pixels: number): { square: number; part: number }[][] {
  return Array.from({ length: pixels }, (_, pixel) => {
    const [from, to] = [pixel * squares, (pixel + 1) * squares];
    const parts: { square: number; part: number }[] = [];
    for (let square = Math.floor(from / pixels); square * pixels < to; square += 1) {
      parts.push({ square, part: (Math.min(to, (square + 1) * pixels) - Math.max(from, square * pixels)) / squares });
    }
    return parts;
  });
}

/** A square grid over a whole square picture, each of its squares as wide as the next; where it has no colour, nothing. */
export function paintFitted(image: ImageData, grid: Grid): void {
  const along = covered(grid.length, image.width);
  along.forEach((rows, y) =>
    along.forEach((columns, x) => {
      const at = (y * image.width + x) * 4;
      let filled = 0;
      const mixed = [0, 0, 0];
      for (const row of rows) {
        for (const column of columns) {
          const color = grid[row.square]?.[column.square];
          if (!color) continue;
          const part = row.part * column.part;
          filled += part;
          for (let channel = 0; channel < 3; channel += 1) mixed[channel]! += part * Number.parseInt(color.slice(1 + channel * 2, 3 + channel * 2), 16);
        }
      }
      if (filled === 0) return;
      mixed.forEach((sum, channel) => (image.data[at + channel] = sum / filled));
      image.data[at + 3] = filled * 255;
    }),
  );
}
