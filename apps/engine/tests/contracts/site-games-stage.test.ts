/**
 * The stage a game of the site is played on (`components/games`), the same for every one, and what the games share
 * (`games/shared`). It is tried here with Special Delivery on it.
 *
 * What holds a game to its page: the keys are its own only while it is played, it stops when nobody looks, it is fetched
 * when somebody plays and not before, a press is the game's or the card's and never both, and a score is kept in the
 * browser and nowhere else.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { readdirSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import ts from "typescript";
import { borrowedGlobals } from "../../../dashboard/tests/borrowed-globals.ts";
import { eventually } from "../wait.ts";
import { type El, PARTS, SITE, frontOf, openPage, read } from "./site-games/page.ts";

const globals = borrowedGlobals();
afterEach(() => globals.giveBack());
const STAGE = "src/components/games/Stage.astro";
const games = readdirSync(join(SITE, "src/games"), { withFileTypes: true }).filter((entry) => entry.isDirectory() && entry.name !== "shared").map(({ name }) => name);
/** A file of the built site. */
interface Chunk {
  fileName: string;
  code?: string;
  imports: string[];
  dynamicImports?: string[];
}

describe("the score", () => {
  type Best = { now: () => number; keep: (score: number) => boolean };
  type Score = { bestScore: (key: string) => number; createBest: (key: string) => Best; daredBy: (hash: string) => number | null; dareLink: (page: string, score: number) => string };
  const load = () => import(join(SITE, "src/games/shared/score.mjs")) as Promise<Score>;

  test("the best is kept in the browser, each game's by itself, and only a better one replaces it", async () => {
    const kept = new Map<string, string>();
    globals.borrow({ localStorage: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) } });
    const { bestScore, createBest } = await load();
    expect(bestScore("one")).toBe(0);
    expect([createBest("one").keep(120), bestScore("one"), bestScore("other")]).toEqual([true, 120, 0]);
    const best = createBest("one");
    expect([best.now(), best.keep(119), best.keep(120), bestScore("one")]).toEqual([120, false, false, 120]);
    // Beaten in another window meanwhile.
    kept.set("one", "300");
    expect([best.keep(250), best.now()]).toEqual([false, 300]);
    // Whatever somebody writes there by hand is no score.
    for (const odd of ["-5", "lots", "1e99", "12.5", ""]) {
      kept.set("one", odd);
      expect([odd, bestScore("one")]).toEqual([odd, 0]);
    }
  });

  test("a browser that keeps nothing still plays, and no worse run is called a new best on that visit", async () => {
    const refuse = () => {
      throw new Error("denied");
    };
    globals.borrow({ localStorage: { getItem: refuse, setItem: refuse } });
    const { bestScore, createBest } = await load();
    const best = createBest("one");
    expect([bestScore("one"), best.now()]).toEqual([0, 0]);
    expect([best.keep(10), best.keep(8), best.keep(10), best.now(), best.keep(11), best.now()]).toEqual([true, false, false, 10, true, 11]);
  });

  test("a link carries the score to beat, and nothing else is taken for one", async () => {
    const { daredBy, dareLink } = await load();
    const link = dareLink("https://nouride.com/en/play/", 1234.7);
    expect(link).toBe("https://nouride.com/en/play/#beat=1234");
    expect(daredBy(new URL(link).hash)).toBe(1234);
    for (const hash of ["", "#beat=", "#beat=0", "#beat=-3", "#beat=12345678", "#beat=<b>9</b>", "#play", "#x#beat=9"]) expect([hash, daredBy(hash)]).toEqual([hash, null]);
  });
});

describe("the sound", () => {
  test("it is off until turned on, and off it makes none", async () => {
    let tones = 0;
    const node = { gain: { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect: (to: unknown) => to };
    class Speaker {
      state = "running";
      currentTime = 0;
      destination = {};
      createGain = () => node;
      createOscillator = () => (tones++, { type: "", frequency: node.gain, connect: () => node, start() {}, stop() {} });
      resume = async () => {};
      suspend = async () => {};
    }
    const kept = new Map<string, string>();
    const localStorage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key) };
    globals.borrow({ AudioContext: Speaker, localStorage });
    const { createSpeaker } = (await import(join(SITE, "src/games/shared/speaker.mjs"))) as {
      createSpeaker: () => { isOn: () => boolean; wake: () => void; set: (on: boolean) => void; play: (note: object) => void; beats: (long: number, each: (beat: number, after: number) => void) => void };
    };
    const note = { from: 330, long: 0.1, loud: 0.2 };
    const speaker = createSpeaker();
    const tune = () => speaker.beats(0.1, () => speaker.play(note));
    speaker.wake();
    speaker.play(note);
    tune();
    expect([speaker.isOn(), tones]).toEqual([false, 0]);
    speaker.set(true);
    speaker.play(note);
    expect([speaker.isOn(), tones]).toEqual([true, 1]);
    tune();
    expect(tones).toBeGreaterThan(1);
    expect(createSpeaker().isOn()).toBe(true);
    speaker.set(false);
    const played = tones;
    speaker.play(note);
    tune();
    expect([tones, createSpeaker().isOn()]).toEqual([played, false]);
  });
});

describe("the words around a game", () => {
  type Copy = Record<string, unknown>;
  const shape = (copy: object): string[] => Object.entries(copy).flatMap(([key, value]) => (typeof value === "string" ? [key] : shape(value as object).map((inner) => `${key}.${inner}`)));
  const texts = (copy: object): string[] => Object.values(copy).flatMap((value) => (typeof value === "string" ? [value] : texts(value as object)));

  test("both languages say the same things, the page's and each game's", async () => {
    expect(games.length).toBeGreaterThan(0);
    for (const file of ["src/i18n/games.mjs", ...games.map((game) => `src/games/${game}/words.mjs`)]) {
      const { en, id } = (await import(join(SITE, file))) as { en: Copy; id: Copy };
      expect([file, shape(id)]).toEqual([file, shape(en)]);
      for (const text of [en, id].flatMap(texts)) expect(text.length).toBeGreaterThan(2);
      // The numbers a game puts in are in both.
      const holes = (copy: object) => texts(copy).map((text) => (text.match(/\{\w\}/g) ?? []).sort().join(""));
      expect([file, holes(id)]).toEqual([file, holes(en)]);
    }
  });
});

describe("the look of the stage", () => {
  test("one unit is as large in the stylesheet as on the canvas, and a stage no wider than a game is drawn", () => {
    const stage = read(STAGE);
    expect(stage).toContain("--u: min(100cqw / var(--view-w), 100cqh / var(--view-h));");
    expect(read("src/games/shared/view.mjs")).toContain("const scale = Math.min(clientWidth / wide, clientHeight / tall);");
    expect(stage).toContain("style={`--view-w:${wide};--view-h:${tall};--view-most:${longest}`}");
    expect(stage).toContain("max-width: min(77.5rem, var(--high) * var(--view-most) / var(--view-h));\n    height: var(--high);");
    // What is said before a run stands over the cat that waits: how much of the foot is the cat's, the game says.
    const start = read("src/components/games/Start.astro");
    expect(start).toContain("style={`--start:${waits.over}`}");
    expect(start.split("bottom: var(--start);")).toHaveLength(3);
  });

  test("a picture drawn small is taken from a smaller copy of it, or its outlines break up: said again after every new size, with which a canvas forgets it", async () => {
    globals.borrow({ window: { devicePixelRatio: 3 } });
    const pen = { imageSmoothingQuality: "low" };
    const forgets = { set: () => void (pen.imageSmoothingQuality = "low") };
    const canvas = Object.defineProperties({ clientWidth: 390, clientHeight: 360, getContext: () => pen }, { width: forgets, height: forgets });
    const { createView } = (await import(join(SITE, "src/games/shared/view.mjs"))) as { createView: (canvas: object, least: object) => { fit: () => void } };
    const on = createView(canvas, { wide: 390, tall: 540 });
    for (const size of ["first", "next"]) {
      on.fit();
      expect([size, pen.imageSmoothingQuality]).toEqual([size, "medium"]);
    }
  });

  test("the town's strips are left out of that: each is drawn at its own size, and as wide as the stage", async () => {
    const [seen, kept]: [string[], string[]] = [[], []];
    const pen = {
      imageSmoothingQuality: "medium", createLinearGradient: () => ({ addColorStop() {} }),
      save: () => void kept.push(pen.imageSmoothingQuality), restore: () => void (pen.imageSmoothingQuality = kept.pop()!),
      drawImage: () => void seen.push(pen.imageSmoothingQuality),
    };
    globals.borrow({ document: { createElement: () => ({ getContext: () => new Proxy({}, { get: () => () => {}, set: () => true }) }) } });
    const { createBackdrop } = (await import(join(SITE, "src/games/shared/backdrop.mjs"))) as { createBackdrop: (pen: object, strips: object[]) => { fit: (k: number) => void; pass: (dark: number, distance: number, box: object) => void } };
    const behind = createBackdrop(pen, [{ length: 100, tall: 50, pace: 1, paint() {} }]);
    behind.fit(1);
    behind.pass(0.5, 30, { left: 0, w: 200 });
    expect([seen.length, [...new Set(seen)], pen.imageSmoothingQuality]).toEqual([6, ["low"], "medium"]);
  });

  test("it has room in every window, on each page, and is never too low for its card", () => {
    const [stage, own] = [read(STAGE), read("src/components/games/GamePage.astro")];
    /** What a stylesheet's length is in a window, in pixels. */
    const px = (length: string, w: number, h: number): number => {
      const inside = /^clamp\((.*)\)$/.exec(length)?.[1];
      if (!inside) return length.split(/ (?=- )/).reduce((sum, term) => {
        const [, less, number, unit] = /^(- )?([\d.]+)(rem|vw|svh)$/.exec(term)!;
        return sum + ((less ? -1 : 1) * Number(number) * (unit === "rem" ? 1600 : unit === "vw" ? w : h)) / 100;
      }, 0);
      const [least = 0, wanted = 0, most = 0] = inside.split(/, (?![^(]*\))/).map((part) => px(part, w, h));
      return Math.max(least, Math.min(wanted, most));
    };
    const [, wide, narrow] = /--well: ([^;]+);[\s\S]*--well: ([^;]+);/.exec(stage)!;
    const high = /--high: var\(--tall, ([^;]+)\);/.exec(stage)![1]!;
    const tall = [...own.matchAll(/--tall: ([^;]+);/g)].map((found) => found[1]!);
    expect(tall).toHaveLength(3);
    const windows = [[1920, 1080, 512], [1280, 800, 512], [1280, 600, 512], [1366, 560, 472], [844, 330, 242], [791, 247, 240], [780, 220, 240], [667, 300, 240], [390, 735, 360], [360, 560, 360], [320, 454, 360]] as const;
    for (const [w, h, stands] of windows) {
      const small = w < 768;
      expect([w, h, px(high.replace("var(--well)", small ? narrow! : wide!), w, h)]).toEqual([w, h, stands]);
      const alone = px(tall[!small ? 0 : h > w ? 2 : 1]!, w, h);
      expect([w, h, alone >= 240, alone <= Math.max(h, 240)]).toEqual([w, h, true, true]);
    }
  });

  // It is put together from lines, some of them repeated: one that is cut loses what stands after it.
  test("a game's first picture is whole: whatever is opened in it is closed again", async () => {
    for (const id of games) {
      const { poster, before = "" } = (await import(join(SITE, `src/games/${id}/poster.mjs`))) as { poster: string; before?: string };
      const open: string[] = [];
      for (const [, ends, name, alone] of `${poster}${before}`.matchAll(/<(\/?)(\w+)[^>]*?(\/?)>/g)) {
        if (ends) expect([id, open.pop()]).toEqual([id, name]);
        else if (!alone) open.push(name!);
      }
      expect([id, open, poster.split("<svg").length > 1]).toEqual([id, [], true]);
    }
  });

  test("what has no room over it is scrolled to, and none of it is out of reach", () => {
    const sheet = /\n:where\(\.game\) \.sheet \{\n {2}position: absolute;([^}]*)\}/.exec(read("src/components/games/parts.css"))![1]!;
    expect(sheet).toContain("  overflow: auto;\n  align-content: safe center;\n");
  });

  // Older Safaris know it by their own name only. A run is one long hold, and there it would pick out the score.
  test("a finger held on it picks out no words, and the link to copy by hand is picked out whole", () => {
    const both = (how: string) => `    -webkit-user-select: ${how};\n    user-select: ${how};\n`;
    expect(/\n {2}\.game\[data-state='riding'\] \{([^}]*)\}/.exec(read(STAGE))![1]).toContain(both("none"));
    expect(/\n {2}\.link \{([^}]*)\}/.exec(read("src/components/games/ShareSheet.astro"))![1]).toContain(both("all"));
  });

  test("a round button in the corner stays round, and the best score gives way to it where a stage is narrow", () => {
    expect(/\n:where\(\.game\) \.knob \{([^}]*)\}/.exec(read("src/components/games/parts.css"))![1]).toContain("  flex: none;\n");
    const corner = read("src/components/games/Hud.astro");
    const [, narrow] = /\n {2}@container \(max-width: 36rem\) \{\n([\s\S]*?)\n {2}\}\n/.exec(corner)!;
    for (const during of ["riding", "paused"]) expect(narrow).toContain(`[data-state='${during}']`);
    expect(narrow).toMatch(/\.top \{\s*display: none;/);
    // After a run it is on the card, on every stage, and the card may lie over the corner.
    expect(corner.replace(narrow!, "")).toMatch(/:global\(\.game\[data-state='over'\]\) :is\(\.tally, \.counted, \.lasting, \.top, \[data-pause\]\),/);
  });

  test("its buttons have a line where the system sets the colours and their fill is gone", () => {
    expect(read("src/components/games/parts.css")).toMatch(/@media \(forced-colors: active\) \{\s*:where\(\.game\) \.go \{\s*border: 1px solid ButtonBorder;/);
  });

  const STAGE_IS = ["Stage", "Card", "Answers", "Hud", "Acts", "Start", "EndCard", "ShareSheet"];
  const markup = STAGE_IS.map((name) => /---\n[\s\S]*?\n---\n([\s\S]*?)(?:<script>|<style>|$)/.exec(read(`src/components/games/${name}.astro`))![1]!).join("\n");

  test("every part the script writes on or listens to is on the page, once", () => {
    const scripts = ["stage", "card", "share"].map((name) => read(`src/components/games/${name}.mjs`)).join("");
    const asked = [...new Set([...scripts.matchAll(/part\('([\w-]+)'\)/g)].map((found) => found[1]!))];
    expect(asked.length).toBeGreaterThan(8);
    for (const name of [...asked, ...PARTS]) expect([name, markup.match(new RegExp(` data-${name}(?=[\\s>=])`, "g"))?.length]).toEqual([name, 1]);
    expect(PARTS.filter((name) => !asked.includes(name))).toEqual([]);
  });

  test("a script that looks over its whole page takes none of them for its own", () => {
    const own = new Set([...markup.matchAll(/ (data-[a-z-]+)/g)].map((found) => found[1]!));
    const others = readdirSync(join(SITE, "src"), { recursive: true, encoding: "utf8" }).filter((file) => /\.(astro|mjs|ts)$/.test(file) && !file.startsWith("games/") && !STAGE_IS.some((part) => file === `components/games/${part}.astro`));
    const looked = others.flatMap((file) => [...read(`src/${file}`).matchAll(/(?:document\s*\.querySelector(?:All)?|event\.target\.closest)(?:<\w+>)?\((['"`])(.*?)\1\)/g)].flatMap((found) => [...found[2]!.matchAll(/\[(data-[a-z-]+)/g)].map((name) => `${file}: ${name[1]}`)));
    expect(looked).toContain("components/Landing.astro: data-copy");
    // The list of games stands on the landing page beside a stage.
    expect(looked.some((one) => one.startsWith("components/games/GameCards.astro: "))).toBe(true);
    expect(looked.filter((one) => own.has(one.split(": ")[1]!))).toEqual([]);
  });
});

describe("a game on its page", () => {
  const page = () => openPage(globals, "special-delivery");

  test("the keys are the game's only while it is played", async () => {
    const at = await page();
    expect([at.key("Space"), at.key("ArrowUp"), at.key("ArrowDown")]).toEqual([false, false, false]);
    at.game.start();
    expect(at.state()).toBe("riding");
    expect([at.key("Space"), at.key("ArrowUp"), at.key("ArrowDown")]).toEqual([true, true, true]);
    // The rest of the keyboard stays the page's, and so does a space on one of the game's own buttons.
    expect([at.key("KeyR"), at.key("Tab"), at.key("Space", at.part("sound"))]).toEqual([false, false, false]);
    expect([at.key("Escape"), at.state()]).toEqual([true, "paused"]);
    expect([at.key("Space"), at.key("ArrowDown")]).toEqual([false, false]);
    at.part("resume").click();
    at.wait(20);
    expect([at.state(), at.key("Space"), at.key("ArrowUp")]).toEqual(["over", false, false]);
  });

  test("it stops when nobody looks, and goes on when somebody says so", async () => {
    const at = await page();
    const leaves: Record<string, () => void> = {
      "a hidden tab": () => {
        Object.defineProperty(at.document, "hidden", { configurable: true, value: true });
        at.document.dispatchEvent(new at.window.Event("visibilitychange"));
        Object.defineProperty(at.document, "hidden", { configurable: true, value: false });
      },
      "another window": () => void at.window.dispatchEvent(new at.window.Event("blur")),
      "the focus on something else": () => void at.part("stage").dispatchEvent(new at.window.FocusEvent("focusout", { bubbles: true, relatedTarget: at.document.querySelector("a") })),
      "scrolled away": () => (at.seen(0.2), at.seen(1)),
      "the button": () => at.part("pause").click(),
    };
    at.game.start();
    for (const [how, leave] of Object.entries(leaves)) {
      at.wait(0.2);
      leave();
      const stood = at.score();
      at.wait(3);
      expect([how, at.state(), at.score()]).toEqual([how, "paused", stood]);
      at.part("resume").click();
      expect([how, at.state()]).toEqual([how, "riding"]);
    }
    // Its own buttons are no leaving, and nor is a glance of the page over its edge.
    at.part("stage").dispatchEvent(new at.window.FocusEvent("focusout", { bubbles: true, relatedTarget: at.part("sound") }));
    at.seen(0.8);
    expect(at.state()).toBe("riding");
  });

  test("a press meant for the last jump does not start the next run; one after it does", async () => {
    const at = await page();
    let best = 0;
    at.game.start();
    // Eight roads, each with its first cone somewhere else.
    for (let road = 0; road < 8; road++) {
      // Nobody jumps: the cone ends it, and from then on the score stands.
      for (let still = 0, last = 0; still < 8; last = at.score()) {
        at.wait(1 / 60);
        still = at.score() === last ? still + 1 : 0;
      }
      const score = at.score();
      expect([road, score > 10, at.state()]).toEqual([road, true, "riding"]);
      // Pressed over and over, as a player does who saw it coming too late.
      for (let i = 0; i < 20; i++) {
        at.tap();
        at.wait(1 / 60);
        expect([road, at.state(), at.score()]).toEqual([road, "riding", score]);
      }
      at.wait(0.4);
      expect([road, at.state(), at.part("total").textContent]).toEqual([road, "over", String(score)]);
      expect(at.part("said").textContent!.length).toBeGreaterThan(5);
      // Beside the score stands the best: that this is a new one, or how much it is.
      const record = score > best;
      best = Math.max(best, score);
      expect([road, at.part("record").textContent, at.part("record").hasAttribute("data-new")]).toEqual([road, record ? "New best!" : `Best ${best}`, record]);
      expect(at.part("live").textContent).toContain(at.part("total").textContent!);
      at.dice.next = (road + 1) / 8;
      at.tap();
      expect([at.state(), at.score()]).toEqual(["riding", 0]);
    }
  });

  test("where the browser keeps nothing, a run no better than the one before is no new best, and the best of the visit is said", async () => {
    const at = await page();
    const denied = () => {
      throw new Error("denied");
    };
    globals.borrow({ localStorage: { getItem: denied, setItem: denied } });
    // Nobody jumps, on the same road: the second run is the first once more.
    for (const again of [false, true]) {
      at.game.start();
      at.wait(30);
      const score = at.part("total").textContent!;
      expect([at.state(), at.part("record").textContent, at.part("best-score").textContent]).toEqual(["over", again ? `Best ${score}` : "New best!", score]);
      expect(at.part("live").textContent!.includes(`Best ${score}.`)).toBe(again);
    }
  });

  test("the card is there to be read: only a press that began on it is one", async () => {
    const at = await page();
    at.game.start();
    const over = () => {
      at.wait(30);
      expect(at.state()).toBe("over");
    };
    const sheet = at.part("sheet") as El & { close: () => void };
    const shares = () => sheet.hasAttribute("open");
    // A finger that still jumps when the card comes up under it, let go on the game or on the card's own buttons.
    for (const under of ["stage", "again", "share"]) {
      const jump = at.press(at.part("stage"), "touch");
      over();
      jump.up(at.part(under));
      expect([under, at.state(), shares()]).toEqual([under, "over", false]);
      at.part("again").click();
      expect([under, at.state()]).toEqual([under, "riding"]);
    }
    over();
    // One on its way down the page starts on it too.
    at.press(at.part("stage"), "touch").swiped();
    at.press(at.document.querySelector("a")!, "touch").up();
    expect(at.state()).toBe("over");
    at.press(at.part("share"), "touch").up();
    expect(shares()).toBe(true);
    // No picture is made here: that has tests of its own.
    await eventually(() => sheet.dataset.state === "failed");
    sheet.close();
    at.press(at.part("again"), "touch").up();
    expect(at.state()).toBe("riding");
  });

  test("a key held for the last jump is not the card's button pressed; one pressed there is", async () => {
    const at = await page();
    for (const code of ["Space", "ArrowUp"]) {
      at.game.start();
      expect(at.key(code)).toBe(true);
      at.wait(30);
      const again = at.part("again");
      expect([code, at.state(), at.document.activeElement?.matches("[data-again]")]).toEqual([code, "over", true]);
      // Still down it repeats, there now, and comes up: a browser makes a click of either.
      expect([at.key(code, again, { repeat: true }), at.key(code, again, { up: true })]).toEqual([true, true]);
      expect([at.key(code, again), at.key(code, again, { repeat: true }), at.key(code, again, { up: true })]).toEqual([false, false, false]);
      // Let go where nobody saw it, it is not held for ever.
      at.game.start();
      at.key(code);
      at.wait(30);
      expect([at.key(code, again), at.key(code, again, { up: true })]).toEqual([false, false]);
    }
  });

  test("it does not ride for somebody who left while it was fetched, nor pull back one who leaves", async () => {
    const at = await page();
    const focused = () => ["again", "resume", "stage"].find((name) => at.document.activeElement?.matches(`[data-${name}]`));
    at.here.is = false;
    at.game.start();
    at.wait(3);
    expect([at.state(), at.score(), focused()]).toEqual(["paused", 0, "resume"]);
    at.here.is = true;
    at.part("resume").click();
    expect([at.state(), focused()]).toEqual(["riding", "stage"]);
    // Tabbed out of it, or clicked elsewhere, the focus is where the reader took it.
    at.part("stage").dispatchEvent(new at.window.FocusEvent("focusout", { bubbles: true, relatedTarget: at.document.querySelector("a") }));
    expect([at.state(), focused()]).toEqual(["paused", "stage"]);
    at.part("resume").click();
    at.press(at.document.querySelector("a")!, "touch").up();
    expect(at.state()).toBe("riding");
    at.press(at.document.querySelector("a")!).up();
    expect([at.state(), focused()]).toEqual(["paused", "stage"]);
    // Cut by the window's edge it is brought in, and from under the page's header; scrolled out of sight while it was fetched, nobody is taken back to it.
    for (const [top, times, under] of [[-60, 1], [500, 2], [-900, 2], [2000, 2], [100, 2], [30, 3, true]] as const) {
      at.stands(top, 400, { under });
      at.game.start();
      expect([top, at.brought.length]).toEqual([top, times]);
    }
    // Whoever only looks at another window finds the way on under the focus.
    at.window.dispatchEvent(new at.window.Event("blur"));
    expect([at.state(), focused()]).toEqual(["paused", "resume"]);
  });

  test("pressed where little of it is in the window, it is brought in and rides on; not for somebody who went elsewhere", async () => {
    const at = await page();
    at.stands(640, 360);
    at.seen(1);
    at.game.start();
    // The first the browser says is from when the page had only begun to move.
    at.seen(0.36);
    expect([at.state(), at.heard.at(-1), at.brought.length]).toEqual(["riding", true, 1]);
    at.wait(0.3);
    at.seen(0.41, 1);
    at.wait(1);
    expect(at.state()).toBe("riding");
    at.seen(0.36);
    expect(at.state()).toBe("paused");
    // The way on brings it in as Play does. The page went elsewhere, and it is not brought twice.
    at.part("resume").click();
    at.wait(0.5);
    expect([at.state(), at.brought.length]).toEqual(["riding", 2]);
    at.wait(0.6);
    expect([at.state(), at.heard.at(-1), at.brought.length]).toEqual(["paused", false, 2]);
    // Stopped by hand on the way there, it is out of the window as soon as it is.
    at.part("resume").click();
    at.key("Escape");
    at.seen(0);
    expect([at.state(), at.heard.at(-1)]).toEqual(["paused", false]);
  });

  test("it is brought to the middle, and with its foot in the window where a header leaves too little room", async () => {
    const at = await page();
    for (const [height, header, block] of [[400, "88px", "center"], [680, "88px", "center"], [700, "88px", "end"], [700, "auto", "center"]] as const) {
      at.stands(-60, height, { header });
      at.game.start();
      expect([height, header, at.brought.at(-1)]).toEqual([height, header, { block, behavior: "smooth" }]);
    }
  });

  test("a phone turned in the middle of a ride finds it whole in the window, resting", async () => {
    const at = await page();
    at.game.start();
    // The first word on its size is no change, and nor is a window that is lower by the browser's own bar.
    at.laidOut();
    at.stands(60, 300);
    at.laidOut();
    at.wait(0.5);
    expect([at.state(), at.brought.length]).toEqual(["riding", 0]);
    at.stands(-294, 242, { width: 844 });
    at.laidOut();
    expect([at.state(), at.brought]).toEqual(["paused", [{ block: "center", behavior: "instant" }]]);
    // It rests: once scrolled away from, the page's own cat may come out.
    at.seen(0);
    expect(at.heard.at(-1)).toBe(false);
    at.seen(1);
    at.stands(88, 242, { width: 844 });
    at.part("resume").click();
    expect([at.state(), at.brought.length]).toEqual(["riding", 1]);
    // Turned back with the card of a tumble on it, that is still there to press; a game out of sight stays where it is.
    at.wait(20);
    at.stands(700, 360);
    at.laidOut();
    expect([at.state(), at.brought.length]).toEqual(["over", 2]);
    at.seen(0);
    at.stands(-900, 242, { width: 844 });
    at.laidOut();
    expect(at.brought).toHaveLength(2);
  });

  test("of all the browser says at once, the last is how it stands", async () => {
    const at = await page();
    at.game.start();
    at.seen(0.1, 1);
    expect(at.state()).toBe("riding");
    at.seen(1, 0.1);
    expect(at.state()).toBe("paused");
  });

  test("the page's own cat is told when this one is out, and when it is alone again", async () => {
    const at = await page();
    at.seen(1);
    expect(at.heard.at(-1)).toBe(false);
    at.game.start();
    expect(at.heard.at(-1)).toBe(true);
    at.seen(0);
    expect(at.heard.at(-1)).toBe(false);
    at.seen(1);
    expect(at.heard.at(-1)).toBe(true);
    expect(read("src/components/landing/Companion.astro")).toContain("'nouride:play'");
  });

  test("a thumb's button does what it is for as the thumb comes down, beside the finger that is on the stage; from a keyboard it is one press", async () => {
    const at = await openPage(globals, "air-cat");
    const deed = at.root.querySelector("[data-act]")!;
    const left = () => (at.wait(1 / 60), [at.count("bombs"), deed.hasAttribute("data-none")]);
    const down = (button = 0) => deed.dispatchEvent(new at.window.PointerEvent("pointerdown", { button, bubbles: true, cancelable: true, pointerId: 2, pointerType: "touch" }));
    const click = (detail: number) => deed.dispatchEvent(new at.window.MouseEvent("click", { bubbles: true, cancelable: true, detail }));
    down();
    at.game.start();
    expect(left()).toEqual([2, false]);
    at.press(at.part("stage"), "touch");
    down();
    expect(left()).toEqual([1, false]);
    // The click that comes of it is not another one, and the keys are the stage's again.
    at.wait(1);
    click(1);
    expect([left(), at.document.activeElement?.matches("[data-stage]")]).toEqual([[1, false], true]);
    down(2);
    expect(left()).toEqual([1, false]);
    // A space on it is the browser's, that makes a click of it. The last one gone, it says so.
    expect(at.key("Space", deed)).toBe(false);
    click(0);
    expect(left()).toEqual([0, true]);
    at.key("Escape");
    at.part("resume").click();
    at.game.start();
    expect(left()).toEqual([2, false]);
    at.key("Escape");
    down();
    click(0);
    at.part("resume").click();
    expect(left()).toEqual([2, false]);
  });

  test("what a game says it counts it does count, and each of its buttons has a key that does the same", async () => {
    for (const id of games) {
      const { counts, acts } = frontOf(id);
      const words = (await import(join(SITE, `src/games/${id}/words.mjs`))) as Record<"en" | "id", Record<"counts" | "acts", object>>;
      for (const { counts: named, acts: called } of [words.en, words.id]) expect([id, Object.keys(named), Object.keys(called)]).toEqual([id, counts.map(({ name }) => name), acts.map(({ name }) => name)]);
      const at = await openPage(globals, id);
      at.game.start();
      at.wait(1 / 60);
      for (const { name } of counts) expect([id, name, Number.isInteger(at.count(name))]).toEqual([id, name, true]);
      for (const { name, count, key } of acts) {
        const before = at.count(count);
        expect([id, name, before > 0, at.key(key)]).toEqual([id, name, true, true]);
        at.wait(1 / 60);
        expect([id, name, at.count(count)]).toEqual([id, name, before - 1]);
      }
    }
  });

  test("what does not last is a ring in the corner that gets shorter, says when it is about to end, and is gone with it", async () => {
    for (const id of games) {
      const { lasts } = frontOf(id);
      const words = (await import(join(SITE, `src/games/${id}/words.mjs`))) as Record<"en" | "id", { lasts?: object }>;
      for (const own of [words.en, words.id]) expect([id, Object.keys(own.lasts ?? {})]).toEqual([id, lasts.map(({ name }) => name)]);
      let has: { name: string; left: number; ends: boolean } | undefined;
      const at = await openPage(globals, id, (game) => Object.assign(game, { lasting: () => has }));
      const ring = at.root.querySelector("[data-lasting]") as (El & { style: { getPropertyValue: (name: string) => string } }) | null;
      expect([id, Boolean(ring)]).toEqual([id, lasts.length > 0]);
      const seen = () => [ring!.hidden, ...lasts.filter(({ name }) => !ring!.querySelector(`[data-lasts="${name}"]`)!.hidden).map(({ name }) => name), ring!.style.getPropertyValue("--left"), ring!.hasAttribute("data-ends")];
      at.game.start();
      at.wait(1 / 60);
      if (!ring) continue;
      expect([id, ring.hidden]).toEqual([id, true]);
      for (const { name } of lasts) {
        for (const [left, ends] of [[1, false], [0.52, false], [0.1, true]] as const) {
          has = { name, left, ends };
          at.wait(1 / 60);
          expect([id, seen()]).toEqual([id, [false, name, left.toFixed(2), ends]]);
        }
      }
      has = undefined;
      at.wait(1 / 60);
      expect([id, ring.hidden]).toEqual([id, true]);
    }
  });

  test("what the cat threw last is in the ring, and stands still in a pause", async () => {
    const at = await openPage(globals, "air-cat");
    const { lasting } = at.played() as unknown as { lasting: () => { name: string; left: number; ends: boolean } | undefined };
    at.game.start();
    at.wait(1);
    expect(lasting()).toBeUndefined();
    // The first crate comes down to where it set off.
    for (let i = 0; i < 200 && !lasting(); i++) at.wait(0.1);
    expect(lasting()).toMatchObject({ name: "letter", ends: false });
    at.wait(1);
    const { left } = lasting()!;
    expect([left > 0.9, left < 1]).toEqual([true, true]);
    at.part("pause").click();
    at.wait(3);
    expect([at.state(), lasting()!.left]).toEqual(["paused", left]);
  });

  /** Of these it is counted how far a run came: the others go on for ever. */
  const HAS_AN_END = ["air-cat", "approve-or-deny"];

  test("the site's counter is told that a run began and how it ended, once each, and a game is played the same without it", async () => {
    for (const id of games) {
      const at = await openPage(globals, id);
      const told: Array<[string, Record<string, unknown>]> = [];
      Object.assign(at.window, { umami: { track: (what: string, about: Record<string, unknown>) => void told.push([what, about]) } });
      for (const run of [1, 2]) {
        at.game.start();
        at.wait(1);
        at.part("pause").click();
        at.part("resume").click();
        expect(told.splice(0)).toEqual([["game-start", { game: id, run, dared: false }]]);
        at.wait(60);
        expect(at.state()).toBe("over");
        const [over, ...more] = told.splice(0);
        expect(over).toEqual(["game-over", { game: id, run, won: false, score: Number(at.part("total").textContent), why: expect.stringMatching(/^[a-z]+$/), line: expect.stringMatching(/^[a-z]+$/), ...(HAS_AN_END.includes(id) && { far: expect.any(Number) }) }]);
        expect(more).toEqual([]);
      }
      // Blocked, or something else in its place.
      for (const umami of [undefined, {}, { track: () => { throw new Error("blocked"); } }]) {
        Object.assign(at.window, { umami });
        at.game.start();
        expect([id, at.state()]).toEqual([id, "riding"]);
        at.wait(60);
        expect([id, at.state()]).toEqual([id, "over"]);
      }
    }
  });

  test("somebody who came by a dare is counted as that", async () => {
    for (const [hash, dared] of [["#beat=55", true], ["#x", false]] as const) {
      const at = await openPage(globals, "air-cat", undefined, hash);
      const told: unknown[] = [];
      Object.assign(at.window, { umami: { track: (_: string, about: { dared: boolean }) => void told.push(about.dared) } });
      at.game.start();
      expect([hash, told]).toEqual([hash, [dared]]);
    }
  });

  /** Air Cat with a mouse, in a browser that holds one: `asks` counts how often it was asked to, `says` is its word on whether it does. */
  async function withMouse(says: { yes: boolean; fine?: boolean } = { yes: true }) {
    const spots: Array<[string, { id: number; x: number; y: number; mouse: boolean }]> = [];
    const at = await openPage(globals, "air-cat", (game) => {
      const { point } = game as { point: (...how: (typeof spots)[number]) => void };
      return { ...game, point: (...how: (typeof spots)[number]) => (spots.push(how), point(...how)) };
    });
    globals.borrow({ matchMedia: () => ({ matches: says.fine ?? true }) });
    const later: Array<() => void> = [];
    globals.borrow({ setTimeout: (what: () => void) => later.push(what), clearTimeout: (which: number | undefined) => void (which && (later[which - 1] = () => {})) });
    const doc = at.document as unknown as { pointerLockElement: El | null; exitPointerLock: () => void } & El;
    const changed = (on: El | null, what = "pointerlockchange") => {
      Object.defineProperty(doc, "pointerLockElement", { configurable: true, value: on });
      doc.dispatchEvent(new at.window.Event(what));
    };
    const stage = at.part("stage");
    let asks = 0;
    Object.assign(stage, { requestPointerLock: async () => (asks++, changed(says.yes ? stage : null, says.yes ? undefined : "pointerlockerror")) });
    doc.exitPointerLock = () => changed(null);
    const move = (movementX: number, movementY: number) => {
      for (const kind of ["pointermove", "mousemove"]) stage.dispatchEvent(Object.assign(new at.window.PointerEvent(kind, { bubbles: true, pointerType: "mouse", clientX: 5000, clientY: 5000 }), { movementX, movementY }));
    };
    return { ...at, move, spots, later, letGo: () => changed(null), isHeld: () => doc.pointerLockElement === stage, asks: () => asks };
  }

  test("a mouse that steers is held on the stage while it is played, and pulls the player along however far it goes", async () => {
    const at = await withMouse();
    expect([at.isHeld(), at.asks()]).toEqual([false, 0]);
    at.game.start();
    expect([at.state(), at.isHeld(), at.asks()]).toEqual(["riding", true, 1]);
    at.move(30, -12);
    at.move(4000, 5);
    // Told as a finger's way, and nothing of where the page thinks it is.
    expect(at.spots).toEqual([["down", { id: -1, x: 0, y: 0, mouse: false }], ["move", { id: -1, x: 30, y: -12, mouse: false }], ["move", { id: -1, x: 4030, y: -7, mouse: false }]]);
    // It is on none of the stage's buttons: its own does what the first of them does.
    at.wait(1 / 60);
    const bombs = at.count("bombs");
    at.press(at.part("stage"));
    at.wait(1 / 60);
    expect([at.count("bombs"), at.spots.length]).toEqual([bombs - 1, 3]);
  });

  test("Escape lets the mouse go and the game rests; whatever else ends the play lets it go too", async () => {
    const at = await withMouse();
    at.game.start();
    // The browser has that key for itself then, and says only that the mouse is free.
    at.letGo();
    expect(at.state()).toBe("paused");
    at.part("resume").click();
    expect([at.state(), at.isHeld()]).toEqual(["riding", true]);
    const ends: Record<string, () => void> = {
      "the key for a pause": () => void at.key("KeyP"),
      "another window": () => void at.window.dispatchEvent(new at.window.Event("blur")),
      "scrolled away": () => (at.seen(0.2), at.seen(1)),
    };
    for (const [how, end] of Object.entries(ends)) {
      end();
      expect([how, at.state(), at.isHeld()]).toEqual([how, "paused", false]);
      at.part("resume").click();
    }
    // Nobody steers: the card has a mouse to press it with.
    at.wait(60);
    expect([at.state(), at.isHeld()]).toEqual(["over", false]);
    at.part("again").click();
    expect([at.state(), at.isHeld()]).toEqual(["riding", true]);
  });

  test("a browser that does not hold it just after Escape is asked once more, and by a press on the stage", async () => {
    const says = { yes: false };
    const at = await withMouse(says);
    at.game.start();
    expect([at.state(), at.isHeld(), at.asks(), at.later.length]).toEqual(["riding", false, 1, 1]);
    // Once, and not for ever where it never will.
    at.later[0]!();
    expect([at.asks(), at.later.length]).toEqual([2, 1]);
    const bombs = at.count("bombs");
    says.yes = true;
    at.press(at.part("stage"));
    at.wait(1 / 60);
    expect([at.isHeld(), at.asks(), at.count("bombs")]).toEqual([true, 3, bombs]);
    // Paused meanwhile, it is left alone.
    at.key("KeyP");
    says.yes = false;
    at.part("resume").click();
    at.key("KeyP");
    at.later.at(-1)!();
    expect([at.state(), at.asks()]).toEqual(["paused", 4]);
  });

  test("a phone has no mouse to hold, and a game that is not steered lets it be", async () => {
    const phone = await withMouse({ yes: true, fine: false });
    phone.game.start();
    expect([phone.state(), phone.asks()]).toEqual(["riding", 0]);
    const at = await page();
    let asks = 0;
    globals.borrow({ matchMedia: () => ({ matches: true }) });
    Object.assign(at.part("stage"), { requestPointerLock: () => asks++ });
    at.game.start();
    at.tap();
    expect([at.state(), asks]).toEqual(["riding", 0]);
  });

  test("where a mouse steers the player, no arrow lies over it while it is played, and only then", () => {
    expect(read(STAGE)).toContain("data-steers={front.steers}");
    expect(read(STAGE).match(/[^\n]*\{\n {4}cursor: none;/g)).toEqual(["  .game[data-state='riding'][data-steers] .stage {\n    cursor: none;"]);
    expect(games.filter((id) => /\n {2}steers: true,/.test(read(`src/games/${id}/front.mjs`)))).toEqual(["air-cat"]);
  });

  /** What the component itself runs, until somebody plays. */
  const script = /<script>([\s\S]*?)<\/script>/.exec(read(STAGE))![1]!;
  const FETCH = "Promise.all([import('./stage.mjs'), games[`../../games/${root.dataset.game}/game.mjs`]!()])";
  /** What the page does by itself, with what it asks of others in its hand. */
  const run = (given: { bestScore: () => number; daredBy: () => number | null; bring: () => Promise<unknown>; addEventListener: (what: string, hear: () => void) => void }) => {
    const plain = ts.transpile(script.replace(/^\s*import .*$/gm, "").replace(/^\s*const games = import\.meta\.glob.*$/m, "").replace(FETCH, "bring()"), { target: ts.ScriptTarget.ESNext });
    new Function(...Object.keys(given), plain)(...Object.values(given));
  };

  test("the best score is in the corner before a run, where there is one, and is a new one when the browser brings the page back", async () => {
    const { root } = await page();
    root.innerHTML = '<p data-dared></p><p data-top><b data-best-score></b></p><button data-play><span data-play-says></span></button>';
    let kept = 0;
    const heard: Array<() => void> = [];
    run({ bestScore: () => kept, daredBy: () => null, bring: async () => [], addEventListener: (what, hear) => void (what === "pageshow" && heard.push(hear)) });
    const corner = () => [root.querySelector("[data-top]")!.hidden, root.querySelector("[data-best-score]")!.textContent];
    expect(corner()[0]).toBe(true);
    // Played on another page, and the browser's own way back: this one is there as it was left.
    kept = 148;
    for (const hear of heard) hear();
    expect(corner()).toEqual([false, "148"]);
  });

  test("where it does not come, Play is Play still, and what to do is said under it and read out", async () => {
    const both = (await import(join(SITE, "src/i18n/games.mjs"))) as Record<"en" | "id", Record<"play" | "loading" | "failed", string>>;
    for (const [words, reload] of [[both.en, "reload the page"], [both.id, "muat ulang"]] as const) {
      const { root } = await page();
      root.dataset.words = JSON.stringify(words);
      root.innerHTML = '<p data-dared></p><p data-top><b data-best-score></b></p><button data-play><span data-play-says></span></button><p class="how"></p><p class="how"></p><p data-live></p>';
      const asked: Array<(come: boolean) => Promise<void>> = [];
      let rides = 0;
      const bring = () =>
        new Promise((ok, no) => {
          asked.push(async (come) => {
            if (come) ok([{ openStage: async () => ({ start: () => rides++ }) }, { createGame: () => {} }]);
            else no(new TypeError("error loading dynamically imported module"));
            for (let i = 0; i < 9; i++) await null;
          });
        });
      run({ bestScore: () => 0, daredBy: () => null, bring, addEventListener: () => {} });
      const says = () => [root.dataset.state, ...["[data-play-says]", ".how", ".how + .how", "[data-live]"].map((found) => root.querySelector(found)!.textContent)];
      const play = () => root.querySelector("[data-play]")!.click();
      play();
      play();
      expect([asked.length, ...says()]).toEqual([1, "loading", words.loading, "", "", ""]);
      await asked[0]!(false);
      expect(says()).toEqual(["idle", words.play, words.failed, words.failed, words.failed]);
      expect(words.failed).toContain(reload);
      play();
      await asked[1]!(true);
      expect([asked.length, rides]).toEqual([2, 1]);
    }
  });

  test("its pictures stay decoded: a browser drops what it made of one that is not drawn for some seconds, and a run would stand still for the next", async () => {
    for (const id of games) {
      const at = await openPage(globals, id);
      const files = Object.entries(JSON.parse(at.root.dataset.files!) as Record<string, string>);
      expect([id, files.length > 2]).toEqual([id, true]);
      expect([id, Object.entries(at.given().pictures).map(([name, { kept }]) => [name, kept])]).toEqual([id, files]);
    }
  });

  test("it is fetched when somebody presses Play, and not before", () => {
    expect([...script.matchAll(/^\s*import (?!type ).* from '([^']+)'/gm)].map((line) => line[1])).toEqual(["../../games/shared/score.mjs"]);
    // The one way in is inside the button's own listener.
    const press = script.slice(script.indexOf("part('play').addEventListener('click'"));
    expect(press).toContain(`await ${FETCH}`);
    expect(script.split("stage.mjs")).toHaveLength(2);
    // A glob of modules is a list of ways to fetch each, and fetches none unless it says `eager`.
    expect([...script.matchAll(/import\.meta\.glob[^;]*;/g)].map(([glob]) => glob.replace(/<.*>/, ""))).toEqual(["import.meta.glob('../../games/*/game.mjs');"]);
    // Its pictures are addresses in an attribute; the one on the page is the cat that waits, fetched when it is near.
    expect([...read(STAGE).matchAll(/<img [^>]*>/g)].map((image) => [/src=\{([\w.]+)\}/.exec(image[0])![1], image[0].includes('loading="lazy"')])).toEqual([["picture.src", true]]);
  });

  test("as the site is built, what a game fetches later comes with what it is made of, and with nothing of what was not asked for", async () => {
    const { build } = (await import(createRequire(realpathSync(join(SITE, "node_modules/astro/package.json"))).resolve("vite"))) as { build: (how: object) => Promise<{ output: Chunk[] }> };
    const input = games.map((id) => join(SITE, "src/games", id, "game.mjs"));
    const { output } = await build({ root: SITE, configFile: false, logLevel: "silent", build: { write: false, rollupOptions: { input, preserveEntrySignatures: "strict" } } });
    const chunks = new Map(output.map((chunk) => [chunk.fileName, chunk]));
    /** A file, and all it cannot run without. */
    const whole = (file: string, found = new Set<string>()): Set<string> => {
      if (!found.has(file)) for (const more of (found.add(file), chunks.get(file)!.imports)) whole(more, found);
      return found;
    };
    let later = 0;
    for (const { code = "", fileName, dynamicImports = [] } of output) {
      const files = (/m\.f=\[([^\]]*)\]/.exec(code)?.[1]?.match(/[^",]+/g) ?? []) as string[];
      // What is asked for stands before the list of what comes along. Of two in one choice the build makes a single call, and that brings the files of one with either.
      const parts = code.split("__vite__mapDeps([");
      const calls = parts.slice(1).map((part, i) => ({ asked: [...parts[i]!.matchAll(/import\(.\.\/([^)]+?).\)/g)].map(([, file]) => `assets/${file}`), brings: part.slice(0, part.indexOf("]")).split(",").map((place) => files[Number(place)]!) }));
      expect([fileName, calls.map(({ asked }) => asked.join(" or ")).sort()]).toEqual([fileName, [...dynamicImports].sort()]);
      for (const { asked, brings } of calls) expect([asked, brings.filter((file) => !whole(asked[0]!).has(file))]).toEqual([asked, []]);
      later += calls.length;
    }
    // A picture to share in each of them, and the cards of one language or the other.
    expect(later).toBe(games.length + 2);
  });
});
