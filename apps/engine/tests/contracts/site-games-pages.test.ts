/**
 * The pages the site's games are on: the list of them at `/play/`, and each under its own name.
 *
 * All of it is made of one list (`games/catalog.mjs`), so what is held here is that nothing was said a second time
 * somewhere else, and that an address given away before the games had pages of their own still leads where it did.
 */

import { describe, expect, setDefaultTimeout, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import ts from "typescript";
import { MAY_TAKE, SITE, read } from "./site-games/page.ts";

setDefaultTimeout(MAY_TAKE);

interface Catalog {
  GAMES: ReadonlyArray<{ id: string; picture: string }>;
  FIRST: string;
  playPath: (locale: string, id?: string) => string;
  gameById: (id: string) => { id: string };
  gameAfter: (id: string) => { id: string } | undefined;
}
const { GAMES, FIRST, playPath, gameById, gameAfter } = (await import(join(SITE, "src/games/catalog.mjs"))) as Catalog;
type Config = { vite: { define: Record<string, string> }; integrations: Array<{ name: string; hooks: Record<string, (built: { dir: URL }) => void> }> };
const config = (await import(join(SITE, "astro.config.mjs"))).default as Config;
const pages = ["/play", ...GAMES.map(({ id }) => `/play/${id}`)];

describe("the games' pages", () => {
  test("every game has a page in both languages, at the same address after the language", () => {
    for (const locale of ["en", "id"]) {
      const page = read(`src/pages/${locale}/play/[game].astro`);
      expect(page).toContain("GAMES.map(({ id }) => ({ params: { game: id } }))");
      expect(page).toContain(`<GamePage locale="${locale}" game={Astro.params.game} />`);
      expect(read(`src/pages/${locale}/play/index.astro`)).toContain(`<GamesPage locale="${locale}" />`);
      expect([playPath(locale), playPath(locale, FIRST)]).toEqual([`/${locale}/play/`, `/${locale}/play/${FIRST}/`]);
    }
    // The other language's link is the address after the language, whatever page it is on.
    expect(read("src/components/games/PlayPage.astro")).toContain("href={`/${other}/${after}`}");
  });

  test("an address with no language is the English page itself: the list, and each game", () => {
    const dist = mkdtempSync(join(tmpdir(), "site-games-"));
    const copy = config.integrations.find(({ name }) => name === "languageless-docs")!.hooks["astro:build:done"]!;
    // Every page the site says it has, so that the build is not stopped by one that is not there.
    for (let more = true; more; ) {
      try {
        copy({ dir: new URL(`file://${dist}/`) });
        more = false;
      } catch (error) {
        const missing = /\/en\/[\w./-]+/.exec(String(error))![0].replace(/[./]+$/, "").replace(/\/index\.html$/, "");
        mkdirSync(join(dist, missing), { recursive: true });
        if (existsSync(join(dist, missing, "index.html"))) throw error;
        writeFileSync(join(dist, missing, "index.html"), missing);
      }
    }
    for (const page of pages) expect([page, readFileSync(join(dist, page, "index.html"), "utf8")]).toEqual([page, `/en${page}`]);
  });

  test("a link to each has its own preview, by the picture's own hash", () => {
    const hash = (file: string) => createHash("sha256").update(readFileSync(join(SITE, "public", file))).digest("hex").slice(0, 12);
    const previews = JSON.parse(config.vite.define["import.meta.env.OG_GAMES"]!) as Record<string, string>;
    const files = { list: "og-play.png", ...Object.fromEntries(GAMES.map(({ id }) => [id, `og-${id}.png`])) };
    expect(previews).toEqual(Object.fromEntries(Object.entries(files).map(([page, file]) => [page, `https://nouride.com/${file}?v=${hash(file)}`])));
    expect(read("src/components/games/GamePage.astro")).toContain("preview={import.meta.env.OG_GAMES[id]}");
    expect(read("src/components/games/GamesPage.astro")).toContain("preview={import.meta.env.OG_GAMES.list}");
  });

  test("each has its card, by day and by night, and the way from one game to another ends where it began", () => {
    for (const { id, picture } of GAMES) {
      for (const when of ["day", "night"]) expect([id, when, existsSync(join(SITE, "src/games", id, picture.replace("{when}", when)))]).toEqual([id, when, true]);
      expect(gameById(id).id).toBe(id);
      let [at, steps]: [string | undefined, number] = [gameAfter(id)?.id, 1];
      while (at && at !== id && steps < 99) [at, steps] = [gameAfter(at)?.id, steps + 1];
      expect([id, GAMES.length === 1 ? at : steps]).toEqual([id, GAMES.length === 1 ? undefined : GAMES.length]);
    }
    expect(() => gameById("no-such-game")).toThrow("no-such-game");
  });

  test("the rows of the list are full, however many games there are", async () => {
    const { widths } = (await import(join(SITE, "src/components/games/rows.mjs"))) as { widths: (count: number) => number[] };
    for (let count = 1; count <= 14; count++) {
      const row: number[] = [];
      for (const wide of widths(count)) {
        const left = 6 - row.reduce((sum, one) => sum + one, 0);
        expect([count, wide <= left]).toEqual([count, true]);
        row.push(wide);
        if (wide === left) row.length = 0;
      }
      expect([count, widths(count).length, row]).toEqual([count, count, []]);
    }
  });
});

describe("the game a page plays", () => {
  test("the landing page has Approve or Deny, a page that is not there has Special Delivery, and a game's own page its own", () => {
    const played = (page: string) => [...read(page).matchAll(/<Stage game=(\S+)/g)].map(([, game]) => game);
    expect(played("src/components/Landing.astro")).toEqual(['"approve-or-deny"']);
    expect(played("src/components/Lost.astro")).toEqual(['"special-delivery"']);
    expect(played("src/components/games/GamePage.astro")).toEqual(["{id}"]);
    // Both languages of a page are one component, so neither can come to play another game.
    for (const locale of ["en", "id"]) {
      expect(read(`src/pages/${locale}/index.astro`)).toContain(`<Landing locale="${locale}" t={copy} />`);
      expect(read(locale === "en" ? "src/pages/404.astro" : `src/pages/${locale}/404.astro`)).toContain(`<Lost locale="${locale}" />`);
    }
  });
});

describe("the games on the landing page", () => {
  test("every one of them is there, as on their own list, under a heading of the chapter in the reader's language", async () => {
    const landing = read("src/components/Landing.astro");
    const chapter = /<section class="chapter ch-games" id="games"[^>]*>([\s\S]*?)<\/section>/.exec(landing)![1]!;
    expect(chapter).toContain("<GameCards locale={locale === 'id' ? 'id' : 'en'} inside />");
    expect(read("src/components/games/GamesPage.astro")).toContain("<GameCards locale={locale} />");
    // Made of the list of games, and none of them named: the next one is there with its entry.
    expect(read("src/components/games/GameCards.astro")).toContain("const cards = GAMES.map(");
    const { en, id } = (await import(join(SITE, "src/i18n/landing.mjs"))) as Record<"en" | "id", { games: { title: string; lead: string; all: string } }>;
    // And under them the way to the page that lists them.
    expect(chapter).toContain('<a class="btn" href={playPath(locale)}>{t.games.all}</a>');
    for (const word of ["title", "lead", "all"] as const) {
      expect(chapter).toContain(`{t.games.${word}}`);
      expect(id.games[word]).not.toBe(en.games[word]);
    }
  });

  test("far down a page its pictures wait until they are near, and its names stand under the chapter's", () => {
    const cards = read("src/components/games/GameCards.astro");
    expect(cards).toContain("loading={!inside && i < 2 ? 'eager' : 'lazy'}");
    expect(cards).toContain("const Name = inside ? 'h3' : 'h2';");
  });
});

describe("this browser's best score on the list", () => {
  test("each card says its game's own, says nothing where there is none, and says a new one when the browser brings the page back", () => {
    const script = /<script>\s*import \{ bestScore \} from [^\n]+\n([\s\S]*?)<\/script>/.exec(read("src/components/games/GameCards.astro"))![1]!;
    const kept: Record<string, number> = { one: 148 };
    const cards = ["one", "other"].map((best) => {
      const number = { textContent: "" };
      return { dataset: { bestOf: best }, hidden: true, number, querySelector: () => number };
    });
    const heard: Array<() => void> = [];
    new Function("bestScore", "document", "addEventListener", ts.transpile(script))((key: string) => kept[key] ?? 0, { querySelectorAll: () => cards }, (what: string, hear: () => void) => what === "pageshow" && heard.push(hear));
    const said = () => cards.map(({ hidden, number }) => (hidden ? "" : number.textContent));
    expect(said()).toEqual(["148", ""]);
    // A run in between, and the browser's own way back: the page is there as it was left, and no script starts anew.
    kept.other = 390;
    for (const hear of heard) hear();
    expect(said()).toEqual(["148", "390"]);
  });
});

describe("a dare sent when the list's address was the first game's", () => {
  /** What the page itself does, before it shows anything. */
  const script = /<script is:inline define:vars=\{\{ first: playPath\(locale, FIRST\) \}\}>([\s\S]*?)<\/script>/.exec(read("src/components/games/GamesPage.astro"))![1]!;
  const open = (hash: string, locale: string) => {
    const went: string[] = [];
    const heard: Array<() => void> = [];
    const location = { hash, replace: (to: string) => void went.push(to) };
    new Function("first", "location", "addEventListener", script)(playPath(locale, FIRST), location, (what: string, hear: () => void) => what === "hashchange" && heard.push(hear));
    return { went, location, change: () => heard.forEach((hear) => hear()) };
  };

  test("it is sent on at once to where that game is now, with its score, in its own language", () => {
    expect(FIRST).toBe("special-delivery");
    expect(open("#beat=1234", "en").went).toEqual(["/en/play/special-delivery/#beat=1234"]);
    expect(open("#beat=7", "id").went).toEqual(["/id/play/special-delivery/#beat=7"]);
  });

  test("it takes what the game takes for a dare, and nothing else: the list stays the list", async () => {
    const { daredBy } = (await import(join(SITE, "src/games/shared/score.mjs"))) as { daredBy: (hash: string) => number | null };
    for (const hash of ["", "#beat=1", "#beat=999999", "#beat=007", "#beat=0", "#beat=000", "#beat=", "#beat=-3", "#beat=12345678", "#beat=<b>9</b>", "#games", "#x#beat=9"]) {
      expect([hash, open(hash, "en").went.length > 0]).toEqual([hash, daredBy(hash) !== null]);
    }
  });

  test("opened where the list already is, only the end of the address changes: it goes on then too", () => {
    const page = open("", "en");
    expect(page.went).toEqual([]);
    page.location.hash = "#beat=55";
    page.change();
    expect(page.went).toEqual(["/en/play/special-delivery/#beat=55"]);
  });
});

describe("a dare in another language", () => {
  test("a reader who changes the language of a game's page keeps the dare that came with it", () => {
    const script = /<script>([\s\S]*?)<\/script>/.exec(read("src/components/games/PlayPage.astro"))?.[1] ?? "";
    for (const hash of ["#beat=1234", ""]) {
      const other = { hash: "" };
      const found: string[] = [];
      new Function("document", "location", ts.transpile(script))({ querySelector: (what: string) => (found.push(what), other) }, { hash });
      expect([other.hash, found]).toEqual([hash, ["header [hreflang]"]]);
    }
    // One link there leads to the other language, and it is that one.
    expect(read("src/components/games/PlayPage.astro").match(/hreflang=/g)).toHaveLength(1);
  });
});
