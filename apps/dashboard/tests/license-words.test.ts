/**
 * What the License page says of a license, a state at a time (`modules/license/words.ts`), what can be done about it
 * there, and how often the page looks again. The page around the words is `mount-license.test.ts`.
 */

import { describe, expect, test } from "bun:test";
import type { LicenseHeld, LicenseShown, LicenseStatus } from "@nouride/wire";
import { PRO_OFF_ACCOUNTS } from "@/commons/lib/pro-off";
import { dollars, grouped, rupiah } from "@/modules/license/nou";
import { lookAgainIn } from "@/modules/license/use-license";
import { buildSaid, chooses, connectSaid, CONTACT, editionNow, failedSaid, heldSaid, howOften, madeFor, moveSaid, notOnSaleSaid, onSale, priceSaid, stillHere, takesOne, troubleSaid, vaultAway, vaultSaid, yesSaid } from "@/modules/license/words";
import { READ_AT, STATES, type StateName } from "./license-states.ts";

const states = Object.entries(STATES) as [StateName, LicenseStatus][];
/** The states a rule holds for, by name. */
const those = (rule: (status: LicenseStatus) => boolean): string[] => states.filter(([, status]) => rule(status)).map(([name]) => name).sort();
const FAILURES = ["download", "check", "install", "start"] as const;
const MOVES = { limit: 3, months: 3 };
/** Pro, by whose word it is. */
const [NOW, KEPT, CARRIED] = (["community", "unreachableNow", "unreachable"] as const).map((state) => STATES[state].pro as LicenseShown) as [LicenseShown, LicenseShown, LicenseShown];
const READ_ON = new Date(READ_AT).toLocaleDateString(undefined, { dateStyle: "long" });
/** Every sentence the page can say from here, so a rule about all of them is asked of all of them. */
const EVERY = [
  ...states.flatMap(([, status]) => {
    const [trouble, vault] = [troubleSaid(status), vaultSaid(status)];
    return [trouble?.title, trouble?.said, trouble?.write, vault?.title, vault?.said, status.license && heldSaid(status.license, status.edition)].filter((said) => typeof said === "string");
  }),
  ...[NOW, KEPT, CARRIED].flatMap((shown) => [notOnSaleSaid(shown), priceSaid(shown, false), priceSaid(shown, true)]),
  ...(["older", "update_first", "none"] as const).map((build) => buildSaid(build, ["linux-x64"])!),
  ...FAILURES.map(failedSaid),
  ...Object.values(connectSaid),
  ...(["nouverse", "vault"] as const).flatMap((to) => [true, false].map((tab) => yesSaid({ to, tab }))),
  moveSaid("pro", MOVES),
  moveSaid("community", MOVES),
];

describe("which edition this Nouride has", () => {
  test("the one that runs, and Community while Pro is off: that is what everyone on it has", () => {
    expect(editionNow(STATES.community)).toBe("community");
    expect(editionNow(STATES.licensed)).toBe("pro");
    expect(editionNow(STATES.moved)).toBe("pro");
    expect([STATES.movedAndOff, STATES.refundedAndOff].map(editionNow)).toEqual(["community", "community"]);
  });
});

describe("what is said is wrong with a license", () => {
  test("nothing of one that holds, that waits for Nouverse's word, or that was never there", () => {
    for (const state of ["community", "unlicensedPro", "licensed", "heldOnCommunity", "pending", "box", "hosted"] as const) expect({ state, trouble: troubleSaid(STATES[state]) }).toEqual({ state, trouble: null });
  });

  test("Pro off is said as it is everywhere: what happened, who still signs in, and that nothing was lost", () => {
    expect(troubleSaid(STATES.movedAndOff)).toEqual({ title: "This license is on another machine now, so Pro is off here", said: PRO_OFF_ACCOUNTS });
    expect(troubleSaid(STATES.refundedAndOff)).toEqual({ title: "This license was refunded, so Pro is off here", said: PRO_OFF_ACCOUNTS });
  });

  test("every other state says that this Nouride keeps running, and of a Pro that no newer one comes", () => {
    const troubled = states.flatMap(([name, status]) => (status.proOff || !troubleSaid(status) ? [] : [{ name, edition: status.edition, said: troubleSaid(status)!.said }]));
    expect(troubled.map(({ name }) => name)).toEqual(expect.arrayContaining(["suspended", "otherHardware", "moved", "revoked", "refundedOnCommunity", "movedOnCommunity"]));
    for (const { name, edition, said } of troubled) {
      expect({ name, keeps: said.startsWith("This Nouride keeps running"), updates: said.includes("takes no more Pro updates") }).toEqual({ name, keeps: true, updates: edition === "pro" });
    }
  });

  test("why it is over, each in its own words, with the day where Nouverse gave one", () => {
    const over = (reason: NonNullable<LicenseHeld["ended"]>["reason"], at: string | null) => troubleSaid({ ...STATES.revoked, license: { ...STATES.revoked.license!, ended: { reason, at } } })!;
    const day = new Date("2026-12-20T08:00:00.000Z").toLocaleDateString(undefined, { dateStyle: "long" });
    expect(over("refunded", "2026-12-20T08:00:00.000Z").title).toBe(`This license was refunded on ${day}`);
    expect(over("refunded", null).title).toBe("This license was refunded");
    for (const reason of ["revoked", "retired"] as const) expect(over(reason, "2026-12-20T08:00:00.000Z")).toMatchObject({ title: `Nouverse ended this license on ${day}`, write: "If that looks wrong, write to" });
    // Moved is its owner's own doing: no day, and nobody to write to about it.
    expect(over("moved", "2026-12-20T08:00:00.000Z")).toEqual({ title: "This license is on another machine now", said: expect.any(String) as string });
    // Over, with no reason given: Nouverse's word all the same.
    expect(troubleSaid({ ...STATES.revoked, license: { ...STATES.revoked.license!, ended: null } })!.title).toBe("Nouverse ended this license");
    expect(troubleSaid(STATES.suspended)).toMatchObject({ title: "Nouverse has suspended this license", write: "To have that lifted, write to" });
    expect(troubleSaid(STATES.otherHardware)!.title).toBe("This license was set up on another machine");
    expect(CONTACT).toBe("contact@nouverse.tech");
  });

  test("nothing speaks of a renewal, or of a day the updates end", () => {
    for (const said of EVERY) expect(said).not.toMatch(/renew|expire|a year|annual|subscription|until/i);
    expect(EVERY.length).toBeGreaterThan(40);
  });
});

describe("the license's own card", () => {
  test("is there while its number is any use: to its owner, or to whoever writes to Nouverse about it", () => {
    const licenses = states.flatMap(([name, { license }]) => (license ? [[name, license] as const] : []));
    const gone = licenses.filter(([, license]) => !stillHere(license)).map(([name]) => name);
    expect(gone.sort()).toEqual(["moved", "movedAndContainer", "movedAndOff", "movedAndOlder", "movedOnCommunity", "refundedAndOff", "refundedAndUnreachable", "refundedOnCommunity"]);
    expect(stillHere({ ...STATES.revoked.license!, ended: null })).toBe(true);
  });

  test("says over its rows only what they do not", () => {
    const said = (state: StateName) => heldSaid(STATES[state].license!, STATES[state].edition);
    expect(said("licensed")).toBeNull();
    expect(said("suspended")).toBeNull();
    expect(said("heldOnCommunity")).toBe("This license is for Pro, and this Nouride runs Community.");
    expect(said("pending")).toBe("The license is here, and Nouverse has not confirmed it yet. That goes on by itself.");
    expect(said("box")).toBe("This is a Nouride Box, and its license came with it.");
    expect(said("hosted")).toStartWith("Nouverse runs this Nouride for you");
  });

  test("moving it says how often, as the Vault set it, and what becomes of this machine", () => {
    expect(moveSaid("pro", MOVES)).toBe(
      "One license is for one machine at a time. You can move it in your Nouverse Library, up to 3 times in 3 months. This Nouride then goes back to one account, and keeps everything on it.",
    );
    // Community has one account already.
    expect(moveSaid("community", MOVES)).toBe("One license is for one machine at a time. You can move it in your Nouverse Library, up to 3 times in 3 months.");
    expect(moveSaid("community", null)).toBe("One license is for one machine at a time. You can move it in your Nouverse Library.");
    expect([{ limit: 1, months: 1 }, { limit: 2, months: 1 }, { limit: 2, months: 3 }, { limit: 5, months: 12 }].map(howOften)).toEqual(["up to once a month", "up to twice a month", "up to twice in 3 months", "up to 5 times in 12 months"]);
  });
});

describe("what can be done about it", () => {
  test("one is taken here where there is room for it: on any Pro, and on a Community that can become Pro by itself", () => {
    expect(those(takesOne)).toEqual(
      ["community", "communityNotListed", "connecting", "movedAndOff", "moved", "movedOnCommunity", "notOnSale", "otherHardware", "ranOut", "refundedAndOff", "refundedAndUnreachable", "refundedOnCommunity", "revoked", "turnedDown", "unlicensedAndNotOnSale", "unlicensedAndUnreachable", "unlicensedPro", "unreadable", "unreadableNow"].sort(),
    );
    // A Box's own, over or not, is not replaced from this page.
    expect(takesOne({ ...STATES.box, license: { ...STATES.box.license!, state: "ended", ended: { reason: "retired", at: null } } })).toBe(false);
  });

  test("there are editions to choose from everywhere but on a Box and on a Nouride that Nouverse runs", () => {
    expect(those((status) => !chooses(status))).toEqual(["box", "hosted"]);
  });

  const AWAY = ["containerAndUnreachable", "didNotStartAndUnreachable", "heldAndUnreachable", "licensedAndUnreachable", "notOnSaleAndUnreachable", "refundedAndUnreachable", "unlicensedAndUnreachable", "unreachable", "unreachableNow"];
  const UNREADABLE = ["containerAndUnreadable", "didNotStartAndUnreadable", "unreadable", "unreadableNow"];

  test("the Vault is away where Pro is not its word now and Nouverse is out of reach; where only the license was not asked about, it is not", () => {
    expect(those(vaultAway)).toEqual(AWAY);
    // Nothing to choose, so nothing of the Vault's is missing.
    expect(vaultAway({ ...STATES.box, unreachable: true })).toBe(false);
  });

  test("where Pro is not the Vault's word now, that is said, with from when the page is; an answer that could not be read is not one that never came", () => {
    expect(those((status) => vaultSaid(status) !== null)).toEqual([...AWAY, ...UNREADABLE].sort());
    expect(vaultSaid(STATES.unreachableNow)).toEqual({
      title: "The Vault could not be reached",
      said: "Nouride itself works as usual. What each edition has is shown as the Vault last gave it. Check this machine's internet connection, then try again.",
    });
    expect(vaultSaid(STATES.unreachable)!.said).toBe("Nouride itself works as usual. What each edition has is shown as it was when this version of Nouride came out. Check this machine's internet connection, then try again.");
    expect(vaultSaid(STATES.unreadableNow)).toEqual({ title: "The Vault's answer could not be read", said: "Nouride itself works as usual. What each edition has is shown as the Vault last gave it. Try again in a while." });
    // Pro is the Vault's word, whatever became of Community: that one is free.
    expect(vaultSaid(STATES.communityNotListed)).toBeNull();
  });

  test("Pro is on sale on the Vault's word alone, never on one that was kept or that the release brought", () => {
    const sold = those((status) => onSale(status) !== null);
    for (const state of [...AWAY, ...UNREADABLE, "notOnSale", "unlicensedAndNotOnSale", "licensedAndNotOnSale", "box", "hosted"]) expect(sold).not.toContain(state);
    expect(sold).toEqual(expect.arrayContaining(["community", "container", "licensed", "unlicensedPro"]));
    expect(onSale(STATES.community)).toBe((NOW as Extract<LicenseShown, { from: "vault" }>).edition);
  });

  test("whoever was sent for one is told where the page with the button is: the code is compared in every case", () => {
    expect(yesSaid({ to: "nouverse", tab: true })).toBe("It opened in a new tab. Sign in there, check that it shows this same code, and press yes.");
    expect(yesSaid({ to: "nouverse", tab: false })).toBe("Open Nouverse and sign in, check that it shows this same code, and press yes.");
    expect(yesSaid({ to: "vault", tab: true })).toBe("The Vault opened in a new tab. Once you have bought it, check that it shows this same code, and press yes.");
    expect(yesSaid({ to: "vault", tab: false })).toBe("Open the Vault and buy it there. Then check that it shows this same code, and press yes.");
  });

  test("a change that failed says what it stopped at, and that nothing was lost", () => {
    expect(new Set(FAILURES.map(failedSaid)).size).toBe(4);
    for (const what of FAILURES) expect(failedSaid(what)).toMatch(/is as it was\./);
    expect(failedSaid("start")).toContain("went back to Community by itself");
    expect(failedSaid("check")).toContain("it was thrown away");
  });
});

describe("what it costs", () => {
  test("in dollars and in rupiah, each at its own fixed price, for any number of NOU", () => {
    expect(["500", "1250000", "10", "505", "1"].map((credits) => [grouped(credits), dollars(credits), rupiah(credits)])).toEqual([
      ["500", "$50", "Rp500.000"],
      ["1,250,000", "$125,000", "Rp1.250.000.000"],
      ["10", "$1", "Rp10.000"],
      ["505", "$50.50", "Rp505.000"],
      ["1", "$0.10", "Rp1.000"],
    ]);
    // More digits than a number holds, and not one of them lost.
    expect(["90071992547409930", "90071992547409935"].map(dollars)).toEqual(["$9,007,199,254,740,993", "$9,007,199,254,740,993.50"]);
    expect(rupiah("90071992547409931")).toBe("Rp90.071.992.547.409.931.000");
  });

  test("a price that was kept says when it was read; the Vault's own needs no day, and the release has none to give one to", () => {
    expect([NOW, KEPT, CARRIED].map((shown) => priceSaid(shown, false))).toEqual(["Pay once, for one machine", `Pay once, for one machine. Price read on ${READ_ON}.`, "Pay once, for one machine"]);
    expect([NOW, KEPT].map((shown) => priceSaid(shown, true))).toEqual(["For one machine", `For one machine. Price read on ${READ_ON}.`]);
  });

  test("that Pro is not on sale is said of now on the Vault's word, and of the day it said so once it is away", () => {
    expect(notOnSaleSaid(NOW)).toBe("Pro is not on sale just now.");
    expect(notOnSaleSaid(KEPT)).toBe(`Pro was not on sale on ${READ_ON}, when the Vault was last read.`);
  });
});

describe("the machines Pro is made for", () => {
  test("are named as a person would, from what Nouverse says it publishes", () => {
    expect(madeFor(["linux-x64", "linux-arm64", "linux-x64-musl", "linux-arm64-musl", "darwin-arm64"])).toBe("Linux (x64 and ARM64) and Macs with Apple silicon");
    expect(madeFor(["linux-arm64-musl"])).toBe("Linux (ARM64)");
    expect(madeFor(["linux-x64", "linux-x64-musl", "darwin-arm64", "darwin-x64"])).toBe("Linux (x64) and Macs");
    expect(madeFor(["darwin-x64"])).toBe("Intel Macs");
    expect(madeFor([])).toBeNull();
  });

  test("a Pro for Linux with none for Alpine says so, which an Alpine reads as being Linux too", () => {
    expect(madeFor(["linux-x64", "linux-arm64", "darwin-arm64"])).toBe("Linux (x64 and ARM64, not Alpine) and Macs with Apple silicon");
    expect(buildSaid("none", ["linux-x64"])).toBe("There is no Pro for this kind of machine yet. It is made for Linux (x64, not Alpine).");
  });

  test("none for this one says which there are, and with none at all names none", () => {
    expect(buildSaid("none", ["linux-arm64", "linux-arm64-musl"])).toBe("There is no Pro for this kind of machine yet. It is made for Linux (ARM64).");
    expect(buildSaid("none", [])).toBe("There is no Pro for this kind of machine yet.");
    expect(buildSaid("available", ["linux-arm64"])).toBeNull();
    expect(buildSaid(null, [])).toBeNull();
    expect(buildSaid("older", [])).toContain("You can change to Pro here once a newer one is out.");
    expect(buildSaid("update_first", [])).toBe("This Nouride has to be updated before it can change to Pro.");
  });
});

describe("looking again", () => {
  test("by the second while it changes, every few while an account or Nouverse's word is waited for, and never otherwise", () => {
    const every = Object.fromEntries(states.map(([name, status]) => [name, lookAgainIn(status)]));
    const { downloading, installing, restarting, connecting, pending, ...still } = every;
    expect([downloading, installing, restarting]).toEqual([1_000, 1_000, 1_000]);
    expect([connecting, pending]).toEqual([3_000, 3_000]);
    expect(Object.entries(still).filter(([, ms]) => ms !== false)).toEqual([]);
    expect(lookAgainIn(undefined)).toBe(false);
  });
});
