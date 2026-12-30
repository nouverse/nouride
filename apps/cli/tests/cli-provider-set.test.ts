/** `nouride provider set`: what is not given stays what the profile has. */

import { expect, spyOn, test } from "bun:test";
import type { Client } from "@nouride/cli-kit";
import { provider } from "../src/commands/provider.ts";

async function sent(args: string[]) {
  let body: Record<string, unknown> = {};
  const client = {
    get: async () => ({ providers: [{ name: "claude", kind: "anthropic", baseUrl: "https://api.anthropic.com" }] }),
    post: async (path: string, given: Record<string, unknown>) => {
      if (path === "/providers") body = given;
      return { ok: true };
    },
  } as unknown as Client;
  const log = spyOn(console, "log").mockImplementation(() => {});
  try {
    await provider(client, args);
  } finally {
    log.mockRestore();
  }
  return body;
}

test("set without --kind keeps the profile's kind", async () => {
  expect(await sent(["set", "claude", "--url", "https://proxy.example/v1"])).toMatchObject({ kind: "anthropic", baseUrl: "https://proxy.example/v1" });
});

test("set with only a new key keeps the kind and the address", async () => {
  expect(await sent(["set", "claude", "--key", "k", "--no-probe"])).toMatchObject({ kind: "anthropic", baseUrl: "https://api.anthropic.com" });
});
