/**
 * A second reason to stop, arriving while the daemon is already stopping.
 *
 * A second signal ends the process at once, which is right for a person who has stopped waiting. The daemon's own
 * restart and its uncaught-exception handler sent themselves one too, so two restarts that waited for the same turn
 * ended the process with the gateways still up, the database open and no clean-shutdown mark.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCommand } from "@nouride/runtime";

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "nouride-shutdown-twice-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

async function stopped(what: string): Promise<{ code: number | null; out: string }> {
  const run = await runCommand([process.execPath, "run", join(import.meta.dir, "fixtures/stopping-daemon.ts"), what, dir], {
    cwd: join(import.meta.dir, "../.."),
    timeoutMs: 4_000,
    maxOutputBytes: 64_000,
    env: { PATH: process.env.PATH ?? "/usr/bin:/bin" },
  });
  return { code: run.exitCode, out: run.stdout + run.stderr };
}

describe("what the daemon sends itself does not cut its shutdown off", () => {
  const cases = {
    "two restarts waiting for the same turn": "two-waiting",
    "two restarts asked for at the same instant": "two-at-once",
    "a restart asked for while it drains": "restart-mid-drain",
    "an uncaught exception while it drains": "throw-mid-drain",
  };
  for (const [name, what] of Object.entries(cases)) {
    test(name, async () => {
      const { code, out } = await stopped(what);
      expect(out).not.toContain("exiting immediately");
      expect(out).toContain("GATEWAY-STOPPED");
      expect(out).toContain("DB-CLOSED");
      expect(code).toBe(0);
    });
  }

  test("while a second signal from outside still ends it at once", async () => {
    const { code, out } = await stopped("signal-twice");
    expect(out).toContain("exiting immediately");
    expect(out).not.toContain("DB-CLOSED");
    expect(code).toBe(1);
  });
});
