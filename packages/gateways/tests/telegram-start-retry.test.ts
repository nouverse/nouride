/**
 * A Telegram server error while the bot starts, as grammY retries it.
 *
 * `start()` first clears any webhook (`deleteWebhook`), retried on a 5xx with a pause that doubles from 50 ms. grammY
 * 1.45.1 handed that pause, counted in milliseconds, to a `sleep` that took seconds: two 5xx from Telegram held the first
 * poll a hundred seconds, and the bot read as connected while nothing came in. 1.48.0's `sleep` takes milliseconds.
 * This starts the adapter as the daemon does, with Telegram's answers given here, and asks that it polls within seconds.
 */

import { afterEach, expect, spyOn, test } from "bun:test";
import { Api, Bot, GrammyError } from "grammy";
import { TelegramGateway } from "../src/channels/telegram/gateway.ts";
import { eventually } from "./wait.ts";

const restores: (() => void)[] = [];
afterEach(() => {
  for (const restore of restores.splice(0)) restore();
});

test("a 5xx from Telegram twice as the bot starts holds its first poll a moment, not a hundred seconds", async () => {
  const ME = { id: 1, is_bot: true, first_name: "Nouva", username: "nouva_bot" } as Bot["botInfo"];
  const getMe = spyOn(Api.prototype, "getMe").mockImplementation(async () => ME as Awaited<ReturnType<Api["getMe"]>>);
  let failures = 0;
  const deleteWebhook = spyOn(Api.prototype, "deleteWebhook").mockImplementation(async () => {
    if (failures < 2) {
      failures += 1;
      throw new GrammyError("Call to 'deleteWebhook' failed!", { ok: false, error_code: 502, description: "Bad Gateway" }, "deleteWebhook", {});
    }
    return true;
  });
  let polledAt = 0;
  const getUpdates = spyOn(Api.prototype, "getUpdates").mockImplementation((_params, signal) => {
    polledAt ||= Date.now();
    // A poll that waits, as Telegram's does, until the bot stops it.
    return new Promise((resolve) => signal?.addEventListener("abort", () => resolve([]), { once: true }));
  });
  restores.push(() => (getMe.mockRestore(), deleteWebhook.mockRestore(), getUpdates.mockRestore()));

  const gateway = new TelegramGateway({ id: "telegram:main", platform: "telegram", token: "1:a", mode: "polling", resilience: { reconnectBackoffMs: 3_600_000 } });
  const startedAt = Date.now();
  await gateway.start();
  restores.push(() => void gateway.stop());

  await eventually(() => polledAt > 0, 5_000, "the first poll");
  expect(failures).toBe(2);
  expect(deleteWebhook).toHaveBeenCalledTimes(3);
  // The pause before the third try is grammY's 100 ms backoff, now in milliseconds.
  expect(polledAt - startedAt).toBeLessThan(3_000);
});
