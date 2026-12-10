/**
 * A long card's shadow is a picture, and the picture is the theme's shadow.
 *
 * A card as long as its list (`ListCard`) was many windows tall, and WebKit drew each layer of its box shadow again on
 * every frame of a scroll: the Skills page took 67 ms a frame there, and 28 ms with the shadow gone. The same shadow
 * is now a small picture stretched around the card, `shadow-soft-long`, which costs what no shadow costs. A picture
 * cannot read `var(--shade)`, so each theme carries its own, and this holds each to the theme's `--shade` and to the
 * layers of `shadow-soft`: change either and the failure prints the picture to write.
 */

import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Card } from "@/commons/components/ui/ui";
import { ListCard } from "@/commons/components/ui/ListCard";

const css = readFileSync(join(dirname(import.meta.path), "..", "src", "styles", "main.css"), "utf8");

/** How far the wide layer is seen past the card (three times its deviation, and its offset), and the card's corner. */
const REACH = 37;
const CORNER = 22;
/** A slice: the reach, and enough of the card that an edge's blur is a long edge's. */
const SLICE = 76;
const SIZE = 2 * SLICE + 8;

/** The shadow of a card `SIZE - 2 * REACH` wide, the card's own shape cut out of it as a box shadow's is. */
function picture(fill: string, opacity: string, layers: { down: number; blur: number }[]): string {
  const box = SIZE - 2 * REACH;
  const far = REACH + box;
  const arc = `A${CORNER} ${CORNER} 0 0 1`;
  const card = `M${REACH + CORNER} ${REACH}H${far - CORNER}${arc} ${far} ${REACH + CORNER}V${far - CORNER}${arc} ${far - CORNER} ${far}H${REACH + CORNER}${arc} ${REACH} ${far - CORNER}V${REACH + CORNER}${arc} ${REACH + CORNER} ${REACH}Z`;
  const region = `filterUnits='userSpaceOnUse' x='0' y='0' width='${SIZE}' height='${SIZE}' color-interpolation-filters='sRGB'`;
  const filters = layers.map((layer, at) => `<filter id='f${at}' ${region}><feGaussianBlur stdDeviation='${layer.blur / 2}'/></filter>`).join("");
  const rects = layers.map((layer, at) => `<rect x='${REACH}' y='${REACH + layer.down}' width='${box}' height='${box}' rx='${CORNER}' filter='url(#f${at})'/>`).join("");
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${SIZE}' height='${SIZE}'><defs>${filters}<clipPath id='c'><path clip-rule='evenodd' d='M0 0H${SIZE}V${SIZE}H0Z${card}'/></clipPath></defs><g clip-path='url(#c)' fill='${fill}' fill-opacity='${opacity}'>${rects}</g></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg).replace(/%3D/g, "=").replace(/%3A/g, ":").replace(/%2F/g, "/")}")`;
}

/** `shadow-soft`'s layers, as `main.css` writes them: `0 <down>px <blur>px var(--shade)` each. */
function layersOf(): { down: number; blur: number }[] {
  const rule = /@utility shadow-soft \{\s*box-shadow:([^;]+);/.exec(css)![1]!;
  return rule.split(",").map((layer) => {
    const [, down, blur] = /^\s*0 (\d+)px (\d+)px var\(--shade\)\s*$/.exec(layer)!;
    return { down: Number(down), blur: Number(blur) };
  });
}

const themes = [...css.matchAll(/@plugin\s+"daisyui\/theme"\s*\{([\s\S]*?)\n\}/g)].map((found) => found[1]!);

test("each theme's long shadow is the picture of its own shade", () => {
  expect(themes).toHaveLength(2);
  const layers = layersOf();
  expect(layers).toHaveLength(2);
  for (const theme of themes) {
    const [, red, green, blue, alpha] = /--shade:\s*rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\);/.exec(theme)!;
    const written = /--shade-long:\s*(url\("[^"]+"\));/.exec(theme)?.[1];
    expect(written).toBe(picture(`rgb(${red},${green},${blue})`, alpha!, layers));
  }
});

test("the picture is laid around the card by the measures it was drawn with", () => {
  const rule = /@utility shadow-soft-long \{([\s\S]*?)\n\}/.exec(css)![1]!;
  expect(rule).toContain(`border-image: var(--shade-long) ${SLICE} / ${SLICE}px / ${REACH}px;`);
  // The card's own corner, which the picture's cut follows.
  expect(renderToStaticMarkup(createElement(Card, { long: true, children: "x" }))).toContain(`rounded-[${CORNER}px]`);
});

test("a list's card takes the picture, and every other card the shadow itself", () => {
  const list = renderToStaticMarkup(createElement(ListCard, { title: "Skills", children: "x" }));
  expect(list).toContain("shadow-soft-long");
  expect(list).not.toMatch(/shadow-soft(?!-long)/);
  const card = renderToStaticMarkup(createElement(Card, { title: "Skills", children: "x" }));
  expect(card).toMatch(/shadow-soft(?!-long)/);
  expect(card).not.toContain("shadow-soft-long");
});
