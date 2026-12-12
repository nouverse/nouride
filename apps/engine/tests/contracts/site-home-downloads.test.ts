/**
 * The site's two download buttons for Nouride Home (a Mac's disk image, an Android phone's APK) lead to a release
 * asset by a fixed name: "the latest release's file called so". Nouride Home's releases attach the two files under
 * exactly these names, so a name changed here, or a link typed beside the constants, is a button that downloads
 * nothing, on the public landing page, with no build or check saying so.
 */

import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const SITE = join(import.meta.dir, "../../../site/src");
// The site's constants are plain JavaScript with no types of their own: read as the module they are, by its path.
const { HOME_APK_URL, HOME_MAC_URL } = (await import(join(SITE, "consts.mjs"))) as { HOME_APK_URL: string; HOME_MAC_URL: string };
const LATEST = "https://github.com/nouverse/nouride-home/releases/latest/download";

/** Every source file of the site, the constants' own file apart. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(astro|mjs|ts|md|mdx)$/.test(name) && path !== join(SITE, "consts.mjs") ? [path] : [];
  });
}

describe("the site's downloads of Nouride Home", () => {
  test("each is the latest release's asset, by the name its releases attach", () => {
    expect(HOME_MAC_URL).toBe(`${LATEST}/nouride-home-macos.dmg`);
    expect(HOME_APK_URL).toBe(`${LATEST}/nouride-home.apk`);
  });

  test("the landing's two buttons and the summary for models read the constants", () => {
    const landing = readFileSync(join(SITE, "components/Landing.astro"), "utf8");
    expect(landing).toContain('href={HOME_MAC_URL} data-umami-event="download-home-mac"');
    expect(landing).toContain('href={HOME_APK_URL} data-umami-event="download-home-apk"');
    const llms = readFileSync(join(SITE, "llms.mjs"), "utf8");
    expect(llms).toContain("on a Mac ${HOME_MAC_URL}, on an Android phone ${HOME_APK_URL}");
  });

  test("no page types a download of its own: a release asset's address is the constants' alone", () => {
    const typed = sources(SITE).filter((path) => /nouride-home\/releases\/(latest\/)?download/.test(readFileSync(path, "utf8")));
    expect(typed.map((path) => path.slice(SITE.length + 1))).toEqual([]);
  });

  test("the guide, in both languages, links both downloads by their tokens and names the Mac's file as it is called", () => {
    for (const language of ["en", "id"]) {
      const guide = readFileSync(join(SITE, `content/docs/${language}/docs/deployment/nouride-home.mdx`), "utf8");
      expect(guide).toContain("(@@HOME_MAC_URL@@)");
      expect(guide).toContain("(@@HOME_APK_URL@@)");
      expect(guide).toContain("`nouride-home-macos.dmg`");
    }
  });
});
