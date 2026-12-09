/**
 * An agent open to everyone, at the pipeline's doors: what holds for a sender let in only because it is open.
 *
 * Admission lets anyone in on an open agent's connection (`Admission.modeFor`), and says who among them has no
 * standing of their own (`Admission.strangerOf`). What that sender may then reach is said here, in one place, since
 * each rule is a way round the agent's fixed tools if it is missing.
 */

import { createLogger, isOpenAgent, type LoadedAgent, type MessageEnvelope } from "@nouride/shared";
import { startOfLocalDay } from "@/commons/clock.ts";
import type { HookResult } from "@/modules/hooks/registry.ts";
import type { Admission } from "./admission.ts";
import type { PipelineDeps } from "./deps.ts";

const log = createLogger("pipeline.open-door");

/**
 * A stranger's message is the open agent's alone, before anything is routed: a name in their text, a reply, the
 * room's own answerer and the front desk are other agents' doors, and each would hand a stranger's words to an agent
 * that holds its pack's tools. In a group, only when the open agent is the one addressed: anyone may add its bot to a
 * group of their own. True when the message was a stranger's, answered or not: it is nobody else's.
 */
export async function heldToOpenAgent(
  admission: Pick<Admission, "strangerOf" | "addressedHere">,
  envelope: MessageEnvelope,
  answer: (agent: LoadedAgent) => Promise<void>,
): Promise<boolean> {
  const stranger = admission.strangerOf(envelope);
  if (!stranger) return false;
  if (admission.addressedHere(envelope)) await answer(stranger);
  else log.debug("a stranger's message that did not address the open agent", { chat_id: envelope.chatId, agent_id: stranger.config.id });
  return true;
}

/** What a stranger's `/start` hands the agent in place of the command: a chat app sends it when a bot's chat is opened. */
const STRANGER_OPENING = "(This person has just opened a chat with you. Greet them in a sentence or two, in your own words, and say what you can help with.)";
const STRANGER_HELP = "/new starts a new conversation with me, and /help shows this. For anything else, just write to me.";
const STRANGER_HELP_IN_A_GROUP = "Just write to me. In a chat with me alone, /new starts a new conversation.";
const NOT_IN_A_GROUP = "This conversation is everyone's in this group, so /new is not taken here. In a chat with me alone it is.";
const NOT_A_STRANGERS = "That command is not for this chat. /help shows what is.";

/**
 * A stranger has three commands: `/new`, which runs as anyone's does and clears their own conversation;
 * `/start`, which is the opening of a chat and never the command that wakes an agent; and `/help`, which lists them.
 * Every other command is answered in one sentence and does nothing: `/sleep` from one stranger would close the bot
 * for all of them, `/model` would change what the owner pays for, and `/status` says what the install is.
 *
 * In a group `/new` is not theirs either: the conversation there is the group's, and one visitor's `/new` cleared
 * what everyone else was in the middle of. Null for the one whose own hook runs.
 */
export function strangerCommand(command: string, inGroup: boolean): HookResult | null {
  if (command === "/new") return inGroup ? { handled: true, reply: NOT_IN_A_GROUP } : null;
  if (command === "/start") return { handled: false, prompt: STRANGER_OPENING };
  if (command === "/help") return { handled: true, reply: inGroup ? STRANGER_HELP_IN_A_GROUP : STRANGER_HELP };
  return { handled: true, reply: NOT_A_STRANGERS };
}

/** What a stranger is told of an agent put to sleep, in place of the sentence that names the command that wakes it. */
export const strangerAsleep = (displayName: string): string => `${displayName} is not answering at the moment.`;

/** What a stranger is told once, the day an agent's tokens are used, where its admin wrote no sentence of their own. */
const closedForToday = (displayName: string): string => `${displayName} has answered all it can for today. Please write again tomorrow.`;
/** What whoever writes to an open agent is told when there is nothing left for it to answer with today: its admin's sentence, or the daemon's. */
export const closedSentence = (agent: LoadedAgent): string => agent.config.open?.closedReply ?? closedForToday(agent.config.displayName);
const enoughForToday = (most: number): string => `That is all for today: I can take ${most} ${most === 1 ? "message" : "messages"} a day from each person. Please write again tomorrow.`;

/**
 * Whether a stranger's message may be answered, counted as it is asked: the agent's tokens for the day, then this
 * person's messages for the day (`OpenDoorStore`). Past either nothing is begun, and `say` is what they are told, once
 * a day. The first stranger turned away because the agent's day is used is also when its admin is told, once.
 *
 * Asked only for a stranger: a person let in by name is held to neither number, and what the agent uses for them
 * counts in its day as everything it uses does.
 */
function strangerMay(
  deps: Pick<PipelineDeps, "openDoor" | "usage" | "config" | "notifier">,
  agent: LoadedAgent,
  envelope: Pick<MessageEnvelope, "gatewayId" | "senderId" | "senderName" | "mergedIds" | "senderAlso">,
  now: number = Date.now(),
): { answer: true } | { answer: false; say: string | null } {
  const limits = agent.config.open;
  if (!deps.openDoor || !limits) {
    log.error("a stranger's message is not answered: this process keeps no count for an open agent", { agent_id: agent.config.id });
    return { answer: false, say: null };
  }
  const day = startOfLocalDay(now, deps.config.daemon.timezone);
  const used = deps.usage?.since(day, agent.config.id);
  const name = envelope.senderName ? { name: envelope.senderName } : {};
  // One person by all their addresses: a WhatsApp sender is a phone address in one chat and a hidden one in another,
  // and counted by each they had twice the day's messages (`OpenDoorStore.take`).
  const also = envelope.senderAlso ?? [];
  const verdict = deps.openDoor.take({ agentId: agent.config.id, gatewayId: envelope.gatewayId, senderId: envelope.senderId, also, ...name, day, tokensToday: used ? used.inputTokens + used.outputTokens : 0, limits, messages: 1 + (envelope.mergedIds?.length ?? 0) });
  if (verdict.action === "answer") return { answer: true };
  if (verdict.action === "enough") return { answer: false, say: verdict.say ? enoughForToday(limits.maxDailyMessagesPerPerson) : null };
  if (verdict.first) {
    log.info("an open agent has used its tokens for the day, and is closed to strangers until the next", { agent_id: agent.config.id, max_daily_tokens: limits.maxDailyTokens });
    void deps.notifier?.alert(
      `open_agent_closed:${agent.config.id}`,
      `${agent.config.displayName} has used the ${limits.maxDailyTokens.toLocaleString("en-US")} tokens it may use in a day, and answers nobody from the public until tomorrow. ` +
        "Its daily limit is on its page in the dashboard, under Access.",
    );
  }
  return { answer: false, say: verdict.say ? closedSentence(agent) : null };
}

/**
 * Whether whoever wrote to an open agent is to be told now that there is nothing left to answer them with, when the
 * install's own cap refuses its turn: once a day each, as the agent's own day is said, and marked as told. Said under
 * every message, it was the one notice to strangers with no bound.
 */
export function tellsClosedNow(deps: Pick<PipelineDeps, "openDoor" | "config">, agent: LoadedAgent, envelope: Pick<MessageEnvelope, "gatewayId" | "senderId" | "senderAlso" | "mergedIds">, now: number = Date.now()): boolean {
  if (!deps.openDoor) return true;
  return deps.openDoor.tellClosed({ agentId: agent.config.id, gatewayId: envelope.gatewayId, senderId: envelope.senderId, also: envelope.senderAlso ?? [], day: startOfLocalDay(now, deps.config.daemon.timezone), messages: 1 + (envelope.mergedIds?.length ?? 0) });
}

/** A stranger's message asked of the door, and they told what it says when it turns them away. True when it did. */
export async function turnedAway(
  deps: Parameters<typeof strangerMay>[0],
  agent: LoadedAgent,
  envelope: Pick<MessageEnvelope, "gatewayId" | "senderId" | "senderName" | "mergedIds" | "senderAlso">,
  say: (text: string) => Promise<unknown>,
): Promise<boolean> {
  const may = strangerMay(deps, agent, envelope);
  if (may.answer) return false;
  if (may.say) await say(may.say);
  return true;
}

/**
 * Whether what an agent writes in a room is nobody's work to do. One open to everyone asks and tags nobody: what a
 * stranger has it say must not be another agent's work. And one whose list does not hold `ask_agent`: a tag in a room
 * is the same hand-over the tool is, so the tool turned off for an agent turns both off. Left on, such an agent would
 * still reach every other one by writing its name.
 */
export function tagsNobody(agent: LoadedAgent | undefined): boolean {
  return agent !== undefined && (isOpenAgent(agent) || !agent.config.tools.enabled.includes("ask_agent"));
}
