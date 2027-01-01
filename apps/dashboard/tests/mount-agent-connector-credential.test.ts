/**
 * An agent's Connectors tab, "Its own" credential: what is the library's is never said to be the agent's, and a save
 * that would write nothing cannot be pressed.
 */

import { describe, expect, test } from "bun:test";
import type { McpServer } from "@nouride/wire";
import { answer, press, renderPage, type, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const SERVER: McpServer = { name: "github", transport: "streamable-http", url: "https://github.example/mcp", on: true, credential: "library", loginAs: "library", hasCredential: true, envSecrets: [], needsLogin: false, connected: true, running: true, tools: 3, schemaBytes: 10 };

/** The "Its own" form of one server, as it is first drawn after the press. */
async function itsOwn(server: McpServer, seen: (host: HTMLElement, save: () => HTMLButtonElement) => Promise<void>): Promise<void> {
  answer({
    "/status": { status: 200, body: { status: "ready", gateways: [], providers: [], uptimeMs: 1000, agents: [{ id: "nouva", displayName: "Nouva", enabled: true, state: "running", provider: "p", model: "m", tools: [], skills: [] }] } },
    "/agents/nouva/mcp": { status: 200, body: { servers: [server] } },
  });
  await renderPage("/agents/nouva/mcp", async (host) => {
    const find = (label: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find((one) => one.textContent?.trim() === label);
    await eventually(() => Boolean(find("Its own")), 3_000, "the choice");
    press(host, "Its own");
    await eventually(() => Boolean(find("Save its credential")), 3_000, "the form");
    await seen(host, () => find("Save its credential")!);
  });
}

/** The daemon takes every PUT from here on. */
function recordPuts(): void {
  const before = globalThis.fetch;
  globalThis.fetch = ((input: unknown, init?: RequestInit) =>
    init?.method === "PUT" ? Promise.resolve(Response.json({ ok: true, restartRequired: false })) : before(input as RequestInfo, init)) as typeof fetch;
}

const keyBox = (host: HTMLElement) => host.querySelector<HTMLInputElement>('input[type="password"]')!;

describe("an agent's own credential for a connector", () => {
  test("on the library's key: the box says nothing is stored, and Save waits for a key or a login", async () => {
    const seen: unknown[] = [];
    await itsOwn(SERVER, async (host, save) => {
      seen.push(keyBox(host).placeholder, save().disabled);
      type(keyBox(host), "a-key");
      await eventually(() => !save().disabled, 2_000, "Save with a key typed");
      type(keyBox(host), "");
      await eventually(() => save().disabled, 2_000, "Save with the box emptied");
      host.querySelector<HTMLInputElement>('form input[type="checkbox"]')!.click();
      await eventually(() => !save().disabled, 2_000, "Save for a sign-in");
    });
    expect(seen).toEqual(["Its own key", true]);
  });

  test("with a key of its own: the box says one is stored", async () => {
    const seen: unknown[] = [];
    await itsOwn({ ...SERVER, credential: "own" }, async (host, save) => {
      seen.push(keyBox(host).placeholder, save().disabled);
    });
    expect(seen).toEqual(["A key is stored. Paste one to replace it", false]);
  });

  test("on the library's variables: a row is not stored for the agent, and a blank one cannot be saved", async () => {
    const seen: unknown[] = [];
    const stdio: McpServer = { ...SERVER, transport: "stdio", command: "gh-mcp", url: undefined, envSecrets: [{ name: "GITHUB_TOKEN", set: true }] };
    const value = (host: HTMLElement) => host.querySelector<HTMLInputElement>('input[aria-label="Value of GITHUB_TOKEN"]')!;
    await itsOwn(stdio, async (host, save) => {
      seen.push(value(host).placeholder, save().disabled);
    });
    await itsOwn({ ...stdio, credential: "own" }, async (host, save) => {
      seen.push(value(host).placeholder, save().disabled);
      // Back on the library's, then its own again: what was the agent's is gone.
      recordPuts();
      press(host, "The library's");
      await eventually(() => value(host) === null, 2_000, "the form put away");
      press(host, "Its own");
      await eventually(() => value(host)?.placeholder === "Paste the value", 2_000, "a row with nothing stored");
    });
    expect(seen).toEqual(["Paste the value", true, "Stored. Leave blank to keep", false]);
  });
});
