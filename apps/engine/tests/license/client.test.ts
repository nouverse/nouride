/**
 * What Nouride asks Nouverse about a license, and what it makes of the answers (`modules/license/client.ts`), read off
 * answers Nouverse gave (`nouverse.ts`): a no is told apart from no answer, and nothing it names is trusted for itself.
 */

import { describe, expect, test } from "bun:test";
import { createLicenseService, LicenseRefused, LicenseUnreachable, licenseServiceUrl, type Refusal } from "@/modules/license/index.ts";
import { ANSWERS, BUILD, COMMUNITY, ID, JPEG, nouverse, PRO, RATE, SECRET } from "./nouverse.ts";

const BASE = "https://service.nouverse.tech";
const MACHINE = { secret: SECRET, name: "home-server", version: "0.8.72", target: "linux-x64" };
const ASKING = { version: "0.8.72", target: "linux-x64", track: "latest" as const };

/** What a call that must fail failed with. */
async function failure(call: Promise<unknown>): Promise<Error> {
  return call.then(
    () => expect.unreachable("it was answered"),
    (err: Error) => err,
  ) as Promise<Error>;
}

describe("the two editions, and what Pro there is for this machine", () => {
  const offered = (payload: object) => createLicenseService(BASE, nouverse({ "/offer": { status: 200, body: { ...ANSWERS.offer.body, payload: { ...ANSWERS.offer.body.payload, ...payload } } } }).fetchImpl).offer(ASKING);

  test("asked by what runs here, with nothing of the machine but that; both read as the Vault has them", async () => {
    const { asked, fetchImpl } = nouverse({ "/offer": ANSWERS.offer });
    const offer = await createLicenseService(BASE, fetchImpl).offer(ASKING);
    expect(offer).toEqual({ community: COMMUNITY, pro: PRO, rate: RATE, build: "none", libraryUrl: "https://app.nouverse.tech/vault/library" });
    expect(asked.map(({ method, url, body }) => ({ method, url, body }))).toEqual([{ method: "GET", url: `${BASE}/api/licenses/nouride/offer?version=0.8.72&target=linux-x64&track=latest`, body: null }]);
  });

  test("Pro is not on sale where the Vault says so, and an answer that does not have it, or not in a way that can be read, says nothing of it", async () => {
    expect((await offered({ pro: null })).pro).toBeNull();
    // The answer of a service that did not send the two yet.
    const before = await createLicenseService(BASE, nouverse({ "/offer": ANSWERS.offerWithoutEditions }).fetchImpl).offer(ASKING);
    expect([before.community, before.pro, before.libraryUrl]).toEqual([undefined, undefined, "https://app.nouverse.tech/vault/library"]);
    for (const pro of ["soon", 7, [], {}, { ...PRO, url: undefined }]) expect({ pro, said: (await offered({ pro })).pro }).toEqual({ pro, said: undefined });
    // Community is free, so none in the Vault is no word on whether it is to be had.
    expect(await offered({ community: null })).toMatchObject({ community: undefined, pro: { url: PRO.url } });
  });

  test("an address that is no web address is none to press", async () => {
    expect(await offered({ pro: { ...PRO, url: "javascript:alert(1)" }, libraryUrl: "file:///etc/passwd" })).toMatchObject({ community: { url: COMMUNITY.url }, pro: undefined, libraryUrl: null });
    expect(await offered({ build: { state: "available", tag: "v0.8.99" }, targets: ["linux-x64"] })).toMatchObject({ build: "available" });
    // A state from a later Nouverse: nothing is offered on a guess.
    expect((await offered({ build: { state: "soon" } })).build).toBe("none");
  });

  test("a price that cannot be read is no edition to show: with none beside it, it would be said to be free", async () => {
    // In NOU alone: what it is in money is worked out from what a NOU costs.
    for (const price of [undefined, {}, { ...PRO.price, credits: 500 }, { ...PRO.price, credits: "5.00" }, { ...PRO.price, credits: "" }, { ...PRO.price, unit: "" }, { ...PRO.price, unit: "USD" }]) {
      expect({ price, pro: (await offered({ pro: { ...PRO, price } })).pro }).toEqual({ price, pro: undefined });
    }
    // The higher one it had is only shown beside the one it has, and is left out where it cannot be.
    expect((await offered({ pro: { ...PRO, price: { ...PRO.price, was: "1000" } } })).pro!.price).toMatchObject({ credits: "500", was: "1000" });
    expect((await offered({ pro: { ...PRO, price: { ...PRO.price, was: "a thousand" } } })).pro!.price).toMatchObject({ credits: "500", was: null });
  });

  test("what a NOU costs is read whole or not at all: none, zero, no number and half of one are no word on it", async () => {
    const said = { unit: "NOU", USD: "12", IDR: "1500" };
    expect((await offered({ rate: said })).rate).toEqual({ USD: "12", IDR: "1500" });
    const none = [undefined, null, "10", [], {}, { USD: "12", IDR: "1500" }, { ...said, unit: "USD" }];
    const wrong = ["USD", "IDR"].flatMap((currency) => [undefined, null, "", "0", "000", "-1", "1.5", "ten", "1e3", " 12", 12].map((cost) => ({ ...said, [currency]: cost })));
    for (const rate of [...none, ...wrong]) expect({ rate, read: (await offered({ rate })).rate }).toEqual({ rate, read: undefined });
    // The editions are the Vault's word all the same.
    expect(await offered({ rate: { ...said, USD: "0" } })).toMatchObject({ pro: { price: PRO.price } });
  });

  test("the rest is left out where it is not there, and the edition is shown without it", async () => {
    const bare = await offered({ pro: { url: PRO.url, price: PRO.price } });
    expect(bare.pro).toEqual({ url: PRO.url, description: null, benefits: [], picture: null, price: PRO.price, moves: null });
    expect((await offered({ pro: { ...PRO, benefits: ["one", "", 7, null, "two"] } })).pro!.benefits).toEqual(["one", "two"]);
    for (const moves of [{ limit: 0, months: 3 }, { limit: 3 }, { limit: "3", months: 3 }, { limit: 1.5, months: 3 }]) expect((await offered({ pro: { ...PRO, moves } })).pro!.moves).toBeNull();
    // This machine asks for a picture itself, so its address is over HTTPS or it is none.
    expect((await offered({ pro: { ...PRO, picture: { ...PRO.picture, url: "http://192.168.0.1/pro.jpg" } } })).pro!.picture).toBeNull();
  });
});

describe("a picture of the Vault's", () => {
  const picture = (answer: { status: number; body: object | string | Uint8Array }) => createLicenseService(BASE, nouverse({ "/vault-images/1.jpg": answer }).fetchImpl).picture("https://files.example/vault-images/1.jpg?signed=1");

  test("is what its bytes are, whatever it is called", async () => {
    expect(await picture({ status: 200, body: JPEG })).toEqual({ type: "image/jpeg", bytes: JPEG });
    const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
    expect((await picture({ status: 200, body: PNG }))!.type).toBe("image/png");
  });

  test("a page, a drawing that can run something, one that is gone or one that is too large is none", async () => {
    const large = new Uint8Array(5 * 1024 * 1024 + 1);
    large.set(JPEG);
    const none = [{ status: 200, body: "<html>Sign in to this Wi-Fi</html>" }, { status: 200, body: '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>' }, { status: 403, body: JPEG }, { status: 200, body: large }];
    for (const answer of none) expect(await picture(answer)).toBeNull();
    expect((await picture({ status: 200, body: large.subarray(0, 5 * 1024 * 1024) }))!.bytes).toHaveLength(5 * 1024 * 1024);
  });

  test("is asked of the address that was named and no other, by nothing that says who asks", async () => {
    const { asked, fetchImpl } = nouverse({ "/vault-images/1.jpg": { status: 200, body: JPEG } });
    await createLicenseService(BASE, fetchImpl).picture("https://files.example/vault-images/1.jpg?signed=1");
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ method: "GET", url: "https://files.example/vault-images/1.jpg?signed=1", body: null });
    expect(asked[0]!.init.redirect).toBe("error");
    expect(asked[0]!.init.signal).toBeInstanceOf(AbortSignal);
    expect(asked[0]!.init.headers).toBeUndefined();
    expect(await failure(createLicenseService(BASE, nouverse({ "/vault-images/1.jpg": async () => Promise.reject(new Error("ENOTFOUND")) }).fetchImpl).picture("https://files.example/vault-images/1.jpg"))).toBeInstanceOf(LicenseUnreachable);
  });
});

describe("a license taken by its code", () => {
  test("sends the code and the machine, and answers who the license is and whose", async () => {
    const { asked, fetchImpl } = nouverse({ "/take": ANSWERS.taken });
    const taken = await createLicenseService(BASE, fetchImpl).take("the-code", MACHINE);
    expect(taken).toEqual({ identity: { deviceId: ID, endpoint: BASE, appUrl: "https://app.nouverse.tech", edition: "pro" }, owner: { email: "ana@example.com", name: "Ana" } });
    expect(asked[0]).toMatchObject({ method: "POST", url: `${BASE}/api/licenses/nouride/take`, body: { code: "the-code", machine: MACHINE } });
    // The secret goes to this address and to no other one it is sent on to, and nobody waits on it for ever.
    expect(asked[0]!.init.redirect).toBe("error");
    expect(asked[0]!.init.signal).toBeInstanceOf(AbortSignal);
  });

  test("each of Nouverse's reasons is its own, for a person to do something about", async () => {
    const no = (license: string) => ({ status: 409, body: { success: false, message: "no", payload: null, error: { license } } });
    const cases: [object & { status: number; body: object | string }, Refusal][] = [
      [ANSWERS.unknownCode, "not_found"],
      [ANSWERS.onMachine, "on_machine"],
      [no("LICENSED"), "licensed"],
      [no("EXPIRED"), "expired"],
      [no("SUSPENDED"), "suspended"],
      [no("RETIRED"), "retired"],
      [no("SOMETHING_NEW"), "invalid"],
      [ANSWERS.offerRefused, "invalid"],
      // A limiter in front of the service answers in no envelope of its.
      [{ status: 429, body: "<html>Too Many Requests</html>" }, "limited"],
    ];
    for (const [answer, refusal] of cases) {
      const err = await failure(createLicenseService(BASE, nouverse({ "/take": answer }).fetchImpl).take("c", MACHINE));
      expect(err).toBeInstanceOf(LicenseRefused);
      expect((err as LicenseRefused).refusal).toBe(refusal);
    }
  });

  test("no answer, or one that is none, is Nouverse out of reach and never a no", async () => {
    const down = async () => Promise.reject(new Error("getaddrinfo ENOTFOUND"));
    const cases = [down, { status: 503, body: ANSWERS.unknownCode.body }, { status: 502, body: "<html>Bad Gateway</html>" }, { status: 200, body: "<html>Sign in to this Wi-Fi</html>" }];
    for (const answer of cases) {
      expect(await failure(createLicenseService(BASE, nouverse({ "/take": answer }).fetchImpl).take("c", MACHINE))).toBeInstanceOf(LicenseUnreachable);
    }
  });

  test("an identity that cannot be read, or that would sync without HTTPS, is not taken", async () => {
    const given = (identity: object) => ({ status: 200, body: { ...ANSWERS.taken.body, payload: { ...ANSWERS.taken.body.payload, identity: { ...ANSWERS.taken.body.payload.identity, ...identity } } } });
    for (const identity of [{ endpoint: "http://service.nouverse.tech" }, { endpoint: "" }, { appUrl: "ftp://x" }, { deviceId: 7 }]) {
      expect(await failure(createLicenseService(BASE, nouverse({ "/take": given(identity) }).fetchImpl).take("c", MACHINE))).toBeInstanceOf(LicenseUnreachable);
    }
    // A copy tested on this machine, asked without HTTPS, may name itself.
    const local = await createLicenseService("http://127.0.0.1:4000", nouverse({ "/take": given({ endpoint: "http://127.0.0.1:4000" }) }).fetchImpl).take("c", MACHINE);
    expect(local.identity.endpoint).toBe("http://127.0.0.1:4000");
  });
});

describe("a license taken through an account", () => {
  test("a code for the person, one for this machine, the pages that carry it, and how often to ask", async () => {
    const { asked, fetchImpl } = nouverse({ "/connect": ANSWERS.connect });
    expect(await createLicenseService(BASE, fetchImpl).connect(MACHINE)).toEqual({
      deviceCode: "W3-3EguLgVeEL8MBOdckGigJOtYUYBD2QAeUFPQqXxc",
      userCode: "Y0FT-J72N",
      link: "https://app.nouverse.tech/connect?code=Y0FT-J72N",
      url: "https://app.nouverse.tech/connect",
      buyUrl: "https://app.nouverse.tech/vault/products/nouride-pro?connect=Y0FT-J72N",
      expiresAt: Date.parse("2026-12-23T05:30:22.498Z"),
      pollMs: 5000,
    });
    expect(asked[0]!.body).toEqual({ machine: MACHINE });
  });

  test("with nothing on sale there is no page to buy on, and with no page about this machine there is nothing to press", async () => {
    const connect = (payload: object) => createLicenseService(BASE, nouverse({ "/connect": { status: 200, body: { ...ANSWERS.connect.body, payload: { ...ANSWERS.connect.body.payload, ...payload } } } }).fetchImpl).connect(MACHINE);
    expect(await connect({ buyUrl: null })).toMatchObject({ link: "https://app.nouverse.tech/connect?code=Y0FT-J72N", buyUrl: null });
    expect((await connect({ buyUrl: "javascript:alert(1)" })).buyUrl).toBeNull();
    expect((await connect({ interval: 0 })).pollMs).toBe(5000);
    for (const wrong of [{ link: "javascript:alert(1)" }, { link: null }, { url: null }, { expiresAt: "soon" }, { deviceCode: "" }]) expect(await failure(connect(wrong))).toBeInstanceOf(LicenseUnreachable);
  });

  test("asked about: waiting, turned away, over, or approved with the license", async () => {
    const poll = (answer: { status: number; body: object }) => createLicenseService(BASE, nouverse({ "/connect/poll": answer }).fetchImpl).poll("d");
    expect(await poll(ANSWERS.pending)).toEqual({ state: "pending", waiting: { expiresAt: Date.parse("2026-12-23T05:30:22.498Z"), pollMs: 5000 } });
    // Nothing said of the wait, or nothing that can be read, leaves it as it was.
    for (const said of [{}, { expiresAt: "later", interval: "often" }]) expect(await poll({ status: 200, body: { ...ANSWERS.pending.body, payload: { state: "pending", ...said } } })).toEqual({ state: "pending", waiting: {} });
    expect(await poll(ANSWERS.denied)).toEqual({ state: "denied" });
    expect(await poll(ANSWERS.expired)).toEqual({ state: "expired" });
    expect(await poll(ANSWERS.approved)).toMatchObject({ state: "approved", taken: { identity: { deviceId: ID }, owner: { email: "ana@example.com" } } });
  });
});

describe("what a license brings", () => {
  const brings = (answer: { status: number; body: object }) => {
    const { asked, fetchImpl } = nouverse({ "/build": answer });
    return { asked, brought: createLicenseService(BASE, fetchImpl).build({ deviceId: ID, deviceSecret: SECRET }, ASKING) };
  };
  const without = (reason: string) => ({ status: 200, body: { ...ANSWERS.noBuild.body, payload: { build: null, reason } } });

  test("a build, at addresses that open for a while", async () => {
    const { asked, brought } = brings(ANSWERS.build);
    expect(await brought).toEqual({
      state: "build",
      build: { tag: "v0.8.99", notesUrl: BUILD.notesUrl, artifact: BUILD.artifact, checksumFile: "CHECKSUMS-pro", url: BUILD.url, checksumUrl: BUILD.checksumUrl, signatureUrl: BUILD.signatureUrl, expiresAt: Date.parse(BUILD.expiresAt) },
    });
    expect(asked[0]!.body).toEqual({ deviceId: ID, deviceSecret: SECRET, ...ASKING });
  });

  test("none, and why: each is told apart", async () => {
    expect(await brings(ANSWERS.noBuild).brought).toEqual({ state: "none" });
    for (const reason of ["older", "update_first", "suspended"] as const) expect(await brings(without(reason)).brought).toEqual({ state: reason });
    // Moved: the secret is not that license's any more.
    expect(await brings(ANSWERS.movedAway).brought).toEqual({ state: "unknown" });
    expect(await brings(ANSWERS.ended).brought).toEqual({ state: "ended", ended: { reason: "refunded", at: "2026-12-23T03:42:41.960Z" } });
  });

  test("an end whose reason a later Nouverse words anew is an end all the same", async () => {
    const answer = { status: 410, body: { ...ANSWERS.ended.body, payload: { build: null, reason: "retired", retired: { reason: "expired", at: "soon" } } } };
    expect(await brings(answer).brought).toEqual({ state: "ended", ended: { reason: "retired", at: null } });
  });

  test("a build that cannot be read, or would come without HTTPS, is no answer", async () => {
    for (const wrong of [{ url: "http://builds.example/x" }, { signatureUrl: null }, { expiresAt: "soon" }, { tag: "" }]) {
      const answer = { status: 200, body: { ...ANSWERS.build.body, payload: { build: { ...BUILD, ...wrong } } } };
      expect(await failure(brings(answer).brought)).toBeInstanceOf(LicenseUnreachable);
    }
  });
});

test("Nouverse is asked, or the one the environment names for a test against a copy of it", () => {
  expect(licenseServiceUrl({})).toBe(BASE);
  expect(licenseServiceUrl({ NOURIDE_LICENSE_SERVICE_URL: "  " })).toBe(BASE);
  expect(licenseServiceUrl({ NOURIDE_LICENSE_SERVICE_URL: "http://127.0.0.1:4000/" })).toBe("http://127.0.0.1:4000");
});
