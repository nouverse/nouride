/**
 * A Logs tab whose load failed: it says what failed, and keeps "not enabled" for the daemon that answers so.
 */

import { describe, expect, test } from "bun:test";
import { answer, renderPage, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const TABS = [
  ["Daemon", "/logs/stored", "Log storage is not enabled"],
  ["Schedule", "/cron/runs", "The scheduler is not enabled"],
  ["Helpers", "/jobs", "Helpers are not turned on here"],
] as const;

const tab = (h: HTMLElement, label: string) => [...h.querySelectorAll('[role="tab"]')].find((e) => e.textContent?.trim().startsWith(label)) as HTMLElement | undefined;

describe("a Logs tab that could not load", () => {
  for (const [label, path, off] of TABS) {
    test(`${label}: a failure is shown as one, and only a 501 says it is off`, async () => {
      for (const status of [500, 501]) {
        answer({ [path]: { status, body: { error: "boom", plain: "That did not work." } } });
        await renderPage("/logs", async (h) => {
          await eventually(() => tab(h, label) !== undefined, 3000, "the tabs");
          tab(h, label)!.click();
          const said = status === 501 ? off : "That did not work.";
          await eventually(() => (h.textContent ?? "").includes(said), 3000, said);
          if (status === 500) expect(h.textContent).not.toContain(off);
        });
      }
    });
  }
});
