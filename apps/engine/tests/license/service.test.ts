/**
 * Taking a license and putting it to use (`modules/license/service.ts`), against a Nouverse of the test's own and a
 * real data directory: what is on disk at each moment is what a restart there would go on from.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { LicenseHeld, ProOff } from "@nouride/wire";
import { LicenseRefused, LicenseUnreachable, type Brought, type LicenseService, type Machine, type Offered, type Polled, type Taken } from "@/modules/license/client.ts";
import { attemptOn, failureOn, identityOn, keepFailure, keepLicense } from "@/modules/license/files.ts";
import { LicenseNotNow, Licenses, type LicensedPlugin, type LicensesDeps } from "@/modules/license/service.ts";
import type { InstallFacts } from "@/modules/update/facts.ts";
import { EditionNotOffered, type DownloadSnapshot, type EditionChange, type UpdatePlan } from "@/modules/update/index.ts";
import { eventually } from "../wait.ts";
import { COMMUNITY, dataDirectory, ID, JPEG, PRO, SECRET } from "./nouverse.ts";

const SERVER: InstallFacts = { version: "0.8.72", edition: "basic", installDir: "/srv/nouride", installDirWritable: true, supervisor: "systemd", restartsOnExit: true, compiled: true, platform: "linux", arch: "x64", musl: false };
const OFFER: Offered = { community: COMMUNITY, pro: PRO, build: "available", targets: ["linux-x64"], libraryUrl: "https://app.nouverse.tech/vault/library" };
/** Both as the page is given them; neither, where nothing was ever read here; and none to choose. */
const EDITIONS = { community: { from: "vault", edition: { price: null } }, pro: { from: "vault", edition: { price: { credits: "500" } } } };
const NO_EDITIONS = { community: { from: "release" }, pro: { from: "release" } };
const NO_CHOICE = { community: null, pro: null };
const PAGES = { link: "https://app.nouverse.tech/connect?code=Y0FT-J72N", url: "https://app.nouverse.tech/connect", buyUrl: "https://app.nouverse.tech/vault/products/nouride-pro?connect=Y0FT-J72N" };
const TAKEN: Taken = { identity: { deviceId: ID, endpoint: "https://service.nouverse.tech", appUrl: "https://app.nouverse.tech/", edition: "pro" }, owner: { email: "ana@example.com", name: "Ana" } };
const BUILD: Brought = { state: "build", build: { tag: "v0.8.99", notesUrl: null, artifact: "nouride-pro-linux-x64", checksumFile: "CHECKSUMS-pro", url: "https://b/1", checksumUrl: "https://b/2", signatureUrl: "https://b/3", expiresAt: Number.MAX_SAFE_INTEGER } };
const HELD: LicenseHeld & { unreachable: boolean } = { kind: "server", id: ID, state: "active", owner: TAKEN.owner, ended: null, checkedAt: 1_000_000, libraryUrl: "https://app.nouverse.tech/vault/library", automaticUpdates: true, unreachable: false };
const PENDING: Polled = { state: "pending", waiting: {} };
const IDLE: DownloadSnapshot = { status: "idle", tag: null, artifact: null, path: null, received: 0, total: null, error: null };

let at: ReturnType<typeof dataDirectory>;
let timers: ReturnType<typeof setInterval>[];
beforeEach(() => {
  at = dataDirectory();
  timers = [];
});
afterEach(() => {
  for (const timer of timers) clearInterval(timer);
  at.remove();
});

const secretOf = (machine: Machine) => machine.secret;
const files = () => (existsSync(at.appliance) ? readdirSync(at.appliance).sort() : []);

/**
 * A daemon around the service: what it was asked, in order, and what each part of it answers. The Vault's pictures are
 * had beside all of it, once it has answered, and are `editions.test.ts`'s.
 */
function daemon(over: Partial<Omit<LicensesDeps, "service">> & { service?: Partial<LicenseService>; now?: () => number } = {}) {
  const seen: string[] = [];
  const secrets: string[] = [];
  const audited: { action: string; actor: string; details: Record<string, unknown> }[] = [];
  const service: LicenseService = {
    offer: async () => (seen.push("offer"), OFFER),
    take: async (code, machine) => (seen.push(`take ${code}`), secrets.push(secretOf(machine)), TAKEN),
    connect: async (machine) => (seen.push("connect"), secrets.push(secretOf(machine)), { deviceCode: "device-code", userCode: "Y0FT-J72N", ...PAGES, expiresAt: (over.now ?? Date.now)() + 600_000, pollMs: 2 }),
    poll: async () => (seen.push("poll"), PENDING),
    picture: async () => ({ type: "image/jpeg", bytes: JPEG }),
    build: async () => (seen.push("build"), BUILD),
    ...over.service,
  };
  const licenses = new Licenses({
    dataDir: at.dataDir,
    edition: "community",
    version: "0.8.72",
    machine: "home-server",
    env: {},
    facts: async () => SERVER,
    track: () => "latest",
    update: { pending: () => false, change: async () => (seen.push("change"), { plan: { can: true, from: "0.8.72", to: "v0.8.99" } as UpdatePlan }), download: () => IDLE },
    plugin: () => undefined,
    hostedFor: () => undefined,
    restart: () => void seen.push("restart"),
    audit: (entry) => void audited.push(entry),
    timers,
    ...over,
    service,
  });
  return { licenses, seen, secrets, audited };
}

/** What a refused press was refused for, and that nothing of Nouverse's was asked for it. */
async function whyNot(press: Promise<void>): Promise<string> {
  return press.then(
    () => "taken",
    (err: unknown) => (err instanceof LicenseNotNow ? err.why : `not one of ours: ${String(err)}`),
  );
}

const licensed = () => keepLicense(at.dataDir, TAKEN, SECRET);

/** The Pro plugin with a license, as boot lends it. */
const plugin = (held: typeof HELD, over: Partial<LicensedPlugin> = {}): LicensedPlugin => ({ license: () => held, proOff: () => null, sync: async () => {}, ...over });

describe("a code entered on Community", () => {
  test("takes the license and goes on to Pro, which this Nouride is after its next start", async () => {
    let bring!: (change: EditionChange) => void;
    const asked = new Promise<EditionChange>((resolve) => (bring = resolve));
    let arrive!: () => void;
    const arrived = new Promise<void>((resolve) => (arrive = resolve));
    let snapshot: DownloadSnapshot = { ...IDLE, status: "downloading", received: 40, total: 160 };
    const { licenses, seen, audited } = daemon({
      update: {
        pending: () => false,
        change: async (change) => {
          bring(change);
          await arrived;
          return { plan: { can: true, from: "0.8.72", to: "v0.8.99" } as UpdatePlan };
        },
        download: () => snapshot,
      },
    });
    await licenses.enterCode("the-code", "ana");

    // On file, whose it is known, and the one thing asked of the updater is Pro, from this license.
    expect(identityOn(at.dataDir)).toMatchObject({ kind: "server", deviceId: ID });
    const change = await asked;
    expect(change.edition).toBe("pro");
    expect((await change.source.releases()).map(({ tag }) => tag)).toEqual(["v0.8.99"]);

    expect((await licenses.status()).change).toEqual({ step: "downloading", percent: 25 });
    snapshot = { ...snapshot, status: "ready", received: 160 };
    expect((await licenses.status()).change).toEqual({ step: "installing", percent: 100 });
    expect(seen).not.toContain("restart");
    arrive();
    await eventually(() => seen.includes("restart"), 2_000, "the restart into Pro");
    expect(await licenses.status()).toMatchObject({ change: { step: "restarting" }, license: { state: "active", owner: { email: "ana@example.com" } }, build: "available" });
    expect(audited).toEqual([
      { action: "license_taken", actor: "ana", details: { license: ID, via: "code" } },
      { action: "edition_changed", actor: "ana", details: { to: "pro", version: "v0.8.99" } },
    ]);
  });

  test("its secret is on disk before it is sent, kept through an answer that was lost, and sent again", async () => {
    const sent: { secret: string; onDisk: string | undefined }[] = [];
    let answers = 0;
    const { licenses } = daemon({
      service: {
        take: async (_code, machine) => {
          sent.push({ secret: machine.secret, onDisk: attemptOn(at.dataDir)?.secret });
          if (++answers === 1) throw new LicenseUnreachable("the line went down");
          return TAKEN;
        },
      },
    });
    await expect(licenses.enterCode("c", "ana")).rejects.toThrow("the line went down");
    expect(identityOn(at.dataDir)).toBeNull();
    await licenses.enterCode("c", "ana");
    expect(sent[0]!.secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(sent).toEqual([sent[0]!, sent[0]!]);
    expect(sent[0]!.onDisk).toBe(sent[0]!.secret);
    // Taken: the identity has it, and the next license will be asked for with another.
    expect(identityOn(at.dataDir)).toMatchObject({ deviceSecret: sent[0]!.secret });
    expect(attemptOn(at.dataDir)).toBeNull();
  });

  test("a no leaves everything as it was, the secret kept for the next try", async () => {
    const { licenses, seen, audited } = daemon({
      service: {
        take: async () => {
          throw new LicenseRefused("on_machine", "This license is on another machine");
        },
      },
    });
    await expect(licenses.enterCode("c", "ana")).rejects.toThrow("on another machine");
    expect(files()).toEqual(["taking.json"]);
    expect(seen).toEqual(["offer"]);
    expect(audited).toEqual([]);
    expect(await licenses.status()).toMatchObject({ license: null, change: null, connect: null });
  });

  test("two at once are one: each would have a license with nowhere to go", async () => {
    let answer!: (taken: Taken) => void;
    const { licenses } = daemon({ service: { take: () => new Promise((resolve) => (answer = resolve)) } });
    const first = licenses.enterCode("c", "ana");
    await eventually(() => attemptOn(at.dataDir) !== null, 2_000, "the first on its way");
    expect(await whyNot(licenses.enterCode("d", "ana"))).toBe("busy");
    expect(await whyNot(licenses.connect("ana"))).toBe("busy");
    answer(TAKEN);
    await first;
    // And while the change it began is under way, until this process ends.
    expect(await whyNot(licenses.enterCode("d", "ana"))).toBe("busy");
  });
});

describe("a license with nowhere to go is not asked for", () => {
  test("where this Nouride could not become Pro: said before Nouverse is asked, since taken it is on this machine", async () => {
    const cases: [Parameters<typeof daemon>[0], string][] = [
      [{ facts: async () => ({ ...SERVER, supervisor: "docker" }) }, "install"],
      [{ facts: async () => ({ ...SERVER, installDirWritable: false }) }, "install"],
      [{ env: { NOURIDE_SUPERVISOR_MODE: "nouride-home" } }, "install"],
      [{ update: { pending: () => true, change: async () => Promise.reject(new Error("no")), download: () => IDLE } }, "unproven"],
      [{ service: { offer: async () => ({ ...OFFER, build: "older" }) } }, "older"],
      [{ service: { offer: async () => ({ ...OFFER, build: "update_first" }) } }, "update_first"],
      [{ service: { offer: async () => ({ ...OFFER, build: "none" }) } }, "none"],
      [{ edition: "pro", hostedFor: () => null }, "hosted"],
      [{ edition: "pro", plugin: () => plugin(HELD) }, "held"],
      [{ edition: "pro", plugin: () => plugin({ ...HELD, state: "suspended" }) }, "held"],
    ];
    for (const [over, why] of cases) {
      const { licenses, seen } = daemon(over);
      expect(await whyNot(licenses.enterCode("c", "ana"))).toBe(why);
      expect(await whyNot(licenses.connect("ana"))).toBe(why);
      expect(seen.filter((one) => one !== "offer")).toEqual([]);
      expect(files()).toEqual([]);
    }
  });

  test("where one is on file, unless that one is over", async () => {
    await licensed();
    const { licenses } = daemon();
    expect(await whyNot(licenses.enterCode("c", "ana"))).toBe("held");
    for (const over of [{ state: "unknown" }, { state: "ended", ended: { reason: "refunded", at: null } }] as Brought[]) {
      await licensed();
      const { licenses: again, seen } = daemon({ service: { build: async () => over } });
      await again.enterCode("c", "ana");
      expect(seen).toContain("take c");
    }
  });

  test("on a Nouride Box, whose identity came with it", async () => {
    await licensed();
    writeFileSync(join(at.appliance, "device.json"), JSON.stringify({ deviceId: "NRD-OPI5-TEST-0001" }));
    const { licenses } = daemon();
    expect(await whyNot(licenses.enterCode("c", "ana"))).toBe("box");
  });
});

describe("a Nouverse account connected", () => {
  test("shows the code to look for there, asks until it is approved, and goes on as a code does", async () => {
    const polls: Polled[] = [PENDING, PENDING, { state: "approved", taken: TAKEN }];
    const { licenses, seen, audited } = daemon({ service: { poll: async (deviceCode) => (seen.push(`poll ${deviceCode}`), polls.shift() ?? PENDING) } });
    await licenses.connect("ana");
    const { connect } = await licenses.status();
    expect(connect).toMatchObject({ userCode: "Y0FT-J72N", ...PAGES, state: "waiting" });
    // Pressed again, it is the same one: a second code would leave the person looking for the first.
    await licenses.connect("ana");
    expect(seen.filter((one) => one === "connect")).toHaveLength(1);

    await eventually(() => seen.includes("restart"), 2_000, "Pro in place");
    expect(seen.filter((one) => one.startsWith("poll"))).toEqual(["poll device-code", "poll device-code", "poll device-code"]);
    expect(audited[0]).toEqual({ action: "license_taken", actor: "ana", details: { license: ID, via: "account" } });
    expect((await licenses.status()).connect).toBeNull();
  });

  test("turned away or run out, it says so and stops, and the next try is a new one with the same secret", async () => {
    for (const state of ["denied", "expired"] as const) {
      const { licenses, seen, secrets } = daemon({ service: { poll: async () => (seen.push("poll"), { state }) } });
      await licenses.connect("ana");
      await eventually(() => attemptOn(at.dataDir)?.connect === null, 2_000, "it over");
      expect((await licenses.status()).connect).toMatchObject({ state });
      expect(seen.filter((one) => one === "poll")).toHaveLength(1);
      await licenses.connect("ana");
      expect(secrets).toEqual([secrets[0]!, secrets[0]!]);
      await licenses.stopConnecting();
    }
  });

  test("waits through a line that is down, and past the code's end for an approval that came with no way here", async () => {
    let now = 1_000;
    let polled = 0;
    const { licenses } = daemon({
      now: () => now,
      service: {
        poll: async () => {
          polled += 1;
          throw new LicenseUnreachable("away");
        },
      },
    });
    await licenses.connect("ana");
    await eventually(() => polled > 1, 2_000, "asked again after no answer");
    expect((await licenses.status()).connect).toMatchObject({ state: "waiting" });
    // The code is over: the page says so, and it is still asked about for a while.
    now += 600_001;
    expect((await licenses.status()).connect).toMatchObject({ state: "expired" });
    const before = polled;
    await eventually(() => polled > before + 1, 2_000, "asked past its end");
    now += 600_000;
    await eventually(() => attemptOn(at.dataDir)?.connect === null, 2_000, "given up on");
  });

  test("somebody signed in has opened it: it is waited for as long, and asked about as seldom, as Nouverse then says", async () => {
    let now = 1_000;
    const said: Polled[] = [{ state: "pending", waiting: { expiresAt: 601_000, pollMs: 2 } }, { state: "pending", waiting: { expiresAt: 86_401_000, pollMs: 3 } }];
    let polled = 0;
    const { licenses } = daemon({ now: () => now, service: { poll: async () => said[Math.min(polled++, 1)]! } });
    await licenses.connect("ana");
    await eventually(() => attemptOn(at.dataDir)?.connect?.expiresAt === 86_401_000, 2_000, "the longer wait on file");
    expect(attemptOn(at.dataDir)!.connect).toMatchObject({ userCode: "Y0FT-J72N", ...PAGES, deviceCode: "device-code", pollMs: 3, actor: "ana" });
    // Past what the code lived at first, and an hour into a payment: the page still waits, with the same code.
    now = 3_600_000;
    expect((await licenses.status()).connect).toMatchObject({ userCode: "Y0FT-J72N", expiresAt: 86_401_000, state: "waiting" });
    const before = polled;
    await eventually(() => polled > before + 2, 2_000, "asked about still");
    // One wait, and none left of the shorter one: with the newest stopped, nothing asks any more.
    clearInterval(timers.at(-1));
    const last = polled;
    let ticks = 0;
    timers.push(setInterval(() => (ticks += 1), 2));
    await eventually(() => ticks > 5, 2_000, "the time an earlier one would have asked in");
    expect(polled).toBe(last);
  });

  test("stopped, it is asked about no more, and an answer on its way then changes nothing", async () => {
    let answer!: (polled: Polled) => void;
    let polled = 0;
    const { licenses } = daemon({ service: { poll: () => ((polled += 1), new Promise((resolve) => (answer = resolve))) } });
    await licenses.connect("ana");
    await eventually(() => polled === 1, 2_000, "asked");
    await licenses.stopConnecting();
    answer({ state: "approved", taken: TAKEN });
    expect(await licenses.status()).toMatchObject({ connect: null, license: null });
    // Had by asking again: what was approved is on this secret.
    expect(attemptOn(at.dataDir)).toMatchObject({ connect: null });
  });

  test("stopped, its code is asked about no more, while the one after it is", async () => {
    const polled: string[] = [];
    let begun = 0;
    const { licenses } = daemon({
      service: {
        connect: async () => ({ deviceCode: `code ${(begun += 1)}`, userCode: "Y0FT-J72N", ...PAGES, expiresAt: Date.now() + 600_000, pollMs: 2 }),
        poll: async (deviceCode) => (polled.push(deviceCode), PENDING),
      },
    });
    const times = (code: string) => polled.filter((one) => one === code).length;
    await licenses.connect("ana");
    await eventually(() => times("code 1") > 0, 2_000, "the first asked about");
    await licenses.stopConnecting();
    const before = times("code 1");
    await licenses.connect("ana");
    await eventually(() => times("code 2") > 5, 2_000, "the second asked about");
    expect(times("code 1")).toBe(before);
  });

  test("a restart in between goes on with the same one", async () => {
    const first = daemon();
    await first.licenses.connect("ana");
    for (const timer of timers.splice(0)) clearInterval(timer);
    const { licenses, seen, audited } = daemon({ service: { poll: async (deviceCode) => (seen.push(`poll ${deviceCode}`), { state: "approved", taken: TAKEN }) } });
    licenses.begin(async () => {});
    expect((await licenses.status()).connect).toMatchObject({ userCode: "Y0FT-J72N", state: "waiting" });
    await eventually(() => seen.includes("restart"), 2_000, "Pro in place");
    expect(seen).toContain("poll device-code");
    expect(identityOn(at.dataDir)).toMatchObject({ deviceSecret: first.secrets[0]! });
    expect(audited[0]).toMatchObject({ actor: "ana", details: { via: "account" } });
  });
});

describe("a change to Pro that does not work", () => {
  const failing = (err: Error) => ({ pending: () => false, change: async () => Promise.reject(err), download: () => IDLE });

  test("says which part, stays said after a restart, and the license stays", async () => {
    const cases: [Error, string][] = [
      [new Error("the download did not finish: connection reset"), "download"],
      [new LicenseUnreachable("could not reach https://service.nouverse.tech"), "download"],
      [new EditionNotOffered("no pro build comes to this install: its license is suspended"), "download"],
      [new Error("checksum mismatch for nouride-pro-linux-x64.tar.gz"), "check"],
      [new Error("EACCES: permission denied, rename"), "install"],
    ];
    for (const [err, what] of cases) {
      await licensed();
      const { licenses, seen } = daemon({ update: failing(err) });
      await licenses.upgrade("ana");
      await eventually(() => failureOn(at.dataDir)?.what === what, 2_000, `${what} said`);
      expect((await licenses.status()).change).toEqual({ step: "failed", percent: null, failed: { what: what as "download", detail: err.message } });
      expect(seen).not.toContain("restart");
      const { licenses: after } = daemon();
      expect(await after.status()).toMatchObject({ change: { step: "failed", failed: { what } }, license: { id: ID, state: "active" } });
    }
  });

  test("tried again, it is no longer said to have failed", async () => {
    await licensed();
    await daemon().licenses.putBack();
    const { licenses, seen } = daemon();
    expect((await licenses.status()).change).toMatchObject({ step: "failed", failed: { what: "start" } });
    await licenses.upgrade("ana");
    await eventually(() => seen.includes("restart"), 2_000, "Pro in place");
    expect(failureOn(at.dataDir)).toBeNull();
  });

  test("and not while the license brings nothing this one could run", async () => {
    expect(await whyNot(daemon().licenses.upgrade("ana"))).toBe("install");
    await licensed();
    for (const state of ["older", "update_first", "none"] as const) expect(await whyNot(daemon({ service: { build: async () => ({ state }) } }).licenses.upgrade("ana"))).toBe(state);
    expect(await whyNot(daemon({ update: { ...failing(new Error("no")), pending: () => true } }).licenses.upgrade("ana"))).toBe("unproven");
  });
});

describe("Pro with no license", () => {
  test("takes one where it runs: the plugin goes on with it, and nothing is downloaded or restarted", async () => {
    let held: LicensedPlugin | undefined;
    const { licenses, seen, audited } = daemon({ edition: "pro", facts: async () => ({ ...SERVER, supervisor: "docker" }), plugin: () => held });
    expect(await licenses.status()).toMatchObject({ edition: "pro", license: null, ...EDITIONS, change: null });
    let syncs = 0;
    licenses.begin(async () => {
      expect(identityOn(at.dataDir)).toMatchObject({ kind: "server", deviceId: ID });
      seen.push("taken up");
      held = plugin({ ...HELD, state: "pending", checkedAt: null }, { sync: async () => void (syncs += 1) });
    });
    // Its program is not to change, so what keeps Community from changing is nothing to it, a container among them.
    await licenses.enterCode("the-code", "ana");
    expect(seen).toEqual(["offer", "take the-code", "taken up"]);
    expect(audited).toEqual([{ action: "license_taken", actor: "ana", details: { license: ID, via: "code" } }]);
    expect(await licenses.status()).toMatchObject({ license: { id: ID, state: "pending" }, build: null });
    // The plugin asks about a license it takes up by itself, and the page need not ask with it.
    expect(syncs).toBe(0);
  });
});

test("a change that failed is Community's to say: a Pro put here some other way has nothing left to try", async () => {
  await keepFailure(at.dataDir, { what: "download", detail: "the download did not finish" });
  expect((await daemon().licenses.status()).change).toMatchObject({ step: "failed" });
  expect((await daemon({ edition: "pro" }).licenses.status()).change).toBeNull();
});

describe("Pro with a license", () => {
  function pro(over: { held?: Partial<typeof HELD>; proOff?: ProOff; sync?: () => Promise<void>; service?: Partial<LicenseService> } = {}) {
    let now = 1_000_000;
    let syncs = 0;
    const held = plugin({ ...HELD, ...over.held }, { proOff: () => over.proOff ?? null, sync: async () => ((syncs += 1), over.sync?.()) });
    const made = daemon({ edition: "pro", plugin: () => held, now: () => now, service: over.service ?? {} });
    return { ...made, syncs: () => syncs, at: (time: number) => (now = time) };
  }

  test("is the plugin's to say, asked about again when nobody has for a minute, or when pressed for", async () => {
    const { licenses, seen, syncs, at: set } = pro();
    expect(await licenses.status()).toMatchObject({ license: { id: ID, state: "active", automaticUpdates: true }, build: null, ...EDITIONS, unreachable: false });
    expect(syncs()).toBe(0);
    set(1_000_000 + 60_001);
    await licenses.status();
    await licenses.status();
    expect(syncs()).toBe(1);
    await licenses.status(true);
    expect(syncs()).toBe(2);
    // The two editions are read once in five minutes, and again when pressed for.
    expect(seen).toEqual(["offer", "offer"]);
  });

  test("a sync that takes long, or that fails, does not keep the page from what is known", async () => {
    // Nor do the two editions, which are asked for beside it: waited for one after the other, it would be six seconds.
    const slow = pro({ sync: () => new Promise(() => {}), service: { offer: () => new Promise(() => {}) } });
    slow.at(9_000_000);
    const asked = Date.now();
    expect(await slow.licenses.status()).toMatchObject({ license: { state: "active" }, ...NO_EDITIONS, unreachable: true });
    expect(Date.now() - asked).toBeLessThan(4_500);
    const failing = pro({ held: { unreachable: true }, sync: async () => Promise.reject(new Error("away")) });
    failing.at(9_000_000);
    expect(await failing.licenses.status()).toMatchObject({ license: { state: "active" }, unreachable: true });
  });

  test("the editions that could not be read are that, with the license as it is", async () => {
    const { licenses } = pro({ service: { offer: async () => Promise.reject(new LicenseUnreachable("away")) } });
    expect(await licenses.status()).toMatchObject({ license: { state: "active" }, ...NO_EDITIONS, unreachable: true });
  });

  test("a Box's came with it: it has no edition to choose, and nothing is asked about one", async () => {
    const { licenses, seen } = pro({ held: { kind: "box" } });
    expect(await licenses.status()).toMatchObject({ license: { kind: "box", state: "active" }, ...NO_CHOICE, unreachable: false });
    expect(await licenses.picture("pro", "0123456789abcdef")).toBeNull();
    expect(seen).toEqual([]);
  });

  test("one that is over is offered another, and is what Nouverse is asked about Pro for", async () => {
    const { licenses } = pro({ held: { state: "ended", ended: { reason: "refunded", at: "2026-12-23T03:42:41.960Z" } } });
    expect(await licenses.status()).toMatchObject({ license: { state: "ended", ended: { reason: "refunded" } }, ...EDITIONS, build: "available" });
  });

  test("whether Pro is on here is the plugin's word, not read off how the license stands", async () => {
    const moved = { state: "ended", ended: { reason: "moved", at: null } } as const;
    expect(await pro({ held: moved, proOff: "moved" }).licenses.status()).toMatchObject({ edition: "pro", proOff: "moved" });
    // A machine that was refused without the word goes on with Pro, whatever is guessed of its license.
    expect(await pro({ held: moved }).licenses.status()).toMatchObject({ edition: "pro", proOff: null });
    expect(await daemon({ edition: "pro" }).licenses.status()).toMatchObject({ edition: "pro", proOff: null });
  });

  test("where Nouverse runs it, it is hosted, for whom, and nothing is asked", async () => {
    const { licenses, seen } = daemon({ edition: "pro", hostedFor: () => ({ email: "ana@example.com", name: "" }) });
    expect(await licenses.status()).toMatchObject({ license: { kind: "hosted", id: null, state: "active", owner: { email: "ana@example.com" } }, ...NO_CHOICE, unreachable: false });
    expect(await licenses.picture("pro", "0123456789abcdef")).toBeNull();
    expect(seen).toEqual([]);
  });
});

describe("Community as the page shows it", () => {
  test("what Pro there is for this machine, by its kind", async () => {
    const asked: object[] = [];
    const { licenses } = daemon({ service: { offer: async (asking) => (asked.push(asking), OFFER) }, facts: async () => ({ ...SERVER, musl: true }) });
    expect(await licenses.status()).toEqual({
      edition: "community",
      proOff: null,
      machine: "home-server",
      install: "self",
      license: null,
      connect: null,
      change: null,
      community: { from: "vault", edition: { ...COMMUNITY, picture: { v: expect.stringMatching(/^[0-9a-f]{16}$/) as string, alt: COMMUNITY.picture.alt } } },
      pro: { from: "vault", edition: { ...PRO, picture: { v: expect.stringMatching(/^[0-9a-f]{16}$/) as string, alt: PRO.picture.alt } } },
      build: "available",
      targets: ["linux-x64"],
      unreachable: false,
      libraryUrl: "https://app.nouverse.tech/vault/library",
    });
    expect(asked).toEqual([{ version: "0.8.72", target: "linux-x64-musl", track: "latest" }]);
    // A machine nothing is built for is named as it is, and Nouverse says there is none for it.
    const { licenses: other } = daemon({ service: { offer: async (asking) => (asked.push(asking), OFFER) }, facts: async () => ({ ...SERVER, arch: "arm" }) });
    await other.status();
    expect(asked[1]).toMatchObject({ target: "linux-arm" });
  });

  test("a picture is named here by the place the Vault keeps it at, and by nothing that opens it for a day", async () => {
    const namedAs = async (url: string) => {
      const { licenses } = daemon({ service: { offer: async () => ({ ...OFFER, community: { ...COMMUNITY, picture: null }, pro: { ...PRO, picture: { url, alt: "" } } }) } });
      const { community, pro } = await licenses.status();
      expect(community).toMatchObject({ from: "vault", edition: { picture: null } });
      return pro!.from === "vault" ? pro!.edition!.picture!.v : "";
    };
    const today = await namedAs("https://files.example/vault-images/1.jpg?X-Amz-Date=20261225T000000Z&X-Amz-Signature=1");
    expect(today).toMatch(/^[0-9a-f]{16}$/);
    // Tomorrow's address of the same picture is another one, and what a browser kept of it still counts.
    expect(await namedAs("https://files.example/vault-images/1.jpg?X-Amz-Date=20261226T000000Z&X-Amz-Signature=2")).toBe(today);
    expect(await namedAs("https://files.example/vault-images/2.jpg?X-Amz-Date=20261225T000000Z&X-Amz-Signature=1")).not.toBe(today);
    // What opens it for a day is not the page's to have.
    expect(JSON.stringify(await daemon().licenses.status())).not.toMatch(/files\.example|X-Amz/);
  });

  test("a container asks for the machine under it, whatever C library its image has", async () => {
    const asked: { target: string }[] = [];
    for (const arch of ["x64", "arm64"]) {
      const { licenses } = daemon({ service: { offer: async (asking) => (asked.push(asking), OFFER) }, facts: async () => ({ ...SERVER, supervisor: "docker", musl: true, arch }) });
      expect(await licenses.status()).toMatchObject({ install: "container", build: "available" });
    }
    expect(asked.map((asking) => asking.target)).toEqual(["linux-x64", "linux-arm64"]);
  });

  test("Nouverse out of reach is said, with nothing to buy and the Library where it always is", async () => {
    const { licenses } = daemon({ service: { offer: async () => Promise.reject(new LicenseUnreachable("away")) } });
    expect(await licenses.status()).toMatchObject({ ...NO_EDITIONS, build: null, unreachable: true, libraryUrl: "https://app.nouverse.tech/vault/library" });
  });

  test("a license it holds is what that license brings, and the last word on it while Nouverse is away", async () => {
    await licensed();
    const answers: (Brought | Error)[] = [{ state: "suspended" }, new LicenseUnreachable("away")];
    const { licenses } = daemon({
      service: {
        build: async () => {
          const next = answers.shift()!;
          if (next instanceof Error) throw next;
          return next;
        },
      },
      now: () => 77,
    });
    const known = { id: ID, state: "suspended", owner: TAKEN.owner, checkedAt: 77, libraryUrl: "https://app.nouverse.tech/vault/library", automaticUpdates: null };
    expect(await licenses.status()).toMatchObject({ license: known, build: null, unreachable: false });
    expect(await licenses.status(true)).toMatchObject({ license: known, unreachable: true });
  });

  test("one taken in the place of one that is over is asked about as itself", async () => {
    await licensed();
    const asked: string[] = [];
    const over: Brought = { state: "ended", ended: { reason: "refunded", at: null } };
    const { licenses, secrets } = daemon({ service: { build: async ({ deviceSecret }) => (asked.push(deviceSecret), deviceSecret === SECRET ? over : BUILD) } });
    expect((await licenses.status()).license).toMatchObject({ state: "ended" });
    await licenses.enterCode("another", "ana");
    expect((await licenses.status()).license).toMatchObject({ state: "active", ended: null });
    expect(asked).toEqual([SECRET, secrets[0]!]);
  });

  test("where a license stands by what it brings, and what became of one that is over", async () => {
    await licensed();
    const cases: [Brought, object][] = [
      [BUILD, { license: { state: "active", ended: null }, build: "available" }],
      [{ state: "older" }, { license: { state: "active" }, build: "older" }],
      [{ state: "none" }, { license: { state: "active" }, build: "none" }],
      // Another machine has it now: Nouverse knows no such secret, and has nothing to say about it.
      [{ state: "unknown" }, { license: { state: "ended", ended: { reason: "moved", at: null } }, build: "available" }],
      [{ state: "ended", ended: { reason: "revoked", at: "2026-12-23T03:42:41.960Z" } }, { license: { state: "ended", ended: { reason: "revoked", at: "2026-12-23T03:42:41.960Z" } }, build: "available", ...EDITIONS }],
    ];
    for (const [brought, shown] of cases) expect(await daemon({ service: { build: async () => brought } }).licenses.status()).toMatchObject(shown);
  });

  test("no secret of any kind is in it", async () => {
    await licensed();
    const { licenses } = daemon({ service: { build: async () => ({ state: "unknown" }) } });
    await licenses.connect("ana");
    const shown = JSON.stringify(await licenses.status());
    expect(shown).toContain("Y0FT-J72N");
    const secrets = [SECRET, attemptOn(at.dataDir)!.secret, "device-code"];
    for (const secret of secrets) expect(shown).not.toContain(secret);
    expect(readFileSync(join(at.appliance, "taking.json"), "utf8")).toContain("device-code");
  });
});
