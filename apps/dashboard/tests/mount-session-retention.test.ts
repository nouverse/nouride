/**
 * How long conversations are kept, on Agents › Settings: the card and the question a lower number asks both say that a
 * pinned conversation stays. Somebody who lowers it reads there what they are about to lose, and it was said to be every
 * older one.
 */

import { expect, test } from "bun:test";
import { answer, dom, press, renderPage, type, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const words = (node: Element | null) => (node?.textContent ?? "").replace(/\s+/g, " ");

test("a pinned conversation is said to be kept, on the card and before older ones are deleted", async () => {
  answer({ "/retention": { status: 200, body: { windows: { log: 3, audit: 30, cronRuns: 30, jobLogs: 14, sessions: 30 } } } });
  const said = { card: "", question: "" };
  await renderPage("/agents/settings", async (host) => {
    const days = () => host.querySelector<HTMLInputElement>('input[aria-label="Days of conversation history to keep"]');
    await eventually(() => days() !== null, 3_000, "the card");
    said.card = words(days()!.closest(".shadow-soft"));
    type(days()!, "7");
    await eventually(() => words(host).includes("Save & delete"), 2_000, "the lower number");
    press(host, "Save & delete");
    const question = () => [...dom.document.querySelectorAll("dialog")].find((box) => words(box as unknown as Element).includes("Keep only 7 days"));
    await eventually(() => question() !== undefined, 2_000, "the question");
    said.question = words(question() as unknown as Element);
  });
  expect(said.card).toContain("Conversations older than 30 days are deleted at the daily clean-up; one somebody pinned in an agent's History is kept, whole, until nobody has it pinned.");
  expect(said.question).toContain("older than that (currently 30 days), but not a conversation somebody pinned in History. There is no undo and no second copy.");
});
