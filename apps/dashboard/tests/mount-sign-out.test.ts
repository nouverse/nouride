/**
 * Signing out when the daemon does not take it: a restart or a dropped network leaves the session standing, so the page
 * says so and stays, and the next press tries again.
 */

import { expect, test } from "bun:test";
import { answer, renderPage, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

/** What the daemon answers once the session is over. */
const NOBODY = { "/auth/me": { status: 401, body: { error: "unauthorized" } } };

const button = (words: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === words) as HTMLButtonElement | undefined;

async function signOut(host: HTMLElement): Promise<void> {
  await eventually(() => host.querySelector('button[aria-label="Sign out"]') !== null, 3_000, "layout");
  (host.querySelector('button[aria-label="Sign out"]') as HTMLElement).click();
  await eventually(() => button("Sign out") !== undefined, 2_000, "question");
  button("Sign out")!.click();
}

test("a sign out the daemon never took is said, stays on the page, and the next press signs out", async () => {
  await renderPage("/agents", async (host, app) => {
    answer({ "/auth/logout": { status: 503, body: { error: "nouride is starting" } } });
    await signOut(host);
    await eventually(() => document.body.textContent?.includes("Could not sign you out") === true, 2_000, "said");
    expect(app.location()).toBe("/agents");

    answer({ ...NOBODY, "/auth/logout": { status: 200, body: { ok: true } } });
    await signOut(host);
    await eventually(() => app.location() === "/login", 2_000, "signed out");
  });
});

test("a session already over counts as signed out", async () => {
  await renderPage("/agents", async (host, app) => {
    answer({ ...NOBODY, "/auth/logout": { status: 401, body: { error: "sign in first" } } });
    await signOut(host);
    await eventually(() => app.location() === "/login", 2_000, "signed out");
  });
});
