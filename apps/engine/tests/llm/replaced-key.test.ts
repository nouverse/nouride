/**
 * A provider's key replaced in the store while the daemon runs, where nothing says which provider it is for: on the
 * Secrets page, by `nouride secret set`, by an agent's `secret_save`. A client holds the key it was built with, so it is
 * built again for the next call; otherwise every turn went on being refused with the old key until a restart.
 */

import { describe, expect, test } from "bun:test";
import { SecretStore } from "@nouride/secrets";
import { parseConfig } from "@/modules/config/global/index.ts";
import { setSecret } from "@/modules/config/settings/secrets.ts";
import { ProviderRegistry } from "@/modules/llm/providers.ts";
import { tempDir } from "../helpers.ts";

/** A registry over a real store, and the key each request it made carried. */
async function registry(stored: string) {
  const sent: { url: string; key: string | null }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    sent.push({ url, key: new Headers(init.headers).get("authorization") });
    return url.endsWith("/models") ? Response.json({ data: [{ id: "m", context_window: 64_000 }] }) : Response.json({ choices: [{ message: { content: "ok" }, finish_reason: "stop" }] });
  }) as unknown as typeof fetch;
  const secrets = await SecretStore.open(tempDir("replaced-key"), {});
  await secrets.set("gw_key", stored);
  const providers = new ProviderRegistry(parseConfig({ providers: { gw: { kind: "openai", base_url: "https://gw.test/v1", api_key: "gw_key" } } }).providers, secrets, { fetchImpl });
  const ask = async () => {
    await providers.get("gw").chat({ model: "m", messages: [{ role: "user", content: "hi" }] });
    return sent.findLast((one) => !one.url.endsWith("/models"))?.key;
  };
  return { secrets, providers, ask, listings: () => sent.filter((one) => one.url.endsWith("/models")).map((one) => one.key) };
}

describe("a provider's key replaced in the store", () => {
  test("is what the next call carries, and what the endpoint's listing is asked with again", async () => {
    const { secrets, providers, ask, listings } = await registry("first-key");
    expect(await ask()).toBe("Bearer first-key");
    await providers.catalog.listing("gw");

    expect(await setSecret({ secrets }, { name: "gw_key", value: "second-key" })).toMatchObject({ ok: true });
    expect(await ask()).toBe("Bearer second-key");
    await providers.catalog.listing("gw");
    expect(listings()).toEqual(["Bearer first-key", "Bearer second-key"]);
  });

  test("the same client answers while the key is the same, or is gone from the store", async () => {
    const { secrets, providers, ask } = await registry("first-key");
    const client = providers.get("gw");
    await setSecret({ secrets }, { name: "another_key", value: "of something else" });
    expect(providers.get("gw")).toBe(client);
    await secrets.delete("gw_key");
    expect(await ask()).toBe("Bearer first-key");
  });
});
