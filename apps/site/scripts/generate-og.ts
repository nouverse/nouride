#!/usr/bin/env bun
/**
 * What a link to the site shows where it is shared (1200x630, for WhatsApp, X, Discord, LinkedIn), in the site's soft
 * look: the landing's greeting on cream, Fredoka over Manrope, the waving cat, and the address on a peach pill. The
 * games' own previews are drawn of the games (`draw-games.ts`).
 *
 * Run it by hand when the banner should change (`bun run og`); the PNG is committed, so a build needs no browser.
 */

import { writeFileSync } from "node:fs";
import { FACES, pictureOf } from "./chrome.ts";

const MASCOT = new URL("../../../packages/shared/assets/mascot/standing/01-waving.webp", import.meta.url).href;

const greeting = `<!doctype html>
<html><head><meta charset="utf-8"><style>
${FACES}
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
  <img src="${MASCOT}" alt="">
</body></html>`;

writeFileSync(new URL("../public/og.png", import.meta.url), pictureOf(greeting, 1200, 630));
console.log("✓ og.png drawn (1200x630)");
