/**
 * A skill draft rewritten by a person and not kept yet, in the Skills Workshop.
 */

import { expect, test } from "bun:test";
import { answer, renderPage, type, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";
import { holdsUnsaved } from "@/commons/lib/unsaved";

useMountHarness();
const ok = (body: unknown) => ({ status: 200, body });
const q = <T extends Element>(h: HTMLElement, s: string) => h.querySelector(s) as unknown as T;
const tab = (h: HTMLElement, label: string) => ([...h.querySelectorAll('[role="tab"]')].find((e) => e.textContent?.trim().startsWith(label)) as HTMLElement).click();

const draft = { id: "dft_1", agentId: "nexa", name: "x-skill", description: "d", requires: "", body: "body v1", files: [], carries: [], triggerKind: "user_request", triggerReason: "asked", createdAt: 1, status: "pending" };
const BOX = 'textarea[aria-label="x-skill instructions"]';
const ROW = '[aria-label="Review x-skill"]';

const review = async (h: HTMLElement) => {
  await eventually(() => q(h, ROW) !== null, 3000, "the draft");
  q<HTMLElement>(h, ROW).click();
  await eventually(() => q(h, BOX) !== null, 3000, "its text");
};

test("a draft's rewrite is still there after a look at another tab, and after a filter hid its row", async () => {
  answer({
    "/skills/catalog": ok({ skills: [], software: [], poolDir: "/srv/skills", editable: true }),
    "/skills/drafts": ok({ enabled: true, pending: [draft], recent: [] }),
    "/skills/drafts/dft_1": ok({ ...draft, transcript: "t" }),
  });
  await renderPage("/skills", async (h) => {
    await review(h);
    type(q(h, BOX), "my rewritten procedure");

    tab(h, "Live");
    await eventually(() => q(h, BOX) === null, 3000, "the other tab");
    tab(h, "Pending");
    await review(h);
    expect(q<HTMLTextAreaElement>(h, BOX).value).toBe("my rewritten procedure");

    const filter = () => q<HTMLInputElement>(h, 'input[placeholder="Filter drafts"]');
    type(filter(), "nothing like it");
    await eventually(() => q(h, BOX) === null && q(h, ROW) === null, 3000, "the row hidden");
    type(filter(), "");
    await eventually(() => q(h, '[aria-label="Collapse x-skill"]') !== null || q(h, ROW) !== null, 3000, "the row back");
    if (q(h, BOX) === null) await review(h);
    expect(q<HTMLTextAreaElement>(h, BOX).value).toBe("my rewritten procedure");
    expect(h.textContent).toContain("Save & keep");
  });
});

for (const button of ["Save & keep", "Delete the draft x-skill"]) {
  test(`"${button}": a rewrite of a draft that was decided is no longer unsaved`, async () => {
    const pages = (pending: unknown[]) => ({
      "/skills/catalog": ok({ skills: [], software: [], poolDir: "/srv/skills", editable: true }),
      "/skills/drafts": ok({ enabled: true, pending, recent: [] }),
      "/skills/drafts/dft_1": ok({ ...draft, transcript: "t" }),
      "/skills/drafts/dft_1/approve": ok({ ok: true }),
      "/skills/drafts/dft_1/deny": ok({ ok: true }),
    });
    answer(pages([draft]));
    await renderPage("/skills", async (h) => {
      await review(h);
      type(q(h, BOX), "my rewritten procedure");
      await eventually(() => holdsUnsaved(), 3000, "unsaved");
      answer(pages([]));
      const found = () => [...h.querySelectorAll<HTMLButtonElement>("button")].find((one) => one.textContent?.trim() === button || one.getAttribute("aria-label") === button)!;
      found().click();
      await eventually(() => q(h, BOX) === null, 3000, "the draft gone");
      await eventually(() => !holdsUnsaved(), 3000, "nothing left unsaved");
    });
  });
}
