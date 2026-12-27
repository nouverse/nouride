/**
 * The queue a chat's messages wait in — the part of the pipeline what arrives from the gateways goes through: what a
 * message is keyed and deduplicated by, which ones go ahead of the line, how many turns run at once, what is done with
 * a message when its turn comes, and what a dropped one leaves behind.
 */

import { KeyedQueue } from "@nouride/queue";
import { createLogger, LOCAL_GATEWAY_ID, sessionIdFor, type MessageEnvelope } from "@nouride/shared";
import type { HookRegistry } from "@/modules/hooks/registry.ts";
import { commandIn } from "./command-in.ts";
import type { PipelineDeps } from "./deps.ts";
import type { Admission } from "./admission.ts";
import type { Voice } from "./voice.ts";
import type { TurnContext } from "./turn-context.ts";
import type { InboxDesk } from "./inbox-desk.ts";
import type { InboundRouter } from "./inbound.ts";
import { commandForAnotherBot } from "./command-for-another.ts";
import { jobsOfCompletionWake } from "./job-wakes.ts";
import { answerGroupCommand } from "./room-mention.ts";
import { conversationSlots, strangerSlots } from "./fair-share.ts";
import { strangerCommand } from "./open-door.ts";
import { keepAgentWords } from "./archive-said.ts";
import { turnSource } from "@/modules/memory/index.ts";
import { isMissionChat } from "@/modules/missions/gateway.ts";

const log = createLogger("pipeline");

export function chatQueue(parts: {
  deps: Pick<PipelineDeps, "config" | "rooms" | "registry" | "gateways" | "jobWakes" | "chatEvents" | "turns" | "copiesWaitMs" | "memory" | "shaper">;
  hooks: HookRegistry;
  turnContext: Pick<TurnContext, "returned" | "holds" | "asleep" | "goingOn">;
  inbound: Pick<InboundRouter, "handle">;
  admission: Pick<Admission, "noticeDropped" | "strangerOf">;
  voice: Pick<Voice, "reply">;
  /** The inbox, built after the queue it puts messages back into — read when a message is taken or dropped. */
  inbox: () => Pick<InboxDesk, "track" | "dropped">;
  /** The daemon's own word that is no longer so by the time its turn comes (`WakeUps.outdated`). */
  outdated: (envelope: MessageEnvelope) => boolean;
  /** Has the daemon's own word say how things stand as its turn comes (`WakeUps.asOfNow`). */
  asOfNow: (envelope: MessageEnvelope) => void;
}): KeyedQueue<MessageEnvelope> {
  const { deps, hooks, turnContext, inbound, admission, voice } = parts;
  const groupCommand = {
    hooks,
    registry: deps.registry,
    config: deps.config,
    reply: (to: MessageEnvelope, text: string, fromAgent: string) => voice.reply(to, text, fromAgent),
    connected: (gatewayId: string) => deps.gateways.get(gatewayId)?.status === "connected",
    ...(deps.copiesWaitMs === undefined ? {} : { waitMs: deps.copiesWaitMs }),
    /**
     * Written down like a turn in a room made in the dashboard, as a command an agent answers is (`inbound.ts`). Such
     * a room is read from its records, and this answer was in none: `/mention` typed there changed who answers and
     * said nothing anybody could read. A group on a chat app has the message its bot sent.
     */
    answered: (to: MessageEnvelope, agentId: string, command: string, reply: string) => {
      if (!deps.rooms?.get(to.gatewayId, to.chatId)) return;
      const noted = deps.turns?.note({ sessionId: sessionIdFor({ agentId, gatewayId: to.gatewayId, chatId: to.chatId }), agentId, gatewayId: to.gatewayId, chatId: to.chatId, messageId: to.id, senderId: to.senderId, prompt: command, reply });
      if (noted) keepAgentWords(deps, to, agentId, reply, turnSource(noted, "note"));
    },
  };
  /** What tags each of our bots on a platform, by connection, as each connection says it now. */
  const botTags = (platform: MessageEnvelope["gateway"]): Record<string, string> =>
    Object.fromEntries(
      deps.config.gateways
        .filter((instance) => instance.enabled && instance.platform === platform)
        .flatMap((instance) => {
          const tag = deps.gateways.get(instance.id)?.selfMention;
          return tag ? [[instance.id, tag] as const] : [];
        }),
    );
  /** For a room made in the dashboard that was deleted while this waited: answered, it began the room's conversation again, where nobody reads it. */
  const roomGone = ({ gatewayId, chatId, chatType }: MessageEnvelope): boolean =>
    deps.rooms !== undefined && gatewayId === LOCAL_GATEWAY_ID && chatType !== "dm" && !deps.rooms.get(gatewayId, chatId);
  return new KeyedQueue<MessageEnvelope>({
    // Sequential per (agent-bearing chat), parallel across chats. The key deliberately
    // excludes the agent: two agents in one chat still take turns, because they are
    // talking to the same person.
    key: (envelope) => `${envelope.gatewayId}:${envelope.chatId}`,
    // Not a message a turn handed back unread: in a room it came through here a moment ago (`TurnContext.returned`).
    dedupId: (envelope) => (turnContext.returned.has(envelope) ? null : `${envelope.gatewayId}:${envelope.chatId}:${envelope.id}`),
    // Slash commands answer immediately, outside the ordering.
    //
    // They were parsed inside this queue's handler, which made `/approve` useless for the one thing
    // it exists for: the turn waiting on that approval holds this conversation's key, so the answer
    // queued behind the question and neither could move until the approval timed out five minutes
    // later. Seen live on Telegram — three `/approve` messages, no reply to any of them.
    //
    // Deliberately narrow: only text that *already* starts with `/` and names a hook we have. A
    // group message like "nouva: /approve" still queues, because deciding otherwise needs the routed
    // agent and getting it wrong would run two turns at once in one chat — which loses messages.
    // What one does to the conversation, the turn at work in it is told (`ActiveTurn.base`), so it is safe beside one.
    urgent: (envelope) => {
      const command = commandIn(envelope);
      if (command === null || !hooks.has(command.command)) return false;
      // Not a stranger's command the model answers (`/start`, the opening of a chat): that is a turn, and waits its turn
      // within the strangers' share. Fifty new visitors' `/start`s ran at once, past the share and the ceiling both.
      return !(admission.strangerOf(envelope) && strangerCommand(command.command, envelope.chatType !== "dm")?.handled === false);
    },
    /**
     * One turn at a time in a one-to-one chat; several in a room.
     *
     * The key is the *chat*, and for a DM that is the right unit: two turns at once means one agent
     * answering two things simultaneously, interleaving writes to one session.
     *
     * A room's conversations are per agent — each member has its own session — so serialising the
     * chat makes every member wait for whichever one was asked first. Asked to compare two models,
     * Nouva ran for a minute and a message to Nero sat behind it doing nothing, in a room whose
     * whole point is that the other agents are free.
     *
     * The global ceiling (`maxConcurrentTurns`) still bounds the spend, which is what it is for —
     * the per-key cap looks like it is doing that job and is not. A room's share of it is its agents, at
     * most half the ceiling, so one room cannot take every slot (`fair-share.ts`).
     */
    maxConcurrentPerKey: (envelope) => conversationSlots(envelope, deps),
    maxConcurrentTotal: deps.config.queue.maxConcurrentTurns,
    // A mission takes turn after turn for hours, and `[missions]` bounds how many work at once. Counted here as well, as
    // many of them as there are slots left every person who wrote waiting for one of their turns to end.
    beside: isMissionChat,
    // Strangers let in only by an open agent hold half the ceiling together, whoever they are (`fair-share.ts`).
    share: (envelope) => (admission.strangerOf(envelope) ? { name: "strangers", most: strangerSlots(deps.config.queue.maxConcurrentTurns) } : null),
    maxQueueDepth: deps.config.queue.maxQueueDepth,
    // For a slot under the ceiling alone: a turn goes on for as long as it takes steps, and what waited behind it in its
    // own chat is answered still.
    queueTimeoutMs: deps.config.queue.queueTimeoutMs,
    /**
     * The inbox follows the message through: taken by a turn, then handled — however it was handled. A
     * message whose turn the daemon could not finish is closed with its work kept and its person told,
     * which is handled too: it must not be answered again from the inbox after a restart.
     */
    handler: async (envelope) => {
      // Its agent's word on a mission that has gone on since, or on a job that has: nothing to say, and no turn for it.
      if (deps.shaper?.stillDue(envelope) === false || parts.outdated(envelope)) return;
      parts.asOfNow(envelope);
      // Taken from the queue: a finished job's result is now in front of its agent (`069_baseline.sql`).
      const jobs = jobsOfCompletionWake(envelope);
      for (const job of jobs) deps.jobWakes?.markWoken(job, Date.now());
      // A command about the group (`/mention`) before routing: untagged in a shared room, routing would answer nobody.
      await parts.inbox().track(envelope, async () => {
        if (roomGone(envelope)) return log.info("not answered: its room was deleted while it waited", { chat_id: envelope.chatId });
        // A command for another of our bots, by the tag in front of it: that bot's own copy answers it.
        if (commandForAnotherBot({ hooks, tags: botTags }, envelope)) return;
        // Not a stranger's on an open agent's connection: a command of theirs is held to their three (`open-door.ts`).
        if (admission.strangerOf(envelope) || !(await answerGroupCommand(groupCommand, envelope))) await inbound.handle(envelope);
      });
      // Kept for when its agent is free, or awake: in front of nobody yet, so a restart before then still owes it.
      if (jobs.length > 0 && (turnContext.holds(envelope) || turnContext.asleep.holds(envelope))) for (const job of jobs) deps.jobWakes?.stillOwed(job);
    },
    onDropped: (envelope, reason) => {
      // A shutdown keeps what was waiting: it stays in the inbox and is answered after the restart.
      if (parts.inbox().dropped(envelope, reason)) return;
      turnContext.goingOn.dropped(envelope.id);
      log.warn("message dropped", {
        chat_id: envelope.chatId,
        gateway: envelope.gatewayId,
        reason,
      });
      const notice = admission.noticeDropped(envelope, reason);
      if (notice) {
        void voice.reply(envelope, notice).catch((err: unknown) =>
          log.error("drop notice failed", { chat_id: envelope.chatId, error: String(err) }),
        );
      }
      /**
       * Recorded whether or not a notice was sent, and that difference is the point.
       *
       * `noticeDropped` throttles to one notice per chat per minute, because a full queue drops
       * many messages at once and an apology per message would itself be the flood. Every drop
       * still happened, though, and "my message never got an answer" is the question this table
       * can now answer — the throttled ones are exactly the ones nothing told anybody about.
       *
       * `ui`: the message was never routed, so no agent was ever told about it, and putting it in
       * an agent's context would describe a conversation it did not have.
       */
      deps.chatEvents?.record({
        gatewayId: envelope.gatewayId,
        chatId: envelope.chatId,
        audience: "ui",
        kind: "dropped",
        text: notice ?? dropSentence(reason),
        ...(envelope.senderId ? { actor: envelope.senderId } : {}),
        details: { reason, messageId: envelope.id, throttled: !notice },
      });
    },
  });
}

/**
 * What to record for a drop the chat was never told about.
 *
 * `noticeDropped` returns nothing once it has apologised for this chat in the last minute, and the
 * drops it stays quiet about are the ones most worth a row: a burst is when messages go missing
 * fastest and when the chat is told least. Written from the reason rather than reusing the chat
 * wording, which is addressed to the sender and reads oddly as a record.
 */
function dropSentence(reason: string): string {
  switch (reason) {
    case "queue_full":
      return "A message was dropped: this conversation had too many waiting to be answered.";
    case "timeout":
      return "A message was dropped: it waited for a free slot longer than the timeout allows.";
    case "duplicate":
      return "A duplicate copy of a message was ignored.";
    case "shutdown":
      return "A message was dropped: the daemon was shutting down.";
    default:
      return `A message was dropped (${reason}).`;
  }
}
