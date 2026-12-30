/**
 * The setup's provider step says "Connected" of what was tested. An edit of the extra headers left the word standing,
 * of a connection that had not been tried.
 */

import { describe, test } from "bun:test";
import { answer, press, recordPosts, renderPage, type, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const ok = (body: unknown) => ({ status: 200, body });

describe("a tested provider on the setup", () => {
  test("is no longer said to answer once its extra headers are edited", async () => {
    answer({ "/setup/state": ok({ complete: false, hasAdmin: true, hasUser: true, hasProvider: false, hasAgent: false }) });
    const rec = recordPosts({ "/setup/probe": ok({ ok: true, models: [] }) });
    try {
      await renderPage("/setup", async (host) => {
        const key = () => host.querySelector<HTMLInputElement>('input[type="password"]');
        await eventually(() => key() !== null, 3_000, "the form");
        type(key()!, "sk-test");
        await eventually(() => [...host.querySelectorAll("button")].some((one) => one.textContent?.trim() === "Test Connection" && !one.disabled), 3_000, "the test offered");
        press(host, "Test Connection");
        await eventually(() => host.textContent?.includes("Connected, and it answers.") === true, 3_000, "tested");
        type(host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Extra headers"]')!, "X-Plan: two");
        await eventually(() => host.textContent?.includes("Connected, and it answers.") === false, 3_000, "the word taken away");
      });
    } finally {
      rec.restore();
    }
  });
});
