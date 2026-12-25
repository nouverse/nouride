/**
 * The sign-in page while who is signed in is asked again, which coming back to its tab does. The question was read as
 * nothing known yet, so the page's place was taken by the loading picture until the answer came, and the form drawn
 * anew after it: a name typed, then a look at a password manager, and the name was gone.
 */

import { focusManager } from "@tanstack/react-query";
import { afterEach, describe, expect, test } from "bun:test";
import { answer, renderPage, type, useMountHarness, type MountedApp } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();
afterEach(() => focusManager.setFocused(undefined));

const NOBODY = { "/auth/me": { status: 401, body: { error: "unauthorized" } } };
const STARTING = { status: 503, body: { error: "nouride is starting" } };
const HELD = { "/auth/me": { status: 200, body: null, hold: true } };
const field = (host: HTMLElement) => host.querySelector<HTMLInputElement>("form input");
const loading = (host: HTMLElement) => host.querySelector('[aria-label="loading"]') !== null;

/** The tab left and come back to, with the app's own answer to that (`main.tsx`): what is old is asked again. */
function comeBack(app: MountedApp): void {
  app.queryClient.setDefaultOptions({ queries: { retry: false, staleTime: 5_000, refetchOnWindowFocus: true } });
  focusManager.setFocused(false);
  focusManager.setFocused(true);
}
const asking = (app: MountedApp) => app.queryClient.getQueryState(["me"])?.fetchStatus === "fetching";
/** So at look after look, and not only at the one moment before the page is drawn again. */
const stays = (check: () => boolean) => {
  let looks = 0;
  return () => (looks = check() ? looks + 1 : 0) > 8;
};

describe("the sign-in page, its tab left and come back to", () => {
  test("keeps what was typed in it while the question is on its way", async () => {
    answer(NOBODY);
    await renderPage("/login", async (host, app) => {
      await eventually(() => field(host) !== null, 3_000, "the form");
      const form = host.querySelector("form");
      type(field(host)!, "ana");
      answer(HELD);
      comeBack(app);
      await eventually(stays(() => asking(app) && !loading(host)), 2_000, "the page as it was, while who is signed in is asked again");
      expect([field(host)?.value, host.querySelector("form") === form]).toEqual(["ana", true]);
    });
  });

  test("a daemon that was starting is waited for on one screen, not on two in turn", async () => {
    answer({ "/auth/me": STARTING, "/setup/state": STARTING });
    await renderPage("/agents", async (host, app) => {
      await eventually(() => host.innerHTML.includes("Waiting for Nouride"), 3_000, "the waiting screen");
      answer({ ...HELD, "/setup/state": STARTING });
      comeBack(app);
      await eventually(stays(() => asking(app) && host.innerHTML.includes("Waiting for Nouride")), 2_000, "the same screen, while it is asked again");
      expect(loading(host)).toBe(false);
    });
  });

  test("signing out goes to the form and stays there: who was signed in is not held to while the daemon is asked", async () => {
    await renderPage("/agents", async (host, app) => {
      await eventually(() => host.querySelector('button[aria-label="Sign out"]') !== null, 3_000, "the page");
      host.querySelector<HTMLElement>('button[aria-label="Sign out"]')!.click();
      const confirm = () => [...host.ownerDocument.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Sign out");
      await eventually(() => confirm() !== undefined, 2_000, "the question");
      answer(HELD);
      confirm()!.click();
      await eventually(stays(() => app.location() === "/login" && host.querySelector("main") === null), 3_000, "the sign-in form, and no page of theirs again");
    });
  });
});
