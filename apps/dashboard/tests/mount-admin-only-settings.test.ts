/**
 * The settings for every agent are an admin's to save: an operator is shown them switched off and told so, not let type
 * a number the daemon then refuses.
 */

import { expect, test } from "bun:test";
import { answer, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const NOTE = "Admins only: this is set for every agent.";
const policy = { editable: true, max: 1440 };

test("an operator can change none of them, and each says why", async () => {
  const me = WIRE["/auth/me"] as { user?: object };
  answer({
    "/auth/me": { status: 200, body: { ...me, role: "operator", ...(me.user ? { user: { ...me.user, role: "operator" } } : {}) } },
    "/policy/job-quiet": { status: 200, body: { ...policy, minutes: 10 } },
    "/policy/turn-seconds": { status: 200, body: { ...policy, turnSeconds: 3600, min: 60, max: 86_400 } },
  });
  let notes = 0;
  let enabled: string[] = [];
  await renderPage("/agents/settings", async (host) => {
    const count = () => (host.textContent ?? "").split(NOTE).length - 1;
    await eventually(() => count() === 8, 4_000, "the eight notes");
    notes = count();
    // Every number box and switch of the eight; the history window's says its own.
    enabled = [...host.querySelectorAll<HTMLInputElement>('input[type="number"], input[type="checkbox"]')].filter((input) => !input.disabled).map((input) => input.getAttribute("aria-label") ?? input.outerHTML);
  });
  expect(notes).toBe(8);
  expect(enabled).toEqual([]);
}, 20_000);
