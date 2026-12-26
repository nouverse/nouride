/**
 * What the License page says of itself: of the license this Nouride has, a state at a time, and of what can be done
 * about Pro on this machine. What each edition brings and costs is the Vault's to say (`LicenseEdition`).
 *
 * Whatever happened to a license, the first thing its owner asks is whether their Nouride still works, so every state
 * that is not a good one says that it does before it says what to do. Nothing here names a day releases end or a
 * renewal: what the page can tell is whose the license is, where it is, and how to have one here.
 */

import type { LicenseBuild, LicenseChange, LicenseConnect, LicenseEdition, LicenseHeld, LicenseShown, LicenseStatus } from "@nouride/wire";
import { PRO_OFF_ACCOUNTS, PRO_OFF_SAID } from "@/commons/lib/pro-off";

/** Where a person writes about a license that is suspended, or was ended and should not have been. */
export const CONTACT = "contact@nouverse.tech";

type EditionName = LicenseStatus["edition"];

/** The edition this Nouride has today: Pro switched off is Community, to everyone who uses it. */
export const editionNow = ({ edition, proOff }: Pick<LicenseStatus, "edition" | "proOff">): EditionName => (proOff ? "community" : edition);

/** "23 December 2026", in the reader's own language and order. */
const day = (at: string | number): string => new Date(at).toLocaleDateString(undefined, { dateStyle: "long" });

/** What it changes here when a license is not in force: nothing that is on it, and on Pro, that no newer Pro comes. */
const GOES_ON: Readonly<Record<EditionName, string>> = {
  pro: "This Nouride keeps running with everything on it, and takes no more Pro updates.",
  community: "This Nouride keeps running as it is, with everything on it.",
};

/** What is wrong with the license here, over everything else on the page. */
export interface Trouble {
  title: string;
  said: string;
  /** The address to write to follows the sentence. */
  write?: string;
}

function overSaid({ reason, at }: NonNullable<LicenseHeld["ended"]>): Omit<Trouble, "said"> {
  const on = at ? ` on ${day(at)}` : "";
  switch (reason) {
    case "refunded":
      return { title: `This license was refunded${on}` };
    case "moved":
      return { title: "This license is on another machine now" };
    case "revoked":
    case "retired":
      return { title: `Nouverse ended this license${on}`, write: "If that looks wrong, write to" };
  }
}

/** Null where the license holds, waits for Nouverse's word, or was never there. */
export function troubleSaid({ license, edition, proOff }: Pick<LicenseStatus, "license" | "edition" | "proOff">): Trouble | null {
  if (proOff) return { title: PRO_OFF_SAID[proOff], said: PRO_OFF_ACCOUNTS };
  const said = GOES_ON[edition];
  switch (license?.state) {
    case "suspended":
      return { title: "Nouverse has suspended this license", said, write: "To have that lifted, write to" };
    case "mismatch":
      return { title: "This license was set up on another machine", said };
    case "ended":
      return { ...overSaid(license.ended ?? { reason: "retired", at: null }), said };
    default:
      return null;
  }
}

/** Whether the license is still worth showing: one that is gone from here for good says nothing its note does not. */
export const stillHere = ({ state, ended }: LicenseHeld): boolean => state !== "ended" || (ended?.reason !== "moved" && ended?.reason !== "refunded");

/** What the license's own card says over its rows, where they do not say it all. */
export function heldSaid({ kind, state }: LicenseHeld, edition: EditionName): string | null {
  if (kind === "hosted") return "Nouverse runs this Nouride for you and keeps it up to date. There is no license to add or to move here.";
  if (kind === "box") return "This is a Nouride Box, and its license came with it.";
  if (state === "pending") return "The license is here, and Nouverse has not confirmed it yet. That goes on by itself.";
  return state === "active" && edition === "community" ? "This license is for Pro, and this Nouride runs Community." : null;
}

/** `up to 3 times in 3 months`, `up to once a month`, as the Vault says it. */
export function howOften({ limit, months }: NonNullable<LicenseEdition["moves"]>): string {
  const times = limit === 1 ? "once" : limit === 2 ? "twice" : `${limit} times`;
  return `up to ${times} ${months === 1 ? "a month" : `in ${months} months`}`;
}

/** Beside the way to another machine: where it is done, how often, and what becomes of this one. */
export function moveSaid(edition: EditionName, moves: LicenseEdition["moves"]): string {
  const said = `One license is for one machine at a time. You can move it in your Nouverse Library${moves ? `, ${howOften(moves)}` : ""}.`;
  return edition === "pro" ? `${said} This Nouride then goes back to one account, and keeps everything on it.` : said;
}

/**
 * Whether a license can be taken here: there is none, or the one there is no longer counts for this machine. A Box's
 * came with it and a hosted Nouride has none of its own, so neither takes another.
 */
export const hasRoom = (license: LicenseHeld | null): boolean => license === null || (license.kind === "server" && (license.state === "ended" || license.state === "mismatch"));

/** Whether this Nouride takes one from this page: a Pro anywhere, and a Community that can become Pro by itself. */
export const takesOne = ({ license, edition, install, build }: LicenseStatus): boolean => hasRoom(license) && (edition === "pro" || (install === "self" && build === "available"));

/** A Nouride with two editions to choose from: a Box and one that Nouverse runs came as what they are, and have none. */
export type Choosing = LicenseStatus & { community: LicenseShown; pro: LicenseShown };
export const chooses = (status: LicenseStatus): status is Choosing => status.community !== null && status.pro !== null;

/** Pro as it is to be had: on the Vault's own word, and never on what is only here to be read. */
export const onSale = ({ pro }: Pick<LicenseStatus, "pro">): LicenseEdition | null => (pro?.from === "vault" ? pro.edition : null);

/**
 * Why the editions on the page are not the Vault's word now, and from when they are. Null where Pro is: Community is free
 * and needs nothing from there, so nobody waits on a word about it.
 */
export function vaultSaid(status: LicenseStatus): Trouble | null {
  if (!chooses(status) || status.pro.from === "vault") return null;
  const shown = `What each edition has is shown as ${status.pro.from === "kept" ? "the Vault last gave it" : "it was when this version of Nouride came out"}.`;
  return status.unreachable
    ? { title: "The Vault could not be reached", said: `Nouride itself works as usual. ${shown} Check this machine's internet connection, then try again.` }
    : { title: "The Vault's answer could not be read", said: `Nouride itself works as usual. ${shown} Try again in a while.` };
}

/** Nouverse is out of reach with that: nothing can be bought or connected from here until it is back. */
export const vaultAway = (status: LicenseStatus): boolean => status.unreachable && vaultSaid(status) !== null;

/** In a price's place, where Pro is not on sale. Said of now on the Vault's word alone. */
export const notOnSaleSaid = (shown: LicenseShown): string => (shown.from === "kept" ? `Pro was not on sale on ${day(shown.readAt)}, when the Vault was last read.` : "Pro is not on sale just now.");

/** Under a price: what it is for, and from when it is where it may be another one by now. */
export function priceSaid(shown: LicenseShown, free: boolean): string {
  const said = free ? "For one machine" : "Pay once, for one machine";
  return shown.from === "kept" ? `${said}. Price read on ${day(shown.readAt)}.` : said;
}

/** Where a press sent somebody for a license, and whether a tab was opened for it. */
export interface Sent {
  to: "nouverse" | "vault";
  tab: boolean;
}

/** What to do there, over the code to compare. */
export function yesSaid({ to, tab }: Sent): string {
  if (to === "vault") {
    return tab
      ? "The Vault opened in a new tab. Once you have bought it, check that it shows this same code, and press yes."
      : "Open the Vault and buy it there. Then check that it shows this same code, and press yes.";
  }
  return tab ? "It opened in a new tab. Sign in there, check that it shows this same code, and press yes." : "Open Nouverse and sign in, check that it shows this same code, and press yes.";
}

/** How connecting an account ended without one. */
export const connectSaid: Readonly<Record<Exclude<LicenseConnect["state"], "waiting">, string>> = {
  denied: "The connection was turned down at Nouverse. Nothing changed here.",
  expired: "The connection was not made in time. Nothing changed here, and you can start again.",
};

/** What the change to Pro stopped at, and that nothing was lost by it. */
export function failedSaid(what: NonNullable<LicenseChange["failed"]>["what"]): string {
  switch (what) {
    case "download":
      return "Pro did not finish downloading. This Nouride is as it was.";
    case "check":
      return "What was downloaded is not a Pro that Nouverse signed, so it was thrown away. This Nouride is as it was.";
    case "install":
      return "Pro could not be put in place. This Nouride is as it was.";
    case "start":
      return "Pro was put in place and did not start, so Nouride went back to Community by itself. Everything on it is as it was.";
  }
}

/** `["linux-x64", "linux-arm64-musl", "darwin-arm64"]` → "Linux (x64 and ARM64) and Macs with Apple silicon". */
export function madeFor(targets: readonly string[]): string | null {
  const has = (start: string) => targets.some((target) => target.startsWith(start));
  const linux = [has("linux-x64") && "x64", has("linux-arm64") && "ARM64"].filter(Boolean).join(" and ");
  const mac = has("darwin-arm64") ? (has("darwin-x64") ? "Macs" : "Macs with Apple silicon") : has("darwin-x64") ? "Intel Macs" : "";
  // Alpine has a C library of its own: a Pro built for the usual one does not run there, on the same processor.
  const alpine = targets.some((target) => target.endsWith("-musl"));
  return [linux && `Linux (${linux}${alpine ? "" : ", not Alpine"})`, mac].filter(Boolean).join(" and ") || null;
}

/** Why this machine cannot become Pro now, where that is about the Pro there is. Null where it can. */
export function buildSaid(build: LicenseBuild | null, targets: readonly string[]): string | null {
  switch (build) {
    case "older":
      return "This Nouride is newer than the newest Pro, and an older version could not open everything on it. You can change to Pro here once a newer one is out.";
    case "update_first":
      return "This Nouride has to be updated before it can change to Pro.";
    case "none": {
      const machines = madeFor(targets);
      return `There is no Pro for this kind of machine yet.${machines ? ` It is made for ${machines}.` : ""}`;
    }
    case "available":
    case null:
      return null;
  }
}
