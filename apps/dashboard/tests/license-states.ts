/**
 * The License page's answers, a state of a Nouride at a time: what a Community with no license is answered is the
 * route's own (`fixtures/wire.json`), and each of the others is that with what differs in it.
 */

import type { LicenseHeld, LicenseStatus } from "@nouride/wire";
import { WIRE } from "./mount-harness.ts";

const NOW = Date.parse("2026-12-25T10:00:00Z");
export const COMMUNITY = WIRE["/license"] as LicenseStatus;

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
/** Nouverse could not be asked: nothing of the Vault's is there, nor which build there is. */
const AWAY = { community: null, pro: null, build: null, targets: [], unreachable: true } satisfies Partial<LicenseStatus>;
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
  notOnSale: community({ pro: null }),
  communityNotListed: community({ community: null }),
  noBuild: community({ build: "none", targets: ["linux-x64", "linux-arm64-musl", "darwin-arm64"] }),
  olderPro: community({ build: "older" }),
  updateFirst: community({ build: "update_first" }),
  container: community({ install: "container" }),
  homeApp: community({ install: "home_app" }),
  byHand: community({ install: "by_hand" }),
  unreachable: community(AWAY),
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
  refundedOnCommunity: community({ license: { ...ended("refunded"), automaticUpdates: null } }),
  movedOnCommunity: community({ license: { ...ended("moved", null), automaticUpdates: null } }),
  movedAndOlder: community({ license: { ...ended("moved", null), automaticUpdates: null }, build: "older" }),
  movedAndContainer: community({ license: { ...ended("moved", null), automaticUpdates: null }, install: "container" }),
  unlicensedPro: pro(null, ROOM),
  unlicensedAndNotOnSale: pro(null, { ...ROOM, pro: null }),
  unlicensedAndUnreachable: pro(null, AWAY),
  licensed: pro(held()),
  licensedAndNotOnSale: pro(held(), { pro: null }),
  pending: pro(held({ state: "pending", owner: null, checkedAt: null })),
  suspended: pro(held({ state: "suspended" })),
  otherHardware: pro(held({ state: "mismatch" }), ROOM),
  // Refused, with no word of a move: Pro stays on, and only its updates stop.
  moved: pro(ended("moved", null), ROOM),
  movedAndOff: pro(ended("moved"), { ...ROOM, proOff: "moved" }),
  refundedAndOff: pro(ended("refunded"), { ...ROOM, proOff: "refunded" }),
  revoked: pro(ended("revoked"), ROOM),
  refundedAndUnreachable: pro(ended("refunded"), { ...AWAY, proOff: "refunded" }),
  licensedAndUnreachable: pro(held(), AWAY),
  // The Vault answered, and what was asked about the license itself did not come back.
  licensedAndNotAsked: pro(held(), { unreachable: true }),
  box: pro(held({ kind: "box", id: "NRD-BOX-TEST-0001" }), CAME_WITH_IT),
  hosted: pro(held({ kind: "hosted", id: null, checkedAt: null, automaticUpdates: null, owner: { name: "", email: "ana@example.com" } }), { ...CAME_WITH_IT, install: "container" }),
} satisfies Record<string, LicenseStatus>;

export type StateName = keyof typeof STATES;
