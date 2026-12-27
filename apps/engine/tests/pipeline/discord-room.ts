/**
 * A Discord channel with two of the install's agents in it, each on a bot of its own, over the pipeline boot wires. A
 * third, Nero, has no bot: asked by one of them, it speaks through theirs.
 *
 * Discord hands every bot in a channel what the others post, so a message of one agent's bot is an inbound message on the
 * other's. When it comes is nobody's to say: after the sender's own request is answered with the message's id, or before.
 * A test chooses: `early` hands each message on while its send is still out; `handOver` hands on all that was posted once
 * the ids are on record.
 */

import type { OutboundMessage, Tool } from "@nouride/shared";
import { Notifier } from "@/commons/notify.ts";
import { RoomMessageStore } from "@/modules/chat-events/room-messages.store.ts";
import { peersFrom } from "@/modules/tools/builtins/ask-agent.ts";
import { createBuiltinTools } from "@/modules/tools/registry.ts";
import { envelope, FakeGateway } from "../helpers.ts";
import { pipelineBench, type Bench, type BenchOptions } from "../pipeline-bench.ts";

export const CHANNEL = "general";

/** What `hears` is told of a message: its id, its words, and the bot that posted it when one did. */
interface Heard {
  id: string;
  text: string;
  by?: DiscordBot;
}

export class DiscordBot extends FakeGateway {
  /** The channel's other bots. */
  others: DiscordBot[] = [];
  /** The others have their copy of a message before its own send is back. */
  early = false;
  /** How many of its messages the others have. */
  private handed = 0;
  /** Holds back the sends it is given a promise for. */
  held: (text: string) => Promise<void> | undefined = () => undefined;

  constructor(readonly agent: string) {
    super(`discord:${agent}`, "discord");
    this.selfId = `bot-${agent}`;
  }

  /** A message in the channel, as Discord hands it to this bot: its own tag off the front, and addressed where it is tagged. */
  hears({ id, text, by }: Heard): void {
    const tag = `<@${this.selfId}>`;
    const sender = by ? { senderId: by.selfId!, senderName: by.selfId!, senderIsBot: true } : {};
    this.receive(envelope({ id, gateway: "discord", gatewayId: this.id, chatId: CHANNEL, chatType: "channel", ...sender, text: text.startsWith(tag) ? text.slice(tag.length).trim() : text, ...(text.includes(tag) ? { mentionsSelf: true } : {}), timestamp: Date.now() }));
  }

  override async send(message: OutboundMessage): Promise<string[]> {
    const ids = await super.send(message);
    if (this.early) this.handOn();
    await this.held(message.text);
    // What a copy starts has run as far as it goes by itself before this send is back.
    if (this.early) await new Promise((back) => setImmediate(back));
    return ids;
  }

  /** What it posted since the last time, handed to the others under the ids it was given. */
  handOn(): void {
    const from = this.handed;
    this.handed = this.posted.length;
    for (const [at, text] of this.posted.slice(from).entries()) for (const other of this.others) other.hears({ id: `${this.id}#${from + at + 1}`, text, by: this });
  }
}

/** Nouva's bot and Nox's, in one channel. */
export function twoBots(early = false): [DiscordBot, DiscordBot] {
  const [nouva, nox] = [new DiscordBot("nouva"), new DiscordBot("nox")];
  for (const [bot, other] of [[nouva, nox], [nox, nouva]] as const) {
    bot.others = [other];
    bot.early = early;
  }
  return [nouva, nox];
}

/** What was posted handed to the other bot, now that its ids are on record. */
export async function handOver(bench: Pick<Bench, "pipeline">, bots: readonly DiscordBot[]): Promise<void> {
  for (const bot of bots) bot.handOn();
  await bench.pipeline.idle();
}

/** `ask_agent` as every agent has it beside another: one without it tags nobody, and nothing it posts could wake anybody. */
const PACK = '[llm]\nprovider = "test"\n\n[tools]\nenabled = ["probe", "ask_agent"]\n';

/** The install with both bots connected. `probe` is the one tool, and does what it is given. */
export async function discordRoom(
  bots: readonly DiscordBot[],
  options: Pick<BenchOptions, "turns" | "deps">,
  probe: () => Promise<void> | void = () => {},
): Promise<Bench & { notifier: Notifier }> {
  let notifier!: Notifier;
  const bench = await pipelineBench({
    agents: ["nouva", "nox", "nero"],
    agentToml: PACK,
    config: { gateways: { discord: { nouva: { enabled: true, token: "t-nouva", agent: "nouva" }, nox: { enabled: true, token: "t-nox", agent: "nox" } } } },
    gateways: [...bots],
    maxAttempts: 1,
    turns: options.turns ?? [],
    deps: async (made) => {
      notifier = new Notifier({ gateways: made.gateways });
      return { roomMessages: new RoomMessageStore(made.db), notifier, ...(typeof options.deps === "function" ? await options.deps(made) : options.deps) };
    },
  });
  bench.pipeline.setTools(probing(bench, probe));
  bench.pipeline.attach();
  return { ...bench, notifier };
}

/** What these agents hold: `ask_agent` as boot makes it, and `probe`. */
export function probing(bench: Pick<Bench, "config" | "pipeline" | "registry">, run: () => Promise<void> | void): Map<string, Tool> {
  const tools = createBuiltinTools({ security: bench.config.security, askAgent: { run: bench.pipeline.peerTurnRunner(), ...peersFrom(bench.registry, () => true) } });
  const probe: Tool = {
    requiresApproval: false,
    definition: { name: "probe", description: "runs a command", parameters: { type: "object", properties: { command: { type: "string" } } } },
    async execute() {
      await run();
      return { content: "ok", isError: false };
    },
  };
  return tools.set("probe", probe);
}

/** Who ran, in the order their turns began, each with the message that began it. */
export const begun = ({ db }: Pick<Bench, "db">): { agent: string; message: string }[] =>
  db.prepare<{ agent: string; message: string }>("SELECT agent_id AS agent, message_id AS message FROM turn_records ORDER BY started_at, rowid").all();
