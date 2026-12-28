/**
 * The License page: the license this Nouride holds, and how it gets one (`routes/license.ts`). The page shows what a
 * person can do about it here, so what the daemon knows and a page cannot use stays out: no secret, no address of a
 * file, no date of one.
 */

/** The license this Nouride holds. `scripts/check-seams.ts` holds the appliance plugin's own to it. */
export interface LicenseHeld {
  /** `hosted`: Nouverse runs this Nouride for its owner, and there is no license of its own to move. */
  kind: "server" | "box" | "hosted";
  /** `NRD-SERV-XXXX-0002`, as its owner's Library names it. Null for a hosted one. */
  id: string | null;
  /**
   * `pending`: taken, and not confirmed with Nouverse yet. `mismatch`: it names other hardware than this machine's.
   * `ended`: over, and `ended` says why. None of them stops anything here: what they decide is whether releases come.
   */
  state: "active" | "pending" | "suspended" | "mismatch" | "ended";
  owner: { email: string; name: string } | null;
  /** `moved`: it is on another machine now. `at` is null where nobody said when. */
  ended: { reason: "refunded" | "revoked" | "retired" | "moved"; at: string | null } | null;
  /** When Nouverse last answered about it; null when it has not since this Nouride started. */
  checkedAt: number | null;
  /** The owner's Library: where it is moved from, or where one is had again. */
  libraryUrl: string;
  /** Whether new versions install themselves overnight. Null where that is not this Nouride's to decide. */
  automaticUpdates: boolean | null;
}

/**
 * Why Pro is off on a machine: Nouverse said that the license which brought it was moved to another one, or refunded.
 * The dashboard then takes one admin account; the agents, the chat apps and the automations go on.
 */
export type ProOff = "moved" | "refunded";

/**
 * How this install becomes Pro. `self`: it replaces its own program, from the page. `container`: its program comes
 * with its image. `home_app`: Nouride Home brings its own. `by_hand`: the install command from the Library does it.
 */
export type LicenseInstall = "self" | "container" | "home_app" | "by_hand";

/** Connecting a Nouverse account: the code to look for there, while it waits, or how it ended without a license. */
export interface LicenseConnect {
  /** `MPJ8-GWJ9`: Nouverse shows the same one, and its person compares the two before they say yes. */
  userCode: string;
  /** Nouverse's page about this machine, which is named in the address: nothing is typed there. */
  link: string;
  /** Where the code is typed, on another device than this one. */
  url: string;
  /** Pro in the Vault, which puts what is bought there on this machine. Null while it is not on sale. */
  buyUrl: string | null;
  /** When the code stops working. It moves once, to a day from its start, when somebody signed in has opened it. */
  expiresAt: number;
  state: "waiting" | "denied" | "expired";
}

/** Community becoming Pro, from the license taken to Pro running; or where that stopped, still on Community. */
export interface LicenseChange {
  step: "downloading" | "installing" | "restarting" | "failed";
  /** 0 to 100, once the download has said how big it is. */
  percent: number | null;
  /**
   * What did not work: the build did not arrive, was not the one Nouverse signed, could not be put in place, or was put
   * in place and did not start, so this Nouride went back to what it was. `detail` is the daemon's own sentence.
   */
  failed?: { what: "download" | "check" | "install" | "start"; detail: string };
}

/**
 * One of the two editions as the Nouverse Vault tells of it, so what is changed there is on the page with nothing
 * changed here.
 */
export interface LicenseEdition {
  /** Its page in the Vault. */
  url: string;
  description: string | null;
  /** What it brings, a line each. */
  benefits: string[];
  /**
   * `v` stands for the picture it has now, in the address this Nouride hands it on at (`/license/picture/<edition>?v=`):
   * the dashboard asks no other host for a picture by itself, and another picture is another address.
   */
  picture: { v: string; alt: string } | null;
  /** Null: it is free. `credits` and the higher price before it, `was`, are whole numbers of NOU. */
  price: { credits: string; was: string | null; unit: "NOU" } | null;
  /** How often its license can be moved to another machine: `limit` times in any `months`. Null when it needs none, and in what was kept: that is asked of Nouverse. */
  moves: { limit: number; months: number } | null;
}

/**
 * What one NOU costs, in each currency's smallest unit: US cents, and rupiah. Whole numbers over zero. Each is a price of
 * its own, set for its region, so neither is worked out from the other.
 */
export interface NouRate {
  USD: string;
  IDR: string;
}

/**
 * What there is to show of an edition, and whose word it is. `vault`: the Vault's, now. `kept`: its last whole one, of
 * `readAt`, where it gives none now. `release`: nothing was ever read here, and the page has the copy it came with.
 * `edition` is null where it is not on sale, which is the Vault's word alone.
 *
 * What is bought, connected or moved goes by `vault` alone: a kept one is there to be read.
 */
export type LicenseShown = { from: "vault"; edition: LicenseEdition | null } | { from: "kept"; edition: LicenseEdition | null; readAt: number } | { from: "release" };

/**
 * The Pro there is for this machine. `available`: this Nouride can become Pro now. `older`: the newest is older than
 * what runs here. `update_first`: this one has to be updated before it can. `none`: no Pro is made for this machine.
 */
export type LicenseBuild = "available" | "older" | "update_first" | "none";

export interface LicenseStatus {
  /** The build that runs here. */
  edition: "community" | "pro";
  /** Why Pro is off here although this build is Pro; null while it is on, and on Community. */
  proOff: ProOff | null;
  /** This machine's name, which is what its license is called in the Library. */
  machine: string;
  install: LicenseInstall;
  license: LicenseHeld | null;
  connect: LicenseConnect | null;
  change: LicenseChange | null;
  /** The two editions there are to have. Null on a Nouride whose license came with it (a Box, one Nouverse runs), which has none to choose. */
  community: LicenseShown | null;
  pro: LicenseShown | null;
  /**
   * What a NOU costs by Nouverse's last word on it. Null where none was ever read here, and absent from an older daemon:
   * the page has the release's.
   */
  rate?: NouRate | null;
  /** With a license, what that one brings. Null on a Pro whose license holds, and where Nouverse could not be asked. */
  build: LicenseBuild | null;
  /** Nouverse could not be asked just now. */
  unreachable: boolean;
  /** The Library at Nouverse, where a code for a license is made. */
  libraryUrl: string;
}
