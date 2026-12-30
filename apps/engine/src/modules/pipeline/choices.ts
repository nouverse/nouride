/**
 * A question an agent asks the person in its chat with the choices to pick from (`ask_choice`).
 *
 * An agent that had to ask "which of these?" wrote a numbered list and waited for a typed number, where an approval
 * has buttons. Now the question goes out with a button for each choice where the connection draws buttons, one to a
 * row with the choice's own words on it (`OutboundMessage.stacked`), and as a numbered list where it does not. A typed
 * answer works either way.
 *
 * The tool sends it and ends: a person may take an hour to answer, and a coding CLI gives a lent tool a minute. A
 * press is the answer. It becomes the next message of the person who pressed, to the agent that asked, a turn like
 * any other (`ActiveTurns.pressed`, as Continue under a stopped chain is: `way-on.ts`), and the question is settled: it
 * says what was picked, and its buttons go. A press by anybody else is told whose question it is. A question from an
 * earlier turn still open is settled when the agent asks again in that chat: its buttons would answer a question no
 * longer asked.
 *
 * What a button needs is kept here, in memory and bounded. A restart forgets it, and a press then says to answer in
 * words.
 */

import { createLogger, newId, type ButtonPress, type LoadedAgent, type MessageEnvelope, type PressAnswer, type ToolContext } from "@nouride/shared";
import { isMissionChat } from "@/modules/missions/gateway.ts";
import { SYSTEM_SENDER } from "./deps.ts";
import type { TurnContext } from "./turn-context.ts";

const log = createLogger("pipeline.choices");

/** What a press carries: `choice:<question>:<n>`, well under Telegram's 64 bytes. */
const PRESS = "choice:";
const PRESSED = /^choice:([a-z0-9]+):(\d)$/;
/** Questions kept at once: past it the oldest goes, and its buttons say to answer in words. */
const KEPT = 100;

/** A question asked, as its buttons need it. */
interface Asked {
  agentId: string;
  gatewayId: string;
  chatId: string;
  turnId: string | undefined;
  question: string;
  choices: readonly string[];
  /** Whose message the turn answered: the person a press is taken from. Null in a turn no person began. */
  of: { id: string; name: string } | null;
  /** The message the buttons are under, once it is sent. */
  messageId: string | null;
}

/** The questions asked with buttons and still open, and the turns that asked one. */
export class OpenChoices {
  private readonly asked = new Map<string, Asked>();
  /** Turns that asked a question: their answer was it, and they end with nothing more posted (`turn.ts`). Bounded. */
  private readonly askedIn = new Set<string>();

  keep(asked: Asked): string {
    const key = newId("chq").slice(-10);
    this.asked.set(key, asked);
    while (this.asked.size > KEPT) this.asked.delete(this.asked.keys().next().value!);
    return key;
  }

  get(key: string): Asked | undefined {
    return this.asked.get(key);
  }

  take(key: string): void {
    this.asked.delete(key);
  }

  /** A turn that asks: said before its question is sent, so its progress line begins none under it meanwhile. */
  asks(turnId: string | undefined): void {
    if (!turnId) return;
    this.askedIn.add(turnId);
    while (this.askedIn.size > KEPT) this.askedIn.delete(this.askedIn.values().next().value!);
  }

  /** The question did not go out: the turn has asked nothing. */
  unasks(turnId: string | undefined): void {
    if (turnId) this.askedIn.delete(turnId);
  }

  /** Whether this turn sent a question: its answer was it, and its progress line begins none under it. */
  hasAsked(turnId: string | undefined): boolean {
    return turnId !== undefined && this.askedIn.has(turnId);
  }

  /** This agent's questions in this chat from another turn than this one, still open: taken. */
  earlier(asked: Pick<Asked, "agentId" | "gatewayId" | "chatId" | "turnId">): Asked[] {
    const open = [...this.asked].filter(([, one]) => one.agentId === asked.agentId && one.gatewayId === asked.gatewayId && one.chatId === asked.chatId && one.turnId !== asked.turnId);
    for (const [key] of open) this.asked.delete(key);
    return open.map(([, one]) => one);
  }
}

/** The question as a chat with no buttons shows it: its choices numbered under it. */
export function listed(question: string, choices: readonly string[]): string {
  return `${question.trim()}\n\n${choices.map((choice, index) => `${index + 1}. ${choice}`).join("\n")}`;
}

/** What a question is rewritten to once a press answered it: what was picked, and by whom. */
function picked(asked: Asked, choice: string, by: string): string {
  return `${asked.question.trim()}\n\n✅ ${choice}${by ? ` (${by})` : ""}`;
}

export type AskOutcome = { buttons: boolean } | { refused: string };

/**
 * Send the question into the chat the turn is in, through the agent's own connection there. Refused in a mission,
 * whose question waits for its answer by its own action, and where no connection can take it.
 */
export async function askInChat(turns: Pick<TurnContext, "deps" | "voice" | "choices">, ctx: ToolContext, question: string, choices: readonly string[]): Promise<AskOutcome> {
  if (isMissionChat(ctx)) return { refused: "In a mission, ask with `mission` (action `ask`) and its `options`: the mission waits for the answer." };
  const gatewayId = turns.voice.voiceGatewayId(ctx.agentId, ctx.gatewayId, ctx.chatId);
  const gateway = turns.deps.gateways.get(gatewayId);
  if (!gateway) return { refused: "this chat's connection is not there now: ask in your reply" };
  const buttons = gateway.buttons === true;
  const of = ctx.senderId && ctx.senderId !== SYSTEM_SENDER ? { id: ctx.senderId, name: ctx.senderName ?? "" } : null;
  const asked: Asked = { agentId: ctx.agentId, gatewayId, chatId: ctx.chatId, turnId: ctx.turnId, question, choices, of, messageId: null };
  // A question of an earlier turn, still open, goes before this one is asked: its buttons answered a question no longer asked.
  for (const before of turns.choices.earlier(asked)) {
    if (before.messageId) void gateway.settleButtons?.(before.chatId, before.messageId, `${before.question.trim()}\n\n(Not answered here: a later question took its place.)`).catch(() => false);
  }
  const key = buttons ? turns.choices.keep(asked) : null;
  turns.choices.asks(ctx.turnId);
  let ids: string[];
  try {
    ids = await gateway.send({
      gatewayId,
      chatId: ctx.chatId,
      text: key ? question.trim() : listed(question, choices),
      ...(key ? { buttons: choices.map((choice, index) => ({ label: choice, data: `${PRESS}${key}:${index}` })), stacked: true as const } : {}),
    });
  } catch (err) {
    if (key) turns.choices.take(key);
    turns.choices.unasks(ctx.turnId);
    log.warn("a question with choices was refused", { gateway_id: gatewayId, error: String(err) });
    return { refused: `the question could not be sent: ${err instanceof Error ? err.message : String(err)}` };
  }
  asked.messageId = ids.at(-1) ?? null;
  // On the turn too: the dashboard reads a turn's answer from its record, and a message sent there is kept nowhere. The
  // question is out already: a record that cannot be written is said in the log, not as a failed call to ask again.
  try {
    if (ctx.turnId) turns.deps.turns?.askedQuestion(ctx.turnId, { text: question.trim(), choices: [...choices] });
  } catch (err) {
    log.warn("a question with choices was sent but not kept on its turn", { turn_id: ctx.turnId, error: String(err) });
  }
  return { buttons: key !== null };
}

/**
 * A press on a choice: the person's next message, and the question settled. `mayAsk` is the door a typed message
 * meets: a press is the same message.
 */
export function choicePresses(deps: {
  ctx: Pick<TurnContext, "choices" | "pressed">;
  agent: (id: string) => LoadedAgent | undefined;
  mayAsk: (press: ButtonPress, agent: LoadedAgent) => boolean;
  platform: (gatewayId: string) => MessageEnvelope["gateway"] | undefined;
  now?: () => number;
}): { owns(data: string): boolean; press(press: ButtonPress): Promise<PressAnswer> } {
  const gone: PressAnswer = { notice: "That question is not open any more: answer it in words." };
  const press = (press: ButtonPress): PressAnswer => {
    const [, key = "", index = ""] = PRESSED.exec(press.data) ?? [];
    const asked = deps.ctx.choices.get(key);
    const choice = asked?.choices[Number(index)];
    const agent = asked ? deps.agent(asked.agentId) : undefined;
    const platform = deps.platform(press.gatewayId);
    if (!asked || choice === undefined || !agent || !platform || asked.gatewayId !== press.gatewayId || asked.chatId !== press.chatId) return gone;
    if ((asked.of && asked.of.id !== press.senderId) || !deps.mayAsk(press, agent)) {
      // By name where the turn had one: a one-to-one chat's turn is not given the platform's (it is not verified).
      if (!asked.of) return { notice: "Only someone who may talk to that agent here can answer it." };
      return { notice: asked.of.name ? `That question is for ${asked.of.name} to answer.` : "That question is for the person it was asked of." };
    }
    deps.ctx.choices.take(key);
    const answer: MessageEnvelope = {
      id: `choice:${key}`,
      gateway: platform,
      gatewayId: press.gatewayId,
      chatId: press.chatId,
      chatType: press.chatType,
      senderId: press.senderId,
      senderName: press.senderName,
      ...(press.senderAlso ? { senderAlso: press.senderAlso } : {}),
      text: choice,
      timestamp: (deps.now ?? Date.now)(),
      raw: null,
    };
    deps.ctx.pressed(answer, asked.agentId);
    return { settled: picked(asked, choice, press.senderName) };
  };
  return { owns: (data) => data.startsWith(PRESS), press: async (pressed) => press(pressed) };
}
