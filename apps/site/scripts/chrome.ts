/**
 * A page turned into a picture by a headless Chrome, for the pictures of the site that are drawn by the site itself.
 *
 * Chrome and not sharp: sharp's SVG text takes the system's faces, so a banner came out in Helvetica whatever it named,
 * and the brand's faces are woff2, which its text renderer does not read. Chrome draws a page exactly as the site does,
 * with the same font files, the same pictures and the same canvas.
 */

import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const font = (file: string) => new URL(`../../dashboard/src/styles/fonts/${file}`, import.meta.url).href;

/** The brand's faces for a page that is on no site. */
export const FACES = `@font-face { font-family: "Fredoka"; font-weight: 500; src: url("${font("fredoka-500-latin.woff2")}") format("woff2"); }
@font-face { font-family: "Manrope"; font-weight: 200 800; src: url("${font("manrope-latin.woff2")}") format("woff2"); }`;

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
  if (!found) throw new Error("no Chrome, Chromium or Edge found: set CHROME to one to draw the pictures");
  return found;
}

/** What a page looks like in a window of that size, as a PNG. */
export function pictureOf(html: string, width: number, height: number): Buffer {
  const work = mkdtempSync(join(tmpdir(), "site-picture-"));
  try {
    const [page, picture] = [join(work, "page.html"), join(work, "page.png")];
    writeFileSync(page, html);
    const chrome = spawnSync(browser(), [
      "--headless=new",
      "--disable-gpu",
      "--hide-scrollbars",
      "--allow-file-access-from-files",
      "--force-device-scale-factor=1",
      `--window-size=${width},${height}`,
      "--virtual-time-budget=6000",
      `--user-data-dir=${join(work, "profile")}`,
      `--screenshot=${picture}`,
      pathToFileURL(page).href,
    ]);
    if (chrome.status !== 0 || !existsSync(picture)) throw new Error(`Chrome drew no picture: ${String(chrome.stderr ?? "").slice(0, 400)}`);
    return readFileSync(picture);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
