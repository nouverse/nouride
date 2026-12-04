/**
 * The line above Memory's tabs (`summary.tsx`): each part that has a place is the way to it.
 *
 * "semantic search off" said a thing was off; where it is turned on was the Settings tab and a scroll down it. On or
 * off, the words lead to their card now, and so do the pass's: what the last one filed, when the next one runs, what
 * waits in Proposals.
 */

import { describe, expect, test } from "bun:test";
import { answer, dom, renderPage, RESPONSES, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

type Settings = { semantic: { enabled: boolean } } & Record<string, unknown>;
const settings = (semantic: boolean) => {
  const base = RESPONSES["/memory/settings"] as Settings;
  return { status: 200, body: { ...base, pass: true, semantic: { ...base.semantic, enabled: semantic } } };
};
/** A night's pass behind it: what the strip's first part is about. */
const status = () => {
  const base = RESPONSES["/memory/status"] as { pass?: Record<string, unknown> } & Record<string, unknown>;
  return { status: 200, body: { ...base, pass: { ...(base.pass ?? {}), enabled: true, running: false, at: "01:00", timeZone: "UTC", lastRun: { startedAt: 1_764_550_800_000, finishedAt: 1_764_551_040_000, filed: 14, failed: 0, scheduled: true } } } };
};
const strip = (host: HTMLElement) => host.querySelector<HTMLElement>('[role="status"]')!;
/** The strip's parts: their words, and where one leads when it is a link. */
const parts = (host: HTMLElement) =>
  [...strip(host).querySelectorAll(":scope > span.text-base-content\\/65")].map((part) => {
    const link = part.querySelector("a");
    return `${(link ?? part).textContent!.replace(/^·\s*/, "").trim()} → ${link?.getAttribute("href") ?? "nowhere"}`;
  });

describe("the line above Memory's tabs", () => {
  test("search by meaning is the way to its card whether it is on or off, and the pass's words to theirs", async () => {
    for (const on of [true, false]) {
      answer({ "/memory/settings": settings(on), "/memory/status": status(), "/memory/proposals": { status: 200, body: { proposals: [{ id: "p1", kind: "fact", subject: "raka", text: "Likes tea.", episode: "e1", createdAt: 1 }] } } });
      let seen: string[] = [];
      await renderPage("/memories", async (host) => {
        await eventually(() => strip(host)?.textContent?.includes("semantic search") === true, 3_000, "the strip");
        await eventually(() => strip(host).textContent!.includes("in Proposals"), 3_000, "what waits");
        seen = parts(host);
      });
      const meaning = seen.find((part) => part.startsWith("semantic search"));
      expect({ on, meaning }).toEqual({ on, meaning: `semantic search ${on ? "on" : "off"} → /dashboard/memories?tab=settings#semantic-search` });
      expect(seen.find((part) => part.startsWith("next pass"))).toEndWith("→ /dashboard/memories?tab=settings#nightly-pass");
      expect(seen.find((part) => part.includes("in Proposals"))).toEndWith("→ /dashboard/memories?tab=proposals");
      // What the last pass filed is the Timeline.
      expect(seen.find((part) => part.startsWith("last pass"))).toMatch(/: 14 filed → \/dashboard\/memories\?tab=timeline$/);
    }
  });

  test("an install that has had no pass yet says so, and that part leads nowhere", async () => {
    answer({ "/memory/settings": settings(true) });
    let seen: string[] = [];
    await renderPage("/memories", async (host) => {
      await eventually(() => strip(host)?.textContent?.includes("semantic search") === true, 3_000, "the strip");
      seen = parts(host);
    });
    expect(seen[0]).toBe("no pass yet → nowhere");
  });

  test("with the pass off, the line that says so leads to its switch", async () => {
    const base = RESPONSES["/memory/settings"] as Settings;
    answer({ "/memory/settings": { status: 200, body: { ...base, pass: false } } });
    let said = "";
    let leads: string | null = null;
    await renderPage("/memories", async (host) => {
      await eventually(() => strip(host)?.textContent?.includes("nightly pass is off") === true, 3_000, "the line");
      said = strip(host).textContent!.replace(/\s+/g, " ").trim();
      leads = strip(host).querySelector("a")?.getAttribute("href") ?? null;
    });
    expect(said).toBe("The nightly pass is off, so nothing new is saved. Turn it on in Settings.");
    expect(leads as string | null).toBe("/dashboard/memories?tab=settings#nightly-pass");
  });

  test("pressed, it opens Settings and stands the page at that card", async () => {
    answer({ "/memory/settings": settings(false) });
    const stoodAt: string[] = [];
    const proto = (dom as unknown as { HTMLElement: { prototype: { scrollIntoView?: (this: HTMLElement) => void } } }).HTMLElement.prototype;
    const real = proto.scrollIntoView;
    proto.scrollIntoView = function (this: HTMLElement) {
      stoodAt.push(this.id);
    };
    try {
      await renderPage("/memories", async (host, app) => {
        await eventually(() => strip(host)?.textContent?.includes("semantic search off") === true, 3_000, "the strip");
        const selected = () => [...host.querySelectorAll('[role="tab"][aria-selected="true"]')].map((tab) => tab.textContent!.trim()).find((label) => ["Knowledge", "Timeline", "Proposals", "Settings"].includes(label));
        expect(selected()).toBe("Knowledge");
        [...strip(host).querySelectorAll("a")].find((link) => link.textContent === "semantic search off")!.click();
        await eventually(() => selected() === "Settings" && stoodAt.includes("semantic-search"), 3_000, "Settings, at its Semantic search card");
        expect(app.search()).toEqual({ tab: "settings" });
        // The card is there under that id, with its own heading: the place the words named.
        expect(host.querySelector("#semantic-search")?.textContent).toContain("Semantic search");
        // And the pass's: the same tab, its other card.
        [...strip(host).querySelectorAll("a")].find((link) => link.textContent?.startsWith("next pass"))!.click();
        await eventually(() => stoodAt.includes("nightly-pass"), 3_000, "Settings, at its Nightly pass card");
        expect(host.querySelector("#nightly-pass")?.textContent).toContain("Nightly pass");
        // A card's anchor holds that card alone. It held the Helper model card too, and the tab's spacing, which is
        // between its own children, left the two touching.
        for (const id of ["nightly-pass", "semantic-search"]) {
          const anchor = host.querySelector(`#${id}`)!;
          expect([...anchor.children].map((child) => child.tagName)).toEqual(["SECTION"]);
          expect(anchor.parentElement!.querySelectorAll(":scope > section").length).toBeGreaterThan(0);
        }
      });
    } finally {
      if (real) proto.scrollIntoView = real;
      else delete proto.scrollIntoView;
    }
  });
});
