/**
 * An agent whose first account is its own sign-in, made on its Brain tab: no token of it is kept and the Models page
 * knows nothing of it. After a restart it started on its second account, and stayed there.
 */

import { afterEach, describe, expect, test } from "bun:test";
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
