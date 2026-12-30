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

test("--token-secret reaches the daemon", async () => {
  expect((await saved(["add", ...MAIN, "--token-secret", "my-bot"])).body.tokenSecret).toBe("my-bot");
});

test("set says where it leaves a connection off", async () => {
  expect((await saved(["set", ...MAIN, "--agent", "nox"], false)).out).toContain("it is off: --enabled switches it on");
});

const THEN = ["--then", "check", "--agent", "a", "--gateway", "telegram:main", "--chat", "1"];

/** `restart` against a daemon whose restart route answers `refusal`, with what it scheduled and took back. */
async function restarted(id: string, refusal?: number) {
  const calls: string[] = [];
  let prompt = "";
  const client = {
    get: async () => ({ gateways: [{ id: "telegram:main" }], agents: [] }),
    post: async (path: string, body: { payload: { message: string } }) => {
      calls.push(`post ${path}`);
      prompt = body.payload.message;
      return { job: { id: "job_1" } };
    },
    softPost: async () => {
      if (refusal) throw Object.assign(new Error("refused"), { status: refusal });
      return { status: "connected" };
    },
    del: async (path: string) => void calls.push(`del ${path}`),
  } as unknown as Client;
  await ran(() => gateway(client, ["restart", id, ...THEN]));
  return { calls, prompt };
}

test("restarting a connection that is not there schedules nothing", async () => {
  expect((await restarted("telegram:mian")).calls).toEqual([]);
});

test("a restart the daemon refuses takes its follow-up back", async () => {
  expect((await restarted("telegram:main", 403)).calls).toEqual(["post /cron", "del /cron/job_1"]);
});

test("the follow-up of a connection's restart does not say the daemon restarted", async () => {
  const { calls, prompt } = await restarted("telegram:main");
  expect(calls).toEqual(["post /cron"]);
  expect(prompt).toContain("A restart of the connection telegram:main was asked for since");
  expect(prompt).not.toContain("daemon has restarted");
});
