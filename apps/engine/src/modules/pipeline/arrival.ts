/**
 * What happens when a message arrives, in the order it has to happen — before anything decides who answers.
 *
 * The room's record of it, its files in the conversation's list, what kind of chat it is, the unattended budget
 * starting over; then `admit` and the inbox; then the read receipt, a steer into the turn already running, or the
 * batcher. Each placement fixed a bug, and each says so where it is. `Pipeline.attach` runs it for every message, in
 * one transaction, so a message costs fewer commits. It was the body of `attach()`, which kept the composition root at
 * its budget.
 */

import type { HookRegistry } from "@/modules/hooks/registry.ts";
import type { Gateway, MessageEnvelope } from "@nouride/shared";
import { messageAttachmentRefs } from "@/modules/attachments/chat-attachments.store.ts";
import { isSystemEvent, type PipelineDeps } from "./deps.ts";
import type { Admission } from "./admission.ts";
import type { Batcher } from "./batcher.ts";
import type { ChatTypes } from "./chat-types.ts";
import { type ChatSecrets, strangerTold, tellTaken } from "./chat-secrets.ts";
import { isEdit } from "./edit-rules.ts";
import { arriveEdit, type EditLedger } from "./edits.ts";
import type { InboxDesk } from "./inbox-desk.ts";
import type { RoomMemory } from "./room-memory.ts";
import { quotedOf } from "./quoted.ts";
import { commandIn } from "./command-in.ts";
import { isSideQuestion } from "./side-question.ts";
import { steerOnArrival } from "./steer-accept.ts";
import { keepPersonMessage } from "./archive-said.ts";
import type { TurnContext } from "./turn-context.ts";

/** The collaborators an arrival reaches, handed over by the pipeline that built them. */
export interface ArrivalParts {
  deps: PipelineDeps;
  rooms: RoomMemory;
  chatTypes: ChatTypes;
  admission: Admission;
  inbox: InboxDesk;
  hooks: HookRegistry;
  turnContext: TurnContext;
  batcher: Batcher;
  /** A message not yet taken by a turn — held in the media batcher, or in the queue — that `match` picks. For its edit. */
  waiting: (match: (envelope: MessageEnvelope) => boolean) => MessageEnvelope | undefined;
  /** What recently edited messages say now (`edits.ts`). */
  edits: EditLedger;
  /** The credentials people send, taken out as their messages arrive (`chat-secrets.ts`). Absent, nothing is taken. */
  secrets?: ChatSecrets;
}

let lastCame = 0;
/** When a message came: later than the one before it, though both came in one millisecond. */
const cameNow = (): number => (lastCame = Math.max(Date.now(), lastCame + 1));

/** One message from `gateway`, from arrival to the queue — or to where it stops. */
export function arrive(parts: ArrivalParts, gateway: Gateway, arrived: MessageEnvelope): void {
  // One of the install's own accounts is no person, whatever the platform marked: with two WhatsApp numbers in a group,
  // each is handed the other's messages as a person's, and was asked to pair, or answered as a person with no limit on
  // how often. Known as an agent's, it is held to the rules between agents, and an open agent's words reach nobody.
  // Not where the connection tells the daemon's own sends apart (`Gateway.tellsOwnSends`): what it did not mark was
  // typed by a person on that account's phone, and ignored as a bot's they went unanswered.
  const ours = !arrived.senderIsBot && !isSystemEvent(arrived) && gateway.tellsOwnSends !== true && parts.turnContext.voice.agentForSender(arrived.gateway, arrived.senderId, arrived.senderAlso) !== undefined;
  const envelope = ours ? { ...arrived, senderIsBot: true } : arrived;
  envelope.receivedAt = cameNow();
  // Before anything keeps or reads it — the room's record, the inbox, a steer, a turn — and before the edit's own path,
  // which keeps one as well. The person is told once they are let in (`chat-secrets.ts`).
  const taken = parts.secrets?.take(envelope) ?? [];
  // A person's edit of a message they sent: where that message is decides what it does (`edits.ts`).
  if (isEdit(envelope)) return arriveEdit(parts, gateway, envelope, taken);
  // Before `admit`, and that placement is the feature rather than an oversight — see `observe`.
  parts.rooms.observe(envelope);
  // What the room is called, asked of its platform when not known or a day old — not awaited: no message waits on a name.
  if (envelope.chatType !== "dm" && !isSystemEvent(envelope)) void parts.deps.roomNames?.refresh(gateway, envelope.chatId);
  /**
   * The room's own record of what was said, written before anything decides who answers.
   *
   * That order is the whole point. A message that addresses nobody is still part of the
   * conversation — most messages in a busy room are — and recording it only when an agent runs
   * is what made an untagged message disappear: pending forever in the composer, a stop button
   * that never stopped, and "no turn started" thirty seconds later.
   *
   * Only what *people* say. An agent's reply is a turn, with its steps and its timings, and a
   * second copy here would be two records of one reply that can disagree. `senderIsBot` covers
   * both ways a reply comes back — a platform handing every bot its own copy, and the engine's
   * own echo on a shared connection.
   */
  if (envelope.chatType !== "dm" && !envelope.senderIsBot && !isSystemEvent(envelope)) {
    parts.deps.roomMessages?.record({
      id: envelope.id,
      gatewayId: envelope.gatewayId,
      chatId: envelope.chatId,
      senderId: envelope.senderId,
      ...(envelope.senderName ? { senderName: envelope.senderName } : {}),
      text: envelope.text,
      ...(envelope.attachments?.length
        ? {
            attachments: envelope.attachments.map((attachment) => ({
              name: attachment.filename ?? "file",
              mimeType: attachment.mimeType,
              kind: attachment.type,
            })),
          }
        : {}),
      at: envelope.timestamp,
      ...(envelope.idsPerConnection ? { idsPerConnection: true } : {}),
      ...(envelope.forwarded ? { forwarded: true } : {}),
      quoted: quotedOf(envelope),
    });
    // Memory's archive keeps it on the same terms, and for good: the room log is swept after `session_days`.
    keepPersonMessage(parts.deps, envelope);
  }
  /**
   * The conversation's list of files, written on the same terms as its messages.
   *
   * Metadata only — nothing is fetched here. This is the row that makes a file reachable at
   * all: an untagged message's attachment has no reader, so nothing downstream would ever have
   * touched it, and the platform handle in this envelope is the only way back to the bytes.
   *
   * Every message, including a DM and including an agent's own, because "which files are in
   * this conversation" is not a question about who was addressed. The ref is derived from the
   * message and its conversation, so the copy each connection in a room receives collapses onto one row.
   *
   * Not a side question's: what is sent with `/btw` is no more the conversation's than the question is, on whichever
   * connection a copy of it arrives. The files of a burst it was folded into are taken back out by the side question
   * itself (`side-files.ts`).
   */
  if (envelope.attachments?.length && !isSystemEvent(envelope) && !isSideQuestion(envelope)) {
    const refs = messageAttachmentRefs(envelope, envelope.id, envelope.attachments.length);
    envelope.attachments.forEach((attachment, index) => {
      parts.deps.attachmentIndex?.register({
        ref: refs[index]!,
        gateway: envelope.gateway,
        chatId: envelope.chatId,
        gatewayId: envelope.gatewayId,
        name: attachment.filename ?? attachment.type,
        mimeType: attachment.mimeType,
        kind: attachment.type,
        ...(attachment.size === undefined ? {} : { size: attachment.size }),
        handle: attachment,
        ...(envelope.senderName ? { senderName: envelope.senderName } : {}),
        ...(envelope.fromAgent ? { fromAgent: envelope.fromAgent } : {}),
        at: envelope.timestamp,
      });
    });
  }
  // Same placement, same reason: what kind of room this is does not depend on who said it, and a
  // stranger the daemon is about to ignore still told us truthfully. This is the only place the
  // platform's answer is available, and four other paths need it later — see `chat-types.ts`.
  parts.chatTypes.remember(envelope);
  /**
   * A person spoke, so the unattended budget starts over.
   *
   * Before `admit`, deliberately, and for the same reason the two calls above are: somebody is
   * demonstrably in the conversation. Whether the daemon will *answer* them is a separate
   * question — a rate-limited or unpaired sender is still a human being present, and the ceiling
   * exists to bound work nobody is watching. A bot is nobody watching: where each bot is handed what the
   * others post, one agent's answer lifted the ceiling on another's.
   */
  if (!isSystemEvent(envelope) && !envelope.senderIsBot) {
    parts.admission.resetJobWakeChain(envelope.gatewayId, envelope.chatId);
  }
  // Words that are only said, a line of the daemon's or an asked agent's answer, are the room's, which has them now, and
  // nobody's to answer whatever they tag (`Voice.wroteInbound`). Told here, while this process knows what it sent: kept
  // for after a restart, the line about that restart was a hand-over to the next one, and woke whom it tagged.
  if (parts.turnContext.voice.wroteInbound(envelope)?.said) return;
  if (!parts.admission.admit(envelope)) return;
  // Before anything is kept of them, or a turn asks who they are.
  if (!isSystemEvent(envelope)) parts.deps.learnAccount?.(envelope, parts.admission.strangerOf(envelope) !== undefined);
  tellTaken(parts.deps, gateway, envelope, taken, strangerTold(parts.admission, envelope));
  if (!parts.inbox.intake(envelope)) return;
  // A direct chat's message once its sender is let in, before it is steered into a turn, batched or taken as a command:
  // each is a message of its own there, and a steered one was kept nowhere a later conversation could read.
  if (envelope.chatType === "dm" && !envelope.senderIsBot && !isSystemEvent(envelope)) {
    keepPersonMessage(parts.deps, envelope, parts.deps.config.gateways.find((connection) => connection.id === envelope.gatewayId)?.agent);
  }
  /**
   * Blue ticks, here and not earlier.
   *
   * Only once the sender is admitted and the message is queued for real work. Marking it read
   * on arrival would put a read marker on messages the daemon then drops — telling a stranger
   * in `pair` mode that they were seen by something that is in fact ignoring them.
   *
   * Fire-and-forget: a platform that cannot show read state has no method here at all, and a
   * receipt that fails is not a reason to lose the message.
   */
  void gateway.markRead?.(envelope.chatId, envelope.id).catch(() => {});
  // Read by the turn already at work in this one-to-one chat, at its next step — `steering.ts` — or, past what one
  // turn reads, left to wait for it with its sender told so (`steer-accept.ts`).
  const isCommand = (text: string) => parts.hooks.has(commandIn(envelope, text)?.command ?? "");
  // Not a stranger's on an open agent's connection: each message of theirs is counted where its turn is begun (`open-door.ts`).
  if (parts.deps.config.queue.steer && !parts.admission.strangerOf(envelope) && steerOnArrival(parts.turnContext, envelope, { isCommand, gateway })) return;
  parts.batcher.accept(envelope);
}
