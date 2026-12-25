/**
 * The picture a bot is given of its agent's cat (`commons/cat/picture.ts`): the crop every face here has, on a solid
 * ground, as a JPEG, and only as it was drawn. A browser that keeps pages from telling it apart by what they draw hands
 * back something else and says nothing of it, and a bot would be given that.
 */

import { describe, expect, test } from "bun:test";
import { FACE, faceGrid } from "@/commons/cat/face";
import { lookOf, type Look } from "@/commons/cat/look";
import { drawnFrom, drawPicture, pictureJpeg } from "@/commons/cat/picture";
import { faceSprite } from "@/commons/cat/sprite";
import { LOOK_PARTS } from "@/commons/lib/api.look";
import { dom, useMountHarness } from "./mount-harness.ts";
import { guarded, opened, pixelAt, pixelsOf, usePixelCanvas } from "./pixel-canvas.ts";
import { eventually } from "./wait.ts";

useMountHarness();
usePixelCanvas();

const NIX: Look = { fur: "ginger", pattern: "tabby", outfit: "tee", outfitColor: "charcoal", hat: "headphones", accessory: "sunglasses", eyes: "round" };
const NEXA: Look = { ...NIX, fur: "brown", outfitColor: "sage", hat: "beret", accessory: "glasses" };

/** A look's picture at a size, drawn as a page draws it. */
function drawn(look: Look, size: number) {
  const canvas = Object.assign(document.createElement("canvas"), { width: size, height: size });
  drawPicture(canvas, look);
  return pixelsOf(canvas);
}
const bytesOf = (jpeg: string) => Uint8Array.from(atob(jpeg), (char) => char.charCodeAt(0));
const colorOf = (color: string) => [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16));
const hex = (color: number[]) => `#${color.slice(0, 3).map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
/** What stands behind a look's cat: the picture's own corner, which no cat reaches. */
const groundOf = (look: Look) => hex(pixelAt(drawn(look, FACE.size), 0, FACE.size - 1));

describe("a bot's picture", () => {
  test("is its agent's face as every list here shows it, on a solid ground: the same crop at every size, none of it clear", () => {
    for (const look of [NIX, NEXA]) {
      // The tile in a card's line, and the one beside the form on a screen of two pixels to one.
      for (const size of [40, 288]) {
        const [face, picture, ground] = [pixelsOf(faceSprite(look, size)).data, drawn(look, size).data, colorOf(groundOf(look))];
        let wrong = 0;
        for (let at = 0; at < face.length; at += 4) {
          // Where the face has a pixel of its own it is that one, where it has none it is the ground, and its edges are both.
          const own = face[at + 3] === 255 ? face.subarray(at, at + 3) : face[at + 3] === 0 ? ground : null;
          if (picture[at + 3] !== 255 || (own && (picture[at] !== own[0] || picture[at + 1] !== own[1] || picture[at + 2] !== own[2]))) wrong += 1;
        }
        expect({ size, wrong }).toEqual({ size, wrong: 0 });
      }
    }
  });

  test("stands on its outfit's colour, each as deep as the next and none a colour of any cat's; an outfit with no colour to take has the lilac's", () => {
    const grounds = Object.fromEntries(LOOK_PARTS.outfitColor.values.map((outfitColor) => [outfitColor, groundOf({ ...NIX, outfitColor })]));
    expect(new Set(Object.values(grounds)).size).toBe(5);
    expect([grounds.charcoal, grounds.white]).toEqual([grounds.lilac, grounds.lilac]);
    const light = (color: string) => colorOf(color).map((channel) => channel / 255).map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)).reduce((sum, channel, at) => sum + channel * [0.2126, 0.7152, 0.0722][at]!, 0);
    const depths = Object.values(grounds).map(light);
    expect(depths.every((depth) => depth > 0.05 && depth < 0.09)).toBe(true);
    // A part of a cat in its ground's own colour would be a hole in it.
    const worn = Object.entries(LOOK_PARTS).flatMap(([part, { values }]) => ["nix", "nouva", "nexa"].flatMap((id) => values.map((value) => ({ ...lookOf(id), [part]: value }))));
    const colors = new Set(worn.flatMap((look) => faceGrid(look).flat()));
    expect(Object.values(grounds).filter((ground) => colors.has(ground))).toEqual([]);
  });

  test("is sent as a JPEG of 660 by 660 in which each of the face's squares is thirty pixels of one colour", async () => {
    const bytes = bytesOf((await pictureJpeg(NIX))!);
    expect([...bytes.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
    const picture = await opened(new Blob([bytes]));
    expect([picture.width, picture.height]).toEqual([660, 660]);
    const [face, ground] = [faceGrid(NIX), groundOf(NIX)];
    // As near as a JPEG keeps a colour.
    const near = (is: number[], color: string) => colorOf(color).every((channel, at) => Math.abs(is[at]! - channel) <= 2);
    const wrong = face.flatMap((row, y) => row.flatMap((color, x) => ([[0, 0], [29, 0], [0, 29], [29, 29], [15, 15]] as const).filter(([dx, dy]) => !near(pixelAt(picture, x * 30 + dx, y * 30 + dy), color ?? ground)).map(() => `${x},${y}`)));
    expect(wrong).toEqual([]);
  });

  test("is not sent at all by a browser that hands back something else than was drawn; a shade off here and there is still the picture", async () => {
    const sent: Record<string, boolean> = {};
    for (const guard of ["none", "faint", "blank", "noise", "nothing"] as const) {
      guarded(guard);
      sent[guard] = (await pictureJpeg(NEXA)) !== null;
    }
    expect(sent).toEqual({ none: true, faint: true, blank: false, noise: false, nothing: false });
  });

  test("nor is one that cannot be opened again: nobody has looked at it", async () => {
    const real = globalThis.createImageBitmap;
    try {
      globalThis.createImageBitmap = (async () => Promise.reject(new Error("InvalidStateError"))) as unknown as typeof createImageBitmap;
      expect(await pictureJpeg(NIX)).toBeNull();
    } finally {
      globalThis.createImageBitmap = real;
    }
  });
});

test("on a card it is drawn for the very pixels it stands on, once more for another width, and is nobody's to read out", async () => {
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { BotPicture } = await import("@/modules/agents/components/BotPicture");
  const real = Object.getOwnPropertyDescriptor(window, "devicePixelRatio");
  Object.defineProperty(window, "devicePixelRatio", { value: 2, configurable: true });
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  // Nothing is laid out here, so each says its width by its name.
  dom.HTMLCanvasElement.prototype.getBoundingClientRect = function (this: { className: string }) {
    return { width: this.className.includes("large") ? 144 : 40 } as never;
  };
  try {
    for (const [name, width] of [["small", 80], ["large", 288]] as const) {
      root.render(React.createElement(BotPicture, { key: name, look: NEXA, className: name }));
      await eventually(() => host.querySelector("canvas")?.className.includes(name) === true && host.querySelector("canvas")!.width === width, 2_000, `${width} pixels`);
      const canvas = host.querySelector("canvas")!;
      const large = drawn(NEXA, width).data;
      expect(pixelsOf(canvas).data.every((value, at) => value === large[at])).toBe(true);
      expect(canvas.getAttribute("aria-hidden")).toBe("true");
    }
  } finally {
    root.unmount();
    host.remove();
    Reflect.deleteProperty(dom.HTMLCanvasElement.prototype, "getBoundingClientRect");
    if (real) Object.defineProperty(window, "devicePixelRatio", real);
    else Reflect.deleteProperty(window, "devicePixelRatio");
  }
});

describe("what a picture was drawn from", () => {
  test("is the same for the same picture, whatever its words, and another for any change somebody can see", () => {
    expect(drawnFrom({ ...NIX })).toBe(drawnFrom(NIX));
    // Behind sunglasses no eyes show: the words are others, and the picture is not.
    expect(faceGrid({ ...NIX, eyes: "sleepy" })).toEqual(faceGrid(NIX));
    expect(drawnFrom({ ...NIX, eyes: "sleepy" })).toBe(drawnFrom(NIX));
    const others: Look[] = [{ ...NIX, fur: "grey" }, { ...NIX, pattern: "plain" }, { ...NIX, outfit: "hoodie" }, { ...NIX, outfitColor: "sage" }, { ...NIX, hat: "none" }, { ...NIX, accessory: "none" }];
    expect(new Set([NIX, ...others].map(drawnFrom)).size).toBe(7);
  });

  test("tells two grounds under one cat apart: with nothing on, only the ground is the outfit's", () => {
    const bare: Look = { ...NIX, outfit: "none", hat: "none", accessory: "none" };
    expect(faceGrid({ ...bare, outfitColor: "blue" })).toEqual(faceGrid({ ...bare, outfitColor: "sage" }));
    expect(drawnFrom({ ...bare, outfitColor: "blue" })).not.toBe(drawnFrom({ ...bare, outfitColor: "sage" }));
  });

  test("is a short word, as the server keeps it", () => {
    for (let i = 0; i < 50; i += 1) expect(drawnFrom(lookOf(`agent-${i}`))).toMatch(/^[0-9a-f]{1,8}$/);
  });
});
