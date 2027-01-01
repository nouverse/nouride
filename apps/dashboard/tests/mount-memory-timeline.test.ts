/** Memory's Timeline tab: a filter that found nothing is not a memory with nothing in it, and a list that was cut is not all there is. */

import { expect, test } from "bun:test";
import { answer, press, renderPage, type, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

test("with no conversation it says how one gets there; with a filter that none has, that nothing matches", async () => {
  answer({ "/memory/episodes": { status: 200, body: { episodes: [], cut: false } } });
  await renderPage("/memories?tab=timeline", async (host) => {
    await eventually(() => host.textContent!.includes("Each conversation shows up here after"), 3_000, "the empty list");
    expect(host.textContent).not.toContain("Nothing matches");
    const person = [...host.querySelectorAll("label")].find((label) => label.textContent?.startsWith("Person"))!.querySelector("input")!;
    type(person, "Nobody");
    press(host, "Filter");
    await eventually(() => host.textContent!.includes("Nothing matches"), 3_000, "the filter's answer");
    expect(host.textContent).not.toContain("No conversations");
  });
});

test("a list that was cut says that there are older ones; one that is whole says nothing of them", async () => {
  const { episodes } = WIRE["/memory/episodes"] as { episodes: unknown[] };
  for (const cut of [true, false]) {
    answer({ "/memory/episodes": { status: 200, body: { episodes, cut } } });
    await renderPage("/memories?tab=timeline", async (host) => {
      await eventually(() => host.textContent!.includes(`${episodes.length} conversation(s)`), 3_000, "the list");
      expect(host.textContent!.includes(`The newest ${episodes.length}, newest first. There are older ones`)).toBe(cut);
    });
  }
});
