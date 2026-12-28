/**
 * What the scripts that cut a drawn picture share: its white background taken out, and its parts told apart.
 *
 * ## What is background
 *
 * A picture's white is pure; the cat's own white (face, paws, scooter) is cream, a few steps darker. So background is
 * the pure white the picture's edge reaches, and a shadow, a puff of dust or a speed line, which have no outline, keep
 * their own colour: `cut-mascot-motion.ts` reaches through anything light, which is right for its three sheets and
 * turns a pale shadow into a dark smear on a dark page.
 *
 * White the outline closes off (between a leg and the scooter, under the wheels) is not reached from the edge. Such a
 * pocket is told from the cat's white the same way, by being pure. A few drawn highlights are pure white too (the eyes
 * wide open, a gleam on the headphones), and those are named in `keep` by a point inside each.
 *
 * The outline's soft edge is a blend of ink and white. Left as drawn it is a pale fringe on a dark page, so the few
 * pixels beside the background get the alpha that blend implies and their colour with the white taken back out.
 */

import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import sharp, { type Sharp } from "sharp";

/** A pixel this light or lighter (its darkest channel) is the picture's white, not the cat's cream. */
const PURE = 246;
/** A closed-off area this light on average is a pocket of background. The cat's white averages about 240. */
const POCKET = 247;
/** What can be part of a closed-off light area at all. */
const LIGHT = 235;
/** How far from the background the outline's soft edge goes, in pixels, and how light a pixel of it can be. */
const FRINGE = 3;
const EDGE = 120;
/** The outline's ink, by its darkest channel: where the blend toward white started. */
const INK = 45;
/** Alpha below this is compression noise on the white, not an edge. */
const NOISE = 0.06;

export type Point = readonly [number, number];
export type Box = { x0: number; y0: number; x1: number; y1: number };
export type Cut = { rgba: Buffer; width: number; height: number };
export type Part = Box & { area: number; midX: number; midY: number; pixels: number[] };

const boxWidth = (box: Box) => box.x1 - box.x0 + 1;
const boxHeight = (box: Box) => box.y1 - box.y0 + 1;

/** The connected areas of a picture where `inside` holds, of at least `least` pixels, each with its box and middle. */
export function parts(width: number, height: number, inside: (p: number) => boolean, least: number): Part[] {
  const seen = new Uint8Array(width * height);
  const found: Part[] = [];
  for (let p0 = 0; p0 < width * height; p0++) {
    if (seen[p0] || !inside(p0)) continue;
    const part: Part = { x0: width, y0: height, x1: 0, y1: 0, area: 0, midX: 0, midY: 0, pixels: [p0] };
    let sumX = 0;
    let sumY = 0;
    seen[p0] = 1;
    for (let at = 0; at < part.pixels.length; at++) {
      const p = part.pixels[at] as number;
      const x = p % width;
      const y = (p - x) / width;
      sumX += x;
      sumY += y;
      if (x < part.x0) part.x0 = x;
      if (x > part.x1) part.x1 = x;
      if (y < part.y0) part.y0 = y;
      if (y > part.y1) part.y1 = y;
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as const) {
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const np = ny * width + nx;
        if (seen[np] || !inside(np)) continue;
        seen[np] = 1;
        part.pixels.push(np);
      }
    }
    part.area = part.pixels.length;
    if (part.area < least) continue;
    part.midX = sumX / part.area;
    part.midY = sumY / part.area;
    found.push(part);
  }
  return found;
}

/** The pure white the picture's edge reaches, and the pockets of it the outline closes off, but for those in `keep`. */
function backgroundOf(light: (p: number) => number, W: number, H: number, keep: readonly Point[], file: string, pure: number): Uint8Array {
  const reached = new Uint8Array(W * H);
  const front: number[] = [];
  const visit = (p: number) => {
    if (reached[p] || light(p) < pure) return;
    reached[p] = 1;
    front.push(p);
  };
  for (let x = 0; x < W; x++) { visit(x); visit((H - 1) * W + x); }
  for (let y = 0; y < H; y++) { visit(y * W); visit(y * W + W - 1); }
  while (front.length) {
    const p = front.pop() as number;
    const x = p % W;
    if (x > 0) visit(p - 1);
    if (x < W - 1) visit(p + 1);
    if (p >= W) visit(p - W);
    if (p < W * (H - 1)) visit(p + W);
  }

  let found = 0;
  for (const area of parts(W, H, (p) => !reached[p] && light(p) >= LIGHT, 30)) {
    const mean = area.pixels.reduce((sum, p) => sum + light(p), 0) / area.area;
    if (mean < POCKET) continue;
    // A point of `keep` is the area's middle, which a ring-shaped one does not hold: near enough is inside its box.
    if (keep.some(([x, y]) => x >= area.x0 && x <= area.x1 && y >= area.y0 && y <= area.y1)) {
      found++;
      continue;
    }
    for (const p of area.pixels) reached[p] = 1;
  }
  if (found !== keep.length) throw new Error(`${file}: ${keep.length} highlights to keep, ${found} found where they were`);
  return reached;
}

/** The outline's soft edge: the few light pixels beside the background. */
function softEdge(light: (p: number) => number, W: number, H: number, reached: Uint8Array): Uint8Array {
  const edge = new Uint8Array(W * H);
  let front: number[] = [];
  for (let p = 0; p < W * H; p++) if (reached[p]) front.push(p);
  for (let step = 1; step <= FRINGE; step++) {
    const next: number[] = [];
    for (const p of front) {
      const x = p % W;
      for (const np of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, p - W, p + W]) {
        if (np < 0 || np >= W * H || reached[np] || edge[np] || light(np) < EDGE) continue;
        edge[np] = step;
        next.push(np);
      }
    }
    front = next;
  }
  return edge;
}

/** A picture drawn on white, with its background and the pockets of it made transparent. `pure`: for one whose white has a grain, and nothing as light in it at an edge. */
export async function cutOut(file: string, keep: readonly Point[] = [], pure = PURE): Promise<Cut> {
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = info;
  const light = (p: number) => Math.min(data[p * 3] as number, data[p * 3 + 1] as number, data[p * 3 + 2] as number);
  const reached = backgroundOf(light, W, H, keep, file, pure);
  const edge = softEdge(light, W, H, reached);

  const rgba = Buffer.alloc(W * H * 4);
  for (let p = 0; p < W * H; p++) {
    let alpha = 1;
    if (reached[p]) alpha = 0;
    else if (edge[p]) {
      alpha = Math.min(1, (255 - light(p)) / (255 - INK));
      if (alpha < NOISE) alpha = 0;
    }
    for (let c = 0; c < 3; c++) {
      const drawn = data[p * 3 + c] as number;
      // drawn = alpha * colour + (1 - alpha) * 255, solved for the colour.
      rgba[p * 4 + c] = alpha === 0 ? 0 : Math.max(0, Math.min(255, Math.round((drawn - (1 - alpha) * 255) / alpha)));
    }
    rgba[p * 4 + 3] = Math.round(alpha * 255);
  }
  return { rgba, width: W, height: H };
}

/** The box around some parts of a picture. */
export function boxAround(own: readonly Box[]): Box {
  return {
    x0: Math.min(...own.map((part) => part.x0)),
    y0: Math.min(...own.map((part) => part.y0)),
    x1: Math.max(...own.map((part) => part.x1)),
    y1: Math.max(...own.map((part) => part.y1)),
  };
}

/** Some parts of a picture alone, in the box around them: a neighbour's spark inside that box is taken out. */
export function lift(img: Cut, own: readonly Part[]): Cut & { box: Box } {
  const box = boxAround(own);
  const w = boxWidth(box);
  const h = boxHeight(box);
  const rgba = Buffer.alloc(w * h * 4);
  // Only these parts, and the soft edge around them.
  for (const part of own) {
    for (const p of part.pixels) {
      const x = p % img.width;
      const y = (p - x) / img.width;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < box.x0 || nx > box.x1 || ny < box.y0 || ny > box.y1) continue;
          img.rgba.copy(rgba, ((ny - box.y0) * w + (nx - box.x0)) * 4, (ny * img.width + nx) * 4, (ny * img.width + nx) * 4 + 4);
        }
      }
    }
  }
  return { rgba, width: w, height: h, box };
}

/** The parts of a cut picture that are drawn at all, specks of noise left out. */
export const drawnParts = (img: Cut, least = 60) => parts(img.width, img.height, (p) => (img.rgba[p * 4 + 3] as number) > 40, least);

/** A cut picture as `sharp` takes it. */
export const picture = (img: Cut) => sharp(img.rgba, { raw: { width: img.width, height: img.height, channels: 4 } });

/** Written as a WebP a page can show on any colour, its folder made first, with a line that says how heavy it is. */
export async function webp(input: Sharp, file: string, quality = 82): Promise<void> {
  mkdirSync(dirname(file), { recursive: true });
  const { size } = await input.webp({ quality, alphaQuality: 90, effort: 6 }).toFile(file);
  console.log(`  ${file.split("/").slice(-2).join("/")}  ${(size / 1024).toFixed(1)} KB`);
}
