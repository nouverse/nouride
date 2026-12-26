/**
 * The edition beside a version is one badge on every page that says it, on the ground its picture on the License page
 * has: it was "(Pro)" under the name, "· Pro" at the menu's foot and on Home, and a grey badge on Update.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { answer, renderPage, RESPONSES, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const ok = (body: unknown) => ({ status: 200, body });
const UPDATE = RESPONSES["/update"] as { install: object };
const on = (edition: string) => ({ "/update": ok({ ...UPDATE, install: { ...UPDATE.install, edition } }), "/health": ok({ ...(WIRE["/health"] as object), edition }) });
/** The badges of a page, the menu's two among them: each one's word and its classes. */
const badges = (host: HTMLElement) => [...host.querySelectorAll("[data-edition-badge]")].map((one) => [one.textContent, one.getAttribute("class")] as const);
/** The menu's: under the name, and in Your box. */
const MENU = 2;

describe("the edition's badge", () => {
  for (const [edition, word, ground] of [["basic", "Community", "bg-lavender"], ["pro", "Pro", "bg-[var(--fill-primary)]"]] as const) {
    test(`${word}: the same one under the name, in Your box, on Home, on System and on Update`, async () => {
      answer(on(edition));
      const seen = new Set<string | null>();
      for (const [path, own] of [["/agents", 0], ["/", 1], ["/system", 1], ["/update", 1]] as const) {
        await renderPage(path, async (host) => {
          await eventually(() => badges(host).length === MENU + own, 3_000, `${MENU + own} badges on ${path}`);
          expect([path, ...badges(host).map(([said]) => said)]).toEqual([path, ...Array<string>(MENU + own).fill(word)]);
          for (const [, classes] of badges(host)) seen.add(classes);
          expect(host.textContent).not.toMatch(/\d( \(| · )(Pro|Community)/);
        });
      }
      expect(seen.size).toBe(1);
      expect([...seen][0]!.split(" ")).toEqual(expect.arrayContaining([ground, "text-[var(--fill-ink)]"]));
    });
  }

  test("an edition with no picture keeps its word on the plain ground", async () => {
    answer(on("router"));
    await renderPage("/agents", async (host) => {
      await eventually(() => badges(host).length === MENU, 3_000, "the menu's badges");
      expect(badges(host)[0]![0]).toBe("Router");
      expect(badges(host)[0]![1]).toContain("bg-base-300");
    });
  });

  test("a newer version is a dot beside it, whose word is for a screen reader: written out, it pushed the fold button out of the menu", async () => {
    const update = on("basic")["/update"].body as { check?: object };
    answer({ ...on("basic"), "/update": ok({ ...update, check: { ...update.check, latest: "0.9.9", newer: true } }) });
    await renderPage("/agents", async (host) => {
      await eventually(() => host.querySelector('[title="0.9.9 is available"]') !== null, 3_000, "the dot");
      const dot = host.querySelector('[title="0.9.9 is available"]')!;
      expect([...dot.querySelectorAll("span")].filter((one) => one.textContent).map((one) => [one.textContent, one.className])).toEqual([["update", "sr-only"]]);
    });
  });

  test("its ink reads at WCAG AA on both grounds, by day and at night", () => {
    const css = readFileSync(join(import.meta.dir, "../src/styles/main.css"), "utf8");
    const fills = (name: string) => [...css.matchAll(new RegExp(`--fill-${name}: #([0-9a-f]{6});`, "g"))].map((m) => m[1]!);
    const light = (hex: string) => {
      const [r, g, b] = [0, 2, 4].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ink = fills("ink");
    expect(ink).toHaveLength(2);
    for (const ground of ["lavender", "primary"]) {
      expect(fills(ground)).toHaveLength(2);
      fills(ground).forEach((fill, theme) => expect((light(fill) + 0.05) / (light(ink[theme]!) + 0.05)).toBeGreaterThan(4.5));
    }
  });
});
