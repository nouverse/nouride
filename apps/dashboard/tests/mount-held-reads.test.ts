/**
 * Every page, drawn, and then every read under it failing at once, as a restart or a cut line does: what was on the
 * page is still there. A page that drew the error in place of what it held took a half-written form with it.
 */

import { expect, test } from "bun:test";
import { rendersSettled } from "./borrowed-globals.ts";
import { PAGES, renderPage, useMountHarness } from "./mount-harness.ts";

useMountHarness();

/** What the page says and holds, each element's own words and each field once. */
function drawn(host: HTMLElement): string[] {
  const own = (element: Element) => [...element.childNodes].filter((node) => node.nodeType === 3).map((node) => node.textContent ?? "").join(" ").replace(/\s+/g, " ").trim();
  const words = [...host.querySelectorAll("main *")].map(own).filter((text) => text !== "");
  const fields = [...host.querySelectorAll("main input, main textarea, main select")].map((field) => `field ${field.getAttribute("aria-label") ?? field.id}`);
  return [...new Set([...words, ...fields])];
}

/** The pages where a read that fails is the page's own news. */
const NEWS: Record<string, string> = {
  home: "says that Nouride is not answering",
  login: "somebody signed in lands on home",
  box: "a machine that is no Box answered 404: nothing was held",
};

for (const [name, path] of PAGES.filter(([one]) => !(one in NEWS))) {
  test(`${name}: what was drawn stays when its reads fail`, async () => {
    const seen = { before: [] as string[], after: [] as string[], asked: 0 };
    await renderPage(path, async (host, app) => {
      seen.before = drawn(host);
      const real = globalThis.fetch;
      globalThis.fetch = (async () => {
        seen.asked += 1;
        return new Response(JSON.stringify({ error: "bad gateway" }), { status: 502, headers: { "content-type": "application/json" } });
      }) as unknown as typeof fetch;
      try {
        await app.queryClient.refetchQueries({ type: "active" });
        await rendersSettled();
        seen.after = drawn(host);
      } finally {
        globalThis.fetch = real;
      }
    });
    expect(seen.asked).toBeGreaterThan(0);
    expect(seen.before.filter((one) => !seen.after.includes(one))).toEqual([]);
  });
}
