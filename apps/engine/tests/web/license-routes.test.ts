/**
 * The `/license` routes, mounted the way the daemon mounts them, with the real guard, real accounts and the real
 * license service, against a Nouverse of the test's own: who may, what each answers, and that every way it can go
 * wrong is said in words that tell a person what to do next.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { Hono } from "hono";
import { join } from "node:path";
import { openDatabase, type SqliteDb } from "@nouride/runtime";
import type { LicenseStatus } from "@nouride/wire";
import { migrate } from "@/db/index.ts";
import { AuditLog } from "@/commons/audit.store.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { createLicenseService, LicenseNotNow, LicenseRefused, Licenses, type NotNow, type Refusal } from "@/modules/license/index.ts";
import { UserStore } from "@/modules/users/users.store.ts";
import { mountControlRoutes } from "@/modules/web/control/index.ts";
import type { ControlDeps } from "@/modules/web/control/types.ts";
import { cheapPasswords } from "../helpers.ts";
import { ANSWERS, COMMUNITY, dataDirectory, JPEG, nouverse, PRO } from "../license/nouverse.ts";

const TOKEN = "control-token-for-tests-0000000000";
const PASSWORD = "operator-password-1";
const OFFERED = { ...ANSWERS.offer, body: { ...ANSWERS.offer.body, payload: { ...ANSWERS.offer.body.payload, build: { state: "available", tag: "v0.8.99" }, targets: ["linux-x64"] } } };

let home: ReturnType<typeof dataDirectory>;
let db: SqliteDb;
let audit: AuditLog;
let app: Hono;
let there: ReturnType<typeof nouverse>;
let answers: Parameters<typeof nouverse>[0];
let timers: ReturnType<typeof setInterval>[];
let licenses: Licenses | undefined;
/** Never done: what the page follows is that it was begun. */
const CHANGING = new Promise<never>(() => {});

beforeEach(async () => {
  home = dataDirectory();
  db = openDatabase(join(home.dataDir, "t.db"));
  await migrate(db);
  audit = new AuditLog(db);
  const users = new UserStore({ passwords: cheapPasswords, db });
  await users.create({ username: "opal", password: PASSWORD, role: "operator", createdBy: "test" });
  timers = [];
  answers = { "/offer": OFFERED, "/take": ANSWERS.taken, "/connect": ANSWERS.connect, "/connect/poll": ANSWERS.pending, "/build": ANSWERS.build };
  there = nouverse(answers);
  licenses = new Licenses({
    dataDir: home.dataDir,
    edition: "community",
    version: "0.8.72",
    machine: "attic",
    env: {},
    service: createLicenseService("https://service.test.invalid", there.fetchImpl),
    facts: async () => ({ version: "0.8.72", edition: "basic", installDir: home.dataDir, installDirWritable: true, supervisor: "systemd", restartsOnExit: true, compiled: true, platform: "linux", arch: "x64", musl: false }),
    track: () => "latest",
    update: { pending: () => false, change: () => CHANGING, download: () => ({ status: "downloading", received: 1, total: 4, tag: null, artifact: null, path: null, error: null }) },
    plugin: () => undefined,
    hostedFor: () => undefined,
    restart: () => {},
    audit: (entry) => audit.record(entry),
    timers,
  });
  const config = structuredClone(DEFAULT_CONFIG);
  config.daemon.dataDir = home.dataDir;
  app = new Hono();
  mountControlRoutes(app, {
    ctx: { config, db, gateways: new Map(), startedAt: Date.now(), status: "ready", agentCount: 1, providerErrors: new Map() },
    token: TOKEN,
    audit,
    users,
    files: {},
    pipeline: { stats: () => ({ running: 0, waiting: 0, completed: 0 }) },
    approvals: { pending: () => [] },
    get licenses() {
      return licenses;
    },
  } as unknown as ControlDeps);
});
afterEach(() => {
  for (const timer of timers) clearInterval(timer);
  db.close();
  home.remove();
});

const call = async (method: string, path: string, body?: unknown, cookie?: string) => {
  const res = await app.request(
    `/api/control${path}`,
    { method, headers: { ...(cookie ? { cookie } : { "x-nouride-token": TOKEN }), "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) },
    { clientAddress: "203.0.113.10" },
  );
  return { status: res.status, body: (await res.json()) as LicenseStatus & { error?: string; plain?: string } };
};
const operator = async () => {
  const res = await app.request(
    "/api/control/auth/login",
    { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "opal", password: PASSWORD }) },
    { clientAddress: "203.0.113.10" },
  );
  return (res.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
};

const ROUTES = [["GET", "/license"], ["GET", "/license/picture/pro"], ["POST", "/license/code"], ["POST", "/license/connect"], ["DELETE", "/license/connect"], ["POST", "/license/upgrade"]] as const;
/** What was asked about licenses. The pictures of an answer are had beside it. */
const paths = () => there.asked.map((one) => new URL(one.url).pathname).filter((path) => path.startsWith("/api/licenses/nouride")).map((path) => path.replace("/api/licenses/nouride", ""));

describe("who may", () => {
  test("an admin alone, reading it too: whose account it is on is nobody else's to see", async () => {
    const cookie = await operator();
    for (const [method, path] of ROUTES) {
      const res = await call(method, path, method === "GET" ? undefined : { code: "abcd" }, cookie);
      expect({ method, path, ...res }).toEqual({ method, path, status: 403, body: { error: "admin only" } as never });
    }
    expect(there.asked).toEqual([]);
  });

  test("a process without the service says so on every one of them", async () => {
    licenses = undefined;
    for (const [method, path] of ROUTES) {
      const res = await call(method, path, method === "GET" ? undefined : { code: "abcd" });
      expect({ method, path, status: res.status }).toEqual({ method, path, status: 501 });
    }
  });
});

describe("what each answers", () => {
  test("the page as it is: this machine, how it is installed, and what Nouverse has for it", async () => {
    const res = await call("GET", "/license");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ edition: "community", machine: "attic", install: "self", license: null, connect: null, change: null, build: "available", unreachable: false });
    expect(res.body).toMatchObject({ community: { from: "vault", edition: { price: null } }, pro: { from: "vault", edition: { price: { credits: "500", was: null, unit: "NOU" } } } });
  });

  test("an edition's picture, by its name on the page, from here and to be kept by the browser that asked; and none where there is none", async () => {
    const picture = (edition: string, v: string) => app.request(`/api/control/license/picture/${edition}?v=${v}`, { headers: { "x-nouride-token": TOKEN } }, { clientAddress: "203.0.113.10" });
    answers[new URL(PRO.picture.url).pathname] = { status: 200, body: JPEG };
    // Gone from where the Vault keeps it: the page is drawn without one, and nothing breaks here.
    answers[new URL(COMMUNITY.picture.url).pathname] = { status: 404, body: "gone" };
    const { community, pro } = (await call("GET", "/license")).body as { [K in "community" | "pro"]: { edition: { picture: { v: string } } } };
    const res = await picture("pro", pro.edition.picture.v);
    expect(res.status).toBe(200);
    expect(Object.fromEntries(res.headers)).toMatchObject({ "content-type": "image/jpeg", "cache-control": "private, max-age=86400" });
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(JPEG);
    expect((await picture("community", community.edition.picture.v)).status).toBe(404);
    for (const edition of ["enterprise", "__proto__", "build", "targets"]) expect({ edition, status: (await picture(edition, pro.edition.picture.v)).status }).toEqual({ edition, status: 404 });
    // Another name is another picture, and never the one there is now under it.
    for (const v of ["0123456789abcdef", ""]) expect({ v, status: (await picture("pro", v)).status }).toEqual({ v, status: 404 });
  });

  test("Nouverse is asked again when the person asks for it, and not each time the page is read", async () => {
    await call("GET", "/license");
    await call("GET", "/license");
    expect(paths()).toEqual(["/offer"]);
    await call("GET", "/license?force=1");
    expect(paths()).toEqual(["/offer", "/offer"]);
  });

  test("a code: taken as typed but for the space around it, by who is signed in, and answered with what goes on from there", async () => {
    const res = await call("POST", "/license/code", { code: "  Qm7r-code \n" });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ license: { id: "NRD-SERV-TEST-0002", owner: { name: "Ana" } }, change: { step: "downloading", percent: 25 } });
    expect(there.asked.find((one) => one.url.endsWith("/take"))!.body).toMatchObject({ code: "Qm7r-code" });
    expect(audit.ofActions(["license_taken"]).map((row) => ({ actor: row.actor, details: row.details }))).toEqual([{ actor: "cli", details: { license: "NRD-SERV-TEST-0002", via: "code" } }]);
  });

  test("no code is a request to correct, and nothing is asked", async () => {
    for (const body of [undefined, {}, { code: "" }, { code: "  " }, { code: 7 }]) {
      const res = await call("POST", "/license/code", body);
      expect({ body, status: res.status, plain: res.body.plain }).toEqual({ body, status: 400, plain: "Enter the code from your Nouverse Library." });
    }
    expect(there.asked).toEqual([]);
  });

  test("an account: the code to look for there, and none once it is stopped", async () => {
    const begun = await call("POST", "/license/connect");
    expect(begun.status).toBe(200);
    expect(begun.body.connect).toMatchObject({ userCode: "Y0FT-J72N", link: "https://app.nouverse.tech/connect?code=Y0FT-J72N", url: "https://app.nouverse.tech/connect" });
    const stopped = await call("DELETE", "/license/connect");
    expect(stopped.status).toBe(200);
    expect(stopped.body.connect).toBeNull();
  });
});

describe("what went wrong, for the person who pressed it", () => {
  /** The same whichever of them was pressed: the words are the routes', and the reason is the service's. */
  const said = async (err: Error) => {
    licenses!.enterCode = async () => Promise.reject(err);
    const res = await call("POST", "/license/code", { code: "abcd" });
    return { status: res.status, plain: res.body.plain ?? "" };
  };

  test("Nouverse turned the license down: each reason has words of its own, with what to do about it", async () => {
    const words: Record<Refusal, RegExp> = {
      not_found: /^No license has this code\..*make a new one/,
      on_machine: /on another machine\. Choose Move in your Nouverse Library first/,
      licensed: /another license before.*Enter that license's code again/,
      expired: /run out\. Make a new one/,
      suspended: /suspended\. Write to Nouverse/,
      retired: /has ended.*Your Nouverse Library says why/,
      invalid: /Check the code/,
      limited: /too many tries.*Try again later/,
    };
    for (const [refusal, expected] of Object.entries(words) as [Refusal, RegExp][]) {
      const { status, plain } = await said(new LicenseRefused(refusal, "in Nouverse's words"));
      expect({ refusal, status }).toEqual({ refusal, status: 409 });
      expect(plain).toMatch(expected);
    }
  });

  test("this Nouride could not take one: why, and what comes first", async () => {
    const words: Record<NotNow, RegExp> = {
      box: /Nouride Box.*My Box shows whose it is/,
      hosted: /Nouverse runs this Nouride for you/,
      held: /has a license already/,
      busy: /just now\. Wait/,
      install: /cannot change to Pro by itself/,
      unproven: /updated a few minutes ago.*Try again in ten minutes/,
      older: /older than the Nouride that runs here/,
      update_first: /has to be updated before it can change to Pro\. Open Update first/,
      none: /no Pro for this kind of machine/,
    };
    for (const [why, expected] of Object.entries(words) as [NotNow, RegExp][]) {
      const { status, plain } = await said(new LicenseNotNow(why));
      expect({ why, status }).toEqual({ why, status: 409 });
      expect(plain).toMatch(expected);
    }
  });

  test("Nouverse did not answer: that, and not that the license is no good", async () => {
    answers["/take"] = { status: 503, body: "<html>bad gateway</html>" };
    const res = await call("POST", "/license/code", { code: "abcd" });
    expect(res.status).toBe(424);
    expect(res.body.plain).toBe("Nouverse could not be reached. Check this machine's internet connection, and try again.");
  });

  test("by the real way through: a code that is on another machine", async () => {
    answers["/take"] = ANSWERS.onMachine;
    const res = await call("POST", "/license/code", { code: "abcd" });
    expect({ status: res.status, plain: res.body.plain }).toEqual({ status: 409, plain: "This license is on another machine. Choose Move in your Nouverse Library first, then enter the new code here." });
  });

  test("and going on to Pro with no license there", async () => {
    const res = await call("POST", "/license/upgrade");
    expect(res.status).toBe(409);
    expect(there.asked).toEqual([]);
  });

  test("a mistake of our own is one, and no refusal", async () => {
    app.onError((err, c) => c.json({ error: err.message }, 500));
    licenses!.enterCode = async () => Promise.reject(new TypeError("undefined is not an object"));
    expect((await call("POST", "/license/code", { code: "abcd" })).status).toBe(500);
  });
});
