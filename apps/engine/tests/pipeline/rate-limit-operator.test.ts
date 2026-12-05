/**
 * The per-sender rate limit is for strangers, not the operator. A run of fifty turns sent through the control API had
 * forty refused at ten a minute: the dashboard and the control API (one connection, behind a login or the token) and an
 * admin's own chat are not held to it; a stranger in a chat, and a person whose account is not an admin's, still are.
 *
 * Each message goes to a chat of its own, so the queue's batching never folds two into one turn: a message the limit
 * let through is one request to the model, and one it refused is none.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { LocalGateway } from "@/modules/gateways/local.ts";
import { UserStore } from "@/modules/users/users.store.ts";
import { pipelineBench } from "../pipeline-bench.ts";
import { cheapPasswords, envelope, FakeGateway } from "../helpers.ts";

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const fn of cleanup.splice(0).reverse()) fn();
});

const FLOOD = 5;
const LIMIT = 2;

async function bench() {
  let users: UserStore | undefined;
  let adminAccount = "";
  const chat = new FakeGateway("telegram:main");
  const local = new LocalGateway();
  const b = await pipelineBench({
    turns: Array.from({ length: FLOOD * 2 }, () => ({ text: "ok" })),
    gateways: [chat, local],
    config: { security: { rate_limit: { messages_per_minute: LIMIT, cooldown_reply: "Too fast." } } },
    configure: async (config, db) => {
      const store = new UserStore({ db, passwords: cheapPasswords });
      users = store;
      const account = async (username: string, role: "admin" | "operator") => (await store.create({ username, role, createdBy: "test" })).id;
      adminAccount = await account("gading", "admin");
      config.people = [
        { key: "gading", ids: ["telegram:operator", `web:${adminAccount}`], name: "Gading" },
        { key: "budi", ids: ["telegram:colleague", `web:${await account("budi", "operator")}`], name: "Budi" },
      ];
    },
    deps: () => ({ users: users! }),
  });
  cleanup.push(b.dispose);
  b.pipeline.attach();

  /** `FLOOD` messages in a minute from one sender, each to its own chat; how many reached the model. */
  const flood = async (send: (i: number) => void) => {
    const before = b.requests.length;
    for (let i = 0; i < FLOOD; i += 1) send(i);
    await b.pipeline.idle();
    return b.requests.length - before;
  };
  const fromChat = (senderId: string) =>
    flood((i) => chat.receive(envelope({ id: `${senderId}-${i}`, timestamp: Date.now(), gatewayId: "telegram:main", senderId, chatId: `${senderId}-${i}`, text: `hello ${i}` })));
  return { b, chat, local, adminAccount: () => adminAccount, fromChat, flood };
}

describe("the rate limit", () => {
  test("does not hold the dashboard, the control API or an admin's own chat", async () => {
    const { local, adminAccount, fromChat, flood, chat } = await bench();
    // The dashboard: the account from the login, verified.
    expect(await flood((i) => local.dispatch({ agent: "nouva", chatId: `web-${i}`, text: `hi ${i}`, senderId: adminAccount(), senderName: "Gading", senderVerified: true }))).toBe(FLOOD);
    // The control API with the token: a caller that names itself, no account.
    expect(await flood((i) => local.dispatch({ agent: "nouva", chatId: `api-${i}`, text: `hi ${i}`, senderId: "bench" }))).toBe(FLOOD);
    // An admin's own Telegram, by People.
    expect(await fromChat("operator")).toBe(FLOOD);
    expect(chat.sent.map((message) => message.text)).not.toContain("Too fast.");
  });

  test("still holds a stranger in a chat, and a person whose account is not an admin's", async () => {
    const { fromChat, chat } = await bench();
    expect(await fromChat("stranger")).toBe(LIMIT);
    expect(await fromChat("colleague")).toBe(LIMIT);
    expect(chat.sent.filter((message) => message.text === "Too fast.")).toHaveLength(2);
  });
});
