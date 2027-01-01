/**
 * A coding CLI account's sign-in as it ends on the Models page. One that did not sign in was taken off the page at the
 * first look, with what the CLI printed, and only "Sign in" was left.
 */

import { describe, expect, test } from "bun:test";
import { answer, buttons, press, recordPosts, renderPage, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const ok = (body: unknown) => ({ status: 200, body });
const CLI = { id: "claude-code", name: "Claude Code", asks: true, installed: true, install: "x", shared: false, canLogin: true, installs: true, accounts: [{ name: "default", signedIn: false, agents: [] }] };
const RUNNING = { running: true, signedIn: false, exitCode: null, links: [], output: "Paste the code here" };
const FAILED = { running: false, signedIn: false, exitCode: 1, links: [], output: "Invalid code. Sign-in failed." };
const PATH = "/cli-accounts/claude-code/default/login";
const open = (login: unknown) => answer({ "/cli-accounts": ok({ clis: [CLI] }), "/external-clis/claude-code/job": ok({ job: null }), [PATH]: ok({ login }) });
const text = (host: HTMLElement) => host.textContent ?? "";

describe("a sign-in that fails on the Models page", () => {
  test("stays, saying so with what it printed, until it is closed; a second try starts clean", async () => {
    open(FAILED);
    const rec = recordPosts({ [PATH]: ok({ login: RUNNING }) });
    try {
      await renderPage("/models?tab=clis&cli=claude-code", async (host) => {
        await eventually(() => buttons(host).includes("Sign in"), 3_000, "the account");
        press(host, "Sign in");
        await eventually(() => text(host).includes("ended without signing in"), 3_000, "that it failed");
        expect(text(host)).toContain("Invalid code. Sign-in failed.");
        press(host, "Close");
        await eventually(() => !text(host).includes("Invalid code") && buttons(host).includes("Sign in"), 3_000, "closed");
        open(RUNNING);
        press(host, "Sign in");
        await eventually(() => text(host).includes("Paste the code here"), 3_000, "the second try");
        expect(text(host)).not.toContain("Invalid code");
      });
    } finally {
      rec.restore();
    }
  });
});

describe("a sign-in the daemon no longer holds, restarted in the middle", () => {
  test("says it was cut off and how to start again", async () => {
    open(null);
    const rec = recordPosts({ [PATH]: ok({ login: RUNNING }) });
    try {
      await renderPage("/models?tab=clis&cli=claude-code", async (host) => {
        await eventually(() => buttons(host).includes("Sign in"), 3_000, "the account");
        press(host, "Sign in");
        await eventually(() => text(host).includes("was cut off before it finished"), 3_000, "that it was cut");
        press(host, "Close");
        await eventually(() => buttons(host).includes("Sign in"), 3_000, "to start again");
      });
    } finally {
      rec.restore();
    }
  });
});
