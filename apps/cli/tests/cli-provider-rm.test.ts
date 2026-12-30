/** `nouride provider rm` says what became of the profile's saved key. */

import { expect, spyOn, test } from "bun:test";
import type { Client } from "@nouride/cli-kit";
import { provider } from "../src/commands/provider.ts";

async function removed(answer: Record<string, unknown>): Promise<string> {
  const lines: string[] = [];
  const log = spyOn(console, "log").mockImplementation((line: string) => void lines.push(line));
  try {
    await provider({ del: async () => ({ ok: true, restartRequired: false, ...answer }) } as unknown as Client, ["rm", "spare"]);
  } finally {
    log.mockRestore();
  }
  return lines.join("\n");
}

test("says the key is deleted, or that it stays and why", async () => {
  expect(await removed({ secret: "spare_api_key" })).toContain("its saved key spare_api_key is deleted");
  expect(await removed({ secret: "spare_api_key", keyStays: "used" })).toContain("spare_api_key stays: something else uses it");
  expect(await removed({ secret: "spare_api_key", keyStays: "failed" })).toContain("could not be deleted: nouride secret rm spare_api_key");
  expect(await removed({})).not.toContain("saved key");
});
