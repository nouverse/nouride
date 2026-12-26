/**
 * The site's page for an address that leads nowhere, in both languages.
 *
 * The host shows it for whatever was asked and not found: a link with a typo, a page that moved, one somebody cut the
 * end off. It is worth its place when it names the page that was meant, so that is what is held here: which pages an
 * address is taken for, that every way out leads somewhere, and that the host finds the page in each language.
 */

import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SITE = join(import.meta.dir, "../../../../apps/site");
const read = (file: string) => readFileSync(join(SITE, file), "utf8");

describe("an address that leads nowhere", () => {
  type Page = { href: string; label: string };
  /** What a copy has, by name: every line of it, however deep. */
  const shape = (copy: object): string[] => Object.entries(copy).flatMap(([key, value]) => (typeof value === "string" ? [key] : shape(value as object).map((inner) => `${key}.${inner}`)));
  const load = async () =>
    (await import(join(SITE, "src/lost/nearest.mjs"))) as { nearest: (path: string, pages: readonly Page[], most?: number) => Page[]; inLanguage: (path: string, locale: string, locales: string[]) => string };
  /** The manual as its sidebar lists it. */
  const pagesOf = (locale: "en" | "id"): Page[] =>
    [...read("astro.config.mjs").matchAll(/\{ label: '([^']+)', slug: '([^']+)'(?:, translations: \{ id: '([^']+)' \})? \}/g)].map(([, label, slug, translated]) => ({
      href: `/${locale}/${slug}/`,
      label: (locale === "id" && translated) || label!,
    }));

  test("the page it meant is found, with a typo, moved elsewhere or only half remembered", async () => {
    const { nearest } = await load();
    const pages = pagesOf("en");
    expect(pages.length).toBeGreaterThan(40);
    const meant: Record<string, string> = {
      "/docs/manual/aprovals": "/en/docs/manual/approvals/",
      "/en/docs/manual/mision": "/en/docs/manual/missions/",
      "/en/docs/telegram": "/en/docs/gateways/telegram/",
      "/docs/guides/install.html": "/en/docs/start/install/",
      "/en/docs/manual/install": "/en/docs/start/install/",
      "/chatting": "/en/docs/manual/chatting/",
      "/docs/gateways/": "/en/docs/gateways/overview/",
      "/en/docs/deployment/dokcer/": "/en/docs/deployment/docker/",
      "/whatsap": "/en/docs/gateways/whatsapp/",
      "/en/docs/reference/configuration": "/en/docs/reference/config/",
      "/automations": "/en/docs/manual/schedule/",
      "/en/docs/manual/%61pprovals2": "/en/docs/manual/approvals/",
      // A letter written as its number, as a chat app may: read as it stands it is three letters off.
      "/en/docs/manual/mis%73ions": "/en/docs/manual/missions/",
      // The end cut off.
      "/trouble": "/en/docs/start/troubleshooting/",
    };
    for (const [asked, href] of Object.entries(meant)) expect([asked, nearest(asked, pages)[0]?.href]).toEqual([asked, href]);
    expect(nearest("/id/docs/misi", pagesOf("id"))[0]?.href).toBe("/id/docs/manual/missions/");
  });

  test("an address with nothing of the manual in it is told nothing, and one that is not even text does no harm", async () => {
    const { nearest } = await load();
    const pages = pagesOf("en");
    // The words other sites have pages for are half of one of this one's, and no page of it is meant by them.
    for (const asked of ["/", "/en/", "/docs/", "/wp-login.php", "/xyzzy/42", "/%E0%A4%A", "/%3Cscript%3E", "/cart", "/team", "/press"]) expect([asked, nearest(asked, pages)]).toEqual([asked, []]);
    expect(nearest("/docs/manual/", pages).length).toBeLessThanOrEqual(3);
  });

  test("the last word says the page, and three letters are another word when one of them is", async () => {
    const { nearest } = await load();
    const page = (href: string, label = "") => ({ href, label });
    const first = (asked: string, pages: Page[]) => nearest(asked, pages)[0]?.href;
    // A page called so is meant before the ones in a folder called so, and an address cut short means what is in it.
    const folders = [page("/en/docs/agents/routing/"), page("/en/docs/start/agents/"), page("/en/docs/agents/tools/")];
    expect([first("/en/docs/agents", folders), first("/en/docs/agents/tool", folders)]).toEqual(["/en/docs/start/agents/", "/en/docs/agents/tools/"]);
    const short = [page("/en/docs/reference/app/", "Connect a chat app"), page("/en/docs/reference/cli/", "CLI")];
    expect([nearest("/api", short), first("/app", short), first("/cli", short)]).toEqual([[], "/en/docs/reference/app/", "/en/docs/reference/cli/"]);
  });

  test("in another language the same address is asked for, so what was meant is not lost", async () => {
    const { inLanguage } = await load();
    const locales = ["en", "id"];
    expect(["/nope/", "/en/docs/manual/mision", "/id/docs/misi/", "/en", "/english/x"].map((path) => inLanguage(path, "id", locales))).toEqual(["/id/nope/", "/id/docs/manual/mision", "/id/docs/misi/", "/id", "/id/english/x"]);
    expect(inLanguage("/id/docs/misi/", "en", locales)).toBe("/en/docs/misi/");
    // Told to the framework's own picker, by the name it gives it, which goes to where its choice says.
    expect(read("src/components/Lost.astro")).toContain("querySelectorAll<HTMLOptionElement>('starlight-lang-select option')");
    const picker = read("node_modules/@astrojs/starlight/dist/components/LanguageSelect.astro");
    expect(picker).toContain("<starlight-lang-select>");
    expect(picker).toContain("window.location.pathname = e.currentTarget.value;");
  });

  test("each language has the page, where the host looks for it", async () => {
    const config = (await import(join(SITE, "astro.config.mjs"))).default as { integrations: { name: string }[] };
    expect(config.integrations.map((one) => one.name)).toContain("lost-pages");
    expect(read("astro.config.mjs")).toContain("disable404Route: true");
    expect(read("src/pages/404.astro")).toContain('<Lost locale="en" />');
    expect(read("src/pages/id/404.astro")).toContain('<Lost locale="id" />');
    const { placeLost } = (await import(join(SITE, "src/plugins/lost-pages.mjs"))) as { placeLost: (dist: string, locales: string[]) => void };
    const dist = mkdtempSync(join(tmpdir(), "site-lost-"));
    mkdirSync(join(dist, "id/404"), { recursive: true });
    writeFileSync(join(dist, "id/404/index.html"), "<h1>Gak ada</h1>");
    placeLost(dist, ["id"]);
    expect(readFileSync(join(dist, "id/404.html"), "utf8")).toBe("<h1>Gak ada</h1>");
    expect(existsSync(join(dist, "id/404"))).toBe(false);
    expect(() => placeLost(dist, ["id"])).toThrow("id/404");
  });

  test("its words are in both languages, and its ways out lead to pages that are there", async () => {
    const { en, id } = (await import(join(SITE, "src/i18n/lost.mjs"))) as Record<"en" | "id", { links: Record<string, string> }>;
    expect(shape(id)).toEqual(shape(en));
    for (const to of Object.keys(en.links).filter(Boolean)) {
      for (const locale of ["en", "id"]) {
        const page = join(SITE, "src/content/docs", locale, to.replace(/\/$/, ""));
        expect([to, locale, existsSync(`${page}.md`) || existsSync(`${page}.mdx`)]).toEqual([to, locale, true]);
      }
    }
  });
});
