#!/usr/bin/env bun
/**
 * The pictures of the games that are made of the games: each one's card on the list of them, by day and by night, and
 * what a link to it, or to the list, shows where it is shared.
 *
 *     bun run apps/site/scripts/draw-games.ts [game ...]
 *
 * A game draws them itself, in a headless Chrome: a moment of it (`picture.mjs` in its folder) by the scene that is
 * played. So the list shows what a player will see. Run it by hand when a game looks different; the pictures are
 * committed, so a build needs no browser.
 */

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import sharp from "sharp";
import { GAMES } from "../src/games/catalog.mjs";
import { ADDRESS } from "../src/games/shared/share.mjs";
import { DAY } from "../src/games/shared/town.mjs";
import type { Size } from "../src/games/shared/view.mjs";
import { FACES, pictureOf } from "./chrome.ts";

const SITE = fileURLToPath(new URL("..", import.meta.url));
const ASSETS = join(SITE, "../../packages/shared/assets");
/** A card as wide as it is ever shown, twice over; and a link's preview, with the game's moment to the right and under its name. */
const CARD: Size = { width: 1200, height: 750 };
const PREVIEW: Size = { width: 1200, height: 630, box: { x: 290, y: 104, w: 910, h: 476 } };
/** The preview of the list has so many of them on it, if there are. */
const SHOWN = 3;

const at = (file: string) => pathToFileURL(file).href;

/** A page as large as its picture, with a look of its own. */
const paper = ({ width, height }: Size, css: string, body: string) => `<!doctype html>
<html><head><meta charset="utf-8"><style>
${FACES}
* { margin: 0; box-sizing: border-box; }
html, body { width: ${width}px; height: ${height}px; overflow: hidden; }
.over { position: absolute; left: 60px; top: 54px; display: grid; justify-items: start; gap: 22px; color: #221e2e; font-family: "Fredoka"; font-weight: 500; }
.over b { font-weight: 500; font-size: 92px; line-height: 1; letter-spacing: -0.02em; }
.over span { padding: 13px 32px; border-radius: 999px; background: #f08a6c; font-size: 32px; box-shadow: 0 10px 26px rgba(240, 138, 108, 0.35); }
${css}
</style></head><body>${body}</body></html>`;
/** What a preview says. */
const over = (name: string) => `<div class="over"><b>${name}</b><span>${ADDRESS}</span></div>`;

/** A page that is all scene, with whatever lies over it. The game's modules are asked for where they are, and its pictures, which the site's build gives an address each, by an address said here. */
function pageOf(id: string, size: Size, dark: boolean, words = ""): string {
  const front = join(SITE, "src/games", id, "front.mjs");
  const named = [...readFileSync(front, "utf8").matchAll(/from '(@brand\/[^']+)'/g)].map((found) => found[1] as string);
  const imports = Object.fromEntries(named.map((name) => [name, `data:text/javascript,export default ${JSON.stringify({ src: at(join(ASSETS, name.slice("@brand/".length))) })}`]));
  return paper(size, "canvas { position: absolute; inset: 0; }", `<canvas></canvas>${words}<script type="importmap">${JSON.stringify({ imports })}</script><script type="module">
import { front } from "${at(front)}";
import { drawRun, moment } from "${at(join(SITE, "src/games", id, "picture.mjs"))}";
// Loaded, and not decoded: Chrome's clock stands for a page that is still fetching, and takes its picture after.
const load = ({ src }) => new Promise((ok, no) => Object.assign(new Image(), { onload() { ok(this); }, onerror: no, src }));
const pictures = Object.fromEntries(await Promise.all(Object.entries(front.pictures).map(async ([name, picture]) => [name, await load(picture)])));
drawRun(document.querySelector("canvas"), ${JSON.stringify(size)}, pictures, moment(${dark}));
</script>`);
}

/** The list, in short: its first games' cards, side by side. */
function listPage(): string {
  const cards = GAMES.slice(0, SHOWN).map(({ id, picture }) => `<img src="${at(join(SITE, "src/games", id, picture.replace("{when}", "day")))}">`);
  return paper(PREVIEW, `body { background: linear-gradient(${DAY.high}, ${DAY.low}); }
.cards { position: absolute; inset: 270px 60px auto; display: flex; gap: 32px; }
.cards img { flex: 1; min-width: 0; border-radius: 30px; box-shadow: 0 14px 40px rgba(30, 20, 60, 0.2); }`, `${over("Games")}<div class="cards">${cards.join("")}</div>`);
}

const asked = process.argv.slice(2);
for (const { id, name, picture } of GAMES.filter((game) => !asked.length || asked.includes(game.id))) {
  for (const [when, dark] of [["day", false], ["night", true]] as const) {
    const { size } = await sharp(pictureOf(pageOf(id, CARD, dark), CARD.width, CARD.height)).webp({ quality: 82 }).toFile(join(SITE, "src/games", id, picture.replace("{when}", when)));
    console.log(`✓ ${id}: its card by ${when}, ${(size / 1024).toFixed(1)} KB`);
  }
  writeFileSync(join(SITE, `public/og-${id}.png`), pictureOf(pageOf(id, PREVIEW, false, over(name.en)), PREVIEW.width, PREVIEW.height));
  console.log(`✓ og-${id}.png drawn (${PREVIEW.width}x${PREVIEW.height})`);
}
writeFileSync(join(SITE, "public/og-play.png"), pictureOf(listPage(), PREVIEW.width, PREVIEW.height));
console.log(`✓ og-play.png drawn (${PREVIEW.width}x${PREVIEW.height})`);
