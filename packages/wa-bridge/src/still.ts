/**
 * A moving picture's first frame, as a picture of its own.
 *
 * A sticker that moves is a WebP of several frames, and a model looks at one picture: one provider takes such a file
 * and reads its first frame, another may refuse it, and with it every request of the conversation that holds it. Each
 * frame in the file is a picture already, in chunks a still one is made of, so nothing is decoded here: the first one's
 * are put in a file of their own.
 */

import { readBytesSync, statFile, writeBytesSync } from "@nouride/runtime";

interface Chunk {
  name: string;
  /** Its name, its length and its content, padded to an even length as the format wants. */
  whole: Uint8Array;
  content: Uint8Array;
}

/** What a frame says of itself before its picture: where it goes (6 bytes), how large it is (6), how long it stays. */
const FRAME_HEADER = 16;
/** The extended header's first byte where the picture has see-through parts. */
const SEE_THROUGH = 0x10;

/** WhatsApp takes no sticker past a megabyte: a file larger than this only calls itself one, and is not read back. */
const STICKER_MAX_BYTES = 2 * 1024 * 1024;

/** The first frame comes fourth or so in a file, and a frame has two parts or three: one made of nothing but parts is not read to its end. */
const PARTS_LOOKED_AT = 64;

/** A sticker saved at `path`, saved again as the picture it begins with where it moves. */
export function standStill(path: string): void {
  if ((statFile(path)?.size ?? 0) > STICKER_MAX_BYTES) return;
  const file = readBytesSync(path);
  const still = stillWebp(file);
  if (still !== file) writeBytesSync(path, still, 0o600);
}

/** The bytes of a WebP that stands still: the first frame of one that moves, and any other file as it is. */
export function stillWebp(file: Uint8Array): Uint8Array {
  if (text(file, 0) !== "RIFF" || text(file, 8) !== "WEBP") return file;
  const frame = chunks(file, 12).find((chunk) => chunk.name === "ANMF")?.content;
  if (!frame) return file;
  const parts = chunks(frame, FRAME_HEADER);
  const picture = parts.find((chunk) => chunk.name === "VP8 " || chunk.name === "VP8L");
  if (!picture) return file;
  const alpha = parts.find((chunk) => chunk.name === "ALPH");
  // See-through parts beside the picture need the extended header, which says the size once more as the frame does.
  return alpha ? webp([chunk("VP8X", new Uint8Array([SEE_THROUGH, 0, 0, 0, ...frame.subarray(6, 12)])), alpha.whole, picture.whole]) : webp([picture.whole]);
}

/** The first chunks from `at` on, as far as they are whole: a file cut short has none past the cut. */
function chunks(bytes: Uint8Array, at: number): Chunk[] {
  const found: Chunk[] = [];
  while (at + 8 <= bytes.byteLength && found.length < PARTS_LOOKED_AT) {
    const length = new DataView(bytes.buffer, bytes.byteOffset + at + 4, 4).getUint32(0, true);
    if (at + 8 + length > bytes.byteLength) break;
    const content = bytes.subarray(at + 8, at + 8 + length);
    found.push({ name: text(bytes, at), whole: chunk(text(bytes, at), content), content });
    at += 8 + length + (length % 2);
  }
  return found;
}

function chunk(name: string, content: Uint8Array): Uint8Array {
  const made = new Uint8Array(8 + content.byteLength + (content.byteLength % 2));
  made.set(new TextEncoder().encode(name));
  new DataView(made.buffer).setUint32(4, content.byteLength, true);
  made.set(content, 8);
  return made;
}

function webp(parts: readonly Uint8Array[]): Uint8Array {
  const content = new Uint8Array(4 + parts.reduce((sum, part) => sum + part.byteLength, 0));
  content.set(new TextEncoder().encode("WEBP"));
  let at = 4;
  for (const part of parts) {
    content.set(part, at);
    at += part.byteLength;
  }
  return chunk("RIFF", content);
}

/** Four letters at `at`, as the format names its parts. */
const text = (bytes: Uint8Array, at: number): string => String.fromCharCode(...bytes.subarray(at, at + 4));
