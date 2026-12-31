/**
 * An answer given to a name, and the account that first writes under it (`access-name.store.ts`).
 *
 * People know each other by a username or a phone number, and a platform gives both to somebody else once they are let
 * go. Kept under the name alone, whoever took `@kim` over was let in with it, and somebody blocked as `@kim` was
 * answered again under another name. On WhatsApp a block by number missed a message that shows the hidden id alone.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { removePath, type SqliteDb } from "@nouride/runtime";
import { AuditLog } from "@/commons/audit.store.ts";
import { openAndMigrate } from "@/db/index.ts";
import { ACCESS_ACTIONS, AccessStore } from "@/modules/access/access.store.ts";
import { tempDir } from "../helpers.ts";

let dir: string;
let db: SqliteDb;
let audit: AuditLog;
let access: AccessStore;
/** The clock: each answer and each message is later than the one before it. */
let now = 0;

beforeEach(async () => {
  dir = tempDir("access-taken-up");
  db = await openAndMigrate(join(dir, "test.db"));
  now = 1_000;
  audit = new AuditLog(db, () => now);
  access = new AccessStore({ db, audit, codeTtlMs: 60_000, notifyCooldownMs: 0, denyCooldownMs: 5_000, now: () => now });
});

afterEach(() => {
  db.close();
  removePath(dir);
});

type Mode = "open" | "allowlist" | "pair";
/** A message at the door, under every id it shows: the sender's own first, as each platform sends them. */
function writes(gatewayId: string, ids: string[], mode: Mode = "allowlist", staticAllowlist: string[] = []) {
  now += 10;
  return access.check({ gatewayId, senderId: ids[0]!, chatId: "chat", mode, staticAllowlist, alsoKnownAs: ids.slice(1) }).action;
}
/** Something a person does on the page or in a terminal. */
function does<T>(what: () => T): T {
  now += 10;
  return what();
}
const history = (gatewayId: string) =>
  audit
    .ofActions(ACCESS_ACTIONS)
    .filter((line) => line.gatewayId === gatewayId)
    .map((line) => [line.action, line.actor, line.details?.sender, line.details?.known_as ?? null])
    .reverse();

const PLATFORMS = [
  { on: "telegram:main", kim: "5550001111", other: "5550002222" },
  { on: "discord:main", kim: "1111111111111111111", other: "2222222222222222222" },
];

describe("a username, on Telegram and on Discord", () => {
  for (const { on, kim, other } of PLATFORMS) {
    test(`${on}: a yes is the account's that first writes under it, and nobody's who has the name later`, () => {
      does(() => access.allow(on, "@kim", "gading"));
      expect(writes(on, [kim, "@kim"])).toBe("allow");
      // Under another name, and with none.
      expect(writes(on, [kim, "@kim_now"])).toBe("allow");
      expect(writes(on, [kim])).toBe("allow");
      expect(writes(on, [other, "@kim"])).toBe("ignore");
      expect(writes(on, [other, "@kim"], "pair")).toBe("pair");
      expect(access.list("approved").map((one) => one.senderId)).toEqual([kim]);
    });

    test(`${on}: a block is too: it holds under another name, also where everyone is answered, and keeps nobody out who has the name later`, () => {
      does(() => access.block(on, "@kim", "gading"));
      expect(writes(on, [kim, "@kim"], "open")).toBe("ignore");
      expect(writes(on, [kim, "@kim_now"], "open")).toBe("ignore");
      expect(writes(on, [kim], "open")).toBe("ignore");
      expect(writes(on, [kim, "@kim_now"], "allowlist", [kim, "@kim_now"])).toBe("ignore");
      expect(writes(on, [other, "@kim"], "open")).toBe("allow");
      expect(access.list().map((one) => [one.senderId, one.status])).toEqual([[kim, "blocked"]]);
    });

    test(`${on}: a name typed once somebody else has it is about them, and whoever had it before keeps their own answer`, () => {
      does(() => access.allow(on, "@kim", "gading"));
      writes(on, [kim, "@kim"]);
      // Under another name, with nobody else seen under this one: it is still the one who was let in by it.
      writes(on, [kim, "@lee"]);
      expect(access.get(on, "@kim")).toMatchObject({ senderId: kim, knownAs: "@kim" });

      expect(writes(on, [other, "@kim"], "open")).toBe("allow");
      expect(access.get(on, "@kim")).toBeNull();
      expect(access.get(on, kim)).toMatchObject({ status: "approved", knownAs: null });
      expect(access.listed(undefined, "@kim").senders).toEqual([]);
      expect(does(() => access.revoke(on, "@kim", "gading"))).toBe(false);

      does(() => access.block(on, "@kim", "gading"));
      expect(writes(on, [other, "@kim"], "open")).toBe("ignore");
      expect(writes(on, [kim, "@lee"])).toBe("allow");
      does(() => access.unblock(on, "@kim", "gading"));
      does(() => access.allow(on, "@kim", "gading"));
      expect(writes(on, [other, "@kim"])).toBe("allow");
      expect(access.list().map((one) => [one.senderId, one.status, one.knownAs]).sort()).toEqual([[kim, "approved", null], [other, "approved", "@kim"]].sort());

      // And back again, where the first one takes the name once more.
      expect(writes(on, [kim, "@kim"])).toBe("allow");
      expect(access.get(on, "@kim")).toMatchObject({ senderId: kim, knownAs: "@kim" });
      expect(access.get(on, other)).toMatchObject({ status: "approved", knownAs: null });
    });

    test(`${on}: a list sent again counts every name on it that somebody was let in by, whichever they have now`, () => {
      const list = ["@kim", "@lee", "@max"].map((senderId) => ({ senderId }));
      does(() => access.allowMany(on, list, "gading"));
      for (const name of ["@kim", "@max", "@lee"]) expect(writes(on, [kim, name])).toBe("allow");
      expect(access.get(on, "@lee")).toMatchObject({ senderId: kim, knownAs: "@lee" });
      // Two of them are somebody else's by now, and one of those is back with the first.
      for (const name of ["@kim", "@max"]) expect(writes(on, [other, name])).toBe("ignore");
      expect(writes(on, [kim, "@max"])).toBe("allow");
      expect(access.get(on, "@max")).toMatchObject({ senderId: kim, knownAs: "@max" });
      expect(does(() => access.allowMany(on, list, "gading"))).toEqual({ added: 0, already: 3, blocked: 0 });
      for (const name of ["@kim", "@lee", "@max"]) expect(writes(on, [other, name])).toBe("ignore");
      does(() => access.block(on, kim, "gading"));
      expect(does(() => access.allowMany(on, list, "gading"))).toEqual({ added: 0, already: 0, blocked: 3 });
      expect(writes(on, [other, "@lee"])).toBe("ignore");
    });

    test(`${on}: an answer that takes up another name is found by that one, and not by one that is somebody else's by now`, () => {
      does(() => access.allow(on, "@lee", "gading"));
      does(() => access.allow(on, "@kim", "gading"));
      writes(on, [kim, "@kim"]);
      writes(on, [other, "@kim"], "open");
      does(() => access.block(on, kim, "gading"));
      expect(writes(on, [kim, "@lee"])).toBe("ignore");
      expect(access.get(on, "@lee")).toMatchObject({ senderId: kim, status: "blocked", knownAs: "@lee" });
      expect(access.get(on, "@kim")).toBeNull();
    });
  }

  const [{ on, kim, other }] = PLATFORMS as [(typeof PLATFORMS)[0]];

  test("who answered and when stay, they are still found by what was typed, and the history has one line of it", () => {
    does(() => access.allow(on, "@kim", "gading"));
    const given = access.get(on, "@kim")!;
    expect(given).toMatchObject({ senderId: "@kim", knownAs: null });
    access.check({ gatewayId: on, senderId: kim, senderName: "Kim L.", chatId: "chat", mode: "pair", staticAllowlist: [], alsoKnownAs: ["@kim"] });
    writes(on, [kim, "@kim"]);
    expect(access.get(on, "@kim")).toEqual({ ...given, senderId: kim, senderName: "Kim L.", knownAs: "@kim" });
    expect(access.get(on, kim)).toEqual(access.get(on, "@kim"));
    expect(access.listed(undefined, "kim").senders.map((one) => one.senderId)).toEqual([kim]);
    expect(history(on)).toEqual([
      ["access_approved", "gading", "@kim", null],
      ["access_taken_up", "system", kim, "@kim"],
    ]);
  });

  test("the account is called what it calls itself, in the lists and in the history, not what was left beside the name", () => {
    const called = (senderName: string, ids: string[]) => access.check({ gatewayId: on, senderId: ids[0]!, senderName, chatId: "chat", mode: "allowlist", staticAllowlist: [], alsoKnownAs: ids.slice(1) });
    // Before the update a name kept the display name of whoever wrote under it last.
    does(() => access.allow(on, "@kim", "gading", "Somebody else"));
    does(() => access.block(on, "@sam", "gading"));
    called("Kim L.", [kim, "@kim"]);
    called("Sam", [other, "@sam"]);
    expect(access.list().map((one) => [one.senderId, one.senderName]).sort()).toEqual([[kim, "Kim L."], [other, "Sam"]]);
    expect(audit.ofActions(["access_taken_up"]).map((line) => line.details?.sender_name).sort()).toEqual(["Kim L.", "Sam"]);
  });

  test("every answer given by the name reaches the account", () => {
    does(() => access.allow(on, "@kim", "gading"));
    writes(on, [kim, "@kim"]);
    expect(does(() => access.block(on, "@kim", "gading"))).toMatchObject({ senderId: kim, status: "blocked", knownAs: "@kim" });
    expect(writes(on, [kim], "open")).toBe("ignore");
    // Nobody is let in past a block, by any name.
    expect(does(() => access.allow(on, "@kim", "gading"))).toBeNull();
    expect(does(() => access.unblock(on, "@kim", "gading"))).toBe(true);
    expect(access.list()).toEqual([]);
    does(() => access.allow(on, "@kim", "gading"));
    writes(on, [kim, "@kim"]);
    expect(does(() => access.revoke(on, "@kim", "gading"))).toBe(true);
    expect(writes(on, [kim, "@kim"])).toBe("ignore");
    expect(history(on).at(-1)).toEqual(["access_revoked", "gading", kim, "@kim"]);
  });

  test("somebody who waits for an answer has it by the name they are let in by, and their code is gone", () => {
    expect(writes(on, [kim, "@kim"], "pair")).toBe("pair");
    does(() => access.allow(on, "@kim", "gading"));
    expect(writes(on, [kim, "@kim"], "pair")).toBe("allow");
    expect(access.list().map((one) => [one.senderId, one.status, one.code])).toEqual([[kim, "approved", null]]);
  });

  test("a list sent again lets nobody in twice, nor whoever has a name on it by now", () => {
    const list = [{ senderId: "@kim" }, { senderId: "@sam" }];
    expect(does(() => access.allowMany(on, list, "gading"))).toEqual({ added: 2, already: 0, blocked: 0 });
    writes(on, [kim, "@kim"]);
    expect(does(() => access.allowMany(on, list, "gading", true))).toEqual({ added: 0, already: 2, blocked: 0 });
    expect(does(() => access.allowMany(on, list, "gading"))).toEqual({ added: 0, already: 2, blocked: 0 });
    expect(access.list().map((one) => one.senderId).sort()).toEqual([kim, "@sam"].sort());
    expect(writes(on, [other, "@kim"])).toBe("ignore");
    // Also once somebody else has been seen under it.
    expect(does(() => access.allowMany(on, list, "gading"))).toEqual({ added: 0, already: 2, blocked: 0 });
    expect(writes(on, [other, "@kim"])).toBe("ignore");
    expect(access.get(on, kim)).toMatchObject({ status: "approved", senderId: kim });
    does(() => access.block(on, "@kim", "gading"));
    expect(does(() => access.allowMany(on, list, "gading"))).toEqual({ added: 0, already: 1, blocked: 1 });
    expect(writes(on, [kim, "@kim"])).toBe("ignore");
  });

  test("a block given to the name stands over a yes to the account, whichever is the later", () => {
    does(() => access.block(on, "@kim", "gading"));
    does(() => access.allow(on, kim, "gading"));
    expect(writes(on, [kim, "@kim"])).toBe("ignore");
    does(() => access.allow(on, "@sam", "gading"));
    does(() => access.block(on, other, "gading"));
    expect(writes(on, [other, "@sam"])).toBe("ignore");
    expect(access.list().map((one) => [one.senderId, one.status]).sort()).toEqual([[kim, "blocked"], [other, "blocked"]].sort());
  });

  test("a name in the settings file lets in whoever writes under it, as it says, and nobody is written down for it", () => {
    expect(writes(on, [kim, "@kim"], "pair", ["@kim"])).toBe("allow");
    expect(writes(on, [other, "@kim"], "pair", ["@kim"])).toBe("allow");
    expect(access.list()).toEqual([]);
  });
});

describe("a yes that waits under a name, and a no to the account since", () => {
  const on = "telegram:main";
  const kim = "5550001111";
  /** Each way somebody is turned away under the id they write from, and what is left of it on the list. */
  const NOES: [what: string, turnAway: () => void, left: number][] = [
    ["blocked", () => void access.block(on, kim, "gading"), 1],
    ["blocked and unblocked", () => (access.block(on, kim, "gading"), void access.unblock(on, kim, "gading")), 0],
    ["denied", () => (writes(on, [kim], "pair"), void access.resolve(on, kim, "denied", "gading")), 1],
    ["denied, and the denial over", () => (writes(on, [kim], "pair"), access.resolve(on, kim, "denied", "gading"), (now += 10_000), void access.tidy()), 0],
    ["let in and revoked", () => (access.allow(on, kim, "gading"), (now += 10), void access.revoke(on, kim, "gading")), 0],
    ["blocked by another name they had, and unblocked", () => (access.block(on, "@kim_old", "gading"), writes(on, [kim, "@kim_old"]), void access.unblock(on, "@kim_old", "gading")), 0],
  ];

  for (const [what, turnAway, left] of NOES) {
    test(`${what}: they are not let back in by the older yes, which goes, and the history says why`, () => {
      does(() => access.allow(on, "@kim", "gading"));
      does(turnAway);
      expect(access.list().filter((one) => one.senderId === kim)).toHaveLength(left);
      // The history goes after a while, and this must not go with it.
      db.exec("DELETE FROM audit_log");
      expect(writes(on, [kim, "@kim"])).toBe("ignore");
      expect(writes(on, [kim, "@kim"])).toBe("ignore");
      expect(access.get(on, "@kim")?.status ?? null).not.toBe("approved");
      expect(audit.ofActions(ACCESS_ACTIONS).map((line) => [line.action, line.actor, line.details?.sender, line.details?.overruled])).toContainEqual(["access_revoked", "nouride", "@kim", true]);
    });

    test(`${what}: a yes said again after it lets them in, one at a time or in a list`, () => {
      does(() => access.allow(on, "@kim", "gading"));
      does(turnAway);
      if (left === 1 && access.get(on, kim)?.status === "blocked") does(() => access.unblock(on, kim, "gading"));
      does(() => access.allow(on, "@kim", "gading"));
      expect(writes(on, [kim, "@kim"])).toBe("allow");
      does(() => access.revoke(on, kim, "gading"));

      does(() => access.allow(on, "@kim_two", "gading"));
      does(turnAway);
      if (left === 1 && access.get(on, kim)?.status === "blocked") does(() => access.unblock(on, kim, "gading"));
      does(() => access.allowMany(on, [{ senderId: "@kim_two" }], "gading"));
      expect(writes(on, [kim, "@kim_two"])).toBe("allow");
    });
  }

  test("somebody else's no, or one on another connection, is not theirs", () => {
    does(() => access.allow(on, "@kim", "gading"));
    does(() => access.block(on, "5550009999", "gading"));
    does(() => access.allow("telegram:other", kim, "gading"));
    does(() => access.revoke("telegram:other", kim, "gading"));
    expect(writes(on, [kim, "@kim"])).toBe("allow");
  });

  test("what was kept of a no is let go at the next start, once no older yes waits", () => {
    does(() => access.allow(on, "@kim", "gading"));
    does(() => (access.block(on, kim, "gading"), access.unblock(on, kim, "gading")));
    const kept = () => db.prepare<{ n: number }>("SELECT COUNT(*) AS n FROM access_told_no").get()!.n;
    access.readAsSent();
    expect(kept()).toBe(1);
    expect(writes(on, [kim, "@kim"])).toBe("ignore");
    access.readAsSent();
    expect(kept()).toBe(0);
    // Where no yes waits, nothing is kept at all.
    does(() => (access.block(on, kim, "gading"), access.unblock(on, kim, "gading")));
    expect(kept()).toBe(0);
  });
});

describe("a number, on WhatsApp", () => {
  const on = "whatsapp:main";
  const NUMBER = "6281234567890@s.whatsapp.net";
  const HIDDEN = "100000000000001@lid";
  const NEXT = "100000000000002@lid";

  for (const [what, answered, action] of [["let in", "approved", "allow"], ["kept out", "blocked", "ignore"]] as const) {
    test(`somebody ${what} by it is ${what} under the hidden id alone, once a message has carried both, whichever it came from`, () => {
      for (const [at, both] of [[HIDDEN, NUMBER], [NUMBER, HIDDEN]].entries()) {
        const here = `whatsapp:c${at}`;
        does(() => (answered === "approved" ? access.allow(here, NUMBER, "gading") : access.block(here, NUMBER, "gading")));
        const mode = answered === "approved" ? "allowlist" : "open";
        expect(writes(here, both, mode)).toBe(action);
        expect(writes(here, [HIDDEN], mode)).toBe(action);
        expect(writes(here, [NUMBER], mode)).toBe(action);
        expect(access.list().filter((one) => one.gatewayId === here)).toMatchObject([{ senderId: HIDDEN, knownAs: "+6281234567890", status: answered }]);
        // Found by the number however it is said, and no line of the history for each of them.
        expect(access.listed(undefined, "+6281234567890").senders.some((one) => one.gatewayId === here) || answered === "blocked").toBe(true);
        expect(history(here)).toHaveLength(1);
      }
    });
  }

  test("somebody answered under the hidden id is found by their number, once a message has shown it", () => {
    writes(on, [HIDDEN], "pair");
    does(() => access.resolve(on, HIDDEN, "approved", "gading"));
    expect(access.get(on, NUMBER)).toBeNull();
    expect(writes(on, [HIDDEN, NUMBER])).toBe("allow");
    expect(access.get(on, NUMBER)).toMatchObject({ senderId: HIDDEN, status: "approved" });
    expect(writes(on, [NUMBER])).toBe("allow");
    does(() => access.block(on, NUMBER, "gading"));
    expect(writes(on, [HIDDEN], "open")).toBe("ignore");
  });

  test("the number's next owner is somebody else: not let in by it, nor kept out", () => {
    for (const answer of ["allow", "block"] as const) {
      const here = `whatsapp:${answer}`;
      does(() => access[answer](here, NUMBER, "gading"));
      writes(here, [HIDDEN, NUMBER]);
      expect(writes(here, [NEXT, NUMBER], answer === "allow" ? "allowlist" : "open")).toBe(answer === "allow" ? "ignore" : "allow");
    }
  });

  test("of two who were answered by one number, a list counts the one who has it now", () => {
    for (const [on, before, after] of [["whatsapp:main", HIDDEN, NEXT], ["whatsapp:other", NEXT, HIDDEN]] as const) {
      does(() => access.allow(on, NUMBER, "gading"));
      writes(on, [before, NUMBER]);
      writes(on, [after, NUMBER], "open");
      does(() => access.block(on, NUMBER, "gading"));
      expect(writes(on, [after, NUMBER], "open")).toBe("ignore");
      expect(does(() => access.allowMany(on, [{ senderId: NUMBER }], "gading"))).toEqual({ added: 0, already: 0, blocked: 1 });
    }
  });

  test("a number typed after that is about its next owner; a list that has it lets nobody new in, nor answers what the one before asked", () => {
    does(() => access.allow(on, NUMBER, "gading"));
    writes(on, [HIDDEN, NUMBER]);
    expect(writes(on, [NEXT, NUMBER])).toBe("ignore");
    expect(does(() => access.allowMany(on, [{ senderId: NUMBER }], "gading"))).toEqual({ added: 0, already: 1, blocked: 0 });
    expect(writes(on, [NEXT, NUMBER])).toBe("ignore");
    expect(does(() => access.allow(on, NUMBER, "gading"))).toMatchObject({ senderId: NUMBER, status: "approved" });
    expect(writes(on, [NEXT, NUMBER])).toBe("allow");

    // The one before only asked: a list with the number on it is a yes to whoever has it now.
    const here = "whatsapp:asked";
    expect(writes(here, [HIDDEN, NUMBER], "pair")).toBe("pair");
    expect(writes(here, [NEXT, NUMBER], "open")).toBe("allow");
    expect(does(() => access.allowMany(here, [{ senderId: NUMBER }], "gading"))).toEqual({ added: 1, already: 0, blocked: 0 });
    expect(writes(here, [NEXT, NUMBER])).toBe("allow");
    expect(writes(here, [HIDDEN])).toBe("ignore");
  });

  test("a list sent again lets nobody in by a number whose owner has another one by now, or a third", () => {
    const [second, third] = ["6281234567891@s.whatsapp.net", "6281234567892@s.whatsapp.net"];
    const list = [{ senderId: NUMBER }];
    does(() => access.allowMany(on, list, "gading"));
    for (const number of [NUMBER, second, third]) {
      expect(writes(on, [HIDDEN, number])).toBe("allow");
      expect(access.get(on, number)).toMatchObject({ senderId: HIDDEN });
      expect(does(() => access.allowMany(on, list, "gading"))).toEqual({ added: 0, already: 1, blocked: 0 });
    }
    // Whoever has the first one now writes, and asks to be let in, also from the number alone: a request is no answer.
    for (const [ids, mode] of [[[NEXT, NUMBER], "allowlist"], [[NEXT, NUMBER], "pair"], [[NUMBER], "pair"]] as const) {
      expect(writes(on, [...ids], mode)).toBe(mode === "pair" ? "pair" : "ignore");
      expect(does(() => access.allowMany(on, list, "gading"))).toEqual({ added: 0, already: 1, blocked: 0 });
      expect(writes(on, [NEXT, NUMBER])).toBe("ignore");
    }
    // By itself it is about who has it now, and once the yes to the first is taken back, a list is as well.
    expect(access.get(on, NUMBER)).toMatchObject({ senderId: NEXT, status: "pending" });
    does(() => access.revoke(on, HIDDEN, "gading"));
    expect(does(() => access.allowMany(on, list, "gading"))).toEqual({ added: 1, already: 0, blocked: 0 });
    expect(writes(on, [NEXT, NUMBER])).toBe("allow");
    expect(writes(on, [HIDDEN, third])).toBe("ignore");
  });

  test("a message with the number alone is read as the account's that wrote from it last", () => {
    does(() => access.allow(on, NUMBER, "gading"));
    writes(on, [HIDDEN, NUMBER]);
    // The next owner asks, and is let in as themselves: the number is theirs from now on.
    expect(writes(on, [NEXT, NUMBER], "pair")).toBe("pair");
    expect(writes(on, [NUMBER])).toBe("ignore");
    does(() => access.resolve(on, NEXT, "approved", "gading"));
    expect(writes(on, [NUMBER])).toBe("allow");
    does(() => access.revoke(on, NUMBER, "gading"));
    expect(writes(on, [NEXT, NUMBER])).toBe("ignore");
    // The first owner was let in, and is still.
    expect(writes(on, [HIDDEN])).toBe("allow");
  });

  test("a request that came under the number alone is one with that of the hidden id", () => {
    expect(writes(on, [NUMBER], "pair")).toBe("pair");
    const { code } = access.get(on, NUMBER)!;
    expect(writes(on, [HIDDEN, NUMBER], "pair")).toBe("pair");
    expect(access.list().map((one) => [one.senderId, one.code, one.knownAs])).toEqual([[HIDDEN, code, "+6281234567890"]]);
    does(() => access.approveByCode(code!, "gading"));
    expect(writes(on, [HIDDEN])).toBe("allow");
    expect(writes(on, [NUMBER])).toBe("allow");
  });

  test("so is a no to such a request: with its wait ended, an older yes to another number of theirs lets them ask, and not in", () => {
    const SECOND = "6281234567899@s.whatsapp.net";
    does(() => access.allow(on, SECOND, "gading"));
    writes(on, [NUMBER], "pair");
    does(() => access.resolve(on, NUMBER, "denied", "gading"));
    expect(writes(on, [HIDDEN, NUMBER], "pair")).toBe("ignore");
    expect(does(() => access.reset(on, NUMBER, "gading"))).toBe(true);
    expect(writes(on, [HIDDEN, SECOND], "pair")).toBe("pair");
  });
});

describe("rows from before an answer was an account's", () => {
  const on = "telegram:main";
  const kim = "5550001111";
  const older = (gatewayId: string, senderId: string, status: string, at: number) =>
    db.prepare("INSERT INTO sender_access (gateway_id, sender_id, status, requested_at, resolved_at, resolved_by) VALUES (?, ?, ?, ?, ?, 'owner')").run(gatewayId, senderId, status, at, at);
  const said = (gatewayId: string, action: "access_revoked" | "access_blocked", sender: string, at: number) => {
    const then = new AuditLog(db, () => at);
    then.record({ action, actor: "owner", gatewayId, details: { sender } });
    then.flush();
  };

  test("each is taken up after an update as one given today is, with nothing done by hand", () => {
    older(on, "@kim", "approved", 100);
    older(on, "@rio", "blocked", 100);
    access.readAsSent();
    // Nothing of it is news: not one of them was let in or kept out by the start.
    expect(history(on)).toEqual([]);
    expect(writes(on, [kim, "@kim"])).toBe("allow");
    expect(writes(on, ["5550002222", "@kim"])).toBe("ignore");
    expect(writes(on, ["5550003333", "@rio"], "open")).toBe("ignore");
    expect(writes(on, ["5550003333", "@rio_two"], "open")).toBe("ignore");
  });

  test("a no from before the update is read from the history once, and holds when the history has gone", () => {
    older(on, "@kim", "approved", 100);
    older("whatsapp:main", "6281234567890@s.whatsapp.net", "approved", 100);
    said(on, "access_revoked", kim, 200);
    said("whatsapp:main", "access_blocked", "100000000000001@lid", 200);
    access.readAsSent();
    db.exec("DELETE FROM audit_log");
    access.readAsSent();
    expect(writes(on, [kim, "@kim"])).toBe("ignore");
    expect(writes("whatsapp:main", ["100000000000001@lid", "6281234567890@s.whatsapp.net"])).toBe("ignore");
  });
});
