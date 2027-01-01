/**
 * My Box when its first load fails: the failure is said, and "not a Box" only where the daemon has no such route.
 */

import { expect, test } from "bun:test";
import { answer, renderPage, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();
const NOT_A_BOX = "This Nouride is not a Box";

for (const [status, said] of [
  [500, "The box did not answer."],
  [404, NOT_A_BOX],
] as const) {
  test(`a ${status} answer says "${said}"`, async () => {
    answer({ "/appliance/state": { status, body: { error: "boom", plain: "The box did not answer." } } });
    await renderPage("/box", async (h) => {
      await eventually(() => (h.textContent ?? "").includes(said), 3000, said);
      if (status === 500) expect(h.textContent).not.toContain(NOT_A_BOX);
    });
  });
}
