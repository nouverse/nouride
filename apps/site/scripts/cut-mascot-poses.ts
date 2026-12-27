#!/usr/bin/env bun
/**
 * Cut the mascot's later poses out of their drawn sheets.
 *
 *     bun run apps/site/scripts/cut-mascot-poses.ts [output directory]
 *
 * Two sheets in `docs/design/mascot/grids`, twelve poses each on white, become 512px transparent files under
 * `docs/design/mascot` (`standing/`, `states/`, `riding/`), where a pose waits until a page draws it and it moves to
 * `packages/shared/assets/mascot`; a pose that has moved is written there. The first three sheets were cut before this
 * script and are not its business.
 *
 * It lives under `apps/site` because that is where `sharp` is installed, with Astro: Bun resolves a bare import from
 * the script's own directory, so a copy in `scripts/` would not find it.
 *
 * What is background, and what of the outline's edge is kept, is `cut-out.ts`'s.
 */

import { existsSync, mkdirSync } from "node:fs";
import { cutOut, drawnParts, lift, picture, type Cut, type Point } from "./cut-out.ts";

// The repository root, from where this file is: apps/site/scripts/.
const ROOT = new URL("../../..", import.meta.url).pathname.replace(/\/$/, "");
const GRIDS = `${ROOT}/docs/design/mascot/grids`;
const WAITING = `${ROOT}/docs/design/mascot`;
const DRAWN = `${ROOT}/packages/shared/assets/mascot`;
/** Where a pose goes: the directory given, or where it lives now, with the poses a page draws or among the ones waiting. */
const placeOf = (pose: string) => process.argv[2] ?? (existsSync(`${DRAWN}/${pose}.webp`) ? DRAWN : WAITING);

const SIZE = 512;
/** Clear space around a pose in its file, so a shadow or a spark is not flush with the edge. */
const PAD = 14;
/** A sheet is four poses across and three down. */
const COLS = 4;
const ROWS = 3;

type Sheet = { file: string; poses: readonly string[]; keep: readonly Point[] };

const SHEETS: readonly Sheet[] = [
  {
    file: "nourider-4.jpeg",
    poses: [
      "riding/13-wheelie-wave", "riding/14-dust", "riding/15-startled", "riding/16-scarf",
      "riding/17-lookout", "riding/18-toss-box", "riding/19-turbo", "riding/20-hands-up",
      "riding/21-hurry", "riding/22-flag", "riding/23-peace", "riding/24-singing",
    ],
    // The startled cat's two eyes.
    keep: [[1483, 286], [1590, 243]],
  },
  {
    file: "nourider-5.jpeg",
    poses: [
      "standing/13-deep-work", "standing/14-jump", "states/13-lost", "states/14-star",
      "states/15-inspecting", "states/16-no-signal", "standing/15-parked", "riding/25-cool",
      "riding/26-cruise", "riding/27-zoom", "riding/28-drift", "riding/29-hello",
    ],
    // The gleam on the headphones' band, and the two on the magnifying glass.
    keep: [[373, 101], [558, 847], [557, 871]],
  },
];

/**
 * Each cell's pose: its parts alone, in the box around them. A pose's parts (a spark, a question mark, a puff of dust)
 * are not joined to it, and one may cross the line between two cells: a part's middle is what says whose it is.
 */
function poses(img: Cut): Cut[] {
  const cellOf = (mid: number, size: number, cells: number) => Math.min(cells - 1, Math.floor(mid / (size / cells)));
  const drawn = drawnParts(img);
  return Array.from({ length: COLS * ROWS }, (_, cell) => {
    const own = drawn.filter((part) => cellOf(part.midY, img.height, ROWS) * COLS + cellOf(part.midX, img.width, COLS) === cell);
    if (own.length === 0) throw new Error(`cell ${cell + 1}: nothing drawn in it`);
    return lift(img, own);
  });
}

for (const sheet of SHEETS) {
  const img = await cutOut(`${GRIDS}/${sheet.file}`, sheet.keep);
  for (const [cell, pose] of poses(img).entries()) {
    const file = `${placeOf(sheet.poses[cell] as string)}/${sheet.poses[cell]}.webp`;
    mkdirSync(file.slice(0, file.lastIndexOf("/")), { recursive: true });
    await picture(pose)
      .resize(SIZE - PAD * 2, SIZE - PAD * 2, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .extend({ top: PAD, bottom: PAD, left: PAD, right: PAD, background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .webp({ quality: 88, alphaQuality: 95 })
      .toFile(file);
    console.log(`  ${sheet.poses[cell]}.webp`);
  }
}
