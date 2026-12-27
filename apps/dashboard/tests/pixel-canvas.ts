/**
 * A canvas that keeps its pixels, for a test that looks at a picture: the mount harness's own only writes down what was
 * asked of it. It knows what a cat is drawn with, pixels put down as they are, and hands a page its files as a browser
 * does: `toBlob`, opened again with `createImageBitmap` and laid on a canvas to be read. A file's colours are a shade
 * off, as a JPEG's are.
 */

import { afterAll, beforeAll, beforeEach } from "bun:test";
import { borrowedGlobals } from "./borrowed-globals.ts";
import { dom } from "./mount-harness.ts";

/**
 * What a browser does that keeps pages from telling it apart by what they draw. It says nothing of it to the page:
 * `blank` hands back a white picture, `noise` anything at all, `nothing` no file, and `faint` the picture with some of
 * its colours a shade off, which nobody sees.
 */
export type Guard = "none" | "blank" | "noise" | "nothing" | "faint";

interface Pixels {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

let guard: Guard = "none";
export const guarded = (how: Guard): void => void (guard = how);

const kept = new WeakMap<object, Pixels>();
const clear = (width: number, height: number): Pixels => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });

/** A canvas's pixels. Given another size it starts anew, as a browser's does. */
export function pixelsOf(canvas: HTMLCanvasElement): Pixels {
  const had = kept.get(canvas);
  if (had?.width === canvas.width && had.height === canvas.height) return had;
  const made = clear(canvas.width, canvas.height);
  kept.set(canvas, made);
  return made;
}

/** One pixel's red, green, blue and how solid it is. */
export const pixelAt = ({ width, data }: Pixels, x: number, y: number): number[] => [...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)];

function context(canvas: HTMLCanvasElement) {
  /** One picture laid over the whole canvas, which is all that is drawn here: anywhere else, or at another size, it is not this one. */
  const lay = (source: Pixels, left: number, top: number, ...sized: number[]) => {
    if (left !== 0 || top !== 0 || sized.length > 0 || source.width !== canvas.width || source.height !== canvas.height) throw new Error("this canvas takes a picture of its own size, laid from its corner");
    pixelsOf(canvas).data.set(source.data);
  };
  return {
    canvas,
    clearRect: () => void pixelsOf(canvas).data.fill(0),
    createImageData: clear,
    putImageData: lay,
    drawImage: (source: Pixels | HTMLCanvasElement, left: number, top: number, ...sized: number[]) => lay("data" in source ? source : pixelsOf(source), left, top, ...sized),
    getImageData: () => pixelsOf(canvas),
  };
}

const [START, END] = [[0xff, 0xd8, 0xff], [0xff, 0xd9]];

/** A picture's file: a JPEG's first bytes and last, and between them its size and its colours. */
function toBlob(this: HTMLCanvasElement, done: (file: Blob | null) => void, type = "image/png"): void {
  const { width, height, data } = pixelsOf(this);
  const colors = new Uint8ClampedArray(width * height * 3);
  // Plain loops, as in all of this file: a picture is half a million pixels, and a busy machine draws it too.
  for (let at = 0, from = 0; at < colors.length; from += 1) {
    if (from % 4 === 3) continue;
    // Not random: a test that fails has to fail again.
    const off = guard === "noise" ? (at * 7919) % 256 : guard === "faint" && at % 5 === 0 ? 1 : 2;
    colors[at] = guard === "blank" ? 255 : data[from]! + off;
    at += 1;
  }
  const bytes = [new Uint8Array(type === "image/jpeg" ? START : [0x89, 0x50, 0x4e]), new Uint8Array([width >> 8, width & 255, height >> 8, height & 255]), new Uint8Array(colors), new Uint8Array(END)];
  setTimeout(() => done(guard === "nothing" ? null : new Blob(bytes, { type })), 0);
}

/** A file opened as a picture. */
export async function opened(file: Blob): Promise<Pixels> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (START.some((byte, at) => bytes[at] !== byte)) throw new Error("not a picture this canvas can open");
  const made = clear((bytes[3]! << 8) + bytes[4]!, (bytes[5]! << 8) + bytes[6]!);
  for (let at = 0, from = 7; at < made.data.length; at += 1) made.data[at] = at % 4 === 3 ? 255 : bytes[from++]!;
  return made;
}

/** For a test file's top, after `useMountHarness()`, whose page it draws on. */
export function usePixelCanvas(): void {
  const lent = borrowedGlobals();
  beforeAll(() => {
    const contexts = new WeakMap<object, ReturnType<typeof context>>();
    const getContext = function (this: HTMLCanvasElement) {
      if (!contexts.has(this)) contexts.set(this, context(this));
      return contexts.get(this);
    };
    lent.stub((dom as unknown as { HTMLCanvasElement: { prototype: object } }).HTMLCanvasElement.prototype, { getContext, toBlob });
    lent.borrow({ createImageBitmap: opened });
  });
  afterAll(() => lent.giveBack());
  beforeEach(() => guarded("none"));
}
