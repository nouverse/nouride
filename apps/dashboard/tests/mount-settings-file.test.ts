/**
 * The settings file's editor, mounted: the file is written by every setting saved anywhere, and what somebody is typing
 * into it stays.
 */

import { describe, expect, test } from "bun:test";
import { answer, enabled, press, renderPage, type, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const holds = (content: string, path = "/x/config.toml") => ({ "/config": { status: 200, body: { path, content } } });

test("a settings file that could not be read is said, with no empty box to write over it from", async () => {
  answer({ "/config": { status: 500, body: { error: "the daemon is restarting" } } });
  await renderPage("/agents/settings", async (host, app) => {
    const box = () => host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Settings file"]');
    await eventually(() => host.textContent?.includes("Settings file") === true, 2_000, "the card");
    ([...host.querySelectorAll("button")].find((one) => one.textContent?.includes("Settings file")) as HTMLElement).click();
    await eventually(() => host.textContent?.includes("the daemon is restarting") === true, 2_000, "why it is not there");
    expect(box()).toBeNull();
    answer(holds("a = 1\n"));
    await app.queryClient.invalidateQueries({ queryKey: ["config"] });
    await eventually(() => box()?.value === "a = 1\n" && !box()!.readOnly, 2_000, "the file, once it is read");
  });
});

describe("the settings file with unsaved typing", () => {
  test("keeps it when the file changes underneath, and after the refused save", async () => {
    answer(holds("a = 1\n"));
    const sent: unknown[] = [];
    await renderPage("/agents/settings", async (host, app) => {
      const box = () => host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Settings file"]');
      await eventually(() => host.textContent?.includes("Settings file") === true, 2_000, "the card");
      ([...host.querySelectorAll("button")].find((one) => one.textContent?.includes("Settings file")) as HTMLElement).click();
      await eventually(() => box()?.value === "a = 1\n", 2_000, "the file");
      type(box()!, "a = 1\nb = 2\n");
      await enabled(host, "Save");
      // The new path says the new read has been drawn.
      const reread = async (content: string, path: string) => {
        answer(holds(content, path));
        await app.queryClient.invalidateQueries({ queryKey: ["config"] });
        await eventually(() => host.textContent?.includes(path) === true, 2_000, "drawn again");
      };
      await reread("a = 3\n", "/y/config.toml");
      expect(box()!.value).toBe("a = 1\nb = 2\n");

      const before = globalThis.fetch;
      globalThis.fetch = ((input: unknown, init?: RequestInit) => {
        if (init?.method !== "POST") return (before as typeof fetch)(input as RequestInfo, init);
        sent.push(JSON.parse(String(init.body)));
        return Promise.resolve(Response.json({ error: "it changed since it was opened" }, { status: 409 }));
      }) as typeof fetch;
      try {
        press(box()!.parentElement as HTMLElement, "Save");
        const body = host.ownerDocument.body;
        const confirm = () => [...body.querySelectorAll("dialog button")].find((one) => one.textContent?.trim() === "Save") as HTMLElement | undefined;
        await eventually(() => confirm() !== undefined, 2_000, "the question");
        confirm()!.click();
        await eventually(() => host.textContent?.includes("it changed since it was opened") === true, 2_000, "the refusal");
      } finally {
        globalThis.fetch = before;
      }
      await reread("a = 4\n", "/z/config.toml");
      expect(box()!.value).toBe("a = 1\nb = 2\n");
    });
    expect(sent).toEqual([{ content: "a = 1\nb = 2\n", expected: "a = 1\n" }]);
  });

  test("is let go once saved: the next change made to the file is shown", async () => {
    answer(holds("a = 1\n"));
    await renderPage("/agents/settings", async (host, app) => {
      const box = () => host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Settings file"]');
      await eventually(() => host.textContent?.includes("Settings file") === true, 2_000, "the card");
      ([...host.querySelectorAll("button")].find((one) => one.textContent?.includes("Settings file")) as HTMLElement).click();
      await eventually(() => box()?.value === "a = 1\n", 2_000, "the file");
      type(box()!, "a = 2\n");
      await enabled(box()!.parentElement as HTMLElement, "Save");
      const before = globalThis.fetch;
      globalThis.fetch = ((input: unknown, init?: RequestInit) => {
        if (init?.method !== "POST") return (before as typeof fetch)(input as RequestInfo, init);
        answer(holds("a = 2\n"));
        return Promise.resolve(Response.json({ ok: true }));
      }) as typeof fetch;
      try {
        press(box()!.parentElement as HTMLElement, "Save");
        const confirm = () => [...host.ownerDocument.body.querySelectorAll("dialog button")].find((one) => one.textContent?.trim() === "Save") as HTMLElement | undefined;
        await eventually(() => confirm() !== undefined, 2_000, "the question");
        confirm()!.click();
        await eventually(() => host.textContent?.includes("Unsaved changes") === false, 2_000, "saved");
      } finally {
        globalThis.fetch = before;
      }
      answer(holds("a = 3\n"));
      await app.queryClient.invalidateQueries({ queryKey: ["config"] });
      await eventually(() => box()?.value === "a = 3\n", 2_000, "the file as it is now");
    });
  });
});
