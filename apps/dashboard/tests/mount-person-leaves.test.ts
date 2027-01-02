/**
 * What a tab holds of the person signed in goes with their session (`commons/lib/forget-person.ts`).
 *
 * Signing out, or a session that ended under the open page, sends the tab to the sign-in form with no reload, so
 * what the page kept in memory was still there for whoever signed in next: a change an agent wrote for the last
 * person's page was offered on theirs, and what the last person's pages had loaded was drawn until each list was
 * asked again, and stayed where the daemon refused the new person.
 */

import { expect, test } from "bun:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import type { LiveEditOffer } from "@nouride/wire";
import { bringAnswer } from "@/commons/lib/answers";
import { request } from "@/commons/lib/api.client";
import { forgetPerson } from "@/commons/lib/forget-person";
import { offerLiveEdit, waitingLiveEdit } from "@/commons/lib/live-edit";
import { answer, renderPage, useMountHarness, WIRE, type MountedApp } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const KEPT = "nouride:last-session";
const layout = (host: HTMLElement) => host.querySelector("main") !== null && host.querySelector('button[aria-label="Sign out"]') !== null;
const loading = (host: HTMLElement) => host.querySelector('[aria-label="loading"]') !== null;
/** A change an agent wrote for an automation being made: it names no automation, so it fits whoever makes one next. */
const OFFER: LiveEditOffer = { id: "led_1", kind: "automation", target: null, value: { name: "the first person's automation" }, by: "nouva", at: 1 };
/** Something a page of the first person's loaded, which no page on screen asks for again. */
const THEIRS = ["conversations", "of the first person"];
const ME = WIRE["/auth/me"] as { user: Record<string, unknown> } & Record<string, unknown>;
const SOMEONE_ELSE = { ...ME, role: "viewer", actor: "rina", user: { ...ME.user, id: "usr_2", username: "rina", role: "viewer" } };

/** The first person signed in, with a change waiting for their page and a list their pages loaded. */
async function asTheFirstPerson(host: HTMLElement, app: MountedApp): Promise<void> {
  await eventually(() => layout(host), 3_000, "the layout");
  expect(offerLiveEdit(OFFER)).toBe(true);
  app.queryClient.setQueryData(THEIRS, ["a conversation of theirs"]);
}

const nothingOfThem = (app: MountedApp) => waitingLiveEdit() === null && app.queryClient.getQueryData(THEIRS) === undefined;

test("a session that ended under the open page takes with it the change waiting for its person and what their pages loaded", async () => {
  await renderPage("/agents", async (host, app) => {
    await asTheFirstPerson(host, app);
    answer({ "/auth/me": { status: 401, body: { error: "not signed in" } } });
    await app.queryClient.invalidateQueries({ queryKey: ["me"] });
    await eventually(() => app.location() === "/login", 3_000, "the sign-in form");
    expect(nothingOfThem(app)).toBe(true);
    // What the gate decides by is not thrown away with the rest: the question that was answered as the first person
    // is the one that then said nobody, where one asked anew would draw the page from the kept session meanwhile.
    const me = app.queryClient.getQueryState(["me"]);
    expect([me?.dataUpdateCount, me?.errorUpdateCount]).toEqual([1, 1]);
  });
});

test("signing out takes them at once, before the daemon has said anything", async () => {
  await renderPage("/agents", async (host, app) => {
    await asTheFirstPerson(host, app);
    (host.querySelector('button[aria-label="Sign out"]') as HTMLElement).click();
    const confirm = () => [...host.ownerDocument.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Sign out");
    await eventually(() => confirm() !== undefined, 2_000, "the question");
    // Who is signed in is never answered again: signing out itself lets go of them.
    answer({ "/auth/me": { status: 200, body: null, hold: true } });
    confirm()!.click();
    await eventually(() => app.location() === "/login", 3_000, "the sign-in form");
    expect(nothingOfThem(app)).toBe(true);
  });
});

test("another person's session taking this tab's place, with nobody signed out between, takes them too", async () => {
  await renderPage("/agents", async (host, app) => {
    await asTheFirstPerson(host, app);
    // Signed in as someone else in another tab of the same browser: this tab's next question is answered as them.
    answer({ "/auth/me": { status: 200, body: SOMEONE_ELSE } });
    await app.queryClient.invalidateQueries({ queryKey: ["me"] });
    await eventually(() => nothingOfThem(app), 3_000, "what the tab held of the first person gone");
    expect(app.location()).toBe("/agents");
  });
});

test("what is on screen lets go of them at once, not when its list is next asked for", async () => {
  const client = new QueryClient();
  client.setQueryData(THEIRS, ["a conversation of theirs"]);
  const drawn: unknown[] = [];
  const stop = new QueryObserver(client, { queryKey: THEIRS, queryFn: () => new Promise<never>(() => {}), staleTime: Infinity }).subscribe((result) => void drawn.push(result.data));
  forgetPerson(client);
  await eventually(() => drawn.length > 0 && drawn.at(-1) === undefined, 1_000, "the screen told that it has nothing");
  stop();
  client.clear();
});

test("somebody made less than they were takes with them what was read while they could, and is who they are all the same", async () => {
  await renderPage("/agents", async (host, app) => {
    await asTheFirstPerson(host, app);
    answer({ "/auth/me": { status: 200, body: { ...ME, role: "viewer", user: { ...ME.user, role: "viewer" } } } });
    await app.queryClient.invalidateQueries({ queryKey: ["me"] });
    await eventually(() => nothingOfThem(app), 3_000, "what was read as an admin gone");
    expect(app.location()).toBe("/agents");
  });
});

test("an answer on its way for the last person is not the next one's: what they read is asked for as them", async () => {
  const near = globalThis.fetch;
  bringAnswer("/a", Promise.resolve({ status: 200, data: "of the first person" }), Date.now());
  forgetPerson(new QueryClient());
  globalThis.fetch = (async () => Response.json("of the next")) as unknown as typeof fetch;
  try {
    expect(await request<string>("/a")).toBe("of the next");
  } finally {
    globalThis.fetch = near;
  }
});

test("the same person under a new name keeps what their pages hold", async () => {
  await renderPage("/agents", async (host, app) => {
    await asTheFirstPerson(host, app);
    answer({ "/auth/me": { status: 200, body: { ...ME, actor: "renamed", user: { ...ME.user, username: "renamed" } } } });
    await app.queryClient.invalidateQueries({ queryKey: ["me"] });
    await eventually(() => localStorage.getItem(KEPT)?.includes("renamed") === true, 3_000, "the gate answered with the new name");
    expect(nothingOfThem(app)).toBe(false);
  });
});

test("the same person found signed in again keeps what their pages hold", async () => {
  const real = globalThis.fetch;
  try {
    await renderPage("/agents", async (host, app) => {
      await asTheFirstPerson(host, app);
      // The gate left without an answer (the setup's state asked anew, and held), then answered as the same person.
      let release = () => {};
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
        if (String(input instanceof Request ? input.url : input).includes("/setup/state")) await held;
        return real(input, init);
      }) as typeof fetch;
      const asked = app.queryClient.resetQueries({ queryKey: ["setup"] });
      await eventually(() => loading(host), 3_000, "the gate left without its answer");
      // The session kept in this browser is written by the gate as it answers: its return says the gate's effects ran.
      localStorage.removeItem(KEPT);
      release();
      await asked;
      await eventually(() => localStorage.getItem(KEPT) !== null && layout(host), 3_000, "the gate answered again");
      expect(waitingLiveEdit()).toEqual(OFFER);
      expect(app.queryClient.getQueryData(THEIRS)).toEqual(["a conversation of theirs"]);
    });
  } finally {
    globalThis.fetch = real;
  }
});
