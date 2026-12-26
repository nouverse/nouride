/**
 * The License page's answers, a state of a Nouride at a time: what a Community with no license is answered is the
 * route's own (`fixtures/wire.json`), and each of the others is that with what differs in it.
 */

import type { LicenseHeld, LicenseShown, LicenseStatus } from "@nouride/wire";
import { WIRE } from "./mount-harness.ts";

const NOW = Date.parse("2026-12-25T10:00:00Z");
export const COMMUNITY = WIRE["/license"] as LicenseStatus;
/** When the Vault was last read, where it cannot be now. */
export const READ_AT = Date.parse("2026-12-20T08:00:00Z");

const held = (over: Partial<LicenseHeld> = {}): LicenseHeld => ({
  kind: "server",
  id: "NRD-SERV-TEST-0002",
  state: "active",
  owner: { name: "Ana Wijaya", email: "ana@example.com" },
  ended: null,
  checkedAt: NOW - 5 * 60_000,
  libraryUrl: "https://app.nouverse.tech/vault/library",
  automaticUpdates: true,
  ...over,
});
const community = (over: Partial<LicenseStatus> = {}): LicenseStatus => ({ ...COMMUNITY, ...over });
/** A Pro asks which build there is only where it could take a license. */
const pro = (license: LicenseHeld | null, over: Partial<LicenseStatus> = {}): LicenseStatus => ({ ...COMMUNITY, edition: "pro", build: null, license, ...over });
const ROOM = { build: COMMUNITY.build };
/** The Vault's word that there is none on sale. */
const NONE = { from: "vault", edition: null } as const;
/** An edition as it was kept of the Vault's last answer, less how often its license can move: that is asked when it matters. */
const kept = (shown: LicenseShown | null): LicenseShown => ({ from: "kept", readAt: READ_AT, edition: shown?.from === "vault" && shown.edition ? { ...shown.edition, moves: null } : null });
/** Nothing of the Vault is here, now or from before: the page has what the release brought. */
const NEVER_READ = { community: { from: "release" }, pro: { from: "release" } } satisfies Partial<LicenseStatus>;
const READ_BEFORE = { community: kept(COMMUNITY.community), pro: kept(COMMUNITY.pro) } satisfies Partial<LicenseStatus>;
/** Nouverse could not be asked, so which build there is is not known either. */
const NOT_ASKED = { build: null, targets: [], unreachable: true } satisfies Partial<LicenseStatus>;
const AWAY = { ...NEVER_READ, ...NOT_ASKED };
const AWAY_NOW = { ...READ_BEFORE, ...NOT_ASKED };
/** Came with its license, so there is no edition to choose. */
const CAME_WITH_IT = { community: null, pro: null, targets: [] } satisfies Partial<LicenseStatus>;
/** On Community the updates are Community's own. */
const waitingLicense = held({ automaticUpdates: null });
const connect = {
  userCode: "Y0FT-J72N",
  link: "https://app.nouverse.tech/connect?code=Y0FT-J72N",
  url: "https://app.nouverse.tech/connect",
  buyUrl: "https://app.nouverse.tech/vault/products/nouride-pro?connect=Y0FT-J72N",
  expiresAt: NOW + 9 * 60_000,
};
const ended = (reason: NonNullable<LicenseHeld["ended"]>["reason"], at: string | null = "2026-12-20T08:00:00.000Z") => held({ state: "ended", ended: { reason, at } });
const didNotStart = { step: "failed", percent: null, failed: { what: "start", detail: "the Pro build did not come up on this machine" } } as const;

export const STATES = {
  community: community(),
  notOnSale: community({ pro: NONE }),
  communityNotListed: community({ community: { from: "release" } }),
  noBuild: community({ build: "none", targets: ["linux-x64", "linux-arm64-musl", "darwin-arm64"] }),
  olderPro: community({ build: "older" }),
  updateFirst: community({ build: "update_first" }),
  container: community({ install: "container" }),
  homeApp: community({ install: "home_app" }),
  byHand: community({ install: "by_hand" }),
  unreachable: community(AWAY),
  unreachableNow: community(AWAY_NOW),
  notOnSaleAndUnreachable: community({ ...AWAY_NOW, pro: kept(null) }),
  containerAndUnreachable: community({ ...AWAY_NOW, install: "container" }),
  // It answered, and neither edition is in what it said, or neither can be read.
  unreadable: community(NEVER_READ),
  unreadableNow: community(READ_BEFORE),
  containerAndUnreadable: community({ ...READ_BEFORE, install: "container" }),
  connecting: community({ connect: { ...connect, state: "waiting" } }),
  turnedDown: community({ connect: { ...connect, state: "denied" } }),
  ranOut: community({ connect: { ...connect, state: "expired" } }),
  downloading: community({ license: waitingLicense, change: { step: "downloading", percent: 42 } }),
  installing: community({ license: waitingLicense, change: { step: "installing", percent: null } }),
  restarting: community({ license: waitingLicense, change: { step: "restarting", percent: null } }),
  didNotStart: community({ license: waitingLicense, change: didNotStart }),
  heldOnCommunity: community({ license: waitingLicense }),
  heldAndOlder: community({ license: waitingLicense, build: "older" }),
  heldAndContainer: community({ license: waitingLicense, install: "container" }),
  heldAndUnreachable: community({ ...AWAY, license: waitingLicense }),
  didNotStartAndUnreachable: community({ ...AWAY, license: waitingLicense, change: didNotStart }),
  didNotStartAndUnreadable: community({ ...READ_BEFORE, license: waitingLicense, change: didNotStart }),
  refundedOnCommunity: community({ license: { ...ended("refunded"), automaticUpdates: null } }),
  movedOnCommunity: community({ license: { ...ended("moved", null), automaticUpdates: null } }),
  movedAndOlder: community({ license: { ...ended("moved", null), automaticUpdates: null }, build: "older" }),
  movedAndContainer: community({ license: { ...ended("moved", null), automaticUpdates: null }, install: "container" }),
  unlicensedPro: pro(null, ROOM),
  unlicensedAndNotOnSale: pro(null, { ...ROOM, pro: NONE }),
  unlicensedAndUnreachable: pro(null, AWAY),
  licensed: pro(held()),
  licensedAndNotOnSale: pro(held(), { pro: NONE }),
  pending: pro(held({ state: "pending", owner: null, checkedAt: null })),
  suspended: pro(held({ state: "suspended" })),
  otherHardware: pro(held({ state: "mismatch" }), ROOM),
  // Refused, with no word of a move: Pro stays on, and only its updates stop.
  moved: pro(ended("moved", null), ROOM),
  movedAndOff: pro(ended("moved"), { ...ROOM, proOff: "moved" }),
  refundedAndOff: pro(ended("refunded"), { ...ROOM, proOff: "refunded" }),
  revoked: pro(ended("revoked"), ROOM),
  refundedAndUnreachable: pro(ended("refunded"), { ...AWAY, proOff: "refunded" }),
  licensedAndUnreachable: pro(held(), AWAY_NOW),
  // The Vault answered, and what was asked about the license itself did not come back.
  licensedAndNotAsked: pro(held(), { unreachable: true }),
  box: pro(held({ kind: "box", id: "NRD-BOX-TEST-0001" }), CAME_WITH_IT),
  hosted: pro(held({ kind: "hosted", id: null, checkedAt: null, automaticUpdates: null, owner: { name: "", email: "ana@example.com" } }), { ...CAME_WITH_IT, install: "container" }),
} satisfies Record<string, LicenseStatus>;

export type StateName = keyof typeof STATES;
