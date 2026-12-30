/** `nouride gateway`: what each action sends the daemon, and what it leaves behind when refused. */

import { expect, spyOn, test } from "bun:test";
import type { Client } from "@nouride/cli-kit";
import { gateway } from "../src/commands/gateway.ts";

/** Everything the command printed. An exit ends the run, as it would the process. */
async function ran(run: () => Promise<unknown>): Promise<string> {
  const lines: string[] = [];
  const exit = spyOn(process, "exit").mockImplementation((() => {
    throw new Error("exited");
  }) as never);
  const log = spyOn(console, "log").mockImplementation((line = "") => void lines.push(String(line)));
  const err = spyOn(console, "error").mockImplementation((line = "") => void lines.push(String(line)));
  try {
    await run();
  } catch (thrown) {
    if ((thrown as Error).message !== "exited") throw thrown;
  } finally {
    exit.mockRestore();
    log.mockRestore();
    err.mockRestore();
  }
  return lines.join("\n");
}

async function saved(args: string[], enabled = true) {
  let body: Record<string, unknown> = {};
  const client = {
    get: async () => ({ gateways: [{ id: "telegram:main", enabled }], agents: [] }),
    post: async (_path: string, sent: Record<string, unknown>) => {
      body = sent;
      return { ok: true, restartRequired: true };
    },
  } as unknown as Client;
  const out = await ran(() => gateway(client, args));
  return { body, out };
}

const MAIN = ["--platform", "telegram", "--name", "main"];

test("set says on or off only when asked, and add is on", async () => {
  expect((await saved(["set", ...MAIN, "--agent", "nox"])).body).not.toHaveProperty("enabled");
  expect((await saved(["set", ...MAIN, "--enabled"])).body.enabled).toBe(true);
  expect((await saved(["set", ...MAIN, "--disabled"])).body.enabled).toBe(false);
  expect((await saved(["add", ...MAIN])).body.enabled).toBe(true);
});

test("set says where it leaves a connection off", async () => {
  expect((await saved(["set", ...MAIN, "--agent", "nox"], false)).out).toContain("it is off: --enabled switches it on");
});
