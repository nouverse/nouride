#!/usr/bin/env bun
/**
 * The 1200x630 social previews (WhatsApp, X, Discord, LinkedIn), in the site's soft look: the landing's greeting on
 * cream, Fredoka over Manrope, the waving cat, and the address on a peach pill; and for the game, which is sent from one
 * friend to another, its own scene with the cat in the air.
 *
 * Drawn by a headless Chrome from an HTML card rather than by sharp: sharp's SVG text takes the system's faces, so the
 * banner came out in Helvetica whatever it named, and the brand's faces are woff2, which its text renderer does not
 * read. Chrome draws the page exactly as the site does, with the same font files and the same picture. Run it by hand
 * when a banner should change (`bun run og`); the PNGs are committed, so a build needs no browser.
 */

import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { posterStyle } from "../src/games/shared/poster.mjs";
import { KINDS } from "../src/games/special-delivery/level.mjs";
import { poster } from "../src/games/special-delivery/poster.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "../../..");
const FONTS = join(ROOT, "apps/dashboard/src/styles/fonts");
const MASCOT = join(ROOT, "packages/shared/assets/mascot/standing/01-waving.webp");
const IN_THE_AIR = join(ROOT, "packages/shared/assets/mascot/special-delivery/air.webp");
const THINGS = join(ROOT, "packages/shared/assets/mascot/special-delivery/things.webp");

/** The first Chrome, Chromium or Edge found, or one named by `CHROME`. */
function browser(): string {
  const candidates = [
    process.env.CHROME,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].filter((path): path is string => Boolean(path));
  const found = candidates.find((path) => existsSync(path));
  if (!found) throw new Error("no Chrome, Chromium or Edge found: set CHROME to one to draw the previews");
  return found;
}

const font = (file: string) => pathToFileURL(join(FONTS, file)).href;

const greeting = `<!doctype html>
<html><head><meta charset="utf-8"><style>
@font-face { font-family: "Fredoka"; font-weight: 500; src: url("${font("fredoka-500-latin.woff2")}") format("woff2"); }
@font-face { font-family: "Manrope"; font-weight: 200 800; src: url("${font("manrope-latin.woff2")}") format("woff2"); }
* { margin: 0; box-sizing: border-box; }
html, body { width: 1200px; height: 630px; }
body {
  font-family: "Manrope", sans-serif;
  color: #221e2e;
  background:
    radial-gradient(52rem 30rem at 100% 0%, rgba(140, 122, 230, 0.16), transparent 70%),
    radial-gradient(40rem 26rem at 0% 100%, rgba(240, 138, 108, 0.12), transparent 70%),
    #faf7f2;
  display: flex; align-items: center; padding: 0 0 0 84px; overflow: hidden;
}
.copy { flex: 1; display: flex; flex-direction: column; gap: 26px; padding-right: 8px; }
.brand { display: flex; align-items: center; gap: 12px; font-family: "Fredoka"; font-weight: 500; font-size: 34px; letter-spacing: -0.01em; }
.brand span { color: #5e48b0; }
h1 { font-family: "Fredoka"; font-weight: 500; font-size: 74px; line-height: 1; letter-spacing: -0.02em; white-space: nowrap; }
p { font-size: 27px; line-height: 1.42; color: #4a4558; max-width: 600px; font-weight: 500; }
.pill { align-self: flex-start; background: #f08a6c; color: #221e2e; font-family: "Fredoka"; font-weight: 500; font-size: 28px;
  padding: 12px 30px; border-radius: 999px; box-shadow: 0 10px 26px rgba(240, 138, 108, 0.35); }
img { width: 470px; height: 470px; margin-right: 24px; margin-bottom: -30px; }
</style></head>
<body>
  <div class="copy">
    <div class="brand">Nouride</div>
    <h1>AI agents that live<br>on your box</h1>
    <p>Chat with them on Telegram, Discord, WhatsApp or right in your browser.</p>
    <div class="pill">nouride.com</div>
  </div>
  <img src="${pathToFileURL(MASCOT).href}" alt="">
</body></html>`;

/** One of the game's things where the road has it, in the road's units: cut from its sheet of three across. */
function thing(kind: keyof typeof KINDS, left: number, foot: number): string {
  const { w, h } = KINDS[kind];
  const at = Object.keys(KINDS).indexOf(kind);
  const [x, y] = [(at % 3) * 124 + 62 - w / 2, Math.floor(at / 3) * 108 + 108 - h];
  return `<i style="left:${left}px;bottom:${foot}px;width:${w}px;height:${h}px;background-position:${-x}px ${-y}px"></i>`;
}

const game = `<!doctype html>
<html data-theme="light"><head><meta charset="utf-8"><style>
@font-face { font-family: "Fredoka"; font-weight: 500; src: url("${font("fredoka-500-latin.woff2")}") format("woff2"); }
${posterStyle}
* { margin: 0; box-sizing: border-box; }
html, body { width: 1200px; height: 630px; overflow: hidden; }
.game, .game > svg { position: absolute; inset: 0; width: 1200px; height: 630px; }
.play-stars { display: none; }
.road { position: absolute; left: 0; bottom: calc(62px * 1.8); width: 667px; height: 200px; transform: scale(1.8); transform-origin: 0 100%; }
.road i { position: absolute; background: url("${pathToFileURL(THINGS).href}") 0 0 / 372px auto; }
.road img { position: absolute; left: 118px; bottom: 74px; height: 132px; rotate: -7deg; }
.pill { position: absolute; left: 56px; top: 48px; background: #f08a6c; color: #221e2e; font: 500 34px "Fredoka"; padding: 14px 34px; border-radius: 999px;
  box-shadow: 0 10px 26px rgba(240, 138, 108, 0.35); }
</style></head>
<body>
  <div class="game">${poster}
    <div class="road">
      ${thing("cable", 176, 0)}${thing("envelope", 276, 116)}${thing("bubble", 346, 78)}${thing("envelope", 408, 30)}${thing("mailbox", 520, 0)}
      <img src="${pathToFileURL(IN_THE_AIR).href}" alt="">
    </div>
  </div>
  <div class="pill">nouride.com/play</div>
</body></html>`;

/** Draws a card into `public/`. */
function draw(html: string, name: string): void {
  const output = join(HERE, "../public", name);
  const work = mkdtempSync(join(tmpdir(), "nouride-og-"));
  try {
    const page = join(work, "og.html");
    writeFileSync(page, html);
    rmSync(output, { force: true });
    const chrome = spawnSync(browser(), [
      "--headless=new",
      "--disable-gpu",
      "--hide-scrollbars",
      "--allow-file-access-from-files",
      "--force-device-scale-factor=1",
      "--window-size=1200,630",
      "--virtual-time-budget=3000",
      `--user-data-dir=${join(work, "profile")}`,
      `--screenshot=${output}`,
      pathToFileURL(page).href,
    ]);
    if (!existsSync(output) || chrome.status !== 0) throw new Error(`Chrome did not draw ${name}: ${String(chrome.stderr ?? "").slice(0, 400)}`);
    console.log(`✓ ${name} drawn (1200x630) at ${output}`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

// Every one of them, or the ones named: `bun run og og-play.png`.
const cards: Record<string, string> = { "og.png": greeting, "og-play.png": game };
const asked = process.argv.slice(2);
for (const [name, html] of Object.entries(cards)) if (!asked.length || asked.includes(name)) draw(html, name);
