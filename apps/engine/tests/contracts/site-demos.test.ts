/**
 * The manual's demos: small things to try, each on the page it explains.
 *
 * What holds for all of them is here; what each one shows is held to the product in a test of its own
 * (`site-demo-*.test.ts`):
 *
 * - a demo stands under a heading of the page, in both languages, and a heading reworded is noticed;
 * - the page's text stays what it was: the demo is put in where the page is drawn, not in the page;
 * - it says that it is a simulation and that nothing is sent, and in both languages the same;
 * - a page without one pays nothing for them, and a reader who asked for less motion gets none.
 */

import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SITE = join(import.meta.dir, "../../../../apps/site");
const read = (file: string) => readFileSync(join(SITE, file), "utf8");

type Locale = "en" | "id";
type Place = { demo: string; under?: Record<Locale, string>; before?: string };
type Group = { label: string; items: { slug: string; badge?: object }[] };
const { PLACES, around, markDemos, placeOf, toDemo } = (await import(join(SITE, "src/demos/places.mjs"))) as {
  PLACES: Record<string, Place>;
  around: (html: string, place: Place, locale: Locale) => [string, string];
  markDemos: (sidebar: Group[], words: unknown) => Group[];
  placeOf: (id: string) => Place | null;
  toDemo: (page: string, locale: Locale) => string;
};

/** The page a place is on, as written. */
const pageOf = (locale: Locale, page: string) => {
  const file = `src/content/docs/${locale}/${page}`;
  return read(existsSync(join(SITE, `${file}.mdx`)) ? `${file}.mdx` : `${file}.md`);
};
/** The id a heading gets, as the site's builder makes one. */
const idOf = (heading: string) => heading.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").trim().replace(/\s/g, "-");
const headingIds = (page: string) => [...page.replace(/^```[\s\S]*?^```/gm, "").matchAll(/^#{2,4} (.+)$/gm)].map((heading) => idOf(heading[1]!));

type Copy = { [key: string]: string | string[] | Copy };
const words: Record<string, Record<Locale, Copy>> = {};
for (const file of readdirSync(join(SITE, "src/i18n/demos"))) words[file] = (await import(join(SITE, "src/i18n/demos", file))) as Record<Locale, Copy>;

describe("where a demo stands", () => {
  test("its place is on its page, once, in both languages", () => {
    expect(Object.keys(PLACES).length).toBeGreaterThan(0);
    for (const [page, place] of Object.entries(PLACES)) {
      for (const locale of ["en", "id"] as const) {
        const text = pageOf(locale, page);
        if (place.under) expect([page, locale, headingIds(text).filter((id) => id === place.under![locale]).length]).toEqual([page, locale, 1]);
        else expect([page, locale, text.includes("<Tabs ")]).toEqual([page, locale, true]);
        expect(placeOf(`${locale}/${page}`)).toBe(place);
      }
    }
    expect(placeOf("en/docs/start/first-run")).toBeNull();
  });

  test("the page is cut behind the heading and its link, and nothing of it is lost", () => {
    const heading = (id: string) => `<div class="sl-heading-wrapper level-h2"><h2 id="${id}">Answering</h2><a class="sl-anchor-link" href="#${id}"><span>#</span></a></div>`;
    const place: Place = { demo: "approvals", under: { en: "answering", id: "menjawab" } };
    const page = `<p>Before.</p>${heading("answering")}\n<p>After.</p>`;
    expect(around(page, place, "en")).toEqual([`<p>Before.</p>${heading("answering")}`, "\n<p>After.</p>"]);
    expect(() => around(page, place, "id")).toThrow('no place on its page in "id"');
    expect(() => around(page + heading("answering"), place, "en")).toThrow("more than one");
    const tabs: Place = { demo: "install", before: "starlight-tabs" };
    expect(around("<script>x</script><starlight-tabs>1</starlight-tabs><starlight-tabs>2</starlight-tabs>", tabs, "en")).toEqual(["<script>x</script>", "<starlight-tabs>1</starlight-tabs><starlight-tabs>2</starlight-tabs>"]);
    expect(() => around("<p>No tabs.</p>", tabs, "en")).toThrow("install demo");
  });

  test("the page's own text has nothing of it: it is put in where the page is drawn", () => {
    expect(read("astro.config.mjs")).toContain("MarkdownContent: './src/components/DocsContent.astro'");
    const drawn = read("src/components/DocsContent.astro");
    for (const [page, place] of Object.entries(PLACES)) {
      expect(drawn).toContain(`  ${place.demo}: `);
      for (const locale of ["en", "id"] as const) expect(pageOf(locale, page)).not.toMatch(/data-demo|components\/demos/);
    }
  });

  test("the sidebar marks the pages that have one, in the word on the demo, and no other page", () => {
    const config = read("astro.config.mjs");
    expect(config).toContain("sidebar: markDemos(sidebar, demoWords),");
    for (const page of Object.keys(PLACES)) expect(config).toContain(`slug: '${page}'`);
    const badge = { text: { en: "Try it", id: "Coba" }, class: "has-demo" };
    const [none, one] = [{ slug: "docs/start/first-run" }, { slug: "docs/manual/approvals" }];
    expect(markDemos([{ label: "Start", items: [none, one] }], words["frame.mjs"])).toEqual([{ label: "Start", items: [none, { ...one, badge }] }]);
  });

  test("the landing page leads to one by the heading it stands under", () => {
    const landing = read("src/components/Landing.astro");
    const led = [...landing.matchAll(/toDemo\('([^']+)', lang\)/g)].map((link) => link[1]!);
    expect(led).toEqual(["docs/manual/missions", "docs/manual/approvals"]);
    expect([toDemo(led[1]!, "en"), toDemo(led[1]!, "id"), toDemo("docs/start/install", "id")]).toEqual(["/en/docs/manual/approvals/#answering", "/id/docs/manual/approvals/#menjawab", "/id/docs/start/install/"]);
    expect(() => toDemo("docs/start/first-run", "en")).toThrow("no demo on docs/start/first-run");
  });
});

describe("what every demo is", () => {
  const frame = read("src/components/demos/Frame.astro");
  const shape = (copy: Copy): string[] => Object.entries(copy).flatMap(([key, value]) => (typeof value === "string" ? [key] : Array.isArray(value) ? [`${key}[${value.length}]`] : shape(value).map((inner) => `${key}.${inner}`)));
  const texts = (copy: Copy): string[] => Object.values(copy).flatMap((value) => (typeof value === "string" ? [value] : Array.isArray(value) ? value : texts(value)));

  test("it says the same in both languages, with the same numbers put in", () => {
    const holes = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort().join("");
    for (const [file, { en, id }] of Object.entries(words)) {
      expect([file, shape(id)]).toEqual([file, shape(en)]);
      expect([file, texts(id).map(holes)]).toEqual([file, texts(en).map(holes)]);
      expect([file, texts(en).concat(texts(id)).filter((text) => !text.trim())]).toEqual([file, []]);
    }
  });

  test("it says that it runs in the browser and that nothing is sent, unless it has a note of its own", () => {
    expect(words["frame.mjs"]!.en.note).toMatch(/simulation.*nothing is sent anywhere/);
    expect(words["frame.mjs"]!.id.note).toMatch(/simulasi.*gak ada yang dikirim/);
    expect(frame).toContain('<p class="demo-note">{Astro.props.note ?? t.note}</p>');
    // Two are no simulation: they write commands, and say that they run none. One shows answers, and says whose they are.
    const own = readdirSync(join(SITE, "src/components/demos")).filter((file) => file !== "Frame.astro" && /<Frame[^>]* note=/.test(read(`src/components/demos/${file}`)));
    expect(own.sort()).toEqual(["Agents.astro", "Automations.astro", "Install.astro"]);
    expect(words["install.mjs"]!.en.note).toContain("Nothing is installed");
    expect(words["automations.mjs"]!.en.note).toContain("Nothing is scheduled");
    expect(words["agents.mjs"]!.en.note).toMatch(/simulation: no model is asked, and nothing is sent anywhere.*written beforehand/);
    expect(words["agents.mjs"]!.id.note).toMatch(/simulasi: gak ada model yang ditanya, dan gak ada yang dikirim.*ditulis lebih dulu/);
  });

  test("it is out of the search, and gone where no script runs", () => {
    expect(frame).toMatch(/<section class="demo not-content"[^>]* data-pagefind-ignore>/);
    expect(frame).toContain("<noscript><style>.demo { display: none; }</style></noscript>");
  });

  test("a page without one does not fetch its styles, and no other file brings them in", () => {
    expect(frame).toContain("import sheet from '../../styles/demos.css?url';");
    const components = readdirSync(join(SITE, "src"), { recursive: true, encoding: "utf8" }).filter((file) => /\.(astro|mjs|ts|css)$/.test(file));
    expect(components.filter((file) => read(`src/${file}`).includes("styles/demos.css"))).toEqual(["components/demos/Frame.astro"]);
    // Styles in a demo's own component would be in every page of the manual.
    for (const file of readdirSync(join(SITE, "src/components/demos"))) expect([file, /<style(?![^>]*is:inline)[^>]*>(?!\.demo \{ display)/.test(read(`src/components/demos/${file}`))]).toEqual([file, false]);
  });

  test("what a reader types is shown as text, and a chat's own marks as they look there", async () => {
    const { rich, plain, codeBlock } = (await import(join(SITE, "src/demos/markup.mjs"))) as { rich: (text: string) => string; plain: (text: string) => string; codeBlock: (text: string, words: { copy: string }, name?: string) => string };
    expect(rich("**nouva** runs `rm <x>`\nnow")).toBe("<b>nouva</b> runs <code>rm &lt;x&gt;</code><br>now");
    expect(rich("one\n\n```\nnpm test\n**not bold**\n```\ntwo")).toBe("one<pre>npm test\n**not bold**</pre>two");
    expect(rich(`<img src=x onerror="alert(1)">`)).toBe("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    // A mark with a backslash before it is only itself, as a chat app shows it.
    expect(rich("\\`git\\` and \\*\\*this\\*\\* in C:\\dir")).toBe("`git` and **this** in C:\\dir");
    expect(plain("**a** `b`\n\\`c\\`")).toBe("a b c");
    // A command breaks between its words and behind a slash, never inside a flag; a file is its text.
    const pieces = (command: string) => /<code data-code>(.*)<\/code>/s.exec(codeBlock(command, { copy: "Copy" }))![1];
    expect(pieces(`echo "<b>"  --no-tail\nnow`)).toBe("<span>echo</span> <span>&quot;&lt;b&gt;&quot;</span>  <span>--no-tail</span>\n<span>now</span>");
    expect(pieces("http://that-one:80/a/ */15")).toBe("<span>http://that-one:80/</span><span>a/</span> <span>*/15</span>");
    // Nor inside something short in quotes, which is one thing to read.
    expect(pieces(`--cron "0 9 * * *" "a b c d e f g h i j k l"`)).toMatch(/^<span>--cron<\/span> <span>&quot;0 9 \* \* \*&quot;<\/span> <span>&quot;a<\/span> <span>b<\/span>/);
    expect(codeBlock("a: 1\nb:  <2>", { copy: "Copy" }, "x.yml")).toContain('<pre tabindex="0"><code data-code>a: 1\nb:  &lt;2&gt;</code>');
  });

  test("no browser puts an old choice back when the page is loaded again: what is chosen is what is shown", () => {
    const parts = ["src/components/demos", "src/demos"].flatMap((folder) => readdirSync(join(SITE, folder)).map((file) => read(`${folder}/${file}`)));
    const controls = parts.flatMap((part) => [...part.matchAll(/<(?:input|select|textarea)\b[^>]*>/g)].map((control) => control[0]));
    expect(controls.length).toBeGreaterThan(10);
    expect(controls.filter((control) => !control.includes(' autocomplete="off"'))).toEqual([]);
  });

  test("nothing in it moves for a reader who asked for less motion", () => {
    const css = read("src/styles/demos.css");
    const still = css.replace(/@media \(prefers-reduced-motion: no-preference\) \{[\s\S]*?\n\}/g, "");
    expect(still).not.toMatch(/animation(?!: none)|transition:/);
  });

  test("where the system sets the colours, what is chosen is still told apart, and read", () => {
    const forced = /@media \(forced-colors: active\) \{([\s\S]*?)\n\}/.exec(read("src/styles/demos.css"))![1]!;
    const rule = (selector: string) => forced.split(`  ${selector} {`)[1]?.split("}")[0]!.trim().split(/;\s*/) ?? [];
    // Without the first of these the browser lays the page's own colour between the fill and the words.
    expect(rule(".demo-chip input:checked + span")).toEqual(["forced-color-adjust: none", "border-color: Highlight", "background: Highlight", "color: HighlightText", ""]);
    expect(rule(".demo-code mark")).toEqual(["background: Mark", "color: MarkText", ""]);
    expect(rule(".demo-sky")).toEqual(["border: 1px solid CanvasText", ""]);
    // Any colour that is not the system's is taken away like the rest.
    const colours = [...forced.matchAll(/(?:color|background|border): (?:1px solid )?([^;]+);/g)].map((line) => line[1]!);
    expect(colours.filter((colour) => !/^(?:Highlight|Mark|Canvas)(?:Text)?$|^GrayText$/.test(colour))).toEqual([]);
  });
});
