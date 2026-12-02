/**
 * Somebody waiting to be let in, answered from the operator's chat (`modules/access/pair-asks.ts`): Let in and Ignore
 * under the alert, where it named a command for a terminal and a page of the dashboard.
 *
 * Through the pipeline that runs and the real notifier, so the alert a test presses under is the one the door sent:
 * who may press, what each press does to the request, what the person who waited is told, and what a press says once
 * the request was answered somewhere else.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { Notifier } from "@/commons/notify.ts";
import { PairAsks } from "@/modules/access/pair-asks.ts";
import { routePresses } from "@/modules/gateways/presses.ts";
import type { PipelineDeps } from "@/modules/pipeline/deps.ts";
import { envelope, eventually, FakeGateway } from "../helpers.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";

const benches: Bench[] = [];
afterEach(async () => {
  for (const bench of benches) await bench.pipeline.drain();
  for (const bench of benches.splice(0)) bench.dispose();
});

const OWNER = "100";
const STRANGER = "5550009999";
/** The operator's own chat with the bot, where `[alerts]` sends. */
const OWNER_CHAT = "owner-chat";

/** A daemon that pairs, its operator an admin by People, alerts going to the operator's chat on a connection with buttons or without. */
async function install(options: { buttons: boolean } = { buttons: true }) {
  const gateway = new FakeGateway();
  gateway.buttons = options.buttons;
  let asks!: PairAsks;
  const bench: Bench = await pipelineBench({
    gateway,
    config: {
      security: { access: { mode: "pair", allowlist: [OWNER] } },
      // An admin by People: the person who holds this chat id also holds an admin's dashboard account.
      people: [{ key: "owner", name: "Owner", ids: [`telegram:${OWNER}`, "web:acc_admin"] }],
    },
    deps: ({ access, gateways }) => {
      const notifier = new Notifier({ gateways, owner: { gatewayId: gateway.id, chatId: OWNER_CHAT } });
      asks = new PairAsks({ access, notifier, isAdmin: (who) => bench.pipeline.isAdmin(who) });
      const users = { byId: (id: string) => (id === "acc_admin" ? { role: "admin" } : null) } as unknown as NonNullable<PipelineDeps["users"]>;
      return { notifier, pairAsks: asks, users };
    },
  });
  benches.push(bench);
  bench.pipeline.attach();
  routePresses([gateway], [asks]);
  /** A stranger writes to the bot: they get a code, and the operator is asked. */
  const knock = async () => {
    gateway.receive(envelope({ id: "m-stranger", timestamp: Date.now(), chatId: "dm-stranger", senderId: STRANGER, senderName: "Ann", text: "hello?" }));
    await eventually(() => gateway.sent.some((message) => message.chatId === OWNER_CHAT), 4_000, "the operator asked");
    const alert = gateway.sent.findIndex((message) => message.chatId === OWNER_CHAT);
    const code = /[A-Z0-9]{3}-[A-Z0-9]{3}/.exec(gateway.sent.find((message) => message.chatId === "dm-stranger")!.text)![0];
    return { alert: gateway.sent[alert]!, alertId: `${gateway.id}#${alert + 1}`, code };
  };
  const press = (messageId: string, data: string, who: { senderId: string; senderName: string } = { senderId: OWNER, senderName: "Owner" }) =>
    gateway.press({ chatId: OWNER_CHAT, chatType: "dm", messageId, data, ...who });
  const status = () => bench.access.get(gateway.id, STRANGER)?.status;
  return { bench, gateway, knock, press, status };
}

describe("the alert of somebody waiting to be let in", () => {
  test("carries Let in and Ignore, and names no terminal command", async () => {
    const { knock } = await install();
    const { alert, code } = await knock();
    expect(alert.text).toBe("⚠️ Ann wants to talk to telegram:main. Who they are under People is set on the dashboard's Access page.");
    expect(alert.buttons).toEqual([
      { label: "Let in", data: `pair:yes:${code}`, style: "positive" },
      { label: "Ignore", data: `pair:no:${code}`, style: "negative" },
    ]);
  });

  test("names the command and the page, and carries no button, where the operator's chat has none", async () => {
    const { knock } = await install({ buttons: false });
    const { alert, code } = await knock();
    expect(alert.buttons).toBeUndefined();
    expect(alert.text).toBe(`⚠️ Ann wants to talk to telegram:main. Approve on the dashboard's Access page or with \`nouride access approve ${code}\`, or ignore them.`);
  });
});

describe("a press under it", () => {
  test("on Let in approves the request, tells the person who waited, and says who let them in", async () => {
    const { bench, gateway, knock, press, status } = await install();
    const { alertId, code } = await knock();
    const answer = await press(alertId, `pair:yes:${code}`);

    expect(answer).toEqual({ notice: "Let in.", settled: "✅ Ann can talk to telegram:main now. Let in by Owner." });
    expect(status()).toBe("approved");
    // Recorded by who pressed, as a chat names a person: the connection and their id on it.
    expect(bench.access.get(gateway.id, STRANGER)?.resolvedBy).toBe(`${gateway.id}:${OWNER}`);
    await eventually(() => gateway.sent.some((message) => message.chatId === "dm-stranger" && message.text === "You are approved. Go ahead, message me again."), 2_000, "the person told");
    expect(gateway.settled).toEqual([{ messageId: alertId, text: answer.settled! }]);
  });

  test("on Ignore denies the request and tells the person nothing", async () => {
    const { bench, gateway, knock, press, status } = await install();
    const { alertId, code } = await knock();
    const before = gateway.sent.filter((message) => message.chatId === "dm-stranger").length;
    const answer = await press(alertId, `pair:no:${code}`);

    expect(answer).toEqual({ notice: "Ignored.", settled: "🚫 Ann was not let in to telegram:main. Ignored by Owner." });
    expect(status()).toBe("denied");
    expect(bench.access.get(gateway.id, STRANGER)?.resolvedBy).toBe(`${gateway.id}:${OWNER}`);
    expect(gateway.sent.filter((message) => message.chatId === "dm-stranger")).toHaveLength(before);
  });

  test("by somebody who is not an admin lets nobody in, and leaves the buttons", async () => {
    const { gateway, knock, press, status } = await install();
    const { alertId, code } = await knock();
    for (const verb of ["yes", "no"]) {
      expect(await press(alertId, `pair:${verb}:${code}`, { senderId: "777", senderName: "A member" })).toEqual({ notice: "Only an admin can let somebody in." });
    }
    expect(status()).toBe("pending");
    expect(gateway.settled).toEqual([]);
    // The person waiting cannot let themselves in with the code they were given.
    expect(await press(alertId, `pair:yes:${code}`, { senderId: STRANGER, senderName: "Ann" })).toEqual({ notice: "Only an admin can let somebody in." });
    expect(status()).toBe("pending");
  });

  test("after the request was answered on the dashboard says what became of it, by name", async () => {
    const { bench, gateway, knock, press, status } = await install();
    const { alertId, code } = await knock();
    bench.access.approveByCode(code, "account");
    expect(await press(alertId, `pair:no:${code}`)).toEqual({ notice: "Ann is already approved.", settled: "⌛ Ann: already approved." });
    expect(status()).toBe("approved");
    expect(gateway.settled).toHaveLength(1);
  });

  test("with a code nobody waits under says the request waits no more", async () => {
    const { knock, press } = await install();
    const { alertId } = await knock();
    expect(await press(alertId, "pair:yes:ZZZ-ZZZ")).toEqual({ notice: "That request is no longer waiting.", settled: "⌛ No longer waiting: it was answered already, or its code ran out." });
  });
});
