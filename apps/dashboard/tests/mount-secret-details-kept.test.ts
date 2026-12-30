/**
 * "Save details" sends what the person changed in the rows: a detail added by somebody else while they were open was
 * taken for one the person removed.
 */

import { expect, test } from "bun:test";
import { answer, press, renderPage, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const listed = (fields: Record<string, string>, addedBy: string) =>
  answer({
    "/secrets": { status: 200, body: { secrets: [{ name: "github_token", origin: "store", usedBy: [], shadowed: false, fields, addedBy, addedAt: "2026-11-05T00:00:00Z" }] } },
    "/secrets/github_token": { status: 200, body: { ok: true } },
  });

test("a detail added while the rows were open is not removed by saving them", async () => {
  listed({ site: "github.com" }, "agent:nora");
  const sent: string[] = [];
  await renderPage("/secrets", async (host) => {
    const real = globalThis.fetch;
    globalThis.fetch = ((input: string, init?: RequestInit) => {
      if (init?.method && init.method !== "GET") sent.push(String(init.body));
      return real(input, init);
    }) as typeof fetch;
    await eventually(() => host.textContent?.includes("by nora") === true, 3_000, "the row");
    press(host, "Details");
    await eventually(() => host.textContent?.includes("Save details") === true, 3_000, "the rows");
    listed({ site: "github.com", username: "ren" }, "agent:ren");
    press(host, "Refresh");
    await eventually(() => host.textContent?.includes("by ren") === true, 3_000, "read again");
    press(host, "Save details");
    await eventually(() => host.textContent?.includes("Save details") === false, 3_000, "saved");
    globalThis.fetch = real;
  });
  expect(sent).toEqual([]);
}, 20_000);
