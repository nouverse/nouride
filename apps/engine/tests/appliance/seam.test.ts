/**
 * What the boot seam hands the appliance plugin (`boot/appliance.ts`), and the account reset it is handed.
 *
 * The plugin worked these out again — 18254 and 18256 written into four places, the install directory as two levels
 * above the data directory, musl by looking for its loaders — so an owner who moved the dashboard got an "Open
 * dashboard" link and two `.local` redirects that pointed at the old port. And the setup console's account reset
 * opened the engine's database itself, beside the daemon writing it.
 *
 * And what the seam does with the plugin's runner: a license taken while this Pro runs is gone on with where it runs,
 * a new version proves itself by what runs at the time, and a build without the plugin starts beside a server's license.
 */

import { afterAll, describe, expect, mock, test, spyOn } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase } from "@nouride/runtime";
import type { DaemonContext } from "@/commons/context.ts";
import { migrate } from "@/db/index.ts";
import { markPendingUpdate, updatePending } from "@/modules/update/confirm.ts";
import { installTarget } from "@/modules/update/facts.ts";
import { checkForUpdate, resolveUpdateProvider, setReleaseSource } from "@/modules/update/index.ts";
import { UserStore } from "@/modules/users/users.store.ts";
import { rootSetAskedBy } from "@/service/root-set.ts";
import { ROLLED_BACK_FILE } from "@/service/update-guard.ts";
import { targetFor } from "../../../../packages/update/src/edition.ts";
import * as updater from "../../../../packages/update/src/index.ts";
import { eventually } from "../wait.ts";

/** Everything `createAppliance` was called with. Null back, unless a test gives a runner: an ordinary daemon. */
let handed: Record<string, unknown> | null = null;
let made: unknown = null;
let carried = true;
// Process-wide, as `mock.module` is: only the seam ever imports this name, and it does so dynamically.
mock.module("nouride-appliance", () => ({
  verifyApplianceEdition: () => (carried ? "appliance pairing and licensing active in this daemon process" : ""),
  createAppliance: (options: Record<string, unknown>) => {
    handed = options;
    return made && { runner: made, events: [] };
  },
}));
mock.module("nouride-update", () => updater);
const { startApplianceIfPresent } = await import("@/boot/appliance.ts");

const DIR = mkdtempSync(join(tmpdir(), "nouride-appliance-seam-"));
afterAll(() => rmSync(DIR, { recursive: true, force: true }));

function context() {
  const db = openDatabase(":memory:");
  migrate(db);
  const dataDir = join(DIR, "install", ".nouride", "data");
  const ctx = {
    config: { daemon: { dataDir, timezone: "UTC" }, dashboard: { port: 19999 }, nougate: { port: 19001 } },
    db,
    gateways: new Map(),
    startedAt: Date.now(),
    backgroundTimers: [],
    providerErrors: new Map(),
  } as unknown as DaemonContext;
  return { ctx, db };
}

const deps = {
  pipeline: { stats: () => ({ running: 0, waiting: 0, completed: 0 }) },
  jobs: { listSnapshots: () => [] },
  requestRestart: () => {},
} as never;

describe("the appliance seam", () => {
  test("hands the plugin the engine's own facts: the ports it set, the install directory and the target", async () => {
    const { ctx } = context();
    await startApplianceIfPresent(ctx, "0.7.9", { resetAccounts: async () => 0 }, deps);
    for (const timer of (ctx as unknown as { backgroundTimers: ReturnType<typeof setInterval>[] }).backgroundTimers) clearInterval(timer);

    expect(handed).not.toBeNull();
    expect(handed!.dashboardPort).toBe(19999);
    expect(handed!.gatewayPort).toBe(19001);
    expect(handed!.installDir).toBe(join(DIR, "install"));
    expect(handed!.target).toBe(installTarget({ platform: process.platform, arch: process.arch, musl: false }) ?? null);
  });

  test("no gateway in this process is a null port, not the default one", async () => {
    const { ctx } = context();
    await startApplianceIfPresent(ctx, "0.7.9", null, deps);
    for (const timer of (ctx as unknown as { backgroundTimers: ReturnType<typeof setInterval>[] }).backgroundTimers) clearInterval(timer);
    expect(handed!.gatewayPort).toBeNull();
  });

  test("the account reset it is handed clears this daemon's accounts and sessions, in its own database", async () => {
    const { ctx, db } = context();
    await startApplianceIfPresent(ctx, "0.7.9", null, deps);
    for (const timer of (ctx as unknown as { backgroundTimers: ReturnType<typeof setInterval>[] }).backgroundTimers) clearInterval(timer);

    const users = new UserStore({ db });
    const admin = await users.create({ username: "owner", password: "correct horse battery", role: "admin", createdBy: "test" });
    users.startSession(admin.id);
    const reset = (handed!.accounts as { reset(): Promise<number> }).reset;

    expect(await reset()).toBe(1);
    expect(users.count()).toBe(0);
    expect(db.prepare("SELECT COUNT(*) AS n FROM user_sessions").get()).toEqual({ n: 0 });
  });
});

/** An install of its own, with the timers it was left cleared after the test. */
function install(name: string) {
  const { ctx } = context();
  const root = join(DIR, name);
  const appliance = join(root, ".nouride", "data", "appliance");
  mkdirSync(appliance, { recursive: true });
  ctx.config.daemon.dataDir = join(root, ".nouride", "data");
  return {
    ctx,
    root,
    licensed: (kind?: "server") => writeFileSync(join(appliance, "device.json"), JSON.stringify({ deviceId: "NRD-SERV-TEST-0002", deviceSecret: "s".repeat(43), endpoint: "https://service.nouverse.tech", appUrl: "https://app.nouverse.tech", ...(kind ? { kind } : {}) })),
    has: (file: string) => existsSync(join(appliance, file)),
    put: (file: string, text: string) => writeFileSync(join(appliance, file), text),
  };
}

function runner(name: string, synced: () => boolean = () => true) {
  const said = { syncs: 0, looks: 0, reports: [] as { tag: string; outcome: string }[] };
  return {
    said,
    name,
    sync: async () => {
      said.syncs += 1;
      return { nextInSeconds: 0.002, events: [] };
    },
    onboard: async () => ({ nextInSeconds: 60, events: [] }),
    releaseSource: () => ({ name, releases: async () => ((said.looks += 1), []), staleness: () => null }),
    reportUpdate: async (report: { tag: string; outcome: string }) => void said.reports.push(report),
    updatePolicy: () => ({ automatic: true }),
    isCritical: () => false,
    syncedSinceBoot: synced,
  };
}

/** Boot the seam, and hand the test what the License page's service is handed: the way to go on with a new license. */
async function boot(ctx: DaemonContext, more: object = {}) {
  let takeUp!: () => Promise<void>;
  let putBack = 0;
  const licenses = { begin: (go: () => Promise<void>) => void (takeUp = go), putBack: async () => void (putBack += 1) };
  await startApplianceIfPresent(ctx, "0.7.10", null, { ...(deps as object), licenses, confirmPollMs: 2, ...more } as never);
  return { takeUp: () => takeUp(), putBack: () => putBack };
}

async function clearing(ctx: DaemonContext, work: () => Promise<void>): Promise<void> {
  try {
    await work();
  } finally {
    made = null;
    carried = true;
    setReleaseSource(null);
    rootSetAskedBy(null);
    for (const timer of ctx.backgroundTimers) clearInterval(timer);
  }
}

describe("a license taken while this Pro runs", () => {
  test("is gone on with where it runs: what asks for the runner has the new one, and nothing restarts", async () => {
    const { ctx } = install("taken");
    await clearing(ctx, async () => {
      const { takeUp } = await boot(ctx);
      expect(ctx.appliance).toBeUndefined();

      const first = runner("first");
      made = first;
      await takeUp();
      expect(ctx.appliance as unknown).toBe(first);
      await eventually(() => first.said.syncs > 1, 2_000, "the license asked about");
    });
  });

  test("and in the place of one before it, whose own asking ends", async () => {
    const { ctx } = install("taken-again");
    await clearing(ctx, async () => {
      const [first, second] = [runner("first"), runner("second")];
      made = first;
      const { takeUp } = await boot(ctx);
      await eventually(() => first.said.syncs > 0, 2_000, "the first asked about");
      made = second;
      await takeUp();
      const before = first.said.syncs;
      await eventually(() => second.said.syncs > 5, 2_000, "the second asked about");
      // One may have been on its way; the loop that would send the next is over.
      expect(first.said.syncs).toBeLessThanOrEqual(before + 1);
      expect(ctx.appliance as unknown).toBe(second);
      // Its updates too: the one before is asked for none, as it would be refused.
      expect(await resolveUpdateProvider()).toBe(true);
      await checkForUpdate(ctx.config.daemon.dataDir, true);
      expect([first.said.looks, second.said.looks]).toEqual([0, 1]);
    });
  });
});

describe("a new version proving itself", () => {
  test("by a sync where a license runs, by what the daemon does anywhere else, and by what runs at the time", async () => {
    const { ctx, root } = install("proves");
    await clearing(ctx, async () => {
      markPendingUpdate(root, { from: "0.7.9", to: "v0.7.10" });
      // Just started, and nothing handled: no proof without a license.
      const { takeUp } = await boot(ctx);
      let synced = false;
      let looks = 0;
      made = runner("licensed", () => {
        looks += 1;
        return synced;
      });
      await takeUp();
      await eventually(() => looks > 2, 2_000, "the license's own proof asked for");
      expect(updatePending(root)).toBe(true);
      synced = true;
      await eventually(() => !updatePending(root), 2_000, "the update confirmed");
      expect((made as ReturnType<typeof runner>).said.reports).toEqual([{ tag: "v0.7.10", outcome: "installed" }]);
    });
  });

  test("asks the root helper to bring what root installed to it, with a license as without", async () => {
    // A box confirmed its update and asked nothing more: the helper and its unit stayed the release before, and the line
    // saying they would be brought up "within ten minutes" stood until a restart.
    for (const licensed of [true, false]) {
      const { ctx, root } = install(`helper-${licensed}`);
      await clearing(ctx, async () => {
        markPendingUpdate(root, { from: "0.7.9", to: "v0.7.10" });
        if (licensed) made = runner("licensed");
        let asked = 0;
        rootSetAskedBy(async () => {
          asked += 1;
          return { how: "current", brought: [] };
        });
        // Six minutes up with nothing handled: proof enough where no license syncs.
        const up = spyOn(performance, "now").mockReturnValue(6 * 60_000);
        try {
          await boot(ctx);
          await eventually(() => asked === 1, 2_000, "the root helper asked");
        } finally {
          up.mockRestore();
        }
      });
    }
  });

  test("another edition that did not start is said to the License page, and a release that did not is not", async () => {
    for (const [editions, said] of [[{ from: "basic", to: "pro" }, 1], [undefined, 0]] as const) {
      const { ctx, root } = install(`put-back-${said}`);
      await clearing(ctx, async () => {
        writeFileSync(join(root, ROLLED_BACK_FILE), JSON.stringify({ from: "0.7.10", to: "0.7.10", ...(editions ? { editions } : {}) }));
        const { putBack } = await boot(ctx);
        expect(putBack()).toBe(said);
      });
    }
  });
});

describe("a build without the plugin", () => {
  test("starts beside a server's license, which is what it goes on to Pro with", async () => {
    const { ctx, licensed } = install("community");
    await clearing(ctx, async () => {
      carried = false;
      licensed("server");
      await boot(ctx);
      expect(ctx.appliance).toBeUndefined();
    });
  });

  test("and refuses to be a Nouride Box, whose owner would never find it in their account", async () => {
    const { ctx, licensed } = install("box");
    await clearing(ctx, async () => {
      carried = false;
      licensed();
      await expect(boot(ctx)).rejects.toThrow("this build has no appliance support");
    });
  });
});

test("a license put aside for an older version is back before the plugin reads it", async () => {
  const { ctx, put, has } = install("aside");
  await clearing(ctx, async () => {
    put("device.json.before-rollback", JSON.stringify({ deviceId: "NRD-SERV-TEST-0002", kind: "server" }));
    await boot(ctx);
    expect(has("device.json")).toBe(true);
    expect(has("device.json.before-rollback")).toBe(false);
  });
});

describe("the install target", () => {
  test("is the update plugin's answer for every platform the releases name", () => {
    for (const platform of ["linux", "darwin", "win32", "freebsd"]) {
      for (const arch of ["x64", "arm64", "arm", "ia32"]) {
        for (const musl of [false, true]) {
          expect(installTarget({ platform, arch, musl })).toBe(targetFor({ platform, arch, musl }));
        }
      }
    }
  });
});
