/**
 * The license service as boot makes it (`boot/license.ts`), on an install that is a compiled Community under a service
 * manager: a code from the Library, all the way to Pro's program in place and the restart into it.
 *
 * Everything between is what a daemon runs: the check, the transfer from an address Nouverse gives, the marker the
 * service's guard reads. Stood in for are Nouverse with its storage, on a port of this machine, and the last step
 * alone, the update package's own check of a signature and swap (`packages/update/tests`).
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { openDatabase, serveHttp, type HttpServer, type SqliteDb } from "@nouride/runtime";
import { addLogSink, type LogEntry } from "@nouride/shared";
import { AuditLog } from "@/commons/audit.store.ts";
import type { DaemonContext } from "@/commons/context.ts";
import { VERSION } from "@/commons/version.ts";
import { migrate } from "@/db/index.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import * as plugin from "../../../../packages/update/src/index.ts";
import { eventually } from "../wait.ts";
import { ANSWERS, BUILD, dataDirectory, ID } from "./nouverse.ts";

/** What the last step was handed: the edition it holds the build to, and the bytes that were downloaded. */
let installed: { edition: string; artifact: string; bytes: string }[] = [];
let installDir = "";
mock.module("nouride-update", () => ({
  ...plugin,
  installStaged: async (input: { edition: string; artifact: string; tarball: string }) => {
    installed.push({ edition: input.edition, artifact: input.artifact, bytes: readFileSync(input.tarball, "utf8") });
    const backupDir = join(installDir, ".nouride-previous");
    mkdirSync(backupDir, { recursive: true });
    return { replaced: ["nouride"], backupDir, bytes: 1, sha256: "ab" };
  },
}));
const build = { ...(await import("@/commons/build.ts")) };
/** What this process is stamped as: a compiled build of one edition or the other. */
const compiledAs = (edition: "basic" | "pro") => mock.module("@/commons/build.ts", () => ({ ...build, EDITION: edition, COMPILED: true }));
compiledAs("basic");
const { bootLicenses } = await import("@/boot/license.ts");
const { resolveUpdateProvider } = await import("@/modules/update/index.ts");
const { installTarget, gatherInstallFacts } = await import("@/modules/update/facts.ts");

const logged: LogEntry[] = [];
const PRO = "the Pro build, as it was packed";
let nouverse: HttpServer;
/** What it was asked of the Pro there is, as the address says it. */
let offers: URLSearchParams[] = [];
const env = { NOURIDE_LICENSE_SERVICE_URL: process.env.NOURIDE_LICENSE_SERVICE_URL, NOURIDE_SERVICE_KIND: process.env.NOURIDE_SERVICE_KIND };

let home: ReturnType<typeof dataDirectory>;
let db: SqliteDb;
let target = "";

beforeAll(async () => {
  addLogSink((entry) => void logged.push(entry));
  nouverse = serveHttp({
    port: 0,
    hostname: "127.0.0.1",
    fetch: (request) => {
      const { pathname, origin, searchParams } = new URL(request.url);
      if (pathname.endsWith("/offer")) offers.push(searchParams);
      const artifact = `nouride-pro-${target}`;
      const offer = { ...ANSWERS.offer.body, payload: { ...ANSWERS.offer.body.payload, build: { state: "available", tag: BUILD.tag }, targets: [target] } };
      const build = { ...BUILD, artifact, url: `${origin}/storage/pro.tar.gz?opens=1`, checksumUrl: `${origin}/storage/CHECKSUMS-pro`, signatureUrl: `${origin}/storage/CHECKSUMS-pro.sig`, expiresAt: new Date(Date.now() + 900_000).toISOString() };
      const answers: Record<string, () => Response> = {
        "/api/licenses/nouride/offer": () => Response.json(offer),
        "/api/licenses/nouride/take": () => Response.json(ANSWERS.taken.body),
        "/api/licenses/nouride/build": () => Response.json({ success: true, message: "OK", payload: { build }, error: null }),
        "/storage/pro.tar.gz": () => new Response(PRO),
      };
      return answers[pathname]?.() ?? new Response("nothing here", { status: 404 });
    },
  });
  process.env.NOURIDE_LICENSE_SERVICE_URL = `http://127.0.0.1:${nouverse.port}`;
  process.env.NOURIDE_SERVICE_KIND = "systemd";
  expect(await resolveUpdateProvider()).toBe(true);
});
afterAll(() => {
  void nouverse.stop(true);
  for (const [name, value] of Object.entries(env)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
});

beforeEach(async () => {
  home = dataDirectory();
  installDir = join(home.dataDir, "..", "..");
  db = openDatabase(":memory:");
  await migrate(db);
  target = installTarget(await gatherInstallFacts(home.dataDir)) ?? "";
  installed = [];
  offers = [];
  logged.length = 0;
});
afterEach(() => {
  db.close();
  home.remove();
});

function daemon(track: "latest" | "lts" = "latest") {
  const config = structuredClone(DEFAULT_CONFIG);
  config.daemon.dataDir = home.dataDir;
  config.update.track = track;
  const ctx = { config, db, backgroundTimers: [] } as unknown as DaemonContext;
  const restarts: string[] = [];
  const work = { running: 0, looks: 0 };
  const audit = new AuditLog(db);
  const licenses = bootLicenses(ctx, {
    pipeline: { stats: () => ((work.looks += 1), { running: work.running, waiting: 0 }) },
    jobs: { listSnapshots: () => [] },
    audit,
    requestRestart: (reason) => void restarts.push(reason),
  });
  return { ctx, licenses, restarts, work, audit };
}

describe("the license service boot makes", () => {
  test("a code from the Library puts Pro in place, and this process ends once nothing runs in it", async () => {
    const { licenses, restarts, work, audit } = daemon();
    expect(await licenses.status()).toMatchObject({ edition: "community", install: "self", build: "available", license: null });

    work.running = 1;
    await licenses.enterCode("Qm7r-code", "web:ana");
    await eventually(() => installed.length === 1);
    expect(installed).toEqual([{ edition: "pro", artifact: `nouride-pro-${target}`, bytes: PRO }]);
    const marker = join(installDir, ".nouride-pending-update");
    await eventually(() => existsSync(marker));
    // What the service's guard puts back when Pro does not come up, and what that start confirms itself as.
    expect(JSON.parse(readFileSync(marker, "utf8"))).toMatchObject({ from: VERSION, editions: { from: "basic", to: "pro" } });
    expect((await licenses.status()).change).toEqual({ step: "restarting", percent: null });
    expect(audit.ofActions(["license_taken", "edition_changed"]).map(({ action, actor }) => ({ action, actor }))).toEqual(
      expect.arrayContaining([{ action: "license_taken", actor: "web:ana" }, { action: "edition_changed", actor: "web:ana" }]),
    );

    // An answer was still being written: it is finished first.
    await eventually(() => work.looks > 0, 2_000, "whether anything runs, looked at");
    expect(restarts).toEqual([]);
    work.running = 0;
    await eventually(() => restarts.length === 1);
    expect(restarts).toEqual(["this install is Pro from the next start on"]);
  }, 10_000);

  test("Pro is asked for by what this install is and the releases it follows", async () => {
    await daemon("lts").licenses.status();
    expect(offers.map((asked) => Object.fromEntries(asked))).toEqual([{ version: VERSION, target, track: "lts" }]);
  });

  test("on Pro it is the plugin that is asked, and what it has to say of it is in the log", async () => {
    let syncs = 0;
    const held = { kind: "server", id: ID, state: "active", owner: null, ended: null, checkedAt: null, libraryUrl: "https://app.nouverse.tech/vault/library", automaticUpdates: true, unreachable: false };
    compiledAs("pro");
    try {
      const { ctx, licenses } = daemon();
      expect(await licenses.status()).toMatchObject({ edition: "pro", license: null });
      ctx.appliance = { license: () => held, proOff: () => null, sync: async () => (syncs += 1, { nextInSeconds: 60, events: [{ level: "info", message: "the license was refreshed", data: { owner: "Ana" } }] }) } as never;
      expect((await licenses.status()).license).toMatchObject({ id: ID, state: "active" });
      expect(syncs).toBe(1);
      expect(logged.filter((entry) => entry.message === "the license was refreshed")).toHaveLength(1);
    } finally {
      compiledAs("basic");
    }
  });
});
