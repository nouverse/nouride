/**
 * Pro switched off by Nouverse's word and on again by a license, on a daemon that goes on running: the real Pro plugin
 * behind the seam (`boot/appliance.ts`), the accounts asking it (`boot/license.ts`), and a Nouverse on a port of this
 * machine that says what it says of a license that was moved.
 *
 * Left out where the private submodule is not checked out, as every test of a plugin's own code is.
 */

import { afterEach, describe, expect, mock, test } from "bun:test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ProOff } from "@nouride/wire";
import { openDatabase, serveHttp } from "@nouride/runtime";
import type { DaemonContext } from "@/commons/context.ts";
import { migrate } from "@/db/index.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { keepLicense } from "@/modules/license/files.ts";
import { setReleaseSource } from "@/modules/update/index.ts";
import { UserStore } from "@/modules/users/users.store.ts";
import { cheapPasswords } from "../helpers.ts";
import { eventually } from "../wait.ts";
import { dataDirectory, ID, SECRET } from "./nouverse.ts";

const PLUGIN = join(import.meta.dir, "../../../../internals/pro/packages/appliance");
const CHECKED_OUT = existsSync(join(PLUGIN, "package.json"));
if (CHECKED_OUT) {
  const plugin = (await import(join(PLUGIN, "src/core/index.ts"))) as object;
  mock.module("nouride-appliance", () => plugin);
}
const { startApplianceIfPresent } = await import("@/boot/appliance.ts");
const { proHere } = await import("@/boot/license.ts");

const REFUSED = { success: false, message: "Unknown appliance or bad device secret", payload: null, error: null };
const MOVED = { success: false, message: "This license is on another machine now", payload: null, error: { license: "MOVED" } };
const REFUNDED = { success: true, message: "This appliance has been retired", payload: { state: "retired", retired: { reason: "refunded", at: "2026-12-23T03:42:41.960Z" } }, error: null };
const NEW_SECRET = "n".repeat(43);

const undo: (() => void)[] = [];
afterEach(() => {
  for (const one of undo.splice(0).reverse()) one();
});

/** A Pro with a license on file, and its Nouverse: what it answers to the secret of each license it is asked with. */
async function daemon(answers: Record<string, () => Response>) {
  const home = dataDirectory();
  undo.push(home.remove);
  const service = serveHttp({
    port: 0,
    hostname: "127.0.0.1",
    fetch: async (request) => {
      const { deviceSecret } = (await request.json().catch(() => ({}))) as { deviceSecret?: string };
      return answers[deviceSecret ?? ""]?.() ?? new Response("nothing here", { status: 503 });
    },
  });
  undo.push(() => void service.stop(true));
  const endpoint = `http://127.0.0.1:${service.port}`;
  mkdirSync(home.appliance, { recursive: true });
  writeFileSync(join(home.appliance, "device.json"), JSON.stringify({ deviceId: ID, deviceSecret: SECRET, endpoint, appUrl: "https://app.test.invalid", edition: "pro", kind: "server" }));

  const db = openDatabase(":memory:");
  undo.push(() => db.close());
  await migrate(db);
  const config = structuredClone(DEFAULT_CONFIG);
  config.daemon.dataDir = home.dataDir;
  const ctx = { config, db, gateways: new Map(), startedAt: Date.now(), backgroundTimers: [], providerErrors: new Map() } as unknown as DaemonContext;
  let takeUp!: () => Promise<void>;
  const start = () =>
    startApplianceIfPresent(ctx, "0.8.73", null, {
      pipeline: { stats: () => ({ running: 0, waiting: 0, completed: 0 }) },
      jobs: { listSnapshots: () => [] },
      requestRestart: () => undo.push(() => expect("a restart").toBe("nothing restarts")),
      licenses: { begin: (go: () => Promise<void>) => void (takeUp = go), putBack: async () => {} },
    } as never);
  await start();
  undo.push(() => {
    setReleaseSource(null);
    for (const timer of ctx.backgroundTimers) clearInterval(timer);
  });

  const users = new UserStore({ passwords: cheapPasswords, db, pro: proHere(ctx) });
  const sessions: Record<string, string> = {};
  for (const [username, role] of [["ana", "admin"], ["sam", "operator"]] as const) {
    sessions[username] = users.startSession((await users.create({ username, password: "correct horse battery", role, createdBy: "test" })).id).token;
  }
  const comeIn = () => Object.keys(sessions).filter((name) => users.sessionUser(sessions[name]!) !== null);
  const taken = { identity: { deviceId: ID, endpoint, appUrl: "https://app.test.invalid", edition: "pro" }, owner: null };
  return { ctx, users, comeIn, start, take: async () => (await keepLicense(home.dataDir, taken, NEW_SECRET), await takeUp()) };
}

const json = (value: object, status: number) => () => Response.json(value, { status });

describe.skipIf(!CHECKED_OUT)("Nouverse says that the license went", () => {
  for (const [why, answer] of [["moved", json(MOVED, 401)], ["refunded", json(REFUNDED, 410)]] as [ProOff, () => Response][]) {
    test(`${why}: Pro is off at the next request, kept so over a start with no network, and on again with a license, with nothing restarted`, async () => {
      let away = false;
      const { users, comeIn, start, take } = await daemon({
        [SECRET]: () => (away ? new Response("", { status: 503 }) : answer()),
        [NEW_SECRET]: json({ success: true, payload: { state: "pending", nextSyncIn: 3600 } }, 200),
      });
      await eventually(() => users.proOff() !== null, 5_000, "Nouverse's word");
      expect(users.proOff()).toBe(why);
      expect(comeIn()).toEqual(["ana"]);

      away = true;
      await start();
      expect(users.proOff()).toBe(why);

      await take();
      expect(users.proOff()).toBeNull();
      expect(comeIn()).toEqual(["ana", "sam"]);
    });
  }

  test("a refusal that does not say so leaves Pro on, and so does a Nouverse that cannot be reached", async () => {
    for (const answer of [json(REFUSED, 401), json({ success: false, message: "Bad gateway" }, 502)]) {
      const { ctx, users, comeIn } = await daemon({ [SECRET]: answer });
      const taken = () => ctx.appliance!.license();
      await eventually(() => taken().unreachable || taken().state === "ended", 5_000, "the answer taken in");
      expect(users.proOff()).toBeNull();
      expect(comeIn()).toEqual(["ana", "sam"]);
    }
  });
});
