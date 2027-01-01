/**
 * Test Connection answers for what was sent. A key or an address changed while the answer was on its way, or after it,
 * was said to be connected, and the setup let it be saved untried.
 */

import { describe, expect, test } from "bun:test";
import { answer, enabled, press, renderPage, type, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const ok = (body: unknown) => ({ status: 200, body });
const field = (host: HTMLElement, label: string) => [...host.querySelectorAll("label")].find((element) => element.textContent?.trim().startsWith(label))!.querySelector<HTMLInputElement>("input")!;
const button = (host: HTMLElement, label: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find((one) => one.textContent?.trim() === label);

/** A test held until `release`, so a field can change while it is on its way. */
function heldProbe(path: string) {
  const real = globalThis.fetch;
  const held = { asked: false, release: () => {}, restore: () => void (globalThis.fetch = real) };
  globalThis.fetch = ((input: unknown, init?: RequestInit) => {
    if (!String(input).endsWith(path)) return (real as typeof fetch)(input as RequestInfo, init);
    held.asked = true;
    return new Promise<Response>((done) => (held.release = () => done(new Response(JSON.stringify({ ok: true, models: ["model-a"] }), { headers: { "content-type": "application/json" } }))));
  }) as typeof fetch;
  return held;
}

describe("a Test Connection answer", () => {
  test("on the setup, arriving after the key was changed, does not mark the new key as tested", async () => {
    answer({ "/setup/state": ok({ complete: false, hasAdmin: true, hasUser: true, hasProvider: false, hasAgent: false }) });
    const probe = heldProbe("/setup/probe");
    let seen = { said: true, saveOff: false };
    try {
      await renderPage("/setup", async (host, app) => {
        await eventually(() => host.querySelector('input[type="password"]') !== null, 3_000, "the form");
        type(field(host, "API Key"), "first-key");
        await enabled(host, "Test Connection");
        press(host, "Test Connection");
        await eventually(() => probe.asked, 3_000, "the test on its way");
        type(field(host, "API Key"), "second-key");
        // The edit gives the button back while the first test still runs.
        await enabled(host, "Test Connection");
        probe.release();
        // The answer has been taken once its list of models is kept.
        await eventually(() => app.queryClient.getQueryData(["models"]) !== undefined, 3_000, "the answer taken");
        seen = { said: host.textContent?.includes("Connected, and it answers.") === true, saveOff: button(host, "Save & Continue")!.disabled };
      });
    } finally {
      probe.restore();
    }
    expect(seen).toEqual({ said: false, saveOff: true });
  });

  test("on the Models page, is taken away once the key or the address is edited, and one arriving after is not shown", async () => {
    answer({});
    const probe = heldProbe("/providers/probe");
    const said = (host: HTMLElement) => host.textContent?.includes("Connected: it offers") === true;
    const seen: boolean[] = [];
    try {
      await renderPage("/models", async (host) => {
        await eventually(() => [...host.querySelectorAll("button")].some((one) => one.textContent?.includes("Add Provider")), 3_000, "the Models page");
        [...host.querySelectorAll<HTMLButtonElement>("button")].find((one) => one.textContent?.includes("Add Provider"))!.click();
        await eventually(() => button(host, "Test Connection") !== undefined, 3_000, "the form");
        type(field(host, "Base URL"), "https://gateway.example/v1");
        type(field(host, "API Key"), "first-key");
        await enabled(host, "Test Connection");
        press(host, "Test Connection");
        await eventually(() => probe.asked, 3_000, "the test on its way");
        type(field(host, "API Key"), "second-key");
        probe.release();
        await enabled(host, "Test Connection");
        seen.push(said(host));
        probe.asked = false;
        press(host, "Test Connection");
        await eventually(() => probe.asked, 3_000, "the second test");
        probe.release();
        await eventually(() => said(host), 3_000, "its answer");
        type(field(host, "Base URL"), "https://elsewhere.example/v1");
        await eventually(() => !said(host), 2_000, "the word taken away");
        seen.push(said(host));
      });
    } finally {
      probe.restore();
    }
    expect(seen).toEqual([false, false]);
  });
});
