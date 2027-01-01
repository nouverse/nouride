/**
 * A moving sticker made a picture that stands still (`src/still.ts`): each file here was written by libwebp, as the apps
 * that make stickers write them, and what comes out was read by it and compared with the first frame, pixel for pixel.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { standStill, stillWebp } from "../src/still.ts";

const bytes = (base64: string): Uint8Array => new Uint8Array(Buffer.from(base64, "base64"));
const base64 = (made: Uint8Array): string => Buffer.from(made).toString("base64");

/** Two frames of 20 by 20: a disc that moves, its see-through parts kept apart from its colours. */
const SEE_THROUGH = bytes(
  "UklGRl4BAABXRUJQVlA4WAoAAAASAAAAEwAAEwAAQU5JTQYAAAAAAAAAAABBTk1GoAAAAAAAAAIAAA0AAAwAAGQAAANBTFBIJQAAAAEPMP8REUJNACAN25MIRLF/CyJwuj87RPQ/kqsNP/H6f2J4tWQAVlA4IFoAAAAwAQCdASoOAA0AAoBCJbAAA3AA/u2QP/5Q5Q9wZ20B3W8XQioj7HSpr//6Hk86v9f2ouZgP//kYRz+YlH79nQNTP+ruaqH/H+bUs/oCGudlA885//mX4PeEABBTk1GigAAAAIAAAIAAAwAAAwAAGQAAABBTFBIIgAAAAEPMP8REUJJAKANH0kE+rdDsq/WIaL/Udi8/cbL/8b25kJWUDggSAAAADQBAJ0BKg0ADQAAAEIlsAADcAD+5Qr/+Itgyztssbg5n//zEF5Bj/eL/p4PWv7FD6ftR/5rSkXxXbCYNKDmoocI/4/WhcAAAA==",
);
/** The same in the format's other coding, which keeps all of a picture in one chunk. */
const LOSSLESS = bytes(
  "UklGRrwAAABXRUJQVlA4WAoAAAASAAAAEwAAEwAAQU5JTQYAAAAAAAAAAABBTk1GRgAAAAAAAAIAAA0AAAwAAGQAAANWUDhMLQAAAC8NAAMQDzAewz0e8x/wUBMASMP2JAJR7N+CCJzuzw4R/Y/kasNPvP6fGF4tGQBBTk1GQgAAAAIAAAIAAAwAAAwAAGQAAABWUDhMKgAAAC8MAAMQDzCgQzE88x/wUBIAaMNHEoH+7ZDsq3WI6H8UNm+/8fK/sb25EA==",
);

/** The names and lengths of a file's chunks, and whether they end where the file says it does. */
function read(file: Uint8Array): { chunks: string[]; whole: boolean; size?: [number, number] } {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const name = (at: number) => String.fromCharCode(...file.subarray(at, at + 4));
  const chunks: string[] = [];
  let at = 12;
  while (at < file.byteLength) {
    const length = view.getUint32(at + 4, true);
    chunks.push(`${name(at)} ${length}`);
    at += 8 + length + (length % 2);
  }
  const extended = name(12) === "VP8X" ? { size: [(view.getUint32(24, true) & 0xffffff) + 1, (view.getUint32(26, true) >>> 8) + 1] as [number, number] } : {};
  return { chunks, whole: at === file.byteLength && name(0) === "RIFF" && name(8) === "WEBP" && view.getUint32(4, true) === file.byteLength - 8, ...extended };
}

describe("a moving WebP", () => {
  test("is its first frame, its see-through parts with it, and no second one", () => {
    expect(read(SEE_THROUGH).chunks).toEqual(["VP8X 10", "ANIM 6", "ANMF 160", "ANMF 138"]);
    const still = stillWebp(SEE_THROUGH);
    // The disc without the empty border around it, as its frame holds it.
    expect(read(still)).toEqual({ chunks: ["VP8X 10", "ALPH 37", "VP8  90"], whole: true, size: [14, 13] });
    expect(still[20]).toBe(0x10);
    expect(base64(still.subarray(30))).toBe(base64(SEE_THROUGH.subarray(68, 212)));
  });

  test("in the coding that keeps a picture in one chunk, is that chunk alone", () => {
    const still = stillWebp(LOSSLESS);
    expect(read(still)).toEqual({ chunks: ["VP8L 45"], whole: true });
    expect(base64(still.subarray(12))).toBe(base64(LOSSLESS.subarray(68, 122)));
  });

  test("any other file is as it is: a still one, one cut short, one that is no picture", () => {
    for (const other of [stillWebp(SEE_THROUGH), stillWebp(LOSSLESS), SEE_THROUGH.subarray(0, 60), SEE_THROUGH.subarray(0, 150), new Uint8Array(0), new TextEncoder().encode("RIFF____WEBP"), new TextEncoder().encode("PK a Lottie file ANMF")]) {
      expect(stillWebp(other)).toBe(other);
    }
  });

  test("one made of a great many empty parts is not read to its end", () => {
    const withEmpty = (count: number) => {
      const empty = new TextEncoder().encode("JUNK\0\0\0\0".repeat(count));
      return new Uint8Array([...LOSSLESS.subarray(0, 44), ...empty, ...LOSSLESS.subarray(44)]);
    };
    expect(read(stillWebp(withEmpty(3))).chunks).toEqual(["VP8L 45"]);
    const many = withEmpty(5_000);
    expect(stillWebp(many)).toBe(many);
  });
});

describe("a sticker that was saved", () => {
  const folders: string[] = [];
  afterEach(() => {
    for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
  });
  /** What a file of these bytes holds once it was stood still. */
  const stood = (file: Uint8Array): string => {
    const folder = mkdtempSync(join(tmpdir(), "sticker-"));
    folders.push(folder);
    const path = join(folder, "sticker.webp");
    writeFileSync(path, file);
    standStill(path);
    return base64(readFileSync(path));
  };

  test("is the picture it begins with in its place, and one that does not move is as it was", () => {
    expect(stood(SEE_THROUGH)).toBe(base64(stillWebp(SEE_THROUGH)));
    expect(stood(stillWebp(SEE_THROUGH))).toBe(base64(stillWebp(SEE_THROUGH)));
  });

  test("one larger than a sticker may be is not read back, and is as it came", () => {
    const padded = (size: number) => {
      const file = new Uint8Array(size);
      file.set(SEE_THROUGH);
      return file;
    };
    expect(stood(padded(2 * 1024 * 1024))).toBe(base64(stillWebp(SEE_THROUGH)));
    const large = padded(2 * 1024 * 1024 + 1);
    expect(stood(large)).toBe(base64(large));
  });
});
