/**
 * An agent's face as a picture of its own, for its bot in a chat app: the crop every face here has (`face.ts`), on a
 * solid ground, since an app shows the clear parts of a picture as black or as white.
 */

import { base64Of } from "@/commons/lib/base64";
import { FACE, faceGrid, paintFitted } from "./face";
import { hash, type Look } from "./look";

/** Pixels to each of the face's squares: a whole number, so every edge is sharp, and more than an app shows of one. */
const SQUARE = 30;
const SIZE = FACE.size * SQUARE;

/**
 * What the face stands on: the colour of its cat's outfit, each brought down to the same depth, so no fur is lost on it
 * and two bots in one group are told apart. A charcoal and a white outfit have no hue to bring down, and take the lilac.
 */
const GROUND: Record<Look["outfitColor"], string> = {
  blue: "#324b6a",
  lime: "#40502a",
  peach: "#643f2a",
  sage: "#2d533a",
  lilac: "#4a4368",
  charcoal: "#4a4368",
  white: "#4a4368",
};

/** The picture's squares: the face's own, and the ground wherever it has none. */
const pictureGrid = (look: Look): string[][] => faceGrid(look).map((row) => row.map((color) => color ?? GROUND[look.outfitColor]));

/** The picture over the whole of a square canvas, of any size: a card shows it small, a chat app is sent it large. */
export function drawPicture(canvas: HTMLCanvasElement, look: Look): void {
  const context = canvas.getContext("2d");
  if (!context) return;
  const image = context.createImageData(canvas.width, canvas.height);
  paintFitted(image, pictureGrid(look));
  context.putImageData(image, 0, 0);
}

/** What a picture was drawn from, in a few characters: others for a cat in other clothes, and for one drawn anew since. */
export const drawnFrom = (look: Look): string => hash(JSON.stringify(pictureGrid(look))).toString(16);

const square = (): HTMLCanvasElement => Object.assign(document.createElement("canvas"), { width: SIZE, height: SIZE });

/** How far a colour may come back from the one drawn: what a JPEG loses in the middle of a square, and no more. */
const NEAR = 12;

/** Whether a file, opened again, is this cat's picture: the middle of each square in its own colour. */
async function isPictureOf(file: Blob, look: Look): Promise<boolean> {
  const opened = await createImageBitmap(file).catch(() => null);
  const context = square().getContext("2d");
  if (!opened || !context) return false;
  context.drawImage(opened, 0, 0);
  const { data } = context.getImageData(0, 0, SIZE, SIZE);
  return pictureGrid(look).every((row, y) =>
    row.every((color, x) => {
      const at = ((y * SQUARE + SQUARE / 2) * SIZE + x * SQUARE + SQUARE / 2) * 4;
      return [0, 1, 2].every((channel) => Math.abs(data[at + channel]! - Number.parseInt(color.slice(1 + channel * 2, 3 + channel * 2), 16)) <= NEAR);
    }),
  );
}

/**
 * The picture as a JPEG in base64, or null where the browser does not give a page what it drew. A browser that keeps
 * pages from telling it apart by its drawings hands back noise or a blank instead, and says nothing of it: a bot would
 * be given that. So what came back is opened again and held to what was drawn.
 */
export async function pictureJpeg(look: Look): Promise<string | null> {
  const canvas = square();
  drawPicture(canvas, look);
  const file = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.95));
  return file && (await isPictureOf(file, look)) ? await base64Of(file) : null;
}
