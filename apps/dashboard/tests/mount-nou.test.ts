/**
 * NOU beside Pro's price on the License page: a press opens what it is and what it costs, under it from a tablet's
 * width up and in a sheet on a phone. The price itself is `mount-license.test.ts`'s, and what NOU comes to in money is
 * `license-words.test.ts`'s.
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { LicenseEdition, LicenseStatus } from "@nouride/wire";
import { answer, dom, renderPage, useMountHarness } from "./mount-harness.ts";
import { STATES } from "./license-states.ts";
import { eventually } from "./wait.ts";

useMountHarness();
afterEach(() => dom.happyDOM.setViewport({ width: 1024, height: 768 }));

const said = (element: Element | null | undefined) => (element?.textContent ?? "").replace(/\s+/g, " ").trim();
const event = (kind: "keydown" | "pointerdown", target: EventTarget) =>
  target.dispatchEvent((kind === "keydown" ? new dom.KeyboardEvent(kind, { key: "Escape", bubbles: true }) : new dom.Event(kind, { bubbles: true })) as unknown as Event);

/** The page as it is answered so, with the ways to its panel. */
async function page(status: LicenseStatus, look: (at: ReturnType<typeof panelOf>, host: HTMLElement) => Promise<void> | void): Promise<void> {
  answer({ "/license": { status: 200, body: status } });
  await renderPage("/license", async (host) => {
    await eventually(() => host.querySelector('main [data-edition="pro"]') !== null, 3_000, "the page's cards");
    await look(panelOf(host), host);
  });
}

function panelOf(host: HTMLElement) {
  const body = host.ownerDocument.body;
  const button = () => host.querySelector<HTMLButtonElement>('main [data-edition="pro"] button[aria-label="NOU: what is it?"]');
  const panel = () => body.querySelector<HTMLElement>('[role="dialog"][aria-label="What is NOU?"]');
  const words = () => panel()?.querySelector("dl")?.parentElement ?? null;
  return {
    body,
    button,
    panel,
    words,
    open: async () => {
      button()!.click();
      await eventually(() => words() !== null, 3_000, "what NOU is");
    },
    gone: () => eventually(() => words() === null, 3_000, "the panel closed"),
  };
}

describe("what NOU is", () => {
  test("is a press on it away, whole: what it is, what ten cost in each currency, and where Nouverse tells more", () =>
    page(STATES.community, async ({ button, panel, words, open }) => {
      expect([said(button()), button()!.getAttribute("aria-haspopup"), button()!.getAttribute("aria-expanded"), panel()]).toEqual(["NOU", "dialog", "false", null]);
      await open();
      expect(button()!.getAttribute("aria-expanded")).toBe("true");
      expect([...words()!.children].map(said)).toEqual([
        "What is NOU?",
        "NOU is Nouverse's credit. You top it up at Nouverse, then pay with it for anything there.",
        "10 NOU costs",
        "US dollar$1Indonesian rupiahRp10.000",
        "We use regional pricing. The rupiah price is set for Indonesia and does not follow the exchange rate.",
        "Credits you buy do not expire while your account is active. A payment fee may be added at checkout.",
        "More about NOU",
      ]);
      expect([...words()!.querySelectorAll("dl > div")].map((row) => [said(row.querySelector("dt")), said(row.querySelector("dd"))])).toEqual([["US dollar", "$1"], ["Indonesian rupiah", "Rp10.000"]]);
      const more = words()!.querySelector("a")!;
      expect([more.href, more.target, more.rel]).toEqual(["https://www.nouverse.com/credits", "_blank", "noreferrer"]);
      // Under what was pressed, and no phone's sheet.
      expect(panel()!.querySelector("[data-sheet-grab]")).toBeNull();
    }));

  test("closes by Escape, by a press outside it and by the same press again, and the focus is back on it", () =>
    page(STATES.community, async ({ body, button, words, open, gone }, host) => {
      await open();
      event("keydown", host.ownerDocument);
      await gone();
      await eventually(() => host.ownerDocument.activeElement === button(), 2_000, "the focus back on NOU");
      await open();
      // A press in it is not one outside.
      event("pointerdown", words()!);
      expect(button()!.getAttribute("aria-expanded")).toBe("true");
      event("pointerdown", body);
      await gone();
      await open();
      button()!.click();
      await gone();
      expect(button()!.getAttribute("aria-expanded")).toBe("false");
    }));

  test("on a phone it is a sheet, named by its head and closed by it", async () => {
    dom.happyDOM.setViewport({ width: 390, height: 844 });
    await page(STATES.community, async ({ panel, words, open, gone }) => {
      await open();
      expect(panel()!.querySelector("[data-sheet-grab]")).not.toBeNull();
      // Its head says what it is, so its own words do not say it twice.
      expect(words()!.querySelector("h2")!.className).toContain("max-md:hidden");
      panel()!.querySelector<HTMLButtonElement>('button[aria-label="Close What is NOU?"]')!.click();
      await gone();
    });
  });

  test("is there where there is a price in it, the Vault's or one that was kept, and nowhere else", async () => {
    const free = { ...STATES.community, pro: { from: "vault", edition: { ...(STATES.community.pro as { edition: LicenseEdition }).edition, price: null } } } satisfies LicenseStatus;
    const priced: [string, LicenseStatus, boolean][] = [
      ["the Vault's price", STATES.community, true],
      ["on Pro itself", STATES.licensed, true],
      ["a price that was kept", STATES.unreachableNow, true],
      ["the release's own copy", STATES.unreachable, false],
      ["an answer that could not be read, and none kept", STATES.unreadable, false],
      ["Pro not on sale", STATES.notOnSale, false],
      ["Pro not on sale when the Vault was last read", STATES.notOnSaleAndUnreachable, false],
      ["Pro for nothing", free, false],
    ];
    for (const [what, status, there] of priced) await page(status, ({ button }) => expect({ what, there: button() !== null }).toEqual({ what, there }));
  });
});
