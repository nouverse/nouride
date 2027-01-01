/**
 * The Web Search form and what arrives after it was drawn: a slow test's answer, another admin's save.
 */

import { describe, expect, test } from "bun:test";
import { answer, press, recordPosts, renderPage, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();
const ok = (body: unknown) => ({ status: 200, body });

const settings = { mode: "brave", effective: "brave", endpoint: "", apiKeySecret: "brave_search_api_key", apiKeyOrigin: "store", fallbackEnabled: true, allowPrivateUrls: false, restartPending: false, editable: true, problem: null, plain: null, needs: null };
const radio = (h: HTMLElement, title: string) => [...h.querySelectorAll('[role="radio"]')].find((e) => e.textContent?.startsWith(title)) as HTMLElement | undefined;
const button = (h: HTMLElement, label: string) => [...h.querySelectorAll("button")].find((b) => b.textContent?.trim() === label);

describe("a test still running", () => {
  test("says nothing about the service picked after it", async () => {
    answer({ "/web-search": ok(settings), "/secrets": ok({ secrets: [] }) });
    const real = globalThis.fetch;
    let release = () => {};
    let asked = false;
    globalThis.fetch = ((input: unknown, init?: RequestInit) => {
      if (!String(input).includes("/web-search/test")) return (real as typeof fetch)(input as RequestInfo, init);
      asked = true;
      return new Promise<Response>((done) => (release = () => done(new Response(JSON.stringify({ ok: true, ms: 5, query: "open source software", results: [] }), { headers: { "content-type": "application/json" } }))));
    }) as typeof fetch;
    try {
      await renderPage("/web-search", async (h) => {
        await eventually(() => radio(h, "Brave") !== undefined && button(h, "Test")?.disabled === false, 3000, "the form");
        press(h, "Test");
        await eventually(() => asked, 3000, "the test on its way");
        radio(h, "SearXNG")!.click();
        release();
        await eventually(() => button(h, "Test") !== undefined, 3000, "the test answered");
        expect(h.textContent).not.toContain("It works");
      });
    } finally {
      globalThis.fetch = real;
    }
  });
});

describe("a page opened before somebody else saved", () => {
  const exa = { ...settings, mode: "exa", effective: "exa", apiKeySecret: "exa_api_key" };

  test("an untouched form follows what was saved, with nothing to save", async () => {
    answer({ "/web-search": ok(settings), "/secrets": ok({ secrets: [] }) });
    await renderPage("/web-search", async (h, app) => {
      await eventually(() => radio(h, "Brave")?.getAttribute("aria-checked") === "true", 3000, "the form");
      answer({ "/web-search": ok(exa), "/secrets": ok({ secrets: [] }) });
      await app.queryClient.refetchQueries({ queryKey: ["web-search"] });
      await eventually(() => radio(h, "Exa")?.getAttribute("aria-checked") === "true", 3000, "the other's service");
      expect(h.textContent).not.toContain("Unsaved changes");
      expect(button(h, "Save")?.disabled).toBe(true);
    });
  });

  test("Save sends this person's change over what was saved meanwhile", async () => {
    answer({ "/web-search": ok(settings), "/secrets": ok({ secrets: [] }) });
    const record = recordPosts({ "/web-search": ok({ ok: true, restartRequired: true, settings: exa }) });
    try {
      await renderPage("/web-search", async (h, app) => {
        await eventually(() => radio(h, "Brave")?.getAttribute("aria-checked") === "true", 3000, "the form");
        const fallback = () => [...h.querySelectorAll("label")].find((l) => l.textContent?.includes("Fall back to the free sources"))!.querySelector("input")!;
        fallback().click();
        answer({ "/web-search": ok(exa), "/secrets": ok({ secrets: [] }) });
        await app.queryClient.refetchQueries({ queryKey: ["web-search"] });
        await eventually(() => radio(h, "Exa")?.getAttribute("aria-checked") === "true", 3000, "the other's service");
        expect(fallback().checked).toBe(false);
        press(h, "Save");
        await eventually(() => record.posts.some((p) => p.path === "/web-search"), 3000, "the save");
      });
    } finally {
      record.restore();
    }
    expect(record.posts.find((p) => p.path === "/web-search")?.body).toEqual({ mode: "exa", apiKeySecret: "exa_api_key", fallbackEnabled: false });
  });

  test("a service this person picked is not swapped under their hand", async () => {
    answer({ "/web-search": ok(settings), "/secrets": ok({ secrets: [] }) });
    await renderPage("/web-search", async (h, app) => {
      await eventually(() => radio(h, "Brave")?.getAttribute("aria-checked") === "true", 3000, "the form");
      radio(h, "SearXNG")!.click();
      answer({ "/web-search": ok(exa), "/secrets": ok({ secrets: [] }) });
      await app.queryClient.refetchQueries({ queryKey: ["web-search"] });
      await eventually(() => (h.textContent ?? "").includes("Agents search withExa"), 3000, "what is in force");
      expect(radio(h, "SearXNG")?.getAttribute("aria-checked")).toBe("true");
    });
  });
});
