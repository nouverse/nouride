/**
 * Buttons on Discord: a row of components under the last part of a message, a press — a button interaction —
 * handed to the engine and its answer carried out inside Discord's three seconds, and a message settled with its
 * components taken away.
 */

import { afterEach, describe, expect, jest, spyOn, test } from "bun:test";
import { ButtonStyle, ChannelType, Client, ComponentType, DiscordAPIError, Events, MessageFlags } from "discord.js";
import { createLogger, type ButtonPress, type MessageButton, type OutboundMessage, type PressAnswer } from "@nouride/shared";
import { DiscordGateway } from "../src/channels/discord/gateway.ts";
import { buttonRow, carryOut, discordPress } from "../src/channels/discord/presses.ts";
import { eventually } from "./wait.ts";

const BUTTONS: MessageButton[] = [
  { label: "Approve", data: "approval:once:apr_1", style: "positive" },
  { label: "Always", data: "approval:always:apr_1" },
  { label: "Deny", data: "approval:deny:apr_1", style: "negative" },
];

const ROW = [
  {
    type: ComponentType.ActionRow,
    components: [
      { type: ComponentType.Button, style: ButtonStyle.Success, label: "Approve", custom_id: "approval:once:apr_1" },
      { type: ComponentType.Button, style: ButtonStyle.Secondary, label: "Always", custom_id: "approval:always:apr_1" },
      { type: ComponentType.Button, style: ButtonStyle.Danger, label: "Deny", custom_id: "approval:deny:apr_1" },
    ],
  },
];

/** A page a message goes on opening once it is settled, and the row it is drawn as. */
const OPEN = { label: "Open", url: "https://agents.example.com/dashboard/missions/msn_1" };
const OPEN_ROW = { type: ComponentType.ActionRow, components: [{ type: ComponentType.Button, style: ButtonStyle.Link, label: "Open", url: OPEN.url }] };

/** Discord's own answer to a message with a link button whose address it will not take. */
function refuseLinks(options: { components?: unknown }): void {
  if (JSON.stringify(options.components ?? []).includes('"url"')) throw new DiscordAPIError({ code: 50035, message: "Invalid Form Body" }, 50035, 400, "POST", "/channels/42/messages", {});
}

/** A Discord gateway whose channel `42` records what is sent to it and what its messages are edited to. */
function withChannel(o: { editFails?: boolean; refusesLinks?: boolean } = {}) {
  const discord = new DiscordGateway({ id: "discord:main", platform: "discord", token: "t" });
  const sent: Record<string, unknown>[] = [];
  const edits: Record<string, unknown>[] = [];
  const channel = {
    isTextBased: () => true,
    send: async (options: Record<string, unknown>) => (sent.push(options), { id: String(sent.length) }),
    messages: {
      fetch: async () => ({
        edit: async (options: Record<string, unknown>) => {
          if (o.editFails) throw new Error("Unknown Message");
          if (o.refusesLinks) refuseLinks(options);
          edits.push(options);
        },
      }),
    },
  };
  (discord as unknown as { client: unknown }).client = { channels: { cache: new Map([["42", channel]]), fetch: async () => channel } };
  const deliver = (msg: OutboundMessage) => (discord as unknown as { deliver(m: OutboundMessage): Promise<string[]> }).deliver(msg);
  return { discord, deliver, sent, edits };
}

/** A press on message 7, as discord.js hands one over — recording how it was answered. */
function interaction(over: Record<string, unknown> = {}) {
  const answered: [string, unknown][] = [];
  const record = (how: string) => async (options?: unknown) => void answered.push([how, options]);
  return {
    answered,
    interaction: {
      isButton: () => true,
      isChatInputCommand: () => false,
      inGuild: () => true,
      channelId: "42",
      channel: { type: ChannelType.GuildText },
      message: { id: "7" },
      customId: "approval:once:apr_1",
      user: { id: "5", username: "ann" },
      member: { displayName: "Ann" },
      update: record("update"),
      reply: record("reply"),
      followUp: record("followUp"),
      deferUpdate: record("deferUpdate"),
      editReply: record("editReply"),
      ...over,
    },
  };
}

const log = createLogger("test.discord-buttons");

describe("a message with links", () => {
  const LINK = { label: "Open page", url: "https://agents.example.com/dashboard/artifacts/nova/artifacts/kopi/index.html?from=ses_1" };

  test("draws each as Discord's link button, which opens it and reports no press, in a row below the others", async () => {
    const { deliver, sent } = withChannel();
    await deliver({ gatewayId: "discord:main", chatId: "42", text: "approve?", buttons: BUTTONS, links: [LINK] });
    expect(sent.map((options) => options.components)).toEqual([[...ROW, { type: ComponentType.ActionRow, components: [{ type: ComponentType.Button, style: ButtonStyle.Link, label: "Open page", url: LINK.url }] }]]);
    expect(sent[0]!.content).toBe("approve?");
  });

  test("an address Discord will not take goes as a line of the message, the other buttons kept, and the answer arrives", async () => {
    const { discord, sent } = withChannel();
    const channel = (discord as unknown as { client: { channels: { cache: Map<string, { send: (options: Record<string, unknown>) => Promise<{ id: string }> }> } } }).client.channels.cache.get("42")!;
    const record = channel.send;
    channel.send = async (options) => {
      refuseLinks(options);
      return await record(options);
    };
    const deliver = (msg: OutboundMessage) => (discord as unknown as { deliver(m: OutboundMessage): Promise<string[]> }).deliver(msg);
    expect(await deliver({ gatewayId: "discord:main", chatId: "42", text: "approve?", buttons: BUTTONS, links: [{ label: "Open page", url: "http://localhost:18490/x" }] })).toEqual(["1"]);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.components).toEqual(ROW);
    expect(sent[0]!.content).toBe("approve?\n\nOpen page: http://localhost:18490/x");
  });
});

describe("a message with buttons", () => {
  test("carries them as one row of components, a yes green and a no red — on its last part only; the adapter says it can", async () => {
    const { discord, deliver, sent } = withChannel();
    expect(discord.buttons).toBe(true);
    await deliver({ gatewayId: "discord:main", chatId: "42", text: "approve?", buttons: BUTTONS });
    expect(sent.map((options) => options.components)).toEqual([ROW]);
    expect(buttonRow(BUTTONS)).toEqual(ROW);

    await deliver({ gatewayId: "discord:main", chatId: "42", text: `${"a".repeat(1_900)}\n\n${"b".repeat(500)}`, buttons: BUTTONS });
    expect(sent.slice(1).map((options) => options.components)).toEqual([undefined, ROW]);
  });

  test("six buttons are two rows: Discord takes at most five in a row, and refuses the message otherwise", () => {
    // A mission's question carries up to six answers as buttons (`missions/options.ts`), one row on Telegram. Sent to
    // Discord as one row of six, the whole message was refused ("Must be 5 or fewer in length") — the question too.
    const six: MessageButton[] = Array.from({ length: 6 }, (_, i) => ({ label: `Option ${i + 1}`, data: `mission:answer:msn_1:k:${i}` }));
    const rows = buttonRow(six);
    expect(rows.map((row) => row.components.length)).toEqual([5, 1]);
    expect(rows.flatMap((row) => row.components.map((button) => ("custom_id" in button ? button.custom_id : null)))).toEqual(six.map((button) => button.data));
    expect(buttonRow(BUTTONS)).toHaveLength(1);
  });

  test("stacked, one to a row (a person's choices in their own words), and sent so", async () => {
    const choices: MessageButton[] = ["Keep the old router", "Buy the new one", "Ask me again next week"].map((label, index) => ({ label, data: `choice:c1:${index}` }));
    expect(buttonRow(choices, true).map((row) => row.components.map((button) => button.label))).toEqual([["Keep the old router"], ["Buy the new one"], ["Ask me again next week"]]);
    const { deliver, sent } = withChannel();
    await deliver({ gatewayId: "discord:main", chatId: "42", text: "Which way?", buttons: choices, stacked: true });
    expect((sent[0]!.components as { components: unknown[] }[]).map((row) => row.components.length)).toEqual([1, 1, 1]);
  });

  test("is settled by rewriting it with no components, pinging nobody — and says so when it cannot be", async () => {
    const { discord, edits } = withChannel();
    expect(await discord.settleButtons("42", "7", "✅ Approved by Ann")).toBe(true);
    expect(edits).toEqual([{ content: "✅ Approved by Ann", components: [], allowedMentions: { parse: [] } }]);
    expect(await withChannel({ editFails: true }).discord.settleButtons("42", "7", "x")).toBe(false);
  });

  test("rewritten longer than Discord takes, it is cut before an emoji, not through it", async () => {
    const { discord, edits } = withChannel();
    await discord.settleButtons("42", "7", `${"a".repeat(1999)}🦊`);
    await discord.editMessage("42", "7", `${"b".repeat(1999)}🦊`);
    expect(edits.map((edit) => edit.content)).toEqual(["a".repeat(1999), "b".repeat(1999)]);
  });

  test("settled, it goes on opening what it opened: its link under it, or a line of it where Discord will not draw one", async () => {
    const { discord, edits } = withChannel();
    expect(await discord.settleButtons("42", "7", "✏️ changed", BUTTONS, [OPEN])).toBe(true);
    expect(edits).toEqual([{ content: "✏️ changed", components: [...ROW, OPEN_ROW], allowedMentions: { parse: [] } }]);

    const refusing = withChannel({ refusesLinks: true });
    expect(await refusing.discord.settleButtons("42", "7", "✏️ changed", BUTTONS, [{ label: "Open", url: "http://localhost:18490/x" }])).toBe(true);
    expect(refusing.edits).toEqual([{ content: "✏️ changed\n\nOpen: http://localhost:18490/x", components: ROW, allowedMentions: { parse: [] } }]);
  });

  test("said again with its buttons kept, for a question still open (0.8.7: how many wait behind it)", async () => {
    const { discord, edits } = withChannel();
    expect(await discord.settleButtons("42", "7", "⏸ waiting\n_One more question is waiting behind this one._", BUTTONS)).toBe(true);
    expect(edits).toEqual([{ content: "⏸ waiting\n_One more question is waiting behind this one._", components: ROW, allowedMentions: { parse: [] } }]);
  });
});

test("the answer to a press arrives: only a message of Discord's own is quoted, which refuses any other id with all it came with", async () => {
  const { deliver, sent } = withChannel();
  await deliver({ gatewayId: "discord:main", chatId: "42", text: "Going with the blue one.", replyTo: "choice:ab12cd34" });
  await deliver({ gatewayId: "discord:main", chatId: "42", text: "Hello.", replyTo: "1391002345678901234" });
  expect(sent.map((options) => options.reply)).toEqual([undefined, { messageReference: "1391002345678901234", failIfNotExists: false }]);
});

describe("a press", () => {
  test("is read as the press it is: in a server a channel, outside one a DM, the presser by their name there", () => {
    expect(discordPress(interaction().interaction as never, "discord:main")).toEqual({
      gatewayId: "discord:main",
      chatId: "42",
      chatType: "channel",
      messageId: "7",
      data: "approval:once:apr_1",
      senderId: "5",
      senderName: "Ann",
      senderAlso: ["@ann"],
    });
    expect(discordPress(interaction({ inGuild: () => false, channel: null, member: null }).interaction as never, "discord:main")).toMatchObject({ chatType: "dm", senderName: "ann" });
  });

  test("settled: the message is rewritten in the acknowledgement itself, and the notice goes to the presser alone", async () => {
    const { interaction: pressed, answered } = interaction();
    await carryOut(pressed as never, Promise.resolve({ notice: "Approved.", settled: "✅ Approved by Ann" }), log);
    expect(answered).toEqual([
      ["update", { content: "✅ Approved by Ann", components: [], allowedMentions: { parse: [] } }],
      ["followUp", { content: "Approved.", flags: MessageFlags.Ephemeral }],
    ]);
  });

  test("settled with a link: it goes on opening it, or says it in a line where Discord will not draw it", async () => {
    const kept = interaction();
    await carryOut(kept.interaction as never, Promise.resolve({ settled: "Answered by Ann", links: [OPEN] }), log);
    expect(kept.answered).toEqual([["update", { content: "Answered by Ann", components: [OPEN_ROW], allowedMentions: { parse: [] } }]]);

    const lines = { content: "Answered by Ann\n\nOpen: http://localhost:18490/x", components: [], allowedMentions: { parse: [] } };
    const answered: [string, unknown][] = [];
    const refusing = (how: string) => async (options: { components?: unknown }) => (refuseLinks(options), void answered.push([how, options]));
    await carryOut(interaction({ update: refusing("update") }).interaction as never, Promise.resolve({ settled: "Answered by Ann", links: [{ label: "Open", url: "http://localhost:18490/x" }] }), log);
    expect(answered).toEqual([["update", lines]]);
  });

  test("refused: the notice to the presser alone, and the message as it was; with nothing to say, acknowledged", async () => {
    const refused = interaction();
    await carryOut(refused.interaction as never, Promise.resolve({ notice: "Only the person who asked, or an admin, can answer this one." }), log);
    expect(refused.answered).toEqual([["reply", { content: "Only the person who asked, or an admin, can answer this one.", flags: MessageFlags.Ephemeral }]]);

    const quiet = interaction();
    await carryOut(quiet.interaction as never, Promise.resolve({}), log);
    expect(quiet.answered.map(([how]) => how)).toEqual(["deferUpdate"]);
  });

  test("an answer slower than Discord's three seconds is acknowledged first, and carried out after", async () => {
    jest.useFakeTimers();
    try {
      const { interaction: pressed, answered } = interaction();
      let answer: (value: PressAnswer) => void = () => {};
      const done = carryOut(pressed as never, new Promise<PressAnswer>((resolve) => (answer = resolve)), log);
      jest.advanceTimersByTime(2_500);
      await Promise.resolve();
      await Promise.resolve();
      expect(answered.map(([how]) => how)).toEqual(["deferUpdate"]);
      answer({ notice: "Approved.", settled: "✅ Approved by Ann", links: [OPEN] });
      await done;
      expect(answered).toEqual([
        ["deferUpdate", undefined],
        ["editReply", { content: "✅ Approved by Ann", components: [OPEN_ROW], allowedMentions: { parse: [] } }],
        ["followUp", { content: "Approved.", flags: MessageFlags.Ephemeral }],
      ]);
    } finally {
      jest.useRealTimers();
    }
  });

  test("one Discord will no longer take an answer for — expired — ends quietly", async () => {
    const { interaction: pressed } = interaction({
      update: async () => {
        throw new Error("Unknown interaction");
      },
    });
    await carryOut(pressed as never, Promise.resolve({ settled: "x" }), log);
  });
});

describe("the client the gateway builds", () => {
  const restores: (() => Promise<void> | void)[] = [];
  afterEach(async () => {
    for (const restore of restores.splice(0)) await restore();
  });

  test("hands a button interaction to the engine and carries its answer out", async () => {
    const login = spyOn(Client.prototype, "login").mockImplementation(async function (this: Client) {
      this.emit(Events.ClientReady, this as never);
      return "token";
    });
    const gateway = new DiscordGateway({ id: "discord:main", platform: "discord", token: "t", resilience: { healthCheckIntervalMs: 3_600_000 } });
    restores.push(() => login.mockRestore(), () => gateway.stop());
    const presses: ButtonPress[] = [];
    gateway.onPress(async (press) => (presses.push(press), { settled: "✅ Approved by Ann" }));
    await gateway.start();

    const client = (gateway as unknown as { client: Client }).client;
    const { interaction: pressed, answered } = interaction();
    client.emit(Events.InteractionCreate, pressed as never);
    await eventually(() => answered.length === 1, 2_000, "the press answered");
    expect(presses.map((press) => press.data)).toEqual(["approval:once:apr_1"]);
    expect(answered[0]?.[0]).toBe("update");
  });
});
