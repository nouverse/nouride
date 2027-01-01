/**
 * One form component shown for "this one" and then for another: what was typed for the first is never sent for the
 * second. Replace on one secret and then on another wrote the second one's value over the first, and a key typed for one
 * chat app went to the next one picked from "Add Connection".
 */

import { describe, expect, test } from "bun:test";
import { answer, dom, press, renderPage, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const secret = (name: string) => ({ name, origin: "store", usedBy: [], shadowed: false, fields: {} });

function type(input: HTMLInputElement, value: string): void {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")!.set!.call(input, value);
  input.dispatchEvent(new dom.window.Event("input", { bubbles: true }) as never);
}

const passwordIn = (host: HTMLElement) => host.querySelector('input[type="password"]') as HTMLInputElement | null;
const heading = (host: HTMLElement, text: string) => [...host.querySelectorAll("h2,h3")].some((h) => h.textContent === text);

describe("a form that moves to another thing starts anew", () => {
  test("Replace on a second secret writes into that one, with nothing typed for the first", async () => {
    answer({ "/secrets": { status: 200, body: { secrets: [secret("alpha"), secret("bravo")] } } });
    const sent: string[] = [];
    await renderPage("/secrets", async (host) => {
      const real = globalThis.fetch;
      globalThis.fetch = ((input: string, init?: RequestInit) => {
        if (init?.method === "PUT") sent.push(`${String(input)} ${String(init.body)}`);
        return real(input, init);
      }) as typeof fetch;
      // The row's own button, not the form's submit, which says Replace too.
      const rows = () => [...host.querySelectorAll('button[type="button"]')].filter((b) => b.textContent?.trim() === "Replace") as HTMLElement[];
      await eventually(() => rows().length === 2, 3_000, "the rows");
      rows()[0]!.click();
      await eventually(() => passwordIn(host) !== null, 3_000, "the form");
      type(passwordIn(host)!, "typed-for-alpha");
      rows()[1]!.click();
      await eventually(() => heading(host, "Replace bravo"), 3_000, "bravo's form");
      expect(passwordIn(host)!.value).toBe("");
      type(passwordIn(host)!, "value-for-bravo");
      const form = passwordIn(host)!.closest("form")!;
      await eventually(() => !form.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled, 3_000, "ready");
      form.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }) as never);
      await eventually(() => sent.length > 0, 3_000, "the write");
      globalThis.fetch = real;
    });
    expect(sent).toEqual(['/api/control/secrets/bravo {"value":"value-for-bravo"}']);
    // The first mount of a file loads the whole app.
  }, 20_000);

  // The value it would take the place of is shown nowhere, and can be got back from nowhere.
  test("a new secret under a name that is saved is refused, and one that only a setting names is not", async () => {
    answer({ "/secrets": { status: 200, body: { secrets: [secret("alpha"), { ...secret("bravo"), origin: "missing" }] } } });
    const seen: [string, boolean, boolean][] = [];
    await renderPage("/secrets", async (host) => {
      await eventually(() => host.textContent?.includes("alpha") === true, 3_000, "the rows");
      press(host, "Add Secret");
      await eventually(() => passwordIn(host) !== null, 3_000, "the form");
      const form = passwordIn(host)!.closest("form")!;
      type(passwordIn(host)!, "a new value");
      for (const name of ["alpha", "bravo", "alpha_2"]) {
        type(form.querySelector("input")!, name);
        await eventually(() => form.querySelector("input")!.value === name, 3_000, name);
        seen.push([name, form.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled, form.textContent!.includes("is saved already")]);
      }
    });
    expect(seen).toEqual([["alpha", true, true], ["bravo", false, false], ["alpha_2", false, false]]);
  });

  test("a key typed for one chat app is not there when another is picked", async () => {
    answer({
      "/gateways": { status: 200, body: { editable: true, groupContextDefault: 20, gateways: [] } },
      "/status": { status: 200, body: { agents: [{ id: "nora", displayName: "Nora", access: "pair" }] } },
    });
    let left = "unread";
    await renderPage("/agents/nora/gateways", async (host) => {
      const pick = async (label: string) => {
        press(host, "Add Connection");
        const item = () => [...document.body.querySelectorAll<HTMLElement>('[role="menu"] button')].find((b) => b.textContent?.trim() === label);
        await eventually(() => item() !== undefined, 3_000, label);
        item()!.click();
      };
      await eventually(() => host.textContent?.includes("Add Connection") === true, 3_000, "the button");
      await pick("Telegram");
      await eventually(() => passwordIn(host) !== null, 3_000, "the form");
      type(passwordIn(host)!, "telegram-key");
      await pick("Discord");
      await eventually(() => host.textContent?.includes("discord:") === true, 3_000, "Discord's form");
      left = passwordIn(host)!.value;
    });
    expect(left).toBe("");
  });
});

describe("the form that adds a connection", () => {
  test("says it is adding, so a name that is taken is refused rather than written over", async () => {
    answer({
      "/gateways": { status: 200, body: { editable: true, groupContextDefault: 20, gateways: [] } },
      "/status": { status: 200, body: { agents: [{ id: "nora", displayName: "Nora", access: "pair" }] } },
    });
    const sent: { adding?: boolean }[] = [];
    await renderPage("/agents/nora/gateways", async (host) => {
      const real = globalThis.fetch;
      globalThis.fetch = ((input: string, init?: RequestInit) => {
        if (init?.method === "POST") sent.push(JSON.parse(String(init.body)) as { adding?: boolean });
        return real(input, init);
      }) as typeof fetch;
      await eventually(() => host.textContent?.includes("Add Connection") === true, 3_000, "the button");
      press(host, "Add Connection");
      const item = () => [...document.body.querySelectorAll<HTMLElement>('[role="menu"] button')].find((b) => b.textContent?.trim() === "Telegram");
      await eventually(() => item() !== undefined, 3_000, "the menu");
      item()!.click();
      await eventually(() => passwordIn(host) !== null, 3_000, "the form");
      passwordIn(host)!.closest("form")!.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }) as never);
      await eventually(() => sent.length > 0, 3_000, "the write");
      globalThis.fetch = real;
    });
    expect(sent[0]?.adding).toBe(true);
  }, 20_000);
});
