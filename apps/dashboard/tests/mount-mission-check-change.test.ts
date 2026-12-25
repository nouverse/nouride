/**
 * A check its agent wants another put in place of, on the mission's page: why, the two commands, and a yes or a no that
 * is the reader's own. Answered, it is in the history as what it was, and what decides the mission is done says which
 * check took the place of which, and who agreed.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { answer, dom, recordPosts, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();
afterEach(() => {
  dom.happyDOM.setViewport({ width: 1024, height: 768 });
});

const PAGE = "/missions/msn_1";
const T = 1_760_000_000_000;
const ok = (body: unknown) => ({ status: 200, body });
const shown = WIRE[PAGE] as { mission: Record<string, unknown> };
const record = (mission: Record<string, unknown> = {}) => ({ [PAGE]: ok({ ...shown, mission: { ...shown.mission, ...mission } }) });
const OLD = "curl -sf https://shop.test/pro";
const NEW = "curl -sf https://shop.test/shop/nouride-pro";
const WANTED = { question: "The old one tests the wrong page, so it can never pass.\n\nThe product is under **/shop**.", options: ["Agree", "Refuse"], at: T + 5, asked: "meanwhile", check: { old: OLD, new: NEW } };
const AGREED = { ...WANTED, answer: "Agree", answeredAt: T + 60, by: "Gading", mine: true, read: 2, check: { old: OLD, new: NEW, agreed: true } };

const one = <E extends HTMLElement = HTMLElement>(host: ParentNode, selector: string) => host.querySelector<E>(selector);
const all = (host: ParentNode, selector: string) => [...host.querySelectorAll<HTMLElement>(selector)];
const text = (host: ParentNode, selector: string) => one(host, selector)?.textContent ?? "";
const drawn = (host: HTMLElement) => eventually(() => one(host, "main h1") !== null && one(host, '[role="tab"]') !== null, 3_000, "the page");
const buttonsIn = (host: HTMLElement, selector: string) => all(host, `${selector} button`).map((button) => (button.textContent ?? "").trim());

describe("a check its agent wants replaced", () => {
  test("is a yes that waits, on top of Follow-up: why, both commands whole, and no box to answer in words", async () => {
    answer(record({ checks: [OLD], answers: [WANTED] }));
    const seen = { ask: "", checks: "", bold: "", buttons: [] as string[], kind: "", typed: true, badge: "", history: "" };
    await renderPage(PAGE, async (host) => {
      await drawn(host);
      await eventually(() => one(host, "[data-ask]") !== null, 3_000, "its card");
      seen.ask = text(host, "[data-ask]");
      seen.checks = text(host, "[data-ask] [data-two-checks]");
      seen.bold = text(host, "[data-ask] strong");
      seen.buttons = buttonsIn(host, "[data-ask]");
      seen.kind = one(host, "[data-ask]")?.dataset.ask ?? "";
      seen.typed = one(host, "[data-ask] textarea") !== null;
      seen.badge = text(host, "main header");
      seen.history = text(host, "[data-history]");
    });
    expect(seen.ask).toContain("Nouva wants to replace a check");
    expect(seen.ask).toContain("The old one tests the wrong page, so it can never pass.");
    expect(seen.bold).toBe("/shop");
    expect(seen.checks).toBe(`old${OLD}new${NEW}`);
    expect(seen.buttons).toEqual(["Refuse", "Agree"]);
    expect([seen.kind, seen.typed]).toEqual(["yes", false]);
    expect(seen.badge).toContain("Working · needs a yes");
    expect(seen.history).not.toContain("wrong page");
  });

  test("each press sends its own word for that question; it is then in the history as what it was, with who said it", async () => {
    const sent: unknown[] = [];
    const past: string[] = [];
    for (const [press, after] of [["Agree", AGREED], ["Refuse", { ...AGREED, answer: "Refuse", check: { old: OLD, new: NEW, agreed: false } }]] as const) {
      answer(record({ checks: [OLD], answers: [WANTED] }));
      await renderPage(PAGE, async (host) => {
        await drawn(host);
        await eventually(() => one(host, "[data-ask]") !== null, 3_000, "its card");
        const posts = recordPosts({ [`${PAGE}/answer`]: ok({ mission: shown.mission, plain: "Answered. It reads this before its next step." }) });
        answer(record({ checks: [press === "Agree" ? NEW : OLD], answers: [after] }));
        const go = all(host, "[data-ask] button").find((button) => button.textContent?.trim() === press)!;
        go.click();
        await eventually(() => one(host, "[data-ask]") === null && one(host, "[data-history] > li") !== null, 3_000, "in the history");
        posts.restore();
        sent.push(...posts.posts.map(({ body }) => body));
        const line = one(host, "[data-history] > li")!;
        [...line.querySelectorAll("button")].find((button) => button.textContent === "Show the two checks")!.click();
        await eventually(() => one(line, "[data-two-checks]") !== null, 2_000, "the two checks");
        past.push(line.textContent ?? "");
      });
    }
    expect(sent).toEqual([{ text: "Agree", question: T + 5 }, { text: "Refuse", question: T + 5 }]);
    for (const line of past) {
      expect(line).toContain("Nouva wanted to replace a check");
      expect(line).toContain(OLD);
      expect(line).toContain("You answered · Nouva has read it");
      // Its two answers are its card's buttons, not options it offered.
      expect(line).not.toContain("A) Agree");
    }
    expect(past.map((line) => /(Agreed|Refused)/.exec(line)?.[1])).toEqual(["Agreed", "Refused"]);
  });

  test("the line on Progress says what it wants and leads to its card, which takes the focus and not one of its buttons", async () => {
    answer(record({ checks: [OLD], answers: [WANTED] }));
    const seen = { strip: "", focused: "" };
    await renderPage(`${PAGE}?tab=progress`, async (host) => {
      await drawn(host);
      await eventually(() => one(host, "[data-strip]") !== null, 3_000, "the line");
      seen.strip = text(host, "[data-strip]");
      one(host, "[data-strip]")!.click();
      await eventually(() => host.ownerDocument.activeElement?.hasAttribute("data-ask") === true, 3_000, "the card in focus");
      seen.focused = (host.ownerDocument.activeElement as HTMLElement).dataset.ask ?? "";
    });
    expect(seen.strip).toBe("Nouva wants to replace a check. The old one tests the wrong page, so it can never pass.Look");
    expect(seen.focused).toBe("yes");
  });

  test("what decides it is done names the check each took the place of, and whose yes that was; one refused is in no list", async () => {
    const refused = { ...WANTED, at: T + 1, answer: "Refuse", answeredAt: T + 2, by: "Rina", check: { old: OLD, new: "true", agreed: false } };
    answer(record({ checks: ["bun test", NEW], reviewOn: false, answers: [refused, { ...AGREED, mine: undefined, by: "Rina" }] }));
    let lines: string[] = [];
    const header = (host: HTMLElement) => all(host, "[data-details] button[aria-expanded]").find((button) => button.textContent?.startsWith("Done when"));
    await renderPage(`${PAGE}?tab=details`, async (host) => {
      await drawn(host);
      await eventually(() => header(host) !== undefined, 3_000, "the card");
      header(host)!.click();
      await eventually(() => one(host, "[data-done-when]") !== null, 3_000, "open");
      lines = all(host, "[data-done-when] li").map((li) => (li.textContent ?? "").replace(/\s+/g, " ").trim());
    });
    expect(lines[0]).toBe("bun test");
    expect(lines[1]).toStartWith(`${NEW}In place of ${OLD}. Rina agreed `);
    expect(lines).toHaveLength(2);
  });
});
