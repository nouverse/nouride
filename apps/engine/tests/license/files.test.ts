/**
 * A license's files (`modules/license/files.ts`): written as `install.sh --identity` writes them and the Pro plugin
 * reads them, with nothing of the license before it left to vouch for this one.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { attemptOn, failureOn, forgetFailure, identityOn, keepAttempt, keepFailure, keepLicense, ownerOn, putLicenseAside, takeLicenseBack } from "@/modules/license/files.ts";
import { dataDirectory, ID, SECRET } from "./nouverse.ts";

const TAKEN = { identity: { deviceId: ID, endpoint: "https://service.nouverse.tech", appUrl: "https://app.nouverse.tech", edition: "pro" }, owner: { email: "ana@example.com", name: "Ana" } };

let at: ReturnType<typeof dataDirectory>;
beforeEach(() => (at = dataDirectory()));
afterEach(() => at.remove());

const put = (name: string, text: string) => {
  mkdirSync(at.appliance, { recursive: true });
  writeFileSync(join(at.appliance, name), text);
};
const read = (name: string) => JSON.parse(readFileSync(join(at.appliance, name), "utf8")) as unknown;

describe("the license on file", () => {
  test("none, a server's, and a Box's, which anything that is not plainly a server's is taken for", () => {
    expect(identityOn(at.dataDir)).toBeNull();
    const identity = { deviceId: ID, deviceSecret: SECRET, endpoint: "https://service.nouverse.tech", appUrl: "https://app.nouverse.tech" };
    put("device.json", JSON.stringify({ ...identity, edition: "pro", kind: "server" }));
    expect(identityOn(at.dataDir)).toEqual({ kind: "server", ...identity });
    // Flashed: its identity has no kind, and is never one to replace.
    put("device.json", JSON.stringify(identity));
    expect(identityOn(at.dataDir)).toEqual({ kind: "box" });
    for (const unread of ["", "{", "[]", JSON.stringify({ kind: "server", deviceId: ID })]) {
      put("device.json", unread);
      expect(identityOn(at.dataDir)).toEqual({ kind: "box" });
    }
  });

  test("a license just taken: its identity with the secret made here, whose it is, and nothing else a person could read", async () => {
    await keepAttempt(at.dataDir, { secret: SECRET, connect: null });
    await keepLicense(at.dataDir, TAKEN, SECRET);
    expect(read("device.json")).toEqual({ deviceId: ID, deviceSecret: SECRET, endpoint: "https://service.nouverse.tech", appUrl: "https://app.nouverse.tech", edition: "pro", kind: "server" });
    // As the plugin keeps it: with no date yet, since Nouverse has not been asked as this license.
    expect(read("owner.json")).toEqual({ owner: { email: "ana@example.com", name: "Ana" }, claimedAt: null });
    expect(ownerOn(at.dataDir)).toEqual(TAKEN.owner);
    // The attempt is over: a file of it left would send this license's secret for the next one.
    expect(readdirSync(at.appliance).sort()).toEqual(["device.json", "owner.json"]);
  });

  test("a secret is in a folder nobody else opens, in a file nobody else reads", async () => {
    await keepAttempt(at.dataDir, { secret: SECRET, connect: null });
    expect(statSync(join(at.appliance, "taking.json")).mode & 0o777).toBe(0o600);
    await keepLicense(at.dataDir, TAKEN, SECRET);
    expect(statSync(join(at.appliance, "device.json")).mode & 0o777).toBe(0o600);
    expect(statSync(at.appliance).mode & 0o777).toBe(0o700);
  });

  test("what the license before it left is gone: its signed license, the note that it ended, and its owner", async () => {
    put("device.json", JSON.stringify({ deviceId: "NRD-SERV-TEST-0001", deviceSecret: "old", endpoint: "https://e", appUrl: "https://a", kind: "server" }));
    for (const left of ["license.jwt", "ended.json"]) put(left, "{}");
    put("owner.json", JSON.stringify({ owner: { email: "before@example.com", name: "Before" } }));
    await keepLicense(at.dataDir, { ...TAKEN, owner: null }, SECRET);
    expect(readdirSync(at.appliance)).toEqual(["device.json"]);
    expect(ownerOn(at.dataDir)).toBeNull();
  });
});

test("a license that could not be written leaves its attempt, whose secret is the only one it answers to", async () => {
  await keepAttempt(at.dataDir, { secret: SECRET, connect: null });
  // In the way of the file: what a full disk or a folder closed since would do to it.
  mkdirSync(join(at.appliance, "device.json"));
  await expect(keepLicense(at.dataDir, TAKEN, SECRET)).rejects.toThrow();
  expect(attemptOn(at.dataDir)).toEqual({ secret: SECRET, connect: null });
});

test("an attempt and a failed change are read back as they were kept, and a broken file is none", async () => {
  const page = "https://app.nouverse.tech/connect";
  const connect = { deviceCode: "d", userCode: "Y0FT-J72N", link: `${page}?code=Y0FT-J72N`, url: page, buyUrl: null, expiresAt: 5, pollMs: 5000, actor: "ana" };
  await keepAttempt(at.dataDir, { secret: SECRET, connect });
  expect(attemptOn(at.dataDir)).toEqual({ secret: SECRET, connect });
  // As the version before kept one: it has no page about this machine to open, and the secret is what a license was given to.
  const { link: _, buyUrl: __, ...before } = connect;
  put("taking.json", JSON.stringify({ secret: SECRET, connect: before }));
  expect(attemptOn(at.dataDir)).toEqual({ secret: SECRET, connect: null });
  put("taking.json", "{");
  expect(attemptOn(at.dataDir)).toBeNull();
  expect(failureOn(at.dataDir)).toBeNull();
  await keepFailure(at.dataDir, { what: "download", detail: "the download did not finish" });
  expect(failureOn(at.dataDir)).toEqual({ what: "download", detail: "the download did not finish" });
  forgetFailure(at.dataDir);
  expect(failureOn(at.dataDir)).toBeNull();
});

describe("a license aside for a build that does not start beside one", () => {
  test("goes, is undone where the build did not go in, and comes back to the next that does", async () => {
    await keepLicense(at.dataDir, TAKEN, SECRET);
    const undo = putLicenseAside(at.dataDir)!;
    expect(identityOn(at.dataDir)).toBeNull();
    undo();
    expect(identityOn(at.dataDir)).toMatchObject({ kind: "server", deviceSecret: SECRET });
    putLicenseAside(at.dataDir);
    expect(takeLicenseBack(at.dataDir)).toBe(true);
    expect(identityOn(at.dataDir)).toMatchObject({ kind: "server", deviceSecret: SECRET });
    expect(takeLicenseBack(at.dataDir)).toBe(false);
  });

  test("a Box's is never put aside, and one taken since is not replaced by the one that was", async () => {
    expect(putLicenseAside(at.dataDir)).toBeNull();
    put("device.json", JSON.stringify({ deviceId: "NRD-OPI5-TEST-0001" }));
    expect(putLicenseAside(at.dataDir)).toBeNull();
    expect(existsSync(join(at.appliance, "device.json"))).toBe(true);
    put("device.json.before-rollback", JSON.stringify({ deviceId: "older" }));
    expect(takeLicenseBack(at.dataDir)).toBe(false);
    expect(read("device.json")).toEqual({ deviceId: "NRD-OPI5-TEST-0001" });
  });
});
