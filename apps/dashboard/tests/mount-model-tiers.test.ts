/**
 * The install's model tiers and each helper's, on the Models page: a button in its header that opens them in a dialog.
 * As a panel between the tabs and the providers they pushed the list down and broke its scroll; they are the page's
 * setting, not its content. An agent's own pair is on its Brain tab (mount.test.ts).
 */

import { describe, expect, test } from "bun:test";
import { answer, dom, enabled, errors, press, recordPosts, renderPage, type, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const text = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
// The harness's window is happy-dom's: its elements are the page's, under the DOM's own types.
const dialog = () => dom.document.body.querySelector('[role="dialog"][aria-label="Model tiers"]') as unknown as HTMLElement | null;

describe("model tiers on the Models page", () => {
  test("a header button opens them in a dialog with every helper's setting, and the page itself holds none of it", async () => {
    answer({});
    let page = "";
    let models = "";
    await renderPage("/models", async (host) => {
      await eventually(() => [...host.querySelectorAll("button")].some((button) => button.textContent?.trim() === "Model tiers"), 2_000, "the button");
      page = text(host.innerHTML);
      press(host, "Model tiers");
      await eventually(() => dialog() !== null, 2_000, "the dialog");
      models = text(dialog()!.innerHTML);
    });
    expect(errors.filter((line) => /Error|error boundary|Cannot read/.test(line))).toEqual([]);
    expect(page).not.toContain("all three are the default model");
    expect(page).not.toContain("What each helper runs on");
    expect(models).toContain("Model tiers");
    expect(models).toContain("all three are the default model");
    for (const helper of ["[llm.context] summary_model", "[memory] pass_model", "[queue] steer_reply_model", "[media] image_model", "[skills.learning] model"]) {
      expect(models).toContain(helper);
    }
    expect(models).toContain("Lighter model, for small jobs");
    expect(models).toContain("Stronger model, for hard jobs");
  });

  test("the default model is a field like the other two: changed there, it is sent as the install's model", async () => {
    answer({});
    let sent: { path: string; body: unknown }[] = [];
    await renderPage("/models", async (host) => {
      await eventually(() => [...host.querySelectorAll("button")].some((button) => button.textContent?.trim() === "Model tiers"), 2_000, "the button");
      press(host, "Model tiers");
      await eventually(() => dialog() !== null, 2_000, "the dialog");
      const fields = [...dialog()!.querySelectorAll<HTMLInputElement>('input[role="combobox"]')];
      expect(fields).toHaveLength(3);
      expect(fields[0]!.disabled).toBe(false);
      expect(text(dialog()!.innerHTML)).toContain("Every agent that names no model of its own runs on it");
      const record = recordPosts({ "/llm/tiers": { status: 200, body: { ok: true } } });
      type(fields[0]!, "m-new-default");
      await enabled(dialog()!, "Save");
      press(dialog()!, "Save");
      await eventually(() => record.posts.length > 0, 2_000, "the save");
      record.restore();
      sent = record.posts;
    });
    expect(sent).toEqual([{ path: "/llm/tiers", body: { model: "m-new-default" } }]);
  });

  test("a field changed while the save is on its way stays, and the next save sends it alone", async () => {
    answer({});
    const record = recordPosts({ "/llm/tiers": { status: 200, body: { ok: true } } });
    const through = globalThis.fetch;
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method && init.method !== "GET") await gate;
      return through(input, init);
    }) as typeof fetch;
    try {
      await renderPage("/models", async (host) => {
        await eventually(() => [...host.querySelectorAll("button")].some((button) => button.textContent?.trim() === "Model tiers"), 2_000, "the button");
        press(host, "Model tiers");
        await eventually(() => dialog() !== null, 2_000, "the dialog");
        const field = (at: number) => [...dialog()!.querySelectorAll<HTMLInputElement>('input[role="combobox"]')][at]!;
        type(field(1), "m-first");
        await enabled(dialog()!, "Save");
        press(dialog()!, "Save");
        await eventually(() => [...dialog()!.querySelectorAll("button")].some((button) => button.textContent?.includes("Sav") && button.disabled), 2_000, "the save on its way");
        type(field(2), "m-since");
        release();
        await eventually(() => record.posts.length === 1, 2_000, "it landed");
        await enabled(dialog()!, "Save");
        press(dialog()!, "Save");
        await eventually(() => record.posts.length === 2, 2_000, "the next save");
      });
    } finally {
      globalThis.fetch = through;
      record.restore();
    }
    expect(record.posts.map((post) => Object.values(post.body as object))).toEqual([["m-first"], ["m-since"]]);
  });
});
