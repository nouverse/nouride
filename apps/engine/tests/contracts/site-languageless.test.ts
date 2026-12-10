/**
 * An address on nouride.com with no language is the English page itself, never a way to it: `/docs/...` answered with
 * a page that sent the reader on to `/en/docs/...`, which a crawler or a reader with JavaScript off read as nothing.
 */
import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SITE = join(import.meta.dir, "../../../site");

type Config = { redirects: Record<string, string>; integrations: { name: string }[] };

describe("the site's addresses with no language", () => {
  test("none of /docs is a redirect, and the build copies the English pages there", async () => {
    const config = (await import(join(SITE, "astro.config.mjs"))).default as Config;
    expect(Object.keys(config.redirects).filter((from) => from === "/docs" || from.startsWith("/docs/"))).toEqual([]);
    expect(config.integrations.map((one) => one.name)).toContain("languageless-docs");
  });

  test("each address gets the English page's own file, and a page that was not built stops the build", async () => {
    const { copyLanguageless } = (await import(join(SITE, "src/plugins/languageless-docs.mjs"))) as {
      copyLanguageless: (dist: string, pages: Record<string, string>) => void;
    };
    const dist = mkdtempSync(join(tmpdir(), "site-languageless-"));
    mkdirSync(join(dist, "en/docs/start/what-is-nouride"), { recursive: true });
    writeFileSync(join(dist, "en/docs/start/what-is-nouride/index.html"), "<h1>What is Nouride</h1>");
    copyLanguageless(dist, { "/docs": "/en/docs/start/what-is-nouride", "/docs/start/what-is-nouride": "/en/docs/start/what-is-nouride" });
    expect(readFileSync(join(dist, "docs/index.html"), "utf8")).toBe("<h1>What is Nouride</h1>");
    expect(readFileSync(join(dist, "docs/start/what-is-nouride/index.html"), "utf8")).toBe("<h1>What is Nouride</h1>");
    expect(() => copyLanguageless(dist, { "/docs/gone": "/en/docs/gone" })).toThrow("/docs/gone");
  });
});
