#!/usr/bin/env bun
/**
 * Cut the pictures of the site's games, each game's into the folder of the mascot that has its name.
 *
 *     bun run apps/site/scripts/cut-mascot-game.ts [output directory]
 *
 * For `special-delivery` the cat in the air, the cat after its tumble, and one sheet of what is on the road; on the road
 * itself the cat is the riding strip (`cut-mascot-motion.ts`). For `air-cat` the cat on its scooter with a rocket at its
 * back, one sheet of what flies with it and against it, and the old mainframe at the end, angry and put right.
 *
 * All of them were drawn for it (`docs/design/mascot/drawn`).
 */

import sharp, { type Sharp } from "sharp";
import { type Cut, type Part, type Point, cutOut, drawnParts, lift, picture, webp } from "./cut-out.ts";

// The repository root, from where this file is: apps/site/scripts/.
const ROOT = new URL("../../..", import.meta.url).pathname.replace(/\/$/, "");
const DRAWN = `${ROOT}/docs/design/mascot/drawn`;
const OUT = process.argv[2] ?? `${ROOT}/packages/shared/assets/mascot`;

/** A drawing of several things in rows of `across`, cut out: the parts of each thing, in reading order. */
async function sheetOf(name: string, across: number, down: number, keep: readonly Point[] = [], pure?: number): Promise<{ cut: Cut; things: Part[][] }> {
  const cut = await cutOut(`${DRAWN}/${name}.jpeg`, keep, pure);
  const cellOf = (mid: number, size: number, cells: number) => Math.min(cells - 1, Math.floor(mid / (size / cells)));
  const drawn = drawnParts(cut, 40);
  return { cut, things: Array.from({ length: across * down }, (_, i) => drawn.filter((part) => cellOf(part.midY, cut.height, down) * across + cellOf(part.midX, cut.width, across) === i)) };
}

/** A thing without what was drawn beside it: its largest part. */
const alone = (parts: readonly Part[]): Part[] => [parts.reduce((most, part) => (part.area > most.area ? part : most))];

type Cell = { width: number; height: number };
type Placed = { name: string; image: Sharp; at?: (size: Cell) => [number, number] };

/** Pictures in cells of one size, so many to a row: each in the middle of its cell, or where it says. */
async function mount(placed: readonly Placed[], across: number, cell: Cell): Promise<Sharp> {
  const parts = await Promise.all(
    placed.map(async ({ name, image, at = (size) => [Math.round((cell.width - size.width) / 2), Math.round((cell.height - size.height) / 2)] }, i) => {
      const { data, info } = await image.png().toBuffer({ resolveWithObject: true });
      const [left, top] = at(info);
      if (left < 0 || top < 0 || left + info.width > cell.width || top + info.height > cell.height) throw new Error(`${name}: ${info.width}x${info.height} at ${left},${top} is not inside its cell`);
      console.log(`    ${name} ${info.width}x${info.height}`);
      return { input: data, left: (i % across) * cell.width + left, top: Math.floor(i / across) * cell.height + top };
    }),
  );
  return sharp({ create: { width: cell.width * across, height: cell.height * Math.ceil(placed.length / across), channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(parts);
}

/** What is on the road of `special-delivery`, reading order of its sheet, each with how tall it is drawn. The game reads the same order. */
const ROAD = [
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
const ROAD_CELL = { width: 248, height: 216 };

async function specialDelivery(): Promise<void> {
  const to = `${OUT}/special-delivery`;
  const tumble = await cutOut(`${DRAWN}/tumble.jpeg`);
  await webp(picture(lift(tumble, drawnParts(tumble))).resize({ width: 520 }), `${to}/tumble.webp`);
  const air = await cutOut(`${DRAWN}/air.jpeg`);
  await webp(picture(lift(air, drawnParts(air))).resize({ height: 340 }), `${to}/air.webp`);
  const { cut, things } = await sheetOf("things", 3, 3);
  // Each thing stands on its foot in the middle.
  const foot = ({ width, height }: Cell): [number, number] => [Math.round((ROAD_CELL.width - width) / 2), ROAD_CELL.height - height];
  await webp(await mount(ROAD.map(({ name, tall }, i) => ({ name, image: picture(lift(cut, things[i]!)).resize({ height: tall }), at: foot })), 3, ROAD_CELL), `${to}/things.webp`, 84);
}

/**
 * The cat in the air, in the order its strip has, each with the middle between its wheels in the drawing: all six stand
 * on that point, so the scooter stays where it is when the picture changes.
 */
const FLYING = [
  { name: "level", wheels: [244, 360] },
  { name: "climbing", wheels: [659, 343] },
  { name: "diving", wheels: [1020, 345] },
  { name: "hit", wheels: [275, 741] },
  { name: "won", wheels: [652, 762] },
  { name: "throwing", wheels: [1045, 760] },
] as const;
/** The N on each helmet, a gleam on the fist, and the eyes wide open over the glasses. */
const FLYING_WHITES: Point[] = [[239, 83], [621, 80], [1088, 94], [201, 479], [656, 467], [1038, 484], [552, 498], [239, 515], [190, 529]];
/** A pose's cell before it is made smaller: that point in it, and how much smaller. */
const POSE = { width: 350, height: 396, wheels: [212, 334], scale: 0.7 } as const;

/** What flies with the cat of `air-cat` and against it, in the order its sheet has: where it was drawn, and how tall it is. */
const ALOFT = [
  { name: "bug", from: "foes", nth: 0, tall: 144 },
  { name: "drone", from: "foes", nth: 1, tall: 140 },
  { name: "server", from: "foes", nth: 2, tall: 190 },
  { name: "popup", from: "foes", nth: 3, tall: 158 },
  { name: "plug", from: "foes", nth: 4, tall: 116 },
  { name: "spark", from: "foes", nth: 5, tall: 120 },
  { name: "parcel", from: "aboard", nth: 0, tall: 104 },
  { name: "letter", from: "aboard", nth: 1, tall: 92 },
  { name: "pigeon, wings up", from: "aboard", nth: 2, tall: 150 },
  { name: "pigeon, wings down", from: "aboard", nth: 3, tall: 118 },
  { name: "stamp", from: "aboard", nth: 4, tall: 148 },
  { name: "crate", from: "aboard", nth: 5, tall: 196 },
  { name: "bomb", from: "aboard", nth: 6, tall: 136 },
  { name: "heart", from: "aboard", nth: 7, tall: 96 },
  { name: "tick", from: "aboard", nth: 8, tall: 132 },
] as const;
const ALOFT_CELL = { width: 200, height: 200 };
/** These two were drawn on a white with a grain, which is this light at its darkest. */
const GRAIN = 240;
/** Eyes, and a grin. */
const FOES_WHITES: Point[] = [[973, 151], [1041, 151], [117, 265], [179, 267], [986, 604], [1047, 604], [227, 662]];
/** Teeth; and once it is put right its white cloud, with the tick on it. */
const MAINFRAME_WHITES: Point[] = [[327, 287], [330, 313], [310, 314], [350, 315], [956, 536], [946, 517]];

/** There is more of it, and it is seen moving. */
const LIGHTER = 76;

async function airCat(): Promise<void> {
  const to = `${OUT}/air-cat`;
  const poses = await sheetOf("flying", 3, 2, FLYING_WHITES);
  const cell = { width: Math.round(POSE.width * POSE.scale), height: Math.round(POSE.height * POSE.scale) };
  const strip = FLYING.map(({ name, wheels }, i): Placed => {
    const drawn = lift(poses.cut, alone(poses.things[i]!));
    const at = (): [number, number] => [Math.round((POSE.wheels[0] - wheels[0] + drawn.box.x0) * POSE.scale), Math.round((POSE.wheels[1] - wheels[1] + drawn.box.y0) * POSE.scale)];
    return { name, image: picture(drawn).resize({ width: Math.round(drawn.width * POSE.scale) }), at };
  });
  await webp(await mount(strip, FLYING.length, cell), `${to}/cat.webp`, LIGHTER);
  // And alone, as it waits on the page before anybody plays.
  await webp(picture(lift(poses.cut, alone(poses.things[0]!))).resize({ height: 253 }), `${to}/waiting.webp`, LIGHTER);

  const sheets = { foes: await sheetOf("foes", 3, 2, FOES_WHITES, GRAIN), aboard: await sheetOf("aboard", 3, 3, [], GRAIN) };
  const aloft = ALOFT.map(({ name, from, nth, tall }): Placed => {
    const { cut, things } = sheets[from];
    // The stamp was drawn with the tick it leaves beside it.
    return { name, image: picture(lift(cut, name === "stamp" ? alone(things[nth]!) : things[nth]!)).resize({ height: tall }) };
  });
  await webp(await mount(aloft, 5, ALOFT_CELL), `${to}/things.webp`, LIGHTER);

  const mainframe = await sheetOf("mainframe", 2, 1, MAINFRAME_WHITES);
  const both = ["angry", "put right"].map((name, i): Placed => ({ name, image: picture(lift(mainframe.cut, alone(mainframe.things[i]!))).resize({ height: 556 }) }));
  await webp(await mount(both, 2, { width: 416, height: 560 }), `${to}/mainframe.webp`, LIGHTER);
}

await specialDelivery();
await airCat();
