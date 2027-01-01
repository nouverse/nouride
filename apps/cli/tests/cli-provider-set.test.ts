/** `nouride provider set`: what is not given stays what the profile has. */

import { expect, spyOn, test } from "bun:test";
import type { Client } from "@nouride/cli-kit";
import { provider } from "../src/commands/provider.ts";

const HEADERS = { "x-team": null, "x-session": "{session}" };

/** What a command posts: the profile it saves, and the test of its key before that. */
async function sent(args: string[], path = "/providers") {
  let body: Record<string, unknown> = {};
  const client = {
    get: async () => ({ providers: [{ name: "claude", kind: "anthropic", baseUrl: "https://api.anthropic.com", headers: HEADERS }] }),
    post: async (to: string, given: Record<string, unknown>) => {
      if (to === path) body = given;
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

test("a new key is tried with the profile's extra headers, and at another address without them", async () => {
  const tried = (args: string[]) => sent(args, "/providers/probe");
  const own = { kind: "anthropic", baseUrl: "https://api.anthropic.com", apiKey: "k", name: "claude", headers: HEADERS };
  expect(await tried(["set", "Claude", "--key", "k"])).toEqual(own);
  expect(await tried(["set", "claude", "--key", "k", "--kind", "anthropic", "--url", "https://api.anthropic.com"])).toEqual(own);
  expect(await tried(["set", "claude", "--key", "k", "--url", "https://api.anthropic.com/"])).toEqual({ ...own, baseUrl: "https://api.anthropic.com/" });
  expect(await tried(["set", "claude", "--key", "k", "--url", "https://proxy.example/v1"])).toEqual({ kind: "anthropic", baseUrl: "https://proxy.example/v1", apiKey: "k" });
  // `add` with the name of one that is there writes over it, and its headers stay; a new name has none.
  expect(await tried(["add", "claude", "--key", "k", "--kind", "anthropic", "--url", "https://api.anthropic.com"])).toEqual(own);
  expect(await tried(["add", "other", "--key", "k", "--url", "https://api.anthropic.com"])).toEqual({ kind: "openai", baseUrl: "https://api.anthropic.com", apiKey: "k" });
});
