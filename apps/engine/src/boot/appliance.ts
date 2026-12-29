/**
 * The seam between this daemon and `nouride-appliance`, and nothing else.
 *
 * Hardware pairing and licensing live in that plugin, outside this source tree, so that
 * `--external nouride-appliance` genuinely removes them from every build but Pro.
 * What is left here is the load, the schedule and the refusal — the three things that are about
 * *this daemon* rather than about appliances.
 *
 * ## The refusal
 *
 * A build with no plugin that finds a Box's `device.json` **stops**, rather than starting and quietly
 * being an ordinary daemon. The same shape as `[dashboard.oauth]` on a build with no sign-in flow,
 * and for the same reason: the alternative is a box that boots, never appears in its owner's
 * account, and gives nobody a sentence to search for. Somebody would check the QR code, the claim
 * page and the network before suspecting the download.
 *
 * A server's is no such mistake: Community takes a license and goes on to the build it brings, and is what comes back
 * when that build does not start (`modules/license`). It runs as it is, and its License page says what it has.
 *
 * ## Why the timer is here
 *
 * The plugin schedules nothing. `ctx.backgroundTimers` is what shutdown clears before the database
 * closes, and a subsystem that holds its own timers is one that fires inside the shutdown sequence.
 */

import { busyWith } from "@/modules/update/self-update.ts";
import { contained, createLogger, NourideError } from "@nouride/shared";
import type { ApplianceEvent, ApplianceRunner } from "nouride-appliance";
import { EDITION } from "@/commons/build.ts";
import type { DaemonContext } from "@/commons/context.ts";
import type { JobsPort } from "@/modules/jobs/jobs.store.ts";
import { identityOn, takeLicenseBack, type Licenses } from "@/modules/license/index.ts";
import { setReleaseSource } from "@/modules/update/index.ts";
import { startApplianceUpdates } from "@/boot/appliance-updates.ts";
import { provedHealthy, watchPendingUpdate } from "@/modules/update/confirm.ts";
import { buildHealth } from "@/modules/web/health.ts";
import { gatherInstallFacts, installDirFor, installTarget } from "@/modules/update/facts.ts";
import { UserStore } from "@/modules/users/users.store.ts";
import { refreshInstalledUnit } from "@/service/drift.ts";
import { bringRootSet } from "@/service/root-set.ts";

/** What the seam needs from the rest of boot for updates: whether anyone is using the daemon, and a way to restart it. */
export interface UpdateBootDeps {
  pipeline: { stats(): { running: number; waiting: number; completed: number } };
  jobs: Pick<JobsPort, "listSnapshots">;
  requestRestart(reason: string): void;
  /** The License page's service, which goes on from here with what was under way when the last process ended. */
  licenses?: Pick<Licenses, "begin" | "putBack">;
  /** How often a new version looks for its proof of life before it confirms itself; a test's own. */
  confirmPollMs?: number;
}

/**
 * Load the appliance plugin when this build has it and this install an identity, and — licensed or not — confirm an
 * update this process is the new version of (`modules/update/confirm.ts`). Its proof of life is a sync the service
 * answered where a license runs here, and `offBoxHealthy` anywhere else: asked of what runs at each look, as a license
 * can be taken while an update still proves itself.
 */
export async function startApplianceIfPresent(
  ctx: DaemonContext,
  version: string,
  gateway: { resetAccounts(): Promise<number> } | null | undefined,
  deps: UpdateBootDeps,
): Promise<void> {
  const { dataDir } = ctx.config.daemon;
  if (takeLicenseBack(dataDir)) log.info("the license put aside for an older version is back: this one runs with it");
  const licensed = startLicensed(ctx, version, gateway, { busy: busyWith(deps.pipeline, deps.jobs), requestRestart: deps.requestRestart });
  await licensed.start();
  watchPendingUpdate({
    installDir: installDirFor(dataDir),
    version,
    edition: EDITION,
    healthy: () => licensed.runner()?.syncedSinceBoot() ?? offBoxHealthy(ctx, deps.pipeline),
    report: async (report) => licensed.runner()?.reportUpdate(report),
    requestRestart: deps.requestRestart,
    // The unit this version writes, on a privileged install running as root: what an update alone never changed.
    // And what root installed beside it, which the helper brings to this version where the daemon is not root.
    onConfirmed: () => Promise.all([refreshInstalledUnit({ info: log.info.bind(log), warn: log.warn.bind(log) }), bringRootSet()]),
    onEditionPutBack: () => void deps.licenses?.putBack(),
    timers: ctx.backgroundTimers,
    ...(deps.confirmPollMs !== undefined ? { pollMs: deps.confirmPollMs } : {}),
  });
  deps.licenses?.begin(licensed.start);
}

/** Proof of life where no box service vouches for a new version: what `/health` reports, and what the queue has done. */
export function offBoxHealthy(ctx: DaemonContext, pipeline: UpdateBootDeps["pipeline"], upMs = performance.now()): boolean {
  const { payload } = buildHealth(ctx);
  return provedHealthy({ status: payload.status, gateways: Object.values(payload.gateways), handled: pipeline.stats().completed, upMs });
}

const log = createLogger("appliance");

class ApplianceUnsupportedError extends NourideError {
  override name = "ApplianceUnsupportedError";
  constructor(message: string) {
    super("appliance_unsupported", message, "This build cannot pair with Nouverse as an appliance.");
  }
}

/** The plugin's own lines, in the daemon's log: it cannot reach the logger. */
export function emit(events: ApplianceEvent[]): void {
  for (const event of events) log[event.level](event.message, event.data ?? {});
}

/**
 * The runner of the identity on file, its loops and its updates, with `ctx.appliance` set while there is one.
 *
 * `start` runs once at boot, and again when a license is taken while this Pro runs: the new runner takes the old one's
 * place in everything that asks for one, and the loops of the one before end at their next step. So taking a license
 * restarts nothing.
 */
function startLicensed(
  ctx: DaemonContext,
  version: string,
  gateway: { resetAccounts(): Promise<number> } | null | undefined,
  updates: { busy(): boolean; requestRestart(reason: string): void },
): { start(): Promise<void>; runner(): ApplianceRunner | null } {
  let current: ApplianceRunner | null = null;
  return {
    runner: () => current,
    async start() {
      const created = await loadRunner(ctx, version, gateway);
      // No identity, on a build that could have used one: an ordinary daemon, until it is given a license.
      if (!created) return;
      emit(created.events);
      const { runner } = created;
      const first = current === null;
      current = runner;
      ctx.appliance = runner;
      // Its updates come from the Nouverse service, not the public mirror, which carries no Pro build. The update
      // plugin still verifies and swaps; this only says where to look.
      setReleaseSource(runner.releaseSource());
      if (first) startApplianceUpdates(ctx, () => current!, updates);

      const stillRuns = <T>(step: () => Promise<T>) => async (): Promise<T | null> => (current === runner ? step() : null);
      // Nothing waits on the first sync. A box whose uplink is down must reach `ready` exactly as fast as one whose
      // uplink is up: the license it holds was verified offline while this ran, and a sync that never answers changes
      // nothing about whether the daemon can hold a conversation.
      applianceLoop("sync", stillRuns(() => runner.sync()), 0, ctx.backgroundTimers);
      // The local step: the setup hotspot and its portal when the box has no network, and on every board the
      // upkeep that must not wait on Wi-Fi.
      applianceLoop("local step", stillRuns(() => runner.onboard()), 0, ctx.backgroundTimers);
    },
  };
}

/** The plugin, or null on a build without it: the correct state of every edition but Pro. */
async function loadPlugin() {
  try {
    const mod = await import("nouride-appliance");
    // Calling the verifier is what keeps the build marker alive through minification, and the
    // cheapest proof that what resolved is the real module rather than an empty object a bundler
    // left behind.
    return typeof mod.verifyApplianceEdition === "function" && mod.verifyApplianceEdition() ? mod : null;
  } catch {
    return null;
  }
}

/** The plugin's runner for the identity on file; null without one, and on a build with no plugin. */
async function loadRunner(ctx: DaemonContext, version: string, gateway: { resetAccounts(): Promise<number> } | null | undefined): Promise<{ runner: ApplianceRunner; events: ApplianceEvent[] } | null> {
  const { dataDir } = ctx.config.daemon;
  const plugin = await loadPlugin();
  if (!plugin) {
    if (identityOn(dataDir)?.kind !== "box") return null;
    throw new ApplianceUnsupportedError(
      "This install has an appliance identity (appliance/device.json in the data directory), " +
        "but this build has no appliance support. Only the pro edition carries " +
        "pairing and licensing. Either run a device build, or remove that file to run this as an " +
        "ordinary daemon.",
    );
  }
  const users = new UserStore({ db: ctx.db });
  return plugin.createAppliance({
    dataDir,
    version,
    // The engine's facts, handed in: the plugin worked them out again and got the port wrong once an owner moved it.
    dashboardPort: ctx.config.dashboard.port,
    gatewayPort: gateway ? ctx.config.nougate.port : null,
    installDir: installDirFor(dataDir),
    target: installTarget(await gatherInstallFacts(dataDir)),
    accounts: { reset: async () => users.resetAll() },
    ...(gateway ? { gateway } : {}),
  });
}

/**
 * One loop per job the plugin has — the sync, and the box's local step (Wi-Fi onboarding and the upkeep beside it) —
 * each rescheduled by its own answer. A step that answers null ends its loop.
 *
 * Each timer goes into `timers`, `ctx.backgroundTimers`, so the shutdown sequence can clear it before the database
 * closes underneath it; and it is `unref`'d, so a pending step never holds the process open through shutdown.
 */
export function applianceLoop(
  name: string,
  step: () => Promise<{ nextInSeconds: number; events: ApplianceEvent[] } | null>,
  seconds: number,
  timers: ReturnType<typeof setInterval>[],
): void {
  const timer = setTimeout(
    contained(log, "an appliance loop could not go on", () =>
      // `then(step)`, not `step()`: a step that throws before it has a promise to reject takes the same path as one
      // that rejects. Called bare, that throw was an uncaught exception, which ended the loop and the daemon with it.
      Promise.resolve()
        .then(step)
        .then((result) => {
          if (!result) return;
          emit(result.events);
          applianceLoop(name, step, result.nextInSeconds, timers);
        })
        .catch((err: unknown) => {
          // A step that throws must not end the loop, or one bad response retires the box.
          log.warn(`appliance ${name} threw`, { error: String(err) });
          applianceLoop(name, step, 300, timers);
        }),
    { loop: name }),
    seconds * 1000,
  );
  timer.unref?.();
  timers.push(timer as unknown as ReturnType<typeof setInterval>);
}
