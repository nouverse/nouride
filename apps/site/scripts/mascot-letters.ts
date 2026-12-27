/**
 * The mascot facing the other way, with its letters still read.
 *
 * A pose is painted looking to the right. Mirrored whole, the "N" on its helmet and the one on its scooter's shield
 * read the wrong way round. So each letter is taken off the picture first, its ground grown over where it was, and put
 * back turned; the whole picture mirrored after that turns it the right way again, on the ground it was painted on.
 *
 * A letter leans with what it is painted on, so it is turned in its own frame: about its middle, along its foot. The
 * two directions of that frame are found, not written down per pose: an N turned the right way has its two stems on each
 * other's place, so the turn that moves the least of the letter is its own.
 */

import { parts, type Cut, type Part } from "./cut-out.ts";

type Rgb = readonly [number, number, number];

/** How far round a letter its ground is grown over, in pixels, for the letter's soft edge. */
const EDGE = 3;
/** How far a letter's foot may lean from level, and its stems from upright, in degrees. */
const LEAN = 34;

const at = (img: Cut, p: number): Rgb => [img.rgba[p * 4] as number, img.rgba[p * 4 + 1] as number, img.rgba[p * 4 + 2] as number];

/** The helmet's letter is white and the shield's is mint, bluer than the green of a tick: which one a pixel can belong to. */
const isWhite = ([r, g, b]: Rgb) => Math.min(r, g, b) > 165 && Math.max(r, g, b) - Math.min(r, g, b) < 40;
const isMint = ([r, g, b]: Rgb) => g - r > 40 && g > 110 && g >= b && g - b < 48 && b - r > 10;

/** The pixels in the ring round a part, `from` to `to` pixels away from its box. */
function ring(img: Cut, part: Part, from: number, to: number): number[] {
  const own = new Set(part.pixels);
  const near: number[] = [];
  for (let y = Math.max(0, part.y0 - to); y <= Math.min(img.height - 1, part.y1 + to); y++) {
    for (let x = Math.max(0, part.x0 - to); x <= Math.min(img.width - 1, part.x1 + to); x++) {
      const p = y * img.width + x;
      const far = Math.max(part.x0 - x, x - part.x1, part.y0 - y, y - part.y1);
      if (!own.has(p) && far >= from) near.push(p);
    }
  }
  return near;
}

const mean = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
const darkest = (img: Cut, p: number) => Math.min(...at(img, p));

/** The helmet's letter: of the white parts a letter's size with dark all round them, the highest. The blaze is under it. */
function helmetLetter(img: Cut, unit: number): Part {
  const [letter] = parts(img.width, img.height, (p) => (img.rgba[p * 4 + 3] as number) > 200 && isWhite(at(img, p)), 20)
    .filter((part) => part.x1 - part.x0 > unit * 0.4 && part.x1 - part.x0 < unit * 2 && part.y1 - part.y0 > unit * 0.4 && part.y1 - part.y0 < unit * 2)
    .filter((part) => mean(ring(img, part, 2, 5).map((p) => darkest(img, p))) < 95)
    .sort((one, other) => one.midY - other.midY);
  if (!letter) throw new Error("no letter found on the helmet");
  return letter;
}

/** The shield's letter: the largest mint part whose ground is the scooter's cream. */
function shieldLetter(img: Cut, unit: number): Part {
  const seen = parts(img.width, img.height, (p) => (img.rgba[p * 4 + 3] as number) > 200 && isMint(at(img, p)), 20)
    .filter((part) => part.x1 - part.x0 > unit * 0.3 && part.x1 - part.x0 < unit * 2)
    .filter((part) => mean(ring(img, part, 2, 4).map((p) => darkest(img, p))) > 130);
  const [letter] = seen.sort((a, b) => b.area - a.area);
  if (!letter) throw new Error("no letter found on the shield");
  return letter;
}

/** How big a letter is about to be, from the figure's height: the helmet's is a fourteenth of it. */
const unitOf = (img: Cut) => img.height / 14;

type Turn = readonly [number, number, number, number];
/** The turn that swaps a letter's left and right, for a foot leaning by `foot` and stems by `stem`, in radians. */
function turnFor(foot: number, stem: number): Turn {
  const [ux, uy] = [Math.cos(foot), Math.sin(foot)];
  const [vx, vy] = [Math.sin(stem), Math.cos(stem)];
  const det = ux * vy - vx * uy;
  // In the letter's own frame (a along its foot, b along its stems) the turn is (a, b) to (-a, b).
  return [(-ux * vy - vx * uy) / det, (2 * ux * vx) / det, (-2 * uy * vy) / det, (ux * vy + uy * vx) / det];
}

/** The turn that puts each stem on the other's place: looked for, from level and upright outwards. */
function ownTurn(img: Cut, part: Part): Turn {
  const reach = Math.ceil(Math.max(part.x1 - part.x0, part.y1 - part.y0) * 0.75);
  const side = reach * 2 + 1;
  const mask = new Uint8Array(side * side);
  for (const p of part.pixels) mask[(Math.round(Math.floor(p / img.width) - part.midY) + reach) * side + Math.round((p % img.width) - part.midX) + reach] = 1;
  const held = (x: number, y: number) => (Math.abs(x) > reach || Math.abs(y) > reach ? 0 : mask[(Math.round(y) + reach) * side + Math.round(x) + reach]);
  let best = { off: Infinity, turn: turnFor(0, 0) };
  for (let foot = -LEAN; foot <= LEAN; foot += 2) {
    for (let stem = -LEAN; stem <= LEAN; stem += 2) {
      const turn = turnFor((foot * Math.PI) / 180, (stem * Math.PI) / 180);
      // Two turns as good as each other: the straighter one.
      let off = (Math.abs(foot) + Math.abs(stem)) / 1000;
      for (let y = -reach; y <= reach && off < best.off; y++) {
        for (let x = -reach; x <= reach; x++) if (held(x, y) !== held(turn[0] * x + turn[1] * y, turn[2] * x + turn[3] * y)) off++;
      }
      if (off < best.off) best = { off, turn };
    }
  }
  return best.turn;
}

/** The letter taken off a picture and put back turned. The picture given is changed. */
function turnLetter(img: Cut, part: Part): void {
  const { width: W } = img;
  const box = { x0: part.x0 - EDGE - 2, y0: part.y0 - EDGE - 2, w: part.x1 - part.x0 + 1 + (EDGE + 2) * 2, h: part.y1 - part.y0 + 1 + (EDGE + 2) * 2 };
  const own = new Set(part.pixels);
  /** The letter and its soft edge: what its ground is grown over. */
  const covered = new Uint8Array(box.w * box.h);
  for (const p of own) {
    const [px, py] = [(p % W) - box.x0, Math.floor(p / W) - box.y0];
    for (let dy = -EDGE; dy <= EDGE; dy++) for (let dx = -EDGE; dx <= EDGE; dx++) covered[(py + dy) * box.w + px + dx] = 1;
  }

  // The ground: each covered pixel comes to the mean of those round it, from what is not covered inwards.
  const ground = new Float32Array(box.w * box.h * 3);
  const drawn = new Float32Array(box.w * box.h * 3);
  for (let i = 0; i < box.w * box.h; i++) {
    const p = (Math.floor(i / box.w) + box.y0) * W + (i % box.w) + box.x0;
    for (let c = 0; c < 3; c++) drawn[i * 3 + c] = ground[i * 3 + c] = img.rgba[p * 4 + c] as number;
  }
  const open = [...covered.keys()].filter((i) => !covered[i]);
  const usual = [0, 1, 2].map((c) => mean(open.map((i) => drawn[i * 3 + c] as number)));
  for (const i of covered.keys()) if (covered[i]) for (let c = 0; c < 3; c++) ground[i * 3 + c] = usual[c]!;
  for (let round = 0; round < 400; round++) {
    for (const i of covered.keys()) {
      if (!covered[i]) continue;
      for (let c = 0; c < 3; c++) {
        ground[i * 3 + c] = ((ground[(i - 1) * 3 + c] as number) + (ground[(i + 1) * 3 + c] as number) + (ground[(i - box.w) * 3 + c] as number) + (ground[(i + box.w) * 3 + c] as number)) / 4;
      }
    }
  }

  // The letter's own colour is its middle's; how much of it a pixel holds is where the pixel stands between that and its ground.
  const sorted = [...own].map((p) => at(img, p)).sort((a, b) => a[1] - b[1]);
  const ink = sorted[Math.floor(sorted.length * 0.6)]!;
  const cover = new Float32Array(box.w * box.h);
  for (const i of covered.keys()) {
    if (!covered[i]) continue;
    let along = 0;
    let whole = 0;
    for (let c = 0; c < 3; c++) {
      const span = ink[c]! - (ground[i * 3 + c] as number);
      along += ((drawn[i * 3 + c] as number) - (ground[i * 3 + c] as number)) * span;
      whole += span * span;
    }
    cover[i] = Math.max(0, Math.min(1, along / Math.max(1, whole)));
  }

  const turn = ownTurn(img, part);
  const [mx, my] = [part.midX - box.x0, part.midY - box.y0];
  const read = (x: number, y: number) => {
    const [fx, fy] = [Math.floor(x), Math.floor(y)];
    const get = (cx: number, cy: number) => (cx < 0 || cy < 0 || cx >= box.w || cy >= box.h ? 0 : (cover[cy * box.w + cx] as number));
    const [tx, ty] = [x - fx, y - fy];
    return (get(fx, fy) * (1 - tx) + get(fx + 1, fy) * tx) * (1 - ty) + (get(fx, fy + 1) * (1 - tx) + get(fx + 1, fy + 1) * tx) * ty;
  };
  for (let y = 0; y < box.h; y++) {
    for (let x = 0; x < box.w; x++) {
      const i = y * box.w + x;
      const [dx, dy] = [x - mx, y - my];
      const alpha = read(mx + turn[0] * dx + turn[1] * dy, my + turn[2] * dx + turn[3] * dy);
      if (!covered[i] && alpha < 0.02) continue;
      const p = (y + box.y0) * W + x + box.x0;
      for (let c = 0; c < 3; c++) img.rgba[p * 4 + c] = Math.round((ground[i * 3 + c] as number) * (1 - alpha) + ink[c]! * alpha);
    }
  }
}

/** A picture facing the other way, both its letters read. `shield`: whether its scooter's front is seen. */
export function facingLeft(img: Cut, shield = true): Cut {
  const turned: Cut = { ...img, rgba: Buffer.from(img.rgba) };
  const unit = unitOf(img);
  turnLetter(turned, helmetLetter(turned, unit));
  if (shield) turnLetter(turned, shieldLetter(turned, unit));
  const rgba = Buffer.alloc(img.rgba.length);
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) turned.rgba.copy(rgba, (y * img.width + img.width - 1 - x) * 4, (y * img.width + x) * 4, (y * img.width + x) * 4 + 4);
  }
  return { ...img, rgba };
}
