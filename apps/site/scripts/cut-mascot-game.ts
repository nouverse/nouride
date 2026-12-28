#!/usr/bin/env bun
/**
 * Cut the pictures of the site's games, each game's into the folder of the mascot that has its name.
 *
 *     bun run apps/site/scripts/cut-mascot-game.ts [output directory]
 *
 * For `special-delivery` the cat in the air, the cat after its tumble, and one sheet of what is on the road; on the road
 * itself the cat is the riding strip (`cut-mascot-motion.ts`). For `air-cat` the cat on its scooter with a rocket at its
 * back, one sheet of what flies with it and against it, and the old mainframe at the end, angry and put right. Those
 * were drawn for it (`docs/design/mascot/drawn`).
 *
 * For `approve-or-deny` it is the mascot's own poses, from the sheets they were all drawn on (`docs/design/mascot/grids`):
 * as much of each as looks over a card, in three strips, for what it asks, for an answer that was right and for one that was not.
 */

import sharp, { type Sharp } from "sharp";
import { type Cut, type Part, type Point, cutOut, drawnParts, lift, picture, webp } from "./cut-out.ts";

// The repository root, from where this file is: apps/site/scripts/.
const ROOT = new URL("../../..", import.meta.url).pathname.replace(/\/$/, "");
const DRAWN = `${ROOT}/docs/design/mascot/drawn`;
const GRIDS = `${ROOT}/docs/design/mascot/grids`;
const OUT = process.argv[2] ?? `${ROOT}/packages/shared/assets/mascot`;

/** A drawing of several things in rows of `across`, cut out: the parts of each thing, in reading order. */
async function sheetOf(name: string, across: number, down: number, keep: readonly Point[] = [], pure?: number, from = DRAWN): Promise<{ cut: Cut; things: Part[][] }> {
  const cut = await cutOut(`${from}/${name}.jpeg`, keep, pure);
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

/**
 * The cat of `approve-or-deny`, strip by strip in the order the game reads them: the sheet each was drawn on, which one
 * of it, and the point under its chin there. All of them stand on that point, so the head stays when the picture changes.
 */
const OFFICE = {
  asks: [
    { name: "wave", from: 1, nth: 0, chin: [368, 336] },
    { name: "laptop", from: 1, nth: 4, chin: [358, 897] },
    { name: "point", from: 1, nth: 9, chin: [980, 1416] },
    { name: "box", from: 1, nth: 10, chin: [1575, 1410] },
    { name: "search", from: 2, nth: 1, chin: [1020, 348] },
    { name: "plane", from: 2, nth: 5, chin: [964, 894] },
    { name: "calendar", from: 2, nth: 8, chin: [354, 1426] },
    { name: "wrench", from: 2, nth: 7, chin: [2234, 903] },
  ],
  glad: [
    { name: "thumbs", from: 1, nth: 1, chin: [986, 339] },
    { name: "shield", from: 2, nth: 4, chin: [359, 890] },
    { name: "trophy", from: 2, nth: 9, chin: [961, 1426] },
  ],
  sad: [
    { name: "error", from: 2, nth: 0, chin: [372, 352] },
    { name: "late", from: 2, nth: 6, chin: [1562, 888] },
  ],
} as const;
/** The N on each helmet, a paw held up, what shines through at the headphones, a thumb, and the paw on the laptop. */
const FIRST_WHITES: Point[] = [[408, 125], [1038, 125], [411, 706], [1026, 1211], [1618, 1219], [547, 294], [252, 301], [884, 298], [1144, 317], [462, 943], [474, 944], [453, 952], [481, 952], [465, 962]];
/** The N on each helmet, the shield, the paper plane, the watch, a finger on the wrench, and the calendar. */
const SECOND_WHITES: Point[] = [[417, 139], [1086, 161], [408, 691], [976, 690], [1605, 691], [2307, 718], [405, 1226], [998, 1224], [509, 921], [537, 949], [555, 983], [1181, 766], [1221, 793], [1742, 877], [2360, 934], [496, 1479]];
/** The white of those sheets beside an outline, at its darkest: with the usual one it would be left there in specks, which show by night. */
const GRIDS_WHITE = 236;
/** So much of a pose is seen around that point, before it is made smaller: down to the hem of its hoodie. */
const OVER_A_CARD = { left: 272, right: 322, up: 314, down: 126, scale: 0.66 } as const;

async function approveOrDeny(): Promise<void> {
  const to = `${OUT}/approve-or-deny`;
  const sheets = { 1: await sheetOf("nourider-1", 4, 3, FIRST_WHITES, GRIDS_WHITE, GRIDS), 2: await sheetOf("nourider-2", 4, 3, SECOND_WHITES, GRIDS_WHITE, GRIDS) };
  const { left, right, up, down, scale } = OVER_A_CARD;
  const cell = { width: Math.round((left + right) * scale), height: Math.round((up + down) * scale) };
  const posed = ({ name, from, nth, chin: [x, y] }: (typeof OFFICE)[keyof typeof OFFICE][number]): Placed => {
    const drawn = lift(sheets[from].cut, sheets[from].things[nth]!);
    const height = Math.min(drawn.height, y + down - drawn.box.y0);
    const at = (): [number, number] => [Math.round((drawn.box.x0 - x + left) * scale), Math.round((drawn.box.y0 - y + up) * scale)];
    return { name, image: picture(drawn).extract({ left: 0, top: 0, width: drawn.width, height }).resize({ width: Math.floor(drawn.width * scale), height: Math.floor(height * scale) }), at };
  };
  for (const [strip, poses] of Object.entries(OFFICE)) await webp(await mount(poses.map(posed), strip === "asks" ? 4 : poses.length, cell), `${to}/${strip}.webp`, LIGHTER);
  // And alone, as it waits behind the desk before anybody plays.
  await webp(await mount([posed(OFFICE.asks[0])], 1, cell), `${to}/waiting.webp`, LIGHTER);
}

await specialDelivery();
await airCat();
await approveOrDeny();
