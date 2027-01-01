/**
 * Memory's Settings tab holds what a person changed until they save it: the settings read again, after a change made
 * elsewhere, leave it where it is and bring the rest up to date.
 */

import { expect, test } from "bun:test";
import { answer, enabled, press, recordPosts, renderPage, RESPONSES, type, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const settings = (over: Record<string, unknown>) => ({ "/memory/settings": { status: 200, body: { ...(RESPONSES["/memory/settings"] as object), pass: true, ...over } } });
const number = (host: HTMLElement, label: string) => [...host.querySelectorAll("label, div")].filter((one) => one.textContent?.startsWith(label) && one.querySelector("input[type=number]")).at(-1)!.querySelector<HTMLInputElement>("input")!;

test("a setting changed elsewhere keeps what is typed and unsaved here, and the other fields follow it", async () => {
  answer(settings({ passPerNight: 20, maxAttempts: 3 }));
  let seen: string[] = [];
  await renderPage("/memories?tab=settings", async (host, app) => {
    await eventually(() => host.textContent?.includes("Conversations per night") === true, 3_000, "the tab");
    type(number(host, "Conversations per night"), "33");
    await eventually(() => number(host, "Conversations per night").value === "33", 2_000, "the typing");
    answer(settings({ passPerNight: 25, maxAttempts: 5 }));
    await app.queryClient.invalidateQueries({ queryKey: ["memory-settings"] });
    await eventually(() => number(host, "Attempts per conversation").value === "5", 2_000, "the change from elsewhere");
    seen = [number(host, "Conversations per night").value];
  });
  expect(seen).toEqual(["33"]);
});

test("what was saved is no draft any more, however the daemon wrote it down", async () => {
  answer(settings({ passPerNight: 20 }));
  // The daemon's ceiling: it keeps 500 of a larger number.
  const posted = recordPosts({ "/memory/settings": settings({ passPerNight: 500 })["/memory/settings"] });
  let shown = "";
  await renderPage("/memories?tab=settings", async (host) => {
    await eventually(() => host.textContent?.includes("Conversations per night") === true, 3_000, "the tab");
    type(number(host, "Conversations per night"), "900");
    await enabled(host, "Save");
    answer(settings({ passPerNight: 500 }));
    press(host, "Save");
    await eventually(() => number(host, "Conversations per night").value === "500", 2_000, "what is saved");
    shown = number(host, "Conversations per night").value;
  });
  posted.restore();
  expect(shown).toBe("500");
});

test("a field put back to the old value while its save is on the way is still a change once that save lands", async () => {
  answer(settings({ passPerNight: 20 }));
  const posted = recordPosts({ "/memory/settings": settings({ passPerNight: 33 })["/memory/settings"] });
  const through = globalThis.fetch;
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    if (init?.method && init.method !== "GET") await gate;
    return through(input as RequestInfo, init);
  }) as typeof fetch;
  let shown: unknown[] = [];
  try {
    await renderPage("/memories?tab=settings", async (host) => {
      await eventually(() => host.textContent?.includes("Conversations per night") === true, 3_000, "the tab");
      type(number(host, "Conversations per night"), "33");
      await enabled(host, "Save");
      press(host, "Save");
      await eventually(() => host.textContent?.includes("Saving…") === true, 2_000, "on its way");
      type(number(host, "Conversations per night"), "20");
      answer(settings({ passPerNight: 33 }));
      release();
      await eventually(() => host.textContent?.includes("Saving…") === false, 2_000, "landed");
      await enabled(host, "Save");
      shown = [number(host, "Conversations per night").value];
    });
  } finally {
    globalThis.fetch = through;
    posted.restore();
  }
  expect(shown).toEqual(["20"]);
});
