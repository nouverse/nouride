#!/usr/bin/env bun
/**
 * Cut the pictures of the landing page's companion, into `mascot/companion`.
 *
 *     bun run apps/site/scripts/cut-mascot-companion.ts [output directory]
 *
 * It is small on the page and changes with the chapter, so its pictures are small files of one size: the cat equally
 * tall in each, its wheels on one line, so one takes another's place without a jump. They come from the poses, from the
 * riding sheet, and from pictures drawn for this (`docs/design/mascot/drawn`). A ground shadow painted under a pose is
 * left out: the page draws the one under the cat. Those it rides in have a second file facing left
 * (`mascot-letters.ts`).
 */

import { existsSync } from "node:fs";
import sharp, { type Sharp } from "sharp";
import { boxAround, cutOut, drawnParts, lift, picture, webp, type Cut, type Part, type Point } from "./cut-out.ts";
import { facingLeft } from "./mascot-letters.ts";

// The repository root, from where this file is: apps/site/scripts/.
const ROOT = new URL("../../..", import.meta.url).pathname.replace(/\/$/, "");
const POSES = [`${ROOT}/packages/shared/assets/mascot`, `${ROOT}/docs/design/mascot`];
const OUT = process.argv[2] ?? `${ROOT}/packages/shared/assets/mascot`;

/** A companion's picture: its size, how tall the cat is in it, and the line its wheels stand on. Twice what is shown. */
const WIDTH = 288;
const HEIGHT = 240;
const TALL = 204;
const GROUND = 232;
/** The frames of the riding strip, side by side, and the letters of the second row's helmets, painted pure white. */
const FRAMES = 6;
const RIDE_LETTERS: readonly Point[] = [[515, 908], [1465, 946], [2380, 936]];

/** A shadow painted on the ground: pale, in the lowest part of a picture, and this light at its darkest. */
const SHADOW = { light: 200, foot: 0.16 };

/** A helmet's letter painted pure white, by its middle: it would be taken for a hole in the drawing. */
const LETTERS: Record<string, readonly Point[]> = { "drawn/stamp": [[558, 187]] };

/** The outline's ink, and how light a blend of it with a shadow can be told from it. */
const INK = 48;
const INK_EDGE = 80;

const CLEAR = { r: 0, g: 0, b: 0, alpha: 0 };

interface Small {
  /** The file written, and the picture it is cut from: a pose by its path, or one of `drawn`. */
  name: string;
  from: string;
  /** It is ridden in, so it is also written facing left. */
  left?: true;
  /** Taller or shorter than the rest, for a pose drawn with its nose up or sitting. */
  grow?: number;
  /** The cat and its scooter alone: the dust and sparks painted by its wheels are pale, and torn on a dark page. */
  bare?: true;
  /** Also written this many times larger, as `<name>-large`: it is shown in the place of a chapter's large picture. */
  large?: number;
}

const COMPANION: readonly Small[] = [
  { name: "delivery", from: "riding/08-delivery", left: true },
  { name: "stamp", from: "drawn/stamp", left: true, grow: 1.08 },
  { name: "night", from: "riding/09-night-ride", left: true },
  { name: "flag", from: "riding/22-flag", left: true, bare: true },
  { name: "asleep", from: "drawn/asleep", grow: 1.1, large: 2.2 },
  { name: "startled", from: "riding/15-startled", bare: true },
  { name: "lookout", from: "riding/17-lookout" },
  { name: "book", from: "states/03-knowledge", grow: 0.86 },
  { name: "coffee", from: "riding/11-coffee-break" },
  { name: "peace", from: "riding/23-peace" },
  { name: "hello", from: "riding/29-hello" },
];

/** A pose already cut, as pixels. */
async function posed(name: string): Promise<Cut> {
  const file = POSES.map((dir) => `${dir}/${name}.webp`).find((path) => existsSync(path));
  if (!file) throw new Error(`${name}: no such pose`);
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { rgba: data, width: info.width, height: info.height };
}

const drawnOn = (from: string) => cutOut(`${ROOT}/docs/design/mascot/${from}.jpeg`, LETTERS[from]);
const cutPicture = (from: string) => (from.startsWith("drawn/") ? drawnOn(from) : posed(from));

/**
 * The painted ground shadow taken out: what is pale, low in the picture, and reached from the clear around it. The cat's
 * own white is closed off by its outline, which this never crosses.
 */
function withoutShadow(img: Cut): Cut {
  const { width: W, height: H } = img;
  const rgba = Buffer.from(img.rgba);
  const figure = boxAround(drawnParts(img));
  const top = Math.floor(figure.y1 - (figure.y1 - figure.y0) * SHADOW.foot);
  const light = (p: number) => Math.min(rgba[p * 4] as number, rgba[p * 4 + 1] as number, rgba[p * 4 + 2] as number);
  const alpha = (p: number) => rgba[p * 4 + 3] as number;
  /** On the outline or beside it: a wheel's own soft edge, not the rim of a shadow. */
  const byInk = (p: number) => [p, p - 1, p + 1, p - W, p + W].some((near) => near >= 0 && near < W * H && alpha(near) > 190 && light(near) < INK_EDGE);
  const seen = new Uint8Array(W * H);
  const front: number[] = [];
  for (let y = top; y < H; y++) for (let x = 0; x < W; x++) if (alpha(y * W + x) < 8) front.push(y * W + x);
  while (front.length) {
    const p = front.pop() as number;
    const x = p % W;
    for (const np of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, p - W, p + W]) {
      if (np < top * W || np >= W * H || seen[np] || alpha(np) < 8) continue;
      seen[np] = 1;
      if (light(np) >= SHADOW.light || (alpha(np) < 200 && !byInk(np))) {
        rgba[np * 4 + 3] = 0;
        front.push(np);
      } else if (light(np) > INK_EDGE) {
        // Where the shadow met the outline: ink, as thick as it is dark.
        rgba[np * 4 + 3] = Math.round(((SHADOW.light - light(np)) / (SHADOW.light - INK)) * 255);
        for (let c = 0; c < 3; c++) rgba[np * 4 + c] = INK;
      }
    }
  }
  return { rgba, width: W, height: H };
}

/** The cat and its scooter, without the sparks and lines round them: the largest part of a picture. */
const figureOf = (img: Cut): Part => drawnParts(img).sort((a, b) => b.area - a.area)[0]!;

/** A picture on the companion's canvas, or that canvas `times` as large: the cat `TALL` high, on the ground line, in the middle. */
async function onCanvas(img: Cut, { grow = 1, bare }: Pick<Small, "grow" | "bare"> = {}, times = 1): Promise<Buffer> {
  const [W, H] = [Math.round(WIDTH * times), Math.round(HEIGHT * times)];
  const figure = figureOf(img);
  const whole = lift(img, bare ? [figure] : drawnParts(img, 20));
  const scale = (TALL * grow * times) / (figure.y1 - figure.y0 + 1);
  const [width, height] = [Math.round(whole.width * scale), Math.round(whole.height * scale)];
  const left = Math.round(W / 2 - ((figure.x0 + figure.x1) / 2 - whole.box.x0) * scale);
  const top = Math.round(GROUND * times - (figure.y1 - whole.box.y0) * scale);
  if (left < 0 || top < 0 || left + width > W || top + height > H) throw new Error(`${width}x${height} at ${left},${top} does not fit a ${W}x${H} picture`);
  const small = await picture(whole).resize(width, height, { kernel: "lanczos3" }).png().toBuffer();
  return sharp({ create: { width: W, height: H, channels: 4, background: CLEAR } }).composite([{ input: small, left, top }]).png().toBuffer();
}

const write = (input: Sharp, name: string) => webp(input, `${OUT}/${name}.webp`);

/** The riding strip, small, facing either way. */
async function strips() {
  const file = `${ROOT}/docs/design/mascot/grids/nouride-loop.jpeg`;
  const sheet = await cutOut(file, RIDE_LETTERS);
  const figures = drawnParts(sheet, 20_000).sort((a, b) => Math.round((a.midY - b.midY) / 400) || a.midX - b.midX);
  if (figures.length !== FRAMES) throw new Error(`${file}: ${figures.length} figures found, ${FRAMES} drawn`);
  const cells = figures.map((figure) => lift(sheet, [figure]));
  for (const [name, turn] of [["companion/ride", (img: Cut) => img], ["companion/ride-left", (img: Cut) => facingLeft(img)]] as const) {
    const frames = await Promise.all(cells.map((cell) => onCanvas(turn(cell))));
    await write(
      sharp({ create: { width: WIDTH * FRAMES, height: HEIGHT, channels: 4, background: CLEAR } }).composite(frames.map((input, i) => ({ input, left: i * WIDTH, top: 0 }))),
      name,
    );
  }
}

async function companion() {
  for (const small of COMPANION) {
    const img = withoutShadow(await cutPicture(small.from));
    await write(sharp(await onCanvas(img, small)), `companion/${small.name}`);
    if (small.left) await write(sharp(await onCanvas(facingLeft(img), small)), `companion/${small.name}-left`);
    if (small.large) await write(sharp(await onCanvas(img, small, small.large)), `companion/${small.name}-large`);
  }
}

await strips();
await companion();
