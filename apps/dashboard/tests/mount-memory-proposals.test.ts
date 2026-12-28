/** Memory's Proposals tab: what waits for a yes, each with why it was not kept at once. */

import { expect, test } from "bun:test";
import type { Proposal } from "@nouride/wire";
import { answer, renderPage, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const proposal = (id: string, why: Proposal["why"], text: string, subject = "raka"): Proposal => ({ id, why, subject, episode: "2026-12-28-0900-nova", createdAt: 1, operation: { op: "add", section: "Home", text } });

test("each says why it waits, and one an app wrote says that", async () => {
  answer({ "/memory/proposals": { status: 200, body: { proposals: [proposal("p1", "app", "The door code is 0000."), proposal("p2", "review", "Likes tea."), proposal("p3", "shared", "The porch light turns off at 22:00.", "shared")] } } });
  await renderPage("/memories?tab=proposals", async (host) => {
    await eventually(() => host.textContent!.includes("The door code is 0000."), 3_000, "what waits");
    const rows = [...host.querySelectorAll("li")].filter((row) => row.querySelector(".badge")).map((row) => [row.querySelector("p")!.textContent, row.querySelector(".badge")!.textContent]);
    expect(rows).toEqual([
      ["+ The door code is 0000. · Home", "Written by a connected app"],
      ["+ Likes tea. · Home", "You approve every change"],
      ["+ The porch light turns off at 22:00. · Home", "Shared knowledge: every agent reads it, in every chat"],
    ]);
  });
});

test("on a phone its words have the row's whole width, with the two answers under them", async () => {
  answer({ "/memory/proposals": { status: 200, body: { proposals: [proposal("p1", "app", "The door code is 0000.")] } } });
  await renderPage("/memories?tab=proposals", async (host) => {
    await eventually(() => host.textContent!.includes("The door code is 0000."), 3_000, "what waits");
    const row = [...host.querySelectorAll("li")].find((one) => one.querySelector(".badge"))!;
    // A column on a phone, side by side from there up.
    expect([...row.classList]).toEqual(expect.arrayContaining(["flex-col", "sm:flex-row"]));
    expect([...row.lastElementChild!.querySelectorAll("button")].map((button) => button.textContent!.trim())).toEqual(["Apply", "Dismiss"]);
  });
});

test("with nothing waiting, it says what would", async () => {
  answer({ "/memory/proposals": { status: 200, body: { proposals: [] } } });
  await renderPage("/memories?tab=proposals", async (host) => {
    await eventually(() => host.textContent!.includes("Nothing waiting"), 3_000, "the empty tab");
    expect(host.textContent).toContain("what a connected app wrote");
  });
});
