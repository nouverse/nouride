/**
 * Steering: what a person sends while their agent is working is read by that turn at its next step, rather
 * than waiting behind it — `[queue] steer`.
 *
 * Never mid-step. What is running — a tool, a model call — finishes; the message is put in front of the model
 * before its next call, after the round's tool results, so the turn adjusts while it is still doing the work.
 * A turn writing its last answer has no next call, so a message that comes then is not lost: it starts the
 * next turn the moment this one ends (`TurnContext.releaseTurn`). The same if a turn is stopped or the daemon
 * goes down — the inbox still holds the message, so a restart answers it.
 *
 * Two doors, because whose a message is gets settled at two different times:
 *
 * - **A one-to-one chat** steers on arrival (`steerTarget`), before the queue: the person is the only one the
 *   turn could be for.
 * - **A room** steers after routing (`whileBusy`, from `inbound.ts`), which is where it is first known which
 *   agent a message is for. Only the person who started the turn, by a message that addressed the agent or that
 *   routing gave it as the room's answerer — anybody else who addressed it is told the agent is busy (`busyNotice`),
 *   once, instead of being refused in silence.
 */

import { type ChatMessage, clipTrimmed, type ImageRefPart, inert, type MessageEnvelope, oneLine } from "@nouride/shared";
import { formatDuration } from "@/modules/hooks/format.ts";
import { AN_AGENTS_WORD } from "@/modules/missions/types.ts";
import { isSystemEvent, type PipelineDeps } from "./deps.ts";
import { isEdit, steerEditHeader } from "./edit-rules.ts";
import { folderNote, pageNote, secretsNote, type HandleTools } from "./messages.ts";
import { withQuotedContext } from "./quoted.ts";
import type { ActiveTurn } from "./turn-context.ts";

/** Messages one turn reads before the next ones wait for it to finish: a turn rewritten more is a conversation. */
export const STEER_CAP = 5;

/** What the person is told at once, so nobody waits in silence for a step to end. */
export const STEER_ACK = "↪ Got it, I'll read that before my next step.";

/**
 * The same, for a coding CLI that takes nothing into a running prompt (0.8.10): it reads it when that prompt ends. It
 * was told "before my next step" too, and read it hours later.
 */
export const STEER_ACK_AFTER_PROMPT = "↪ Got it, I'll read that once what I'm running now ends.";

/**
 * How words taken into an agent's turn reach it: its model's next step; its coding CLI's running prompt, where the CLI
 * takes one (`external-agents/steering.ts`); or once that prompt ends.
 */
export function steerReach(deps: Pick<PipelineDeps, "registry" | "externalAgents">, agentId: string): "next_step" | "into_cli" | "after_prompt" {
  if (!deps.registry.get(agentId)?.config.external) return "next_step";
  return deps.externalAgents?.steersMidPrompt?.(agentId) ? "into_cli" : "after_prompt";
}

/** "Got it", as true for this agent. */
export function steerAck(deps: Pick<PipelineDeps, "registry" | "externalAgents">, agentId: string): string {
  return steerReach(deps, agentId) === "after_prompt" ? STEER_ACK_AFTER_PROMPT : STEER_ACK;
}

/** The same, for an edit of a message they sent: what they changed is what the turn goes by from its next step. */
export const STEER_ACK_EDIT = "↪ Got your edit, I'll go by it from my next step.";

/**
 * The same, while the turn waits on an approval in this chat: its next step is after the answer, and a "yes"
 * typed as a message must not read as one — an approval is answered with /approve or /deny.
 */
export const STEER_ACK_PARKED = "↪ Got it, I'll read that once the approval waiting here is answered: /approve or /deny.";

/**
 * In a room, without the commands: a bare /approve there is not certain to reach the agent that asked, and the
 * approval's own message says how to answer it.
 */
export const STEER_ACK_PARKED_ROOM = "↪ Got it, I'll read that once the approval waiting here is answered.";

/** A person's `tell` to a mission (0.8.10), put in front of its turn as a steer is — not a chat message. */
export function isTell(envelope: Pick<MessageEnvelope, "raw">): boolean {
  return (envelope.raw as { via?: unknown } | null | undefined)?.via === "tell";
}

/**
 * What the words of a `tell` are, for the turn that reads them. The person's are followed, over the goal's details and
 * never as a new goal, which the page holds: said as "how to do the work" and nothing more, a model took a changed
 * detail for a changed result and spent fifteen calls finding out whether to ask (live, 2026-10-30). An agent's own
 * answer is that agent's: called the person's word, what an agent had made of a page it read won over the goal.
 */
function toldHeader(envelope: Pick<MessageEnvelope, "raw" | "senderName">): string {
  const who = envelope.senderName?.trim() || "A person";
  if ((envelope.raw as { byAgent?: unknown }).byAgent) return `${who} answered this mission while you were working. Read it before your next step. ${AN_AGENTS_WORD}`;
  return `${who} told this mission while you were working. Read it before your next step and follow it: it is the word of the person the mission works for, and it wins over the details of the goal. The checks still decide when it is done: if following it would fail them, or it asks for different work altogether, say so with \`mission\` action "ask".`;
}

/** The pictures a `tell` brought, kept already and ready to be shown (`boot/mission-words.ts` `wordsIntoTurn`). */
function toldPictures(envelope: Pick<MessageEnvelope, "raw">): readonly ImageRefPart[] {
  return isTell(envelope) ? ((envelope.raw as { pictures?: readonly ImageRefPart[] }).pictures ?? []) : [];
}

/** Words only: a file or a picture is a message of its own, and is answered as one. */
const wordsOnly = (envelope: MessageEnvelope): boolean =>
  envelope.text.trim().length > 0 && (envelope.attachments?.length ?? 0) === 0;

/** The turn at work in this one-to-one chat that a person's message in words is for — whether or not it reads more. */
function workingFor(turns: Iterable<ActiveTurn>, envelope: MessageEnvelope, isCommand: (text: string) => boolean): ActiveTurn | null {
  if (envelope.chatType !== "dm" || isSystemEvent(envelope) || envelope.senderIsBot) return null;
  // A command is answered at once anyway.
  if (!wordsOnly(envelope) || isCommand(envelope.text)) return null;
  const working = [...turns].filter((turn) => turn.steers && turn.gatewayId === envelope.gatewayId && turn.chatId === envelope.chatId);
  return working.length === 1 ? working[0]! : null;
}

/** Read all it will: `STEER_CAP` messages read or waiting. */
const full = (turn: ActiveTurn): boolean => (turn.steered ?? 0) + turn.steers!.length >= STEER_CAP;

/** Who a turn is for: who sent what it answers, or, for work the daemon took up, who had asked for it (`restart-resume.ts`). */
function startedBy(trigger: MessageEnvelope): unknown {
  return isSystemEvent(trigger) ? (trigger.raw as { for?: unknown } | null | undefined)?.for : trigger.senderId;
}

/** Whether a turn is this person's: the one who sent what it answers. */
const startedIt = (turn: ActiveTurn, senderId: string): boolean => Boolean(senderId) && turn.trigger !== undefined && startedBy(turn.trigger) === senderId;

/**
 * Whether a turn at work reads words from this person: the one who started it, while it reads any more. What the page
 * of a room asks too, to say who can be tagged now (`TurnControl.takesWordsFrom`).
 */
export function readsFrom(turn: ActiveTurn, senderId: string, steer: boolean): boolean {
  return steer && turn.steers !== undefined && !full(turn) && startedIt(turn, senderId);
}

/** The turn this message steers — the one at work in its one-to-one chat — or null for the ordinary way. */
export function steerTarget(turns: Iterable<ActiveTurn>, envelope: MessageEnvelope, isCommand: (text: string) => boolean): ActiveTurn | null {
  const turn = workingFor(turns, envelope, isCommand);
  return turn && !full(turn) ? turn : null;
}

/**
 * That turn once it has read all it will (`STEER_CAP`). The message waits for it to end, as it always did — and its
 * sender is told so once, rather than left in silence for as long as that turn works (`steer-accept.ts`).
 */
export function cappedTarget(turns: Iterable<ActiveTurn>, envelope: MessageEnvelope, isCommand: (text: string) => boolean): ActiveTurn | null {
  const turn = workingFor(turns, envelope, isCommand);
  return turn && full(turn) ? turn : null;
}

/**
 * What becomes of a message for an agent already at work in this chat, asked once routing has said whose it is.
 *
 * - `steer`: read by the turn at its next step. The person who started that turn, in words, addressed to the
 *   agent — in a room anybody else steering it would be answering a question for somebody who did not ask.
 * - `tell`: refused, and the sender is told the agent is busy and with what. Once per person per turn, so a
 *   busy agent does not become a noisy one.
 * - `wait`: kept for when the turn ends. One of our agents handing work over: a person's message that waits behind a
 *   long turn is answered against a conversation that has moved on, and is refused; an agent's hand-over is work
 *   somebody asked for, and refusing it left that work with nobody, the agent that handed it over never woken. And what
 *   the daemon itself sends — a job that ended, an approval answered late, work to go on with, a schedule's message: a
 *   one-to-one chat's queue holds it back until the turn ends, a room's does not, and nobody else would ever hear of it.
 * - `quiet`: refused without a word, as before. A message that did not address the agent — a room with one bot
 *   hands it everything said there, most of it people talking to each other — and one whose sender was already told.
 */
export function whileBusy(
  turn: ActiveTurn | undefined,
  envelope: MessageEnvelope,
  o: {
    /** Named, tagged, or a reply to something it said — not merely overheard. A one-to-one chat always is. */
    addressed: boolean;
    /**
     * Routed to this agent though it named nobody: the room's front desk, or the one agent there that answers what
     * names nobody. What it would have answered were it free.
     */
    routed?: boolean;
    /** A person, not another agent handing over: an agent does not rewrite another one's turn. */
    fromPerson: boolean;
    /** `[queue] steer`. */
    steer: boolean;
    /** From one of our agents, within its chain's budget: a hand-over. */
    handedOver?: boolean;
  },
): "steer" | "tell" | "wait" | "quiet" {
  if (!turn) return "quiet";
  if (isSystemEvent(envelope)) return "wait";
  // The person who started the turn reaches it as they would were it free: in a room whose front desk it is, their
  // follow-up that names nobody was its to answer, and was dropped in silence while it worked, to be sent again once it
  // answered. Anybody else, only by addressing it: theirs is another question, which waits.
  if (!o.addressed && !(o.routed === true && startedIt(turn, envelope.senderId))) return "quiet";
  if (o.handedOver && !o.fromPerson) return "wait";
  if (o.fromPerson && wordsOnly(envelope) && readsFrom(turn, envelope.senderId, o.steer)) return "steer";
  return turn.told?.has(envelope.senderId) ? "quiet" : "tell";
}

/**
 * What the sender is told: who is busy, on what, for how long, and that this message was not taken. Written by
 * the daemon, so it is the same every time and costs no model call.
 *
 * Safe to say in a room, which is what most of this is for:
 *
 * - **The quote wakes nobody.** The router reads `@name` and a leading `name:` in a bot's message the way it
 *   does in a person's, so an `@` in the quoted request would hand the notice to whoever it named — and a
 *   platform's own mention markup would ping them. Both are taken out, and the line never starts with a name.
 * - **It quotes only what was said here.** The turn is this agent's in this chat, and an `ask_agent` turn is
 *   never counted as one, so the request quoted is one this room already saw.
 * - **Not the daemon's own words.** A turn the daemon started — taking up work a restart cut off, a job's
 *   result — would quote "[system] …"; that one says only how long.
 * - **No `/stop`.** It pauses the agent in every chat, not this turn, and is not the advice a stranger in a
 *   room should be handed.
 */
export function busyNotice(
  agent: { id: string; displayName: string },
  turn: ActiveTurn | undefined,
  o: {
    parked: boolean;
    now?: number;
    /** The message was kept and waits for the turn — a one-to-one chat past `STEER_CAP` — rather than refused. */
    queued?: boolean;
  },
): string {
  const started = turn?.trigger;
  const about = started && !isSystemEvent(started) ? requestQuote(started.text, [agent.id, agent.displayName]) : "";
  const since = turn?.startedAt === undefined ? "" : ` (${formatDuration(Math.max(0, Math.round(((o.now ?? Date.now()) - turn.startedAt) / 1000)))} so far)`;
  const waiting = o.parked ? ", and is waiting for an approval here" : "";
  const then = o.queued ? "this message waits for it, and is answered next" : "ask again once it's done";
  return `⏳ ${inert(agent.displayName || agent.id)} is still working${about ? ` on "${about}"` : ""}${since}${waiting}: ${then}.`;
}

/** At most this much of the request, on one line. */
const QUOTE_MAX = 80;

/**
 * The request as a short, inert quote: its address off, nobody's name made into a mention, one line. Also what a turn
 * is told another agent is at work on (`work-now.ts`).
 */
export function requestQuote(text: string, names: readonly string[]): string {
  return clipTrimmed(oneLine(inert(unaddressed(text, ...names))), QUOTE_MAX);
}

/**
 * The words without the agent's name in front. A one-to-one chat needs no address, but the dashboard's and
 * the CLI's connection puts `<agent>: ` before what was typed so a room can route it, and the model read it
 * as part of the message. In a room, the `@nouva` a person addressed it with.
 */
export function unaddressed(text: string, ...names: string[]): string {
  const alternatives = names.filter(Boolean).map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (alternatives.length === 0) return text;
  // `@nouva`, with or without a colon after it, or `nouva:` — never a bare name, which is "Nouva is right".
  const name = `(?:${alternatives.join("|")})`;
  return text.replace(new RegExp(`^\\s*(?:@${name}(?![\\p{L}\\p{N}_-])\\s*[:,]?|${name}\\s*[:,])\\s*`, "iu"), "");
}

/** What a person wrote to one agent, without its name in front, unless that was all there was. */
export const wordsTo = (text: string, ...names: string[]): string => unaddressed(text, ...names).trim() || text.trim();

/**
 * What the model reads: that it came while it worked, from whom, and the words — one user message for them all.
 * `names` are the agent's, taken off the front of each: the buffer keeps a message as it arrived, because one no
 * turn read becomes the agent's next turn as an ordinary message would (`TurnContext.returned`).
 *
 * An edit is a block of its own, after the rest, framed as what it is: a correction of the message the turn is
 * working on when `own` says so — its question, or one it read — or a change to one sent earlier.
 */
export function steerMessage(
  envelopes: readonly MessageEnvelope[],
  names: readonly string[] = [],
  replied: readonly string[] = [],
  own: (messageId: string) => boolean = () => false,
  /** The turn is a coding CLI's, whose own shell no handle reaches, and the tools it holds that use or keep one (`secretsNote`). */
  options: { ownShell?: boolean } & Partial<HandleTools> = {},
): ChatMessage {
  const who = envelopes[0]?.senderName?.trim() || "The person";
  // With what its handles stand for in front, and the message it replies to, as a turn's own question has them
  // (`secretsNote`, `withQuotedContext`): "I mean you yourself", sent as a reply to the progress line, says nothing alone.
  // And after it the dashboard page it was written from, or the folder its editor had open, as a turn's question carries
  // them (`pageNote`, `folderNote`): no turn of its own begins for it, so here is the one place they can be said.
  const words = (envelope: MessageEnvelope) =>
    [secretsNote(envelope.secrets, options), withQuotedContext(envelope, unaddressed(envelope.text, ...names).trim()), pageNote(envelope.page), folderNote(envelope.openFolder)].filter(Boolean).join("\n\n");
  const plain = envelopes.filter((envelope) => !isEdit(envelope) && !isTell(envelope));
  const told = envelopes.filter(isTell).map((envelope) => `[${toldHeader(envelope)}]\n${envelope.text.trim()}`);
  // What the agent already told them (`steer-reply.ts`) — a guess, written in a second or two before this step read the
  // message, so this step goes by their words and corrects it rather than keeping to it. Handed over as "do what you said" (0.8.7, live), a line
  // that read "I mean you yourself" as being about a mission sent the turn to look into a mission nobody asked about.
  // In the header line, which the step the dashboard shows leaves out: it quotes only what the person wrote.
  const answered = replied.length
    ? ` A quick reply went to them in your name before you read this: ${replied.map((line) => `"${line}"`).join(" ")}. ` +
      "It was a guess at what they meant, written in a second or two from the conversation, your last few steps and this message, " +
      "not a promise. Go by their words: if the guess misread them, say so and do what they actually asked."
    : "";
  // A question in it is answered, not only acted on: said as what it may do to the work, "btw, is the artifacts work
  // pushed?" sent to Claude Code mid-turn was looked into — it checked the mission — and its reply never said (live,
  // 2026-10-31).
  const blocks = [
    ...told,
    ...(plain.length > 0
      ? [`[${who} sent this while you were working. Read it before your next step: it may add to, change or stop what you are doing. If it asks you something, answer it in your reply.${answered}]\n${plain.map(words).join("\n\n")}`]
      : []),
    ...envelopes
      .filter(isEdit)
      .map((edit, index) => `[${steerEditHeader(who, edit, own(edit.edit!.of))}${plain.length === 0 && index === 0 ? answered : ""}]\n${words(edit)}`),
  ];
  const text = blocks.join("\n\n");
  // After the words, which name each by its path: a model is shown it, and a coding CLI is handed it or its path.
  const pictures = envelopes.flatMap(toldPictures);
  return { role: "user", content: pictures.length > 0 ? [{ type: "text", text }, ...pictures] : text, timestamp: Date.now() };
}
