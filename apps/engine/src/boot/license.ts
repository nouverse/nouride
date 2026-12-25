/**
 * The license service with this daemon around it (`modules/license`): what it reads of this install, and the two things
 * it hands back to boot, a license the Pro plugin goes on with (`boot/appliance.ts`) and the restart into a Pro that
 * was just put in place. And for the accounts, whether Pro is on here (`modules/users/pro-off.ts`).
 */

import { machineName } from "@nouride/runtime";
import { EDITION } from "@/commons/build.ts";
import type { AuditPort } from "@/commons/audit.store.ts";
import type { DaemonContext } from "@/commons/context.ts";
import { VERSION } from "@/commons/version.ts";
import type { JobsPort } from "@/modules/jobs/jobs.store.ts";
import { createLicenseService, hostedFor, Licenses, licenseServiceUrl } from "@/modules/license/index.ts";
import { updatePending } from "@/modules/update/confirm.ts";
import { changeEdition, describeInstall, editionDownload } from "@/modules/update/index.ts";
import { busyWith, restartWhenIdle, workingJobs, type CliCommands } from "@/modules/update/self-update.ts";
import { oauthReady, oauthSupported } from "@/modules/users/oidc.ts";
import type { ProHere } from "@/modules/users/pro-off.ts";
import { emit } from "@/boot/appliance.ts";

export interface LicenseBootDeps {
  pipeline: { stats(): { running: number; waiting: number } } & Partial<CliCommands>;
  jobs: Pick<JobsPort, "listSnapshots">;
  audit: Pick<AuditPort, "record">;
  requestRestart(reason: string): void;
}

/** Asked at every request, so nothing is kept: a license that goes, or comes, is seen at the next one. */
export const proHere = (ctx: Pick<DaemonContext, "appliance" | "config">): ProHere => ({
  off: () => ctx.appliance?.proOff() ?? null,
  signIn: () => ({ password: ctx.config.dashboard.passwordLogin !== false, provider: oauthSupported() && oauthReady(ctx.config.dashboard) }),
});

export function bootLicenses(ctx: DaemonContext, deps: LicenseBootDeps): Licenses {
  const { dataDir } = ctx.config.daemon;
  return new Licenses({
    dataDir,
    edition: EDITION === "pro" ? "pro" : "community",
    version: VERSION,
    machine: machineName(),
    env: process.env,
    service: createLicenseService(licenseServiceUrl(process.env)),
    facts: () => describeInstall(dataDir),
    track: () => ctx.config.update.track,
    update: { pending: updatePending, change: (change) => changeEdition(dataDir, change), download: editionDownload },
    plugin: () => {
      const { appliance } = ctx;
      return appliance && { license: () => appliance.license(), proOff: () => appliance.proOff(), sync: async () => emit((await appliance.sync()).events) };
    },
    hostedFor: () => hostedFor(EDITION, ctx.config.dashboard.oauth.issuer !== "", process.env),
    restart: () => restartWhenIdle({ busy: busyWith(deps.pipeline, deps.jobs), jobs: workingJobs(deps.jobs, deps.pipeline), restart: () => deps.requestRestart("this install is Pro from the next start on") }),
    audit: (entry) => deps.audit.record(entry),
    timers: ctx.backgroundTimers,
  });
}
