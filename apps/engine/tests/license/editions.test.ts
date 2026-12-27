/**
 * What the License page has of the two editions when the Vault does not say it now (`modules/license/editions.ts`): its
 * last whole answer, kept on this machine with its pictures and with when it was read, or nothing, where the page has
 * the copy it came with. Through the license service and its client, against a Nouverse of the test's own, on a real
 * data directory: a restart is another service on the same one.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { LicenseShown, LicenseStatus } from "@nouride/wire";
import { createLicenseService, Licenses, type LicensedPlugin } from "@/modules/license/index.ts";
import { eventually } from "../wait.ts";
import { ANSWERS, COMMUNITY, dataDirectory, JPEG, nouverse, PRO, RATE } from "./nouverse.ts";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
const READ = Date.parse("2026-12-26T09:00:00Z");
const DAY = 86_400_000;

let at: ReturnType<typeof dataDirectory>;
let now: number;
beforeEach(() => {
  at = dataDirectory();
  now = READ;
});
afterEach(() => at.remove());

const kept = (...name: string[]) => join(at.dataDir, "editions", ...name);
/** Of the editions: what a NOU costs is beside them, and has tests of its own. */
const files = () => (existsSync(kept()) ? readdirSync(kept()).filter((name) => name !== "rate.json").sort() : []);
const wordsOf = (edition: string) => (existsSync(kept(`${edition}.json`)) ? readFileSync(kept(`${edition}.json`), "utf8") : "");
const pathOf = (url: string) => new URL(url).pathname;

type Answers = Parameters<typeof nouverse>[0];
const PICTURES: Answers = { [pathOf(COMMUNITY.picture.url)]: { status: 200, body: JPEG }, [pathOf(PRO.picture.url)]: { status: 200, body: PNG } };
/** An offer that says this of the two. */
const offer = (editions: object) => ({ "/offer": { status: 200, body: { ...ANSWERS.offer.body, payload: { ...ANSWERS.offer.body.payload, ...editions } } } });
const AWAY: Answers = { "/offer": () => Promise.reject(new Error("getaddrinfo ENOTFOUND")) };

/** This Nouride, started on what is on the disk now. */
function started(answers: Answers, plugin?: LicensedPlugin) {
  const there = nouverse(answers);
  const licenses = new Licenses({
    dataDir: at.dataDir,
    edition: plugin ? "pro" : "community",
    version: "0.8.72",
    machine: "home-server",
    env: {},
    service: createLicenseService("https://service.nouverse.tech", there.fetchImpl),
    facts: async () => ({ version: "0.8.72", edition: "basic", installDir: "/srv/nouride", installDirWritable: true, supervisor: "systemd", restartsOnExit: true, compiled: true, platform: "linux", arch: "x64", musl: false }),
    track: () => "latest",
    update: { pending: () => false, change: () => new Promise(() => {}), download: () => ({ status: "idle", tag: null, artifact: null, path: null, received: 0, total: null, error: null }) },
    plugin: () => plugin,
    hostedFor: () => undefined,
    restart: () => {},
    audit: () => {},
    timers: [],
    now: () => now,
  });
  const asked = (path: string) => there.asked.filter((one) => new URL(one.url).pathname.endsWith(path)).length;
  return { licenses, answers, asked };
}

/** Both editions kept from an answer of `READ`, the daemon that read them gone. */
async function keptBefore(): Promise<{ community: string; pro: string }> {
  await started({ "/offer": ANSWERS.offer, ...PICTURES }).licenses.status();
  await eventually(() => files().length === 4, 3_000, "both kept, words and pictures");
  now = READ + DAY;
  return { community: wordsOf("community"), pro: wordsOf("pro") };
}

const editionOf = (shown: LicenseShown | null) => (shown && shown.from !== "release" ? shown.edition : null);
const vOf = (status: LicenseStatus, which: "community" | "pro") => editionOf(status[which])!.picture!.v;

/** What the Vault can do in place of answering. */
const NO_ANSWER: [string, Answers][] = [
  ["the Vault out of reach", AWAY],
  ["a fault of the service's own", { "/offer": { status: 503, body: { success: false, message: "down", payload: null, error: null } } }],
  ["a page of a proxy's", { "/offer": { status: 200, body: "<html>Sign in to this Wi-Fi</html>" } }],
  ["a refusal", { "/offer": ANSWERS.offerRefused }],
  ["a limiter", { "/offer": { status: 429, body: "<html>Too Many Requests</html>" } }],
  ["an answer without the two editions", { "/offer": ANSWERS.offerWithoutEditions }],
  ["an answer with neither in a way that can be read", offer({ community: { url: "" }, pro: { ...PRO, price: { ...PRO.price, credits: 500 } } })],
];

describe("the last whole answer", () => {
  test("is there after a restart with the Vault away: the words, the price with when it was read, and the pictures from this disk", async () => {
    await keptBefore();
    const { licenses, asked } = started(AWAY);
    const status = await licenses.status();
    expect(status).toMatchObject({ unreachable: true, build: null });
    expect(status.community).toEqual({ from: "kept", readAt: READ, edition: { ...COMMUNITY, picture: { v: expect.any(String) as string, alt: COMMUNITY.picture.alt } } });
    // How often a license can be moved is asked of Nouverse, and never read from here.
    expect(status.pro).toEqual({ from: "kept", readAt: READ, edition: { ...PRO, moves: null, picture: { v: expect.any(String) as string, alt: PRO.picture.alt } } });
    expect(await licenses.picture("community", vOf(status, "community"))).toEqual({ type: "image/jpeg", bytes: JPEG });
    expect(await licenses.picture("pro", vOf(status, "pro"))).toEqual({ type: "image/png", bytes: PNG });
    expect(asked(".jpg")).toBe(0);
  });

  for (const [what, answers] of NO_ANSWER) {
    test(`${what}: what was kept is shown and stays as it is, and with nothing kept the page has its own copy`, async () => {
      expect(await started(answers).licenses.status()).toMatchObject({ community: { from: "release" }, pro: { from: "release" } });
      expect(files()).toEqual([]);
      const before = await keptBefore();
      const { licenses } = started(answers);
      expect(await licenses.status()).toMatchObject({ community: { from: "kept", readAt: READ }, pro: { from: "kept", readAt: READ, edition: { price: { credits: "500" } } } });
      expect({ community: wordsOf("community"), pro: wordsOf("pro") }).toEqual(before);
    });
  }

  test("each edition is judged by itself: the one that was said is now's, and the other the last there was of it", async () => {
    await keptBefore();
    const { licenses } = started({ ...offer({ community: { ...COMMUNITY, description: "Words of today." }, pro: undefined }), ...PICTURES });
    expect(await licenses.status()).toMatchObject({ community: { from: "vault", edition: { description: "Words of today." } }, pro: { from: "kept", readAt: READ } });
    await eventually(() => wordsOf("community").includes("Words of today."), 3_000, "the one that was said, kept");
    expect(await started(AWAY).licenses.status()).toMatchObject({ community: { from: "kept", readAt: READ + DAY, edition: { description: "Words of today." } }, pro: { from: "kept", readAt: READ } });
  });

  test("a price is as old as the Vault's last word on it, whether or not anything changed since", async () => {
    await keptBefore();
    await started({ "/offer": ANSWERS.offer, ...PICTURES }).licenses.status();
    await eventually(() => wordsOf("pro").includes(String(READ + DAY)), 3_000, "the same price, read again");
    now = READ + 9 * DAY;
    expect((await started(AWAY).licenses.status()).pro).toMatchObject({ from: "kept", readAt: READ + DAY, edition: { price: { credits: "500" } } });
  });

  test("Pro not on sale is the Vault's word too: it takes the kept one's place, with when it was said", async () => {
    await keptBefore();
    const { licenses } = started({ ...offer({ pro: null }), ...PICTURES });
    expect((await licenses.status()).pro).toEqual({ from: "vault", edition: null });
    await eventually(() => files().length === 3, 3_000, "its picture, gone with its words");
    expect((await started(AWAY).licenses.status()).pro).toEqual({ from: "kept", readAt: READ + DAY, edition: null });
  });

  test("Community is free: one the Vault does not list is no word, and nothing is lost by it", async () => {
    expect((await started({ ...offer({ community: null }), ...PICTURES }).licenses.status()).community).toEqual({ from: "release" });
    await eventually(() => files().length === 2, 3_000, "Pro kept");
    await keptBefore();
    expect((await started({ ...offer({ community: null }), ...PICTURES }).licenses.status()).community).toMatchObject({ from: "kept", readAt: READ, edition: { price: null } });
  });

  test("holds nothing that opens a picture in the Vault", async () => {
    await keptBefore();
    expect(wordsOf("community") + wordsOf("pro")).not.toMatch(/X-Amz/);
  });

  test("a file another version wrote, or one cut short, is none", async () => {
    await keptBefore();
    for (const written of ["{", "[]", "{}", JSON.stringify({ readAt: READ }), JSON.stringify({ readAt: "today", edition: PRO }), JSON.stringify({ readAt: READ, edition: { name: "Pro" } })]) {
      writeFileSync(kept("pro.json"), written);
      expect({ written, pro: (await started(AWAY).licenses.status()).pro }).toEqual({ written, pro: { from: "release" } });
    }
  });

  test("on a Box there is none to choose: nothing is asked, and nothing that was kept is shown", async () => {
    await keptBefore();
    const box: LicensedPlugin = { license: () => ({ kind: "box", id: "NRD-BOX-TEST-0001", state: "active", owner: null, ended: null, checkedAt: now, libraryUrl: "", automaticUpdates: null, unreachable: false }), proOff: () => null, sync: async () => {} };
    const { licenses, asked } = started({ "/offer": ANSWERS.offer }, box);
    expect(await licenses.status()).toMatchObject({ community: null, pro: null, rate: null });
    expect(asked("/offer")).toBe(0);
  });
});

describe("what a NOU costs", () => {
  const ratesBy = (rate: unknown): Answers => ({ ...offer({ rate }), ...PICTURES });
  const RAISED = { unit: "NOU", USD: "12", IDR: "1500" };
  const rateOf = async (answers: Answers) => (await started(answers).licenses.status()).rate;
  const onDisk = () => (existsSync(kept("rate.json")) ? readFileSync(kept("rate.json"), "utf8") : "");

  test("is Nouverse's: changed there, it is another in the next answer, with nothing changed here", async () => {
    const answers: Answers = { "/offer": ANSWERS.offer, ...PICTURES };
    const { licenses } = started(answers);
    expect((await licenses.status()).rate).toEqual(RATE);
    Object.assign(answers, ratesBy(RAISED));
    expect((await licenses.status(true)).rate).toEqual({ USD: "12", IDR: "1500" });
  });

  test("with Nouverse away it is the last that was read, after a restart too, and none where none ever was", async () => {
    expect(await rateOf(AWAY)).toBeNull();
    await rateOf(ratesBy(RAISED));
    await eventually(() => onDisk() !== "", 3_000, "the rate, kept");
    expect(await rateOf(AWAY)).toEqual({ USD: "12", IDR: "1500" });
  });

  test("one that is not there, zero, or no number is refused: the last one is shown, and stays kept", async () => {
    await rateOf(ratesBy(RAISED));
    await eventually(() => onDisk() !== "", 3_000, "the rate, kept");
    const before = onDisk();
    // Without one: a service from before it sent this.
    for (const rate of [undefined, null, { ...RAISED, USD: "0" }, { ...RAISED, IDR: "many" }, { ...RAISED, IDR: 1500 }, { ...RAISED, unit: "USD" }]) {
      // By a new date in the words of an edition: what was to be kept of this answer has been.
      now += DAY;
      expect({ rate, shown: await rateOf(ratesBy(rate)) }).toEqual({ rate, shown: { USD: "12", IDR: "1500" } });
      await eventually(() => wordsOf("pro").includes(String(now)), 3_000, "this answer, kept");
      expect({ rate, kept: onDisk() }).toEqual({ rate, kept: before });
    }
  });

  test("a file cut short, or one another version wrote, is none", async () => {
    await rateOf(ratesBy(RAISED));
    await eventually(() => onDisk() !== "", 3_000, "the rate, kept");
    for (const written of ["{", "[]", "{}", "null", JSON.stringify({ unit: "NOU", USD: "0", IDR: "1500" })]) {
      writeFileSync(kept("rate.json"), written);
      expect({ written, rate: await rateOf(AWAY) }).toEqual({ written, rate: null });
    }
  });
});

describe("a picture", () => {
  const NEXT = { ...PRO, description: "The next words.", picture: { ...PRO.picture, url: "https://files.example/vault-images/4be2bff7/next.jpg?X-Amz-Signature=3" } };

  test("that does not come leaves the last whole edition kept, and takes its place once it does", async () => {
    const before = await keptBefore();
    const answers: Answers = { ...offer({ pro: NEXT }), ...PICTURES, [pathOf(NEXT.picture.url)]: { status: 404, body: "gone" } };
    const first = started(answers);
    // What the Vault says now is shown whatever becomes of its picture.
    expect((await first.licenses.status()).pro).toMatchObject({ from: "vault", edition: { description: "The next words." } });
    await eventually(() => wordsOf("community") !== before.community && first.asked("next.jpg") === 1, 3_000, "both looked at");
    expect(wordsOf("pro")).toBe(before.pro);
    answers[pathOf(NEXT.picture.url)] = { status: 200, body: JPEG };
    const { licenses } = first;
    const status = await licenses.status(true);
    await eventually(() => wordsOf("pro").includes("The next words."), 3_000, "the next one, whole");
    expect(await licenses.picture("pro", vOf(status, "pro"))).toEqual({ type: "image/jpeg", bytes: JPEG });
    // The one before it is not kept for ever.
    expect(files()).toEqual(["community.json", expect.stringMatching(/^community-/), `pro-${vOf(status, "pro")}`, "pro.json"].sort() as string[]);
  });

  test("the page asks for while it is being kept is downloaded once", async () => {
    let arrive!: () => void;
    const arrived = new Promise<void>((resolve) => (arrive = resolve));
    const { licenses, asked } = started({ "/offer": ANSWERS.offer, ...PICTURES, [pathOf(PRO.picture.url)]: async () => (await arrived, { status: 200, body: PNG }) });
    const status = await licenses.status();
    await eventually(() => asked(pathOf(PRO.picture.url)) === 1, 3_000, "being kept");
    const picture = licenses.picture("pro", vOf(status, "pro"));
    arrive();
    expect(await picture).toEqual({ type: "image/png", bytes: PNG });
    await eventually(() => wordsOf("pro") !== "", 3_000, "kept");
    expect(await licenses.picture("pro", vOf(status, "pro"))).toEqual({ type: "image/png", bytes: PNG });
    expect(asked(pathOf(PRO.picture.url))).toBe(1);
  });

  test("that is slow does not put an older answer in a newer one's place", async () => {
    let arrive!: () => void;
    const arrived = new Promise<void>((resolve) => (arrive = resolve));
    const answers: Answers = { ...offer({ community: undefined }), [pathOf(PRO.picture.url)]: async () => (await arrived, { status: 200, body: PNG }), [pathOf(NEXT.picture.url)]: { status: 200, body: JPEG } };
    const { licenses, asked } = started(answers);
    const older = vOf(await licenses.status(), "pro");
    await eventually(() => asked(pathOf(PRO.picture.url)) === 1, 3_000, "the first one's on its way");
    Object.assign(answers, offer({ community: undefined, pro: NEXT }));
    now += DAY;
    const status = await licenses.status(true);
    // The page has the newer one's at once.
    expect(await licenses.picture("pro", vOf(status, "pro"))).toEqual({ type: "image/jpeg", bytes: JPEG });
    const late = licenses.picture("pro", older);
    arrive();
    // On the disk now, with its words to come: whichever of the two is kept last takes the other one's picture away.
    await late;
    await eventually(() => wordsOf("pro").includes("The next words.") && !files().includes(`pro-${older}`), 3_000, "the newer one kept last");
    expect(files()).toEqual([`pro-${vOf(status, "pro")}`, "pro.json"]);
  });

  test("is asked for by the name it has here, and by nothing that leads out of its folder", async () => {
    await keptBefore();
    writeFileSync(join(at.dataDir, "private.jpg"), JPEG);
    const { licenses } = started(AWAY);
    for (const v of ["", "x/../../private.jpg", "../editions/pro", "0123456789abcdef", vOf(await licenses.status(), "community")]) expect({ v, picture: await licenses.picture("pro", v) }).toEqual({ v, picture: null });
  });
});
