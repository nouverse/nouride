/**
 * A bot token stored while the daemon runs, after its platform refused the old one: what the alert tells an operator to
 * do is to store it and restart the connection. The adapter was handed the old token once, as the daemon started, so
 * that restart was refused again until the whole daemon was restarted.
 */

import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { Client, Events } from "discord.js";
import { Bot, GrammyError } from "grammy";
import type { Gateway, GatewayInstanceConfig } from "@nouride/shared";
import { createGateways } from "../src/index.ts";

const restores: (() => unknown)[] = [];
afterEach(async () => {
  for (const restore of restores.splice(0)) await restore();
});

/** The one connection of a daemon whose store holds `stored`, made as the daemon makes it. */
async function made(platform: "telegram" | "discord", stored: Map<string, string>): Promise<Gateway> {
  const instance: GatewayInstanceConfig = { id: `${platform}:main`, platform, name: "main", enabled: true, tokenSecret: "bot" };
  const gateways = await createGateways([instance], (name) => {
    const value = stored.get(name);
    if (value === undefined) throw new Error(`"${name}" is not set`);
    return value;
  });
  const gateway = gateways.get(instance.id)!;
  restores.push(() => gateway.stop());
  return gateway;
}

/** Telegram and Discord as they answer here: `refused-token` is refused, any other is a bot of theirs. Each token they were shown. */
function platforms(): string[] {
  const shown: string[] = [];
  const spies = [
    spyOn(Bot.prototype, "init").mockImplementation(async function (this: Bot) {
      shown.push(this.token);
      if (this.token === "refused-token") throw new GrammyError("getMe failed", { ok: false, error_code: 401, description: "Unauthorized" }, "getMe", {});
      this.botInfo = { id: 1, is_bot: true, first_name: "Nouva", username: "nouva_bot" } as Bot["botInfo"];
    }),
    spyOn(Bot.prototype, "start").mockImplementation(() => new Promise<void>(() => {})),
    spyOn(Bot.prototype, "stop").mockImplementation(async () => {}),
    spyOn(Client.prototype, "login").mockImplementation(async function (this: Client, token?: string) {
      shown.push(token!);
      if (token === "refused-token") throw Object.assign(new Error("An invalid token was provided."), { code: "TokenInvalid" });
      this.emit(Events.ClientReady, this as never);
      return token!;
    }),
    spyOn(Client.prototype, "destroy").mockImplementation(async () => {}),
  ];
  restores.push(() => spies.forEach((spy) => spy.mockRestore()));
  return shown;
}

describe.each(["telegram", "discord"] as const)("a %s connection whose token was refused", (platform) => {
  test("is restarted with the token stored since", async () => {
    const shown = platforms();
    const stored = new Map([["bot", "refused-token"]]);
    const gateway = await made(platform, stored);
    await gateway.start();
    expect(gateway.status).not.toBe("connected");

    stored.set("bot", "stored-since");
    await gateway.stop();
    await gateway.start();
    expect(shown).toEqual(["refused-token", "stored-since"]);
    expect(gateway.status).toBe("connected");
  });
});

test("a connection whose token is gone from the store is restarted with the one it had, and is not made without one", async () => {
  const shown = platforms();
  const stored = new Map([["bot", "1:a"]]);
  const gateway = await made("telegram", stored);
  stored.delete("bot");
  await gateway.start();
  expect(shown).toEqual(["1:a"]);
  expect(gateway.status).toBe("connected");

  const none = await createGateways([{ id: "telegram:none", platform: "telegram", name: "none", enabled: true, tokenSecret: "bot" }], () => {
    throw new Error("not set");
  });
  expect([...none.keys()]).toEqual([]);
});

test("a file is fetched as the bot that is connected, whatever was stored since", async () => {
  platforms();
  const stored = new Map([["bot", "1:a"]]);
  const gateway = await made("telegram", stored);
  await gateway.start();
  const bot = (gateway as unknown as { bot: Bot }).bot;
  bot.api.config.use(async () => ({ ok: true, result: { file_id: "f", file_unique_id: "u", file_path: "photos/1.jpg" } }) as never);
  stored.set("bot", "2:another");
  const asked: string[] = [];
  const fetched = spyOn(globalThis, "fetch").mockImplementation((async (url: string | URL | Request) => {
    asked.push(String(url));
    return new Response("bytes");
  }) as typeof fetch);
  restores.push(() => fetched.mockRestore());
  await gateway.fetchAttachment!({ type: "image", url: "f", mimeType: "image/jpeg" });
  expect(asked).toEqual(["https://api.telegram.org/file/bot1:a/photos/1.jpg"]);
});
