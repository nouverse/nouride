#!/usr/bin/env bun
/**
 * Cut the pictures of a game into the folder of the mascot that has its name: for `special-delivery` the cat in the air,
 * the cat after its tumble, and one sheet of what is on the road.
 *
 *     bun run apps/site/scripts/cut-mascot-game.ts [output directory]
 *
 * All three were drawn for it (`docs/design/mascot/drawn`). On the road the cat is the riding strip
 * (`cut-mascot-motion.ts`).
 */

import sharp from "sharp";
import { cutOut, drawnParts, lift, picture, webp } from "./cut-out.ts";

// The repository root, from where this file is: apps/site/scripts/.
const ROOT = new URL("../../..", import.meta.url).pathname.replace(/\/$/, "");
const DRAWN = `${ROOT}/docs/design/mascot/drawn`;
const OUT = process.argv[2] ?? `${ROOT}/packages/shared/assets/mascot`;

/** What is on the road of `special-delivery`, reading order of its sheet, each with how tall it is drawn. The game reads the same order. */
const THINGS = [
  { name: "cable", tall: 176 },
  { name: "cone", tall: 140 },
  { name: "barrier", tall: 124 },
  { name: "server", tall: 200 },
  { name: "bug", tall: 112 },
  { name: "no-signal", tall: 136 },
  { name: "envelope", tall: 84 },
  { name: "bubble", tall: 104 },
  { name: "mailbox", tall: 208 },
] as const;
const THING_COLS = 3;
/** A cell of the sheet the game draws from, each thing standing on its foot in the middle. */
const CELL = { width: 248, height: 216 };

const tumble = await cutOut(`${DRAWN}/tumble.jpeg`);
await webp(picture(lift(tumble, drawnParts(tumble))).resize({ width: 520 }), `${OUT}/special-delivery/tumble.webp`);
const air = await cutOut(`${DRAWN}/air.jpeg`);
await webp(picture(lift(air, drawnParts(air))).resize({ height: 340 }), `${OUT}/special-delivery/air.webp`);

const sheet = await cutOut(`${DRAWN}/things.jpeg`);
const rows = Math.ceil(THINGS.length / THING_COLS);
const cellOf = (mid: number, size: number, cells: number) => Math.min(cells - 1, Math.floor(mid / (size / cells)));
const drawn = drawnParts(sheet, 40);
const things = await Promise.all(
  THINGS.map(async (thing, i) => {
    const own = drawn.filter((part) => cellOf(part.midY, sheet.height, rows) * THING_COLS + cellOf(part.midX, sheet.width, THING_COLS) === i);
    const { data, info } = await picture(lift(sheet, own)).resize({ height: thing.tall }).png().toBuffer({ resolveWithObject: true });
    if (info.width > CELL.width || info.height > CELL.height) throw new Error(`${thing.name}: ${info.width}x${info.height} is larger than its cell`);
    console.log(`    ${thing.name} ${info.width}x${info.height}`);
    return { input: data, left: (i % THING_COLS) * CELL.width + Math.round((CELL.width - info.width) / 2), top: Math.floor(i / THING_COLS) * CELL.height + CELL.height - info.height };
  }),
);
await webp(sharp({ create: { width: CELL.width * THING_COLS, height: CELL.height * rows, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(things), `${OUT}/special-delivery/things.webp`, 84);
