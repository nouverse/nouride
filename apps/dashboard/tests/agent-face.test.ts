/**
 * An agent's face: its cat's head and shoulders, one crop drawn by one component.
 *
 * The avatar showed the whole cat shrunk into its tile, and a job's row had drawn one of its own beside it, so a change to
 * the avatar would have left that row as it was. `AgentAvatar` is the only thing that draws a face now, at a size picked
 * by name: a cat drawn anywhere else is listed here with what it shows, which is the moment to ask whether it is a face.
 */

import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { compose, type Grid } from "@/commons/cat/compose";
import { FACE, faceGrid, paintFitted } from "@/commons/cat/face";
import type { Look } from "@/commons/cat/look";
import type { BackgroundJob } from "@nouride/wire";
import { painted, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

const NIX: Look = { fur: "ginger", pattern: "tabby", outfit: "tee", outfitColor: "charcoal", hat: "headphones", accessory: "sunglasses", eyes: "round" };
const NEXA: Look = { ...NIX, fur: "brown", hat: "beret", accessory: "glasses" };

const picture = (size: number) => ({ width: size, height: size, data: new Uint8ClampedArray(size * size * 4) }) as unknown as ImageData;
const pixel = (image: ImageData, x: number, y: number) => [...image.data.slice((y * image.width + x) * 4, (y * image.width + x) * 4 + 4)];
const rgb = (color: string) => [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16));

describe("the face of a cat", () => {
  test("is 22 by 22 of the whole cat's 32 by 32, from its third column and its second row, whatever it wears", () => {
    expect(FACE).toEqual({ x: 2, y: 1, size: 22 });
    for (const look of [NIX, NEXA]) {
      const whole = compose(look, "stand");
      const face = faceGrid(look);
      expect([face.length, ...new Set(face.map((row) => row.length))]).toEqual([22, 22]);
      expect(face.map((row, y) => row.map((color, x) => color === whole[y + 1]![x + 2]))).toEqual(face.map((row) => row.map(() => true)));
    }
  });

  test("has every one of the cat's pixels as wide as the next, at every tile and on every screen", () => {
    // The tiles, on a screen of one, one and a half, two and three pixels to one.
    for (const size of [24, 32, 40, 44, 56].flatMap((tile) => [1, 1.5, 2, 3].map((ratio) => tile * ratio))) {
      const widths = Array.from({ length: FACE.size }, (_, column) => {
        const only: Grid = Array.from({ length: FACE.size }, () => Array.from({ length: FACE.size }, (_, x) => (x === column ? "#ffffff" : null)));
        const image = picture(size);
        paintFitted(image, only);
        return Array.from({ length: size }, (_, x) => pixel(image, x, size >> 1)[3]!).reduce((sum, alpha) => sum + alpha / 255, 0);
      });
      for (const width of widths) expect({ size, width: Math.abs(width - size / FACE.size) < 0.01 }).toEqual({ size, width: true });
    }
  });

  test("keeps the cat's own colours: a pixel inside one of its squares is that colour, one where two meet is both, and one with nothing is clear", () => {
    const image = picture(3);
    paintFitted(image, [
      ["#102030", "#304050"],
      [null, "#304050"],
    ]);
    expect([pixel(image, 0, 0), pixel(image, 1, 0), pixel(image, 2, 0)]).toEqual([[16, 32, 48, 255], [32, 48, 64, 255], [48, 64, 80, 255]]);
    // Half over nothing is that colour, half as strong, and never darkened by what is not there.
    expect([pixel(image, 0, 2), pixel(image, 1, 2), pixel(image, 0, 1)]).toEqual([[0, 0, 0, 0], [48, 64, 80, 128], [16, 32, 48, 128]]);
  });

  test("on a picture its squares go into a whole number of times, each is a square of its colour and nothing else", () => {
    const [size, square] = [FACE.size * 30, 30];
    const image = picture(size);
    const face = faceGrid(NIX);
    paintFitted(image, face);
    const wrong: string[] = [];
    face.forEach((row, y) =>
      row.forEach((color, x) => {
        for (const [dx, dy] of [[0, 0], [square - 1, 0], [0, square - 1], [square - 1, square - 1]] as const) {
          const is = pixel(image, x * square + dx, y * square + dy).join();
          if (is !== (color ? [...rgb(color), 255] : [0, 0, 0, 0]).join()) wrong.push(`${x},${y}: ${is}`);
        }
      }),
    );
    expect(wrong).toEqual([]);
  });
});

describe("AgentAvatar", () => {
  useMountHarness();

  async function draw(element: (react: typeof import("react")) => import("react").ReactElement) {
    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    root.render(element(React));
    await eventually(() => host.firstElementChild !== null, 2_000, "what was drawn");
    return { host, redraw: (next: (react: typeof import("react")) => import("react").ReactElement) => root.render(next(React)), done: () => (root.unmount(), host.remove()) };
  }

  /** What the canvas was last given to show. */
  const shown = () => painted.filter((call) => call.method === "drawImage").at(-1)?.args[0] as HTMLCanvasElement | undefined;

  test("draws the face for the very pixels it stands on, again when its cat changes and when the screen or the zoom does", async () => {
    const { AgentAvatar } = await import("@/commons/components/agents/AgentAvatar");
    const { faceSprite } = await import("@/commons/cat/sprite");
    const real = { matchMedia: window.matchMedia, ratio: Object.getOwnPropertyDescriptor(window, "devicePixelRatio") };
    const asked: { query: string; over?: () => void }[] = [];
    const screen = (ratio: number) => Object.defineProperty(window, "devicePixelRatio", { value: ratio, configurable: true });
    Object.assign(window, {
      matchMedia: (query: string) => {
        const one: (typeof asked)[number] = { query };
        asked.push(one);
        return { matches: true, addEventListener: (_: string, tell: () => void) => (one.over = tell), removeEventListener: () => delete one.over };
      },
    });
    screen(1);
    const one = await draw(({ createElement }) => createElement(AgentAvatar, { look: NIX, name: "Nix", size: "sm" }));
    try {
      const canvas = one.host.querySelector("canvas")!;
      const width = () => canvas.getAttribute("width");
      expect({ width: width(), is: shown() === faceSprite(NIX, 40) }).toEqual({ width: "40", is: true });
      expect([canvas.getAttribute("role"), canvas.getAttribute("aria-label")]).toEqual(["img", "Nix"]);

      one.redraw(({ createElement }) => createElement(AgentAvatar, { look: NEXA, name: "Nexa", size: "sm" }));
      await eventually(() => shown() === faceSprite(NEXA, 40), 2_000, "the other cat");
      // On a canvas wiped first: what one cat wears would show around the next.
      expect(painted.slice(-2).map((call) => call.method)).toEqual(["clearRect", "drawImage"]);

      const listening = () => asked.filter((query) => query.over).map((query) => query.query);
      expect(listening()).toEqual(["(resolution: 1dppx)"]);
      screen(1.5);
      asked.find((query) => query.over)!.over!();
      await eventually(() => width() === "60" && shown() === faceSprite(NEXA, 60), 2_000, "the face for the new screen");
      // And it listens for the next change, on the ratio there is now.
      expect(listening()).toEqual(["(resolution: 1.5dppx)"]);
      one.done();
      await eventually(() => listening().length === 0, 2_000, "nobody listening");
    } finally {
      one.done();
      window.matchMedia = real.matchMedia;
      if (real.ratio) Object.defineProperty(window, "devicePixelRatio", real.ratio);
      else Reflect.deleteProperty(window, "devicePixelRatio");
    }
  });

  test("beside its agent's name it is a picture nobody needs read out", async () => {
    const { AgentAvatar } = await import("@/commons/components/agents/AgentAvatar");
    const one = await draw(({ createElement }) => createElement(AgentAvatar, { look: NIX, name: "" }));
    const canvas = one.host.querySelector("canvas")!;
    expect([canvas.getAttribute("role"), canvas.getAttribute("aria-label"), canvas.getAttribute("aria-hidden")]).toEqual([null, null, "true"]);
    one.done();
  });

  test("a helper's row has the same face, on its agent's own colour; a command a terminal, an agent that is gone its initial", async () => {
    const { JobFace } = await import("@/modules/jobs/components/JobParts");
    const { faceSprite } = await import("@/commons/cat/sprite");
    const ask = (agentId: string) => ({ id: "job_1", kind: "ask", agentId, askedBy: "nouva" }) as unknown as BackgroundJob;
    const row = (job: BackgroundJob, face: { name: string; look?: Look; tint?: string }) => draw(({ createElement }) => createElement(JobFace, { job, faceOf: () => face }));

    const own = { name: "Nix", look: NIX, tint: "#e5a03c" };
    const nix = await row(ask("nix"), own);
    expect(shown() === faceSprite(NIX, 40)).toBe(true);
    nix.done();
    // Read as it is sent: happy-dom drops a colour it cannot mix.
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    expect(renderToStaticMarkup(createElement(JobFace, { job: ask("nix"), faceOf: () => own }))).toContain("background:color-mix(in oklab, #e5a03c 24%, transparent)");
    const gone = await row(ask("nash"), { name: "nash" });
    expect([gone.host.textContent, gone.host.querySelector("canvas")]).toEqual(["N", null]);
    gone.done();
    const command = await row({ id: "job_2", kind: "command", agentId: "nix" } as unknown as BackgroundJob, { name: "Nix", look: NIX });
    expect([command.host.querySelector("[data-face]")!.getAttribute("data-face"), command.host.querySelector("svg") !== null, command.host.querySelector("canvas")]).toEqual(["command", true, null]);
    command.done();
  });
});

const SRC = join(import.meta.dir, "..", "src");
const sources = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? sources(join(folder, entry.name)) : /\.tsx?$/.test(entry.name) ? [join(folder, entry.name)] : []));
const files = sources(SRC).map((file) => ({ name: relative(SRC, file), text: readFileSync(file, "utf8") }));

/** Whoever takes a cat's drawing, and what it shows of it. A cat's `look` is words, and anyone's to read. */
const DRAWS_A_CAT: Record<string, string> = {
  "commons/cat/CatPortrait.tsx": "the whole cat, large",
  "commons/cat/compose.ts": "the cat as a grid of colours",
  "commons/cat/face.ts": "the crop that is its face",
  "commons/cat/picture.ts": "the face again, on a ground of its own: what its bot is given in a chat app",
  "commons/cat/sprite.ts": "both as pictures, kept",
  "commons/components/agents/AgentAvatar.tsx": "the face, everywhere one is shown",
  "commons/components/chat/EmptyState.tsx": "the whole cat, greeting whoever opens an empty chat",
  "commons/office/lib/scene.ts": "the whole cat, at work in the Office",
  "commons/office/lib/sprites.ts": "no cat: the furniture, painted the same way",
  "modules/agents/components/BotPicture.tsx": "the picture its bot is given, as the chat app shows one",
  "modules/agents/components/BotProfileForm.tsx": "the same picture as a file, sent to the bot",
  "modules/agents/look.page.tsx": "the whole cat, on the tab that dresses it",
};

describe("no page draws a face by itself", () => {
  test("a cat's drawing is taken by the avatar and by the few places that show the whole cat, and by nobody else", () => {
    const takes = files.filter(({ text }) => /(?:from|import\()\s*["'](?:@\/commons\/cat|\.|\.\.\/cat|\.\.\/\.\.\/cat)\/(?:art|compose|face|picture|sprite|CatPortrait)["']/.test(text)).map(({ name }) => name);
    expect(takes.sort()).toEqual(Object.keys(DRAWS_A_CAT).sort());
  });

  test("an avatar's size is one of its own names: nobody sizes, scales, pads or places the cat in it from outside", () => {
    const uses = files.flatMap(({ name, text }) => [...text.matchAll(/<AgentAvatar\b[\s\S]*?\/>/g)].map(([tag]) => ({ name, tag })));
    expect(uses.length).toBeGreaterThan(20);
    const reshaped = uses.flatMap(({ name, tag }) => {
      const classes = (tag.match(/className=(?:"[^"]*"|\{[\s\S]*\})/)?.[0] ?? "").split(/[\s"'`{}]+/);
      return classes.filter((one) => /^(?:[\w-]+:)*-?(?:size|[wh]|m(?:in|ax)-[wh]|p[xytrbl]?|scale(?:-[xy])?|translate-[xy]|object|aspect|zoom|overflow)-/.test(one) || one.includes("[&")).map((one) => `${name}: ${one}`);
    });
    expect(reshaped).toEqual([]);
  });
});
