/**
 * What Nouride asks Nouverse about a license: the two editions as the Vault has them, whether Pro is made for this
 * machine, a license taken by its code or through its owner's account, and the Pro build a license brings.
 *
 * Asked when an admin opens the License page or takes a license, and never on its own. A refusal is told apart from an
 * answer that never came, since a person does something else about each. Nothing answered is trusted for what it leads
 * to: an address a person would press is a web address or nothing, and the build is held to the key this program
 * carries before any of it runs (`packages/update`).
 */

import { sniffImageMime } from "@nouride/shared";
import type { LicenseBuild, LicenseEdition, LicenseHeld, NouRate } from "@nouride/wire";
import { readAtMost } from "@/commons/read-at-most.ts";

/** Nouverse's service. `NOURIDE_LICENSE_SERVICE_URL` names another one, for a test against a copy of it. */
const LICENSE_SERVICE_URL = "https://service.nouverse.tech";
/** Someone is waiting on a page. */
const TIMEOUT_MS = 15_000;
/** As large as a picture in the Vault may be. */
const PICTURE_MAX_BYTES = 5 * 1024 * 1024;

/** The machine a license is asked for. The secret is made here, kept here, and what the license answers to from then on. */
export interface Machine {
  secret: string;
  name: string;
  version: string;
  target: string;
}

/** What a build is asked for: what runs here, on what, and which releases it follows. */
export type Asking = { version: string; target: string; track: "latest" | "lts" };

/** An edition as the Vault has it: its picture is at an address that opens for a day or two, and is another one then. */
export interface Edition extends Omit<LicenseEdition, "picture"> {
  picture: { url: string; alt: string } | null;
}

/** A picture's bytes, and what a browser is told they are. */
export interface Picture {
  type: string;
  bytes: Uint8Array;
}

/**
 * What the Vault said of the two. Null is its word that Pro is not on sale; undefined is no word, where an answer does
 * not have the edition or this build cannot read it. The two were one, and an answer from a service that did not send
 * the editions yet had the page say that Pro was not on sale. Community is free: one the Vault does not list is no word.
 */
export interface Offered {
  community: Edition | undefined;
  pro: Edition | null | undefined;
  /** What a NOU costs. Undefined is no word: a service from before it sent this, or one that cannot be read. */
  rate: NouRate | undefined;
  build: LicenseBuild;
  libraryUrl: string | null;
}

/** A license put on this machine: what to keep of it, less the secret, which never travels back. */
export interface Taken {
  identity: { deviceId: string; endpoint: string; appUrl: string; edition: string };
  owner: { email: string; name: string } | null;
}

/** How long a connection is waited for, and how often it is asked about. */
export interface Waiting {
  expiresAt: number;
  pollMs: number;
}

/**
 * A connection to an account that has begun: the code only this machine holds, the one its person looks for, and the
 * addresses that carry it: the page about this machine, the one where it is typed, and Pro in the Vault.
 */
export interface Connecting extends Waiting {
  deviceCode: string;
  userCode: string;
  link: string;
  url: string;
  buyUrl: string | null;
}

/** `waiting`: what Nouverse says of the wait now, which is longer once somebody signed in has opened it. */
export type Polled = { state: "pending"; waiting: Partial<Waiting> } | { state: "denied" | "expired" } | { state: "approved"; taken: Taken };

/** A Pro build, at addresses that open until `expiresAt`. */
export interface Build {
  tag: string;
  notesUrl: string | null;
  artifact: string;
  checksumFile: string;
  url: string;
  checksumUrl: string;
  signatureUrl: string;
  expiresAt: number;
}

/** What a license brings. `unknown`: its secret is not this license's any more, which is what moving one does. */
export type Brought =
  | { state: "build"; build: Build }
  | { state: Exclude<LicenseBuild, "available"> | "suspended" | "unknown" }
  | { state: "ended"; ended: NonNullable<LicenseHeld["ended"]> };

export type Refusal = "not_found" | "on_machine" | "licensed" | "expired" | "suspended" | "retired" | "invalid" | "limited";

/** Nouverse's no, and to what. */
export class LicenseRefused extends Error {
  override name = "LicenseRefused";
  constructor(
    readonly refusal: Refusal,
    message: string,
  ) {
    super(message);
  }
}

/** Nouverse could not be asked: no way there, no answer in time, or one that is none. */
export class LicenseUnreachable extends Error {
  override name = "LicenseUnreachable";
}

export interface LicenseService {
  offer(asking: Asking): Promise<Offered>;
  /** The picture at an address the offer named, or null where there is none a browser draws. */
  picture(url: string): Promise<Picture | null>;
  take(code: string, machine: Machine): Promise<Taken>;
  connect(machine: Machine): Promise<Connecting>;
  poll(deviceCode: string): Promise<Polled>;
  build(license: { deviceId: string; deviceSecret: string }, asking: Asking): Promise<Brought>;
}

type Raw = Record<string, unknown>;
const isRaw = (value: unknown): value is Raw => typeof value === "object" && value !== null && !Array.isArray(value);
const raw = (value: unknown): Raw => (isRaw(value) ? value : {});
const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** A web address, or null. `secure`: over HTTPS alone, as one a secret or a build travels over. */
function webAddress(value: unknown, secure = false): string | null {
  if (typeof value !== "string" || !URL.canParse(value)) return null;
  const { protocol } = new URL(value);
  return protocol === "https:" || (protocol === "http:" && !secure) ? value : null;
}

/** A date an answer gives, in milliseconds. */
function moment(value: unknown): number | null {
  const at = Date.parse(text(value));
  return Number.isNaN(at) ? null : at;
}

/** How long to leave between two asks, in the seconds Nouverse says it in. */
const interval = (value: unknown): number | null => (typeof value === "number" && value >= 1 ? value * 1000 : null);

/** A whole number of credits: digits, as it is more than a number holds exactly. */
const credits = (value: unknown): string | null => (typeof value === "string" && /^\d{1,30}$/.test(value) ? value : null);
const whole = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 1;

/**
 * An edition as its product in the Vault tells of it: null where the Vault says there is none, and undefined where what
 * it says is no edition. One with no page is none, and so is one whose price cannot be read: without a price it would be
 * said to be free. A price in anything but NOU is such a one, as what it is in money is worked out from NOU's own.
 */
export function readEdition(said: unknown, secure: boolean): Edition | null | undefined {
  if (said === null) return null;
  const { url, description, benefits, picture, price, moves } = raw(said);
  const page = webAddress(url);
  const asked = raw(price);
  const cost = credits(asked.credits);
  if (!page || (price !== null && (cost === null || asked.unit !== "NOU"))) return undefined;
  // This machine asks for it, where a page's address is a person's to press.
  const drawn = webAddress(raw(picture).url, secure);
  const { limit, months } = raw(moves);
  return {
    url: page,
    description: text(description) || null,
    benefits: Array.isArray(benefits) ? benefits.filter((line) => text(line)) : [],
    picture: drawn ? { url: drawn, alt: text(raw(picture).alt) } : null,
    price: cost === null ? null : { credits: cost, was: credits(asked.was), unit: "NOU" },
    moves: whole(limit) && whole(months) ? { limit, months } : null,
  };
}

/**
 * What a NOU costs, or undefined where that is not said whole: every price on the page is worked out from it, so one of
 * zero, one that is no number or half of one would show a wrong price and look right.
 */
export function readRate(said: unknown): NouRate | undefined {
  const { unit, USD, IDR } = raw(said);
  const [cents, rupiah] = [credits(USD), credits(IDR)];
  if (unit !== "NOU" || !cents || !rupiah || BigInt(cents) === 0n || BigInt(rupiah) === 0n) return undefined;
  return { USD: cents, IDR: rupiah };
}

const BUILDS: readonly LicenseBuild[] = ["available", "older", "update_first", "none"];
const REFUSALS: Readonly<Record<string, Refusal>> = {
  NOT_FOUND: "not_found",
  ON_MACHINE: "on_machine",
  LICENSED: "licensed",
  EXPIRED: "expired",
  SUSPENDED: "suspended",
  RETIRED: "retired",
};

/** Why a license ended, as Nouverse says it. A reason this build does not know is an end all the same. */
function readEnded(said: unknown): NonNullable<LicenseHeld["ended"]> {
  const { reason, at } = raw(said);
  return {
    reason: reason === "refunded" || reason === "revoked" ? reason : "retired",
    at: typeof at === "string" && !Number.isNaN(Date.parse(at)) ? at : null,
  };
}

function readTaken(said: unknown, secure: boolean): Taken {
  const identity = raw(raw(said).identity);
  const owner = raw(raw(said).owner);
  const endpoint = webAddress(identity.endpoint, secure);
  const appUrl = webAddress(identity.appUrl, secure);
  if (!text(identity.deviceId) || !endpoint || !appUrl) throw new LicenseUnreachable("Nouverse gave a license this Nouride cannot read");
  return {
    identity: { deviceId: text(identity.deviceId), endpoint, appUrl, edition: text(identity.edition) || "pro" },
    owner: text(owner.email) ? { email: text(owner.email), name: text(owner.name) } : null,
  };
}

function readBuild(said: Raw, secure: boolean): Build {
  const [url, checksumUrl, signatureUrl] = [said.url, said.checksumUrl, said.signatureUrl].map((address) => webAddress(address, secure));
  const expiresAt = moment(said.expiresAt);
  if (!text(said.tag) || !text(said.artifact) || !text(said.checksumFile) || !url || !checksumUrl || !signatureUrl || expiresAt === null) {
    throw new LicenseUnreachable("Nouverse named a build this Nouride cannot read");
  }
  return { tag: text(said.tag), notesUrl: webAddress(said.notesUrl), artifact: text(said.artifact), checksumFile: text(said.checksumFile), url, checksumUrl, signatureUrl, expiresAt };
}

/** Where the service is: Nouverse's, or the one the environment names. */
export function licenseServiceUrl(env: Record<string, string | undefined>): string {
  return (env.NOURIDE_LICENSE_SERVICE_URL?.trim() || LICENSE_SERVICE_URL).replace(/\/+$/, "");
}

export function createLicenseService(base: string, fetchImpl: typeof fetch = fetch): LicenseService {
  /** A copy asked without HTTPS, on the machine that tests against it, may name addresses like its own. */
  const secure = !base.startsWith("http:");

  /** An answer in its envelope, whatever its status says. */
  async function ask(path: string, body?: object): Promise<{ status: number; said: Raw }> {
    let response: Response;
    try {
      response = await fetchImpl(`${base}/api/licenses/nouride${path}`, {
        method: body ? "POST" : "GET",
        headers: { accept: "application/json", ...(body ? { "content-type": "application/json" } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
        // What is sent holds a license's code or its secret: it goes to this address, and to no other one named back.
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      throw new LicenseUnreachable(`could not reach ${base}: ${err instanceof Error ? err.message : String(err)}`);
    }
    // First: a limiter in front of the service need not answer in its envelope.
    if (response.status === 429) throw new LicenseRefused("limited", "too many tries from this address");
    const said: unknown = await response.json().catch(() => null);
    if (!isRaw(said) || response.status >= 500) throw new LicenseUnreachable(`${base} answered ${response.status}${isRaw(said) && text(said.message) ? ` (${text(said.message)})` : ""}`);
    return { status: response.status, said };
  }

  /** What was asked for, where anything but it is a refusal. */
  async function given(path: string, body?: object): Promise<Raw> {
    const { said } = await ask(path, body);
    if (said.success === true && isRaw(said.payload)) return said.payload;
    throw new LicenseRefused(REFUSALS[text(raw(said.error).license)] ?? "invalid", text(said.message) || "no reason given");
  }

  return {
    async offer(asking) {
      const said = await given(`/offer?${new URLSearchParams(asking)}`);
      const state = raw(said.build).state;
      return {
        community: readEdition(said.community, secure) ?? undefined,
        pro: readEdition(said.pro, secure),
        rate: readRate(said.rate),
        build: BUILDS.find((known) => known === state) ?? "none",
        libraryUrl: webAddress(said.libraryUrl),
      };
    },
    async picture(url) {
      const response = await fetchImpl(url, { redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) }).catch((err: unknown) => {
        throw new LicenseUnreachable(`could not read a picture of the Vault: ${err instanceof Error ? err.message : String(err)}`);
      });
      const bytes = response.ok ? await readAtMost(response, PICTURE_MAX_BYTES) : null;
      // By its bytes, whatever it is said to be: it is answered from the dashboard's own address.
      const type = bytes && sniffImageMime(bytes);
      return type ? { type, bytes } : null;
    },
    async take(code, machine) {
      return readTaken(await given("/take", { code, machine }), secure);
    },
    async connect(machine) {
      const said = await given("/connect", { machine });
      const [link, url] = [webAddress(said.link), webAddress(said.url)];
      const expiresAt = moment(said.expiresAt);
      if (!text(said.deviceCode) || !text(said.userCode) || !link || !url || expiresAt === null) throw new LicenseUnreachable("Nouverse gave a code this Nouride cannot read");
      return { deviceCode: text(said.deviceCode), userCode: text(said.userCode), link, url, buyUrl: webAddress(said.buyUrl), expiresAt, pollMs: interval(said.interval) ?? 5_000 };
    },
    async poll(deviceCode) {
      const said = await given("/connect/poll", { deviceCode });
      if (said.state === "approved") return { state: "approved", taken: readTaken(said.taken, secure) };
      if (said.state === "denied" || said.state === "expired") return { state: said.state };
      const [expiresAt, pollMs] = [moment(said.expiresAt), interval(said.interval)];
      return { state: "pending", waiting: { ...(expiresAt !== null && { expiresAt }), ...(pollMs !== null && { pollMs }) } };
    },
    async build(license, asking) {
      const { status, said } = await ask("/build", { ...license, ...asking });
      if (status === 401) return { state: "unknown" };
      const payload = raw(said.payload);
      if (status === 410 || payload.reason === "retired") return { state: "ended", ended: readEnded(payload.retired) };
      if (isRaw(payload.build)) return { state: "build", build: readBuild(payload.build, secure) };
      if (payload.reason === "suspended" || payload.reason === "older" || payload.reason === "update_first") return { state: payload.reason };
      if (said.success === true) return { state: "none" };
      throw new LicenseRefused("invalid", text(said.message) || `answered ${status}`);
    },
  };
}
