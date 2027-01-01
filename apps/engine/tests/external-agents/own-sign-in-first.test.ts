/**
 * An agent whose first account is its own sign-in, made on its Brain tab: no token of it is kept and the Models page
 * knows nothing of it. After a restart it started on its second account, and stayed there.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { privateWorkspace } from "@nouride/persona";
import { eventually } from "../wait.ts";
import { setup, stopAll } from "./fixtures/two-accounts.ts";

afterEach(stopAll);

const OWN = { external: { profile: "default", accounts: ["default", "second"] }, limited: "none" };
const whoOf = (run: ReturnType<typeof setup>) => ({ id: "coder", name: "Coder", external: run.agent.config.external! });
/** A maker's word that an account has a window used up and nothing left beyond it. */
const spent = { limits: [{ id: "short", label: "short", windows: [{ usedPercent: 100, minutes: 300, resetsAt: Date.now() + 3_600_000 }] }], creditsLeft: false };

describe("an agent whose first account is its own sign-in", () => {
  test("starts on it after a restart, though nothing is kept of that sign-in", async () => {
    const run = setup(OWN);
    expect(run.service.rotation.accountFor(run.row, whoOf(run), "some-model")).toBe("default");
    expect((await run.chat("1").send("hello")).text).toBeTruthy();
    expect(run.service.rotation.accountOf("coder")).toBe("default");
  });

  test("leaves it for a limit, and with the second at its limit too the chat is told when each ends", () => {
    const run = setup(OWN);
    const { rotation } = run.service;
    rotation.seen(run.row, "default", spent);
    expect(rotation.accountFor(run.row, whoOf(run), "some-model")).toBe("second");
    rotation.seen(run.row, "second", spent);
    expect(() => rotation.accountFor(run.row, whoOf(run), "some-model")).toThrow(/default \(for about [^)]+\), second \(for about [^)]+\)/);
  });

  test("a turn that finds it signed out is known after a restart too, which starts on the second; the next look asks again", async () => {
    const lastLooks = {};
    const run = setup({ ...OWN, env: { FAKE_MODE: "auth" }, lastLooks });
    await expect(run.chat("1").send("hello")).rejects.toThrow("not signed in");
    expect(lastLooks).toMatchObject({ "coder|default": { signedIn: false } });
    const after = setup({ ...OWN, lastLooks });
    expect(after.service.rotation.accountFor(after.row, whoOf(after), "some-model")).toBe("second");
    // Signed in meanwhile in a terminal: what the turn found does not stand in the way of a look.
    expect((await after.service.profiles(after.agent)).find((one) => one.name === "default")).toMatchObject({ signedIn: true, reason: null });
  });

  test("is passed over where the last look, kept from before the restart, found it signed out", () => {
    const run = setup({ ...OWN, lastLooks: { "coder|default": { signedIn: false, reason: "not signed in", at: Date.now() } } });
    expect(run.service.rotation.accountFor(run.row, whoOf(run), "some-model")).toBe("second");
  });
});

/** Codex's and Grok's sign-in is a file in the agent's folder, where the second account's goes too. */
describe("where the sign-in is a file in the agent's folder", () => {
  /** An agent signed in itself (`tok-own`), at that account's limit for an hour, with `second` to go on with. */
  function ownFile() {
    const run = setup({ ...OWN, files: true, limited: "tok-own", env: { FAKE_LIMIT_RESETS: String(Math.floor(Date.now() / 1000) + 3_600) } });
    const file = join(privateWorkspace(run.agent.dir, "coder"), ".cli/fake/default/auth.json");
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, "tok-own");
    return {
      ...run,
      holds: () => readFileSync(file, "utf8"),
      /** The first account's limit is over, and the second is at its own: the agent goes back. */
      goesBack: () => {
        run.waits(3_700_000);
        run.row.env = { ...run.row.env, FAKE_LIMITED: "none" };
        run.service.rotation.seen(run.row, "second", { ...spent, limits: [{ id: "short", label: "short", windows: [{ usedPercent: 100, minutes: 300, resetsAt: Date.now() + 9_000_000 }] }] });
      },
    };
  }

  test("the second account's stands in its place for as long as the agent runs there, and it goes back to its own", async () => {
    const run = ownFile();
    const chat = run.chat("1");
    expect((await chat.send("one")).text).toContain("Coder goes on with second.");
    expect([run.starts(), run.holds()]).toEqual([["tok-own", "tok-second"], "tok-second"]);
    run.goesBack();
    await chat.send("two");
    expect([run.starts(), run.holds()]).toEqual([["tok-own", "tok-second", "tok-own"], "tok-own"]);
  });

  test("signed in anew while the agent runs on the second account: that account keeps its own, and the new one is there to go back to", async () => {
    const run = ownFile();
    const chat = run.chat("1");
    await chat.send("one");
    run.row.login = ["-e", "require('fs').writeFileSync(process.env.FAKE_HOME + '/auth.json', 'tok-new')"];
    run.service.startLogin(run.agent);
    await eventually(() => run.service.login("coder")?.running === false && run.holds() === "tok-second", 8_000, "signed in, and the second account's back in its folder");
    await run.service.keepSignIn("coder");
    await chat.send("two");
    expect(readFileSync(join(run.agent.dir, "accounts/fake/second/profile/auth.json"), "utf8")).toBe("tok-second");
    run.goesBack();
    await chat.send("three");
    expect([run.starts().at(-1), run.holds()]).toEqual(["tok-new", "tok-new"]);
  });
});
