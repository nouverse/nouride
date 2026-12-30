/**
 * Logs → Schedule: a run that has not ended is not marked as one that failed, and one that waits says that it waits.
 */

import { expect, test } from "bun:test";
import { answer, renderPage, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const run = (id: string, status: string) => ({ id, jobId: id, jobName: id, agentId: "nouva", startedAt: 1_760_000_000_000, status });

test("a run at work and one that waits have marks of their own, not the failure's", async () => {
  answer({ "/cron/runs": { status: 200, body: { runs: [run("at-work", "running"), run("held", "waiting"), run("broke", "error")], timezone: "UTC" } } });
  const seen: Record<string, { failed: boolean; mark: string | null; words: string }> = {};
  await renderPage("/logs", async (host) => {
    const tab = () => [...host.querySelectorAll<HTMLElement>('[role="tab"]')].find((one) => one.textContent?.trim() === "Schedule");
    await eventually(() => tab() !== undefined, 3_000, "the tabs");
    tab()!.click();
    await eventually(() => host.querySelectorAll("[data-run]").length === 3, 3_000, "the runs");
    for (const row of host.querySelectorAll<HTMLElement>("[data-run]")) {
      const icon = row.querySelector("svg")!;
      seen[row.dataset.run!] = { failed: icon.classList.contains("text-error"), mark: icon.getAttribute("aria-label"), words: row.textContent ?? "" };
    }
  });
  expect([seen["at-work"]!.failed, seen["at-work"]!.mark]).toEqual([false, "running"]);
  expect([seen["held"]!.failed, seen["held"]!.mark]).toEqual([false, "waiting"]);
  expect(seen["held"]!.words).toContain("nouva · waiting");
  expect(seen["held"]!.words).not.toContain("running");
  expect(seen["broke"]!.failed).toBe(true);
});
