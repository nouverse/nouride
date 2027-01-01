/**
 * The Models page's "Add Provider" says it is adding, so a name a provider has already (which "Use it" under "How to get
 * an API key" fills in by itself) is refused rather than written over.
 */

import { expect, test } from "bun:test";
import { answer, dom, press, renderPage, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

test("the form that adds a provider says it is adding", async () => {
  answer({ "/providers": { status: 200, body: { editable: true, providers: [] } } });
  const sent: { adding?: boolean }[] = [];
  await renderPage("/models", async (host) => {
    const real = globalThis.fetch;
    globalThis.fetch = ((input: string, init?: RequestInit) => {
      if (init?.method === "POST") sent.push(JSON.parse(String(init.body)) as { adding?: boolean });
      return real(input, init);
    }) as typeof fetch;
    await eventually(() => host.textContent?.includes("Add Provider") === true, 3_000, "the button");
    press(host, "Add Provider");
    await eventually(() => host.textContent?.includes("Add Profile") === true, 3_000, "the form");
    host.querySelector('input[placeholder^="e.g. anthropic-main"]')!.closest("form")!.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }) as never);
    await eventually(() => sent.length > 0, 3_000, "the write");
    globalThis.fetch = real;
  });
  expect(sent[0]?.adding).toBe(true);
}, 20_000);

test("removing a provider whose key stays says so", async () => {
  answer({
    "/providers": { status: 200, body: { editable: true, providers: [{ name: "spare", kind: "openai", baseUrl: "https://spare.example/v1", apiKeySecret: "spare_api_key", hasCredential: true, builtIn: false, headers: {} }] } },
    "/providers/spare": { status: 200, body: { ok: true, restartRequired: false, keyStays: "used" } },
  });
  await renderPage("/models", async (host) => {
    const del = () => host.querySelector<HTMLElement>('[aria-label="Delete provider spare"]');
    await eventually(() => del() !== null, 3_000, "the card");
    del()!.click();
    const confirm = () => [...document.body.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent?.trim() === "Remove");
    await eventually(() => confirm() !== undefined, 3_000, "the question");
    confirm()!.click();
    await eventually(() => document.body.textContent?.includes("Its saved key stays, since something else uses it.") === true, 3_000, "the word on the key");
  });
}, 20_000);
