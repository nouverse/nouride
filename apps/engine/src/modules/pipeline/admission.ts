/**
 * Who gets through, how often, and once.
 *
 * Three gates that share nothing but their shape — each answers a yes/no about one inbound message
 * and each owns a bounded table it has to sweep. They are together because that sweeping is the part
 * that goes wrong: every one of these maps has grown without bound at least once, and keeping them in
 * one file is what makes "does this table have a ceiling" a question you can answer by reading it.
 *
 * The gates run at different points on purpose. `admit` is before the queue, `withinRateLimit` and
 * `claim` are after routing — see the notes on each.
 */

import { listedOn } from "@nouride/gateways";
import { createLogger, isAppChat, isOpenAgent, LOCAL_GATEWAY_ID, type LoadedAgent, type MessageEnvelope } from "@nouride/shared";
import type { AccessMode } from "@nouride/shared";
import type { DropReason } from "@nouride/queue";
import { rateLimiter, type RateLimiter } from "@nouride/rate-limit";
import { pairMessage } from "@/modules/access/access.store.ts";
import { pairAlert, pairButtons } from "@/modules/access/pair-asks.ts";
import { canonicalPersonId, idsOf, senderIsAdmin } from "@/modules/people/match.ts";
import type { AgentMentionPolicy } from "@/modules/router/agent-mentions.ts";
import { mentionedAgents } from "@/modules/router/index.ts";
import {
  CLAIM_MAX_ENTRIES,
  CLAIM_TTL_MS,
  DROP_NOTICE_CAP,
  DROP_NOTICE_THROTTLE_MS,
  isSystemEvent,
  type PipelineDeps,
} from "./deps.ts";
import { quotedId } from "./edit-rules.ts";
import { droppedNotice } from "./messages.ts";

const log = createLogger("pipeline.admission");

/** How long another bot's copy of a room's message stands by for the copy of the agent's own bot (`ownCopyFirst`). */
const OWN_COPY_FIRST_MS = 750;

export class Admission {
  /** The per-sender rate limit (§10.1 SPEC), made at its first use from `[security.rate_limit]`. */
  private bySender?: RateLimiter<"sender">;
  /** A sender over that limit is told so once a minute, not once a message (`tellsSlowDown`). */
  private readonly toldSlowDown = rateLimiter([{ by: "sender", limit: 1, window: "1m" }]);
  /** A chat is told a message of theirs was dropped once per `DROP_NOTICE_THROTTLE_MS`. See `noticeDropped`. */
  private readonly dropNotices = rateLimiter([{ by: "chat", limit: 1, window: DROP_NOTICE_THROTTLE_MS }], { maxKeys: DROP_NOTICE_CAP });
  /** A chat is told once a day why somebody whose name the platform keeps back gets no answer there. See `noticeHidden`. */
  private readonly hiddenNotices = rateLimiter([{ by: "chat", limit: 1, window: "24h" }], { maxKeys: DROP_NOTICE_CAP });
  /**
   * Consecutive job wake-ups per conversation, with no person having spoken.
   *
   * The second unattended budget — see `AgentsSection.jobWakeMaxChain`. Kept here rather than on the
   * envelope, unlike the mention hop count, because a wake-up is invented by the daemon and there is
   * no inbound message to carry a number: the chain is a property of the *conversation*, not of a
   * message travelling through it.
   *
   * Bounded like every other map in this file, and cleared wholesale rather than per-entry. A count
   * lost to eviction restarts a chain at 1, which errs toward letting work continue — the right
   * direction for a runaway guard whose job is to catch a loop, not to police a long install.
   */
  private readonly wakeChain = new Map<string, number>();
  /** `noteRouted`: by `sameMessageKey`, the agents a copy addressed by name or reply, and when. */
  private readonly routedTo = new Map<string, { agents: Set<string>; at: number }>();
  /**
   * One turn per real-world message, per agent.
   *
   * A platform hands a channel message to every bot in the room, so with one bot per agent the daemon
   * sees six copies of one message and routes each independently. Where the routing signal is the same
   * everywhere — a name typed in the text, a reply, the orchestrator — all six reach the same
   * conclusion and the agent answers six times. Live, in a thread with one "tes" in it: six replies,
   * all from Nouva.
   *
   * Keyed by the *routed agent* as well as the message, because that is what makes it safe: two
   * connections that reach different conclusions (one was tagged, the others were not) are not in
   * conflict and both may act.
   */
  private readonly claimed = new Map<string, number>();

  constructor(
    private readonly deps: PipelineDeps,
    /** Which of our agents wrote what this message replies to, where one did — the outbound record. */
    private readonly repliedTo: (envelope: MessageEnvelope) => readonly string[] = () => [],
  ) {}

  /** Wake-chain table size, exposed for the same reason. */
  wakeChainEntries(): number {
    return this.wakeChain.size;
  }

  /**
   * Count one job wake-up, and say whether the chain has run out of budget.
   *
   * Called as the wake-up is built, so the position reported to the agent is the one it is in.
   */
  noteJobWake(gatewayId: string, chatId: string): { position: number; limit: number } {
    const key = `${gatewayId}:${chatId}`;
    const position = (this.wakeChain.get(key) ?? 0) + 1;
    if (this.wakeChain.size >= DROP_NOTICE_CAP) this.wakeChain.clear();
    this.wakeChain.set(key, position);
    return { position, limit: this.deps.config.agents.jobWakeMaxChain };
  }

  /**
   * A person said something. The chain starts over.
   *
   * The same rule the mention budget follows, and for the same reason: the ceiling exists to bound
   * work nobody is watching, so somebody watching is exactly what lifts it.
   */
  resetJobWakeChain(gatewayId: string, chatId: string): void {
    this.wakeChain.delete(`${gatewayId}:${chatId}`);
  }

  /**
   * Whether this connection is the one a message is for: a one-to-one chat always, a room when its bot is
   * tagged, its agent is named (WhatsApp reports a tagged bot this way), or what its agent said is replied
   * to. A connection with no agent of its own answers for every agent behind it.
   *
   * Before routing, because a stranger never reaches routing — but the same evidence routing reads.
   */
  addressedHere(envelope: MessageEnvelope): boolean {
    if (envelope.chatType === "dm" || envelope.mentionsSelf) return true;
    const owner = this.deps.config.gateways.find((gateway) => gateway.id === envelope.gatewayId)?.agent;
    const own = owner ? this.deps.registry.get(owner) : undefined;
    if (owner && !own) return false;
    if (mentionedAgents(envelope, own ? [own] : this.deps.registry.enabled()).length > 0) return true;
    const authors = this.repliedTo(envelope);
    return owner === undefined ? authors.length > 0 : authors.includes(owner);
  }

  /**
   * The access mode for a message on this connection: its owner's `[agent] access` when that says
   * `pair`, `allowlist` or `open`, the daemon's otherwise. The owner because admission runs before routing and
   * the connection's configured agent is the only one known here — the one whose Access settings a
   * pairing request answers to. A connection with no owner, or one whose owner follows, takes the global.
   * So `open` is an agent's on the connections it owns, and on no connection several agents share.
   */
  private modeFor(gatewayId: string, global: AccessMode): AccessMode {
    const owner = this.ownerOf(gatewayId);
    const own = owner?.config.access;
    // Switched off, an open agent lets nobody new in: its own switch is what an admin reaches for when its bot is
    // abused, the connection stays up all the same, and a pack that is off is still the connection's owner.
    if (own === "open" && !owner?.config.enabled) return "allowlist";
    return own === "pair" || own === "allowlist" || own === "open" ? own : global;
  }

  private ownerOf(gatewayId: string): LoadedAgent | undefined {
    const owner = this.deps.config.gateways.find((gateway) => gateway.id === gatewayId)?.agent;
    return owner ? this.deps.registry.get(owner) : undefined;
  }

  /**
   * The open agent this sender is let in for, when its being open is the only reason they are: no name on a list, no
   * pairing, no sign-in. Nothing for a sender let in on their own standing, who has here what they have anywhere.
   *
   * Asked after `admit`, by what must hold for a stranger and for nobody else: whose their message is (`inbound.ts`).
   * A bot's message is never one: an agent's own words are routed by the rules between agents, where a reply that tags
   * nobody ends the exchange.
   */
  strangerOf(envelope: MessageEnvelope): LoadedAgent | undefined {
    // Nor is the daemon's own word: a job's result or a turn taken up again arrives on this connection for the agent it
    // names, and taken for a stranger's it was handed to the open agent, with what the job had found.
    if (envelope.senderIsBot || isSystemEvent(envelope)) return undefined;
    const owner = this.ownerOf(envelope.gatewayId);
    return isOpenAgent(owner) && !this.admitsByName(envelope) ? owner : undefined;
  }

  /**
   * Whether a sender may reach the agents at all, checked before anything is queued: the access mode
   * (`pair`, `allowlist` or `open`, per `modeFor`), the static allowlist, and the pairing codes and
   * decisions in the access store.
   *
   * Rate limiting is deliberately *not* here. It used to be, on the reasoning that a limit
   * before the queue avoids spending an LLM call — but a message that no agent would have
   * answered costs nothing to begin with, and counting those had two visible consequences:
   * ordinary group chatter burned a sender's budget so their actual question was refused,
   * and the daemon answered "Please slow down." in channels it was never addressed in.
   * The limit now runs after routing, which is still before any model call.
   */
  admit(envelope: MessageEnvelope): boolean {
    const { access } = this.deps.config.security;

    // The `local` gateway is the operator's own terminal, reached through a token-guarded control
    // API. Making them pair with their own daemon would be theatre.
    if (envelope.gateway === "web") return true;

    /**
     * A bot is never offered a pairing code.
     *
     * Access control is about *people*: a code is something a human reads and forwards to whoever
     * runs the daemon. A bot does neither — so handing one to a bot produces a message that nothing
     * will ever act on, and on a platform that delivers every channel message to every bot, that
     * message is itself a new "unknown sender" for the other connections.
     *
     * That is not theoretical. Six agents shared a Discord channel; one mention of one of them
     * produced a pairing code from each bot present, each of those replies produced three more, and
     * the storm stopped only because a code is issued once per (gateway, sender). Twelve messages
     * for one "hidup?".
     *
     * Let through rather than dropped: whether *our* agent may answer another agent is a question
     * `classifyInbound` already decides, with mention rules and a hop budget. A stranger's bot is
     * dropped there as `foreign_bot`. Neither answer involves pairing.
     */
    if (envelope.senderIsBot) return true;

    const staticAllowlist = this.listed(envelope.gatewayId, access.allowlist);
    const mode = this.modeFor(envelope.gatewayId, access.mode);
    const decision = this.deps.access.check({
      gatewayId: envelope.gatewayId,
      senderId: envelope.senderId,
      ...(envelope.senderName ? { senderName: envelope.senderName } : {}),
      chatId: envelope.chatId,
      mode,
      // A stranger is paired only by the connection they spoke to. The rest of a room's connections are
      // handed the same message and answer it as the allowlist would: no code, no request, no alert.
      ...(mode === "pair" && !this.addressedHere(envelope) ? { quiet: true } : {}),
      // And only there is it kept that they wrote, where nobody but who is let in is answered. An open agent that is off
      // is not such a place: whoever finds a public bot meanwhile would wait on that page for a yes it does not need.
      ...(mode === "allowlist" && this.addressedHere(envelope) && !isOpenAgent(this.ownerOf(envelope.gatewayId)) ? { keep: true } : {}),
      staticAllowlist,
      ...(envelope.senderAlso ? { alsoKnownAs: envelope.senderAlso } : {}),
    });

    if (decision.action === "allow") return true;

    if (decision.action === "pair") {
      log.info("unknown sender given a pairing code", {
        gateway_id: envelope.gatewayId,
        sender: envelope.senderId,
      });
      /**
       * The code goes where they wrote, from the bot they wrote to.
       *
       * A room used to get no code at all. This gate fires once per connection, and a platform hands a
       * channel message to every bot in it, so every bot answered — a wall of codes, for messages that
       * often named no agent at all — and the fix was silence: the request reached the dashboard and
       * the person who asked heard nothing. Only the connection the message is for gets this far now
       * (`addressedHere`), so a room hears one code, quoted under the message that asked.
       */
      // Sent outside the queue on purpose: this message must not consume a turn slot, and it must not
      // be ordered behind work belonging to people who *are* authorized.
      void this.deps.notifier?.toChat(
        { gatewayId: envelope.gatewayId, chatId: envelope.chatId, ...(envelope.chatType === "dm" ? {} : { replyTo: quotedId(envelope) }) },
        pairMessage(decision.code),
      );
      // The operator is told too, so approving does not require watching the agent's chats: with Let in and Ignore
      // under it where their chat carries buttons, and the terminal's command where it does not.
      const who = envelope.senderName ?? envelope.senderId;
      const { code } = decision;
      this.deps.pairAsks?.asking(code, { gatewayId: envelope.gatewayId, senderId: envelope.senderId, name: who });
      void this.deps.notifier?.alertAsk(`pair_request:${envelope.gatewayId}:${envelope.senderId}`, (buttons) => pairAlert(who, envelope.gatewayId, code, buttons), pairButtons(code));
      return false;
    }

    log.debug("sender not admitted", { sender: envelope.senderId, reason: decision.reason });
    return false;
  }

  /**
   * Per-sender rate limit, once we know a message is actually for an agent.
   *
   * Keyed per gateway instance and sender, and the entry is dropped when it empties —
   * otherwise the map keeps a row per person who has ever spoken to the daemon.
   */
  withinRateLimit(envelope: MessageEnvelope): boolean {
    // The daemon's own events — a mission's turn, a job's end, an answered approval, a restart's resume — are not a
    // sender writing: all are `nouride:system` on one connection, so a few at once shared one budget, and one refused
    // here never reached what it was for — a mission stayed `running` for good, a job's report was lost.
    if (isSystemEvent(envelope) || this.operatorWrites(envelope)) return true;
    this.bySender ??= rateLimiter([{ by: "sender", limit: this.deps.config.security.rateLimit.messagesPerMinute, window: "1m" }]);
    const verdict = this.bySender.check({ sender: `${envelope.gatewayId}:${envelope.senderId}` });
    if (!verdict.ok) log.info("sender rate limited", { sender: envelope.senderId, retry_after_ms: verdict.retryAfterMs });
    return verdict.ok;
  }

  /**
   * The operator writing, whom the limit is not for: the dashboard and the control API, one connection reached only
   * behind a login or the control token, and a chat sender People names as the same person as an admin's account. A
   * run of fifty turns sent through the control API had forty refused at ten a minute; a stranger in a chat, and a
   * person whose account is not an admin's, are still held to it.
   *
   * Nor for an app, which is held to the same number before its message is taken (`mcp-server/conversations.ts`), and
   * told so there: refused here, it would wait for an answer that no turn was ever going to write.
   */
  private operatorWrites(envelope: MessageEnvelope): boolean {
    if (envelope.gatewayId === LOCAL_GATEWAY_ID || isAppChat(envelope)) return true;
    return senderIsAdmin(this.deps.config.people, envelope, (id) => this.deps.users?.byId(id)?.role);
  }

  /**
   * Whether a sender past the per-minute limit is told so this time: once a minute. Told for every message, a sender
   * who kept writing had a reply, and a record of it, for each one, where an agent open to everyone answers anybody, and
   * a WhatsApp number that answers many it does not know may be closed for it.
   */
  tellsSlowDown(envelope: MessageEnvelope): boolean {
    return this.toldSlowDown.check({ sender: `${envelope.gatewayId}:${envelope.senderId}` }).ok;
  }

  /** Whether a copy of this message was already claimed for this agent: asked without claiming it. */
  private taken(envelope: MessageEnvelope, agentId: string): boolean {
    const seen = this.claimed.get(claimKey(envelope, agentId));
    return seen !== undefined && Date.now() - seen < CLAIM_TTL_MS;
  }

  /**
   * Before the claim, where every bot has the message under one id: the agent's own bot's copy goes first.
   *
   * The claim lets the first copy through, and the first is any bot's. A conversation is kept by the connection its
   * message came on, so an agent's talk in a room was kept under whichever bot's copy won: one bot's for this message
   * and another's for the next, and never the one its own bot keeps when the agent is tagged. Live on Discord, a room
   * given to Nexa had its untagged message answered in a conversation under Nix's connection.
   *
   * So another bot's copy (`own` false) stands by a moment and goes on only if the message is still nobody's then,
   * which it is where the agent's bot is not in the room: nothing says which rooms a bot was invited to. Where each
   * bot numbers the message its own way the claim collapses nothing, and only the agent's own copy goes on at all.
   */
  async ownCopyFirst(envelope: MessageEnvelope, agentId: string, own: boolean): Promise<void> {
    if (own || envelope.chatType === "dm" || envelope.idsPerConnection || this.taken(envelope, agentId)) return;
    await new Promise<void>((resolve) => setTimeout(resolve, OWN_COPY_FIRST_MS));
  }

  /**
   * Claim this (message, agent) pair, or report that another connection already has it.
   *
   * Synchronous check-and-set: `handle` is async, but this runs to completion in one tick, so two
   * gateway callbacks cannot both win.
   */
  claim(envelope: MessageEnvelope, agentId: string): boolean {
    const now = Date.now();
    const key = claimKey(envelope, agentId);
    if (this.taken(envelope, agentId)) return false;

    this.claimed.set(key, now);
    // Swept opportunistically rather than on a timer: the table only grows while messages arrive, so
    // that is when it is worth walking.
    if (this.claimed.size > CLAIM_MAX_ENTRIES) {
      for (const [otherKey, at] of this.claimed) {
        if (now - at >= CLAIM_TTL_MS) this.claimed.delete(otherKey);
      }
      /**
       * A hard ceiling, not only a sweep. Expiry alone bounded the table by the traffic of one TTL: a burst of
       * messages inside a minute — a busy room, a flood — kept every claim and grew past the cap. Past it, the oldest
       * go: a Map iterates in insertion order. The copies a claim collapses arrive within milliseconds of each other,
       * so the claim given up is one whose copies have long since come.
       */
      for (const otherKey of this.claimed.keys()) {
        if (this.claimed.size <= CLAIM_MAX_ENTRIES) break;
        if (otherKey !== key) this.claimed.delete(otherKey);
      }
    }
    return true;
  }

  /** Claim-table size, so a test can catch it growing without bound. */
  claimEntries(): number {
    return this.claimed.size;
  }

  /**
   * Who a message's copies routed it to by name or by reply — what the front desk stands back for (0.7.26).
   *
   * Telegram tells a bot nothing of a reply to another bot's message: only the bot replied to sees it. So in a group
   * where Nouva is the front desk, a reply to Nix reached Nouva's copy as a message addressed to nobody, and she
   * answered it (2026-10-21). The copy that knows says so here; the front desk waits a moment and looks.
   *
   * Keyed by the message as every copy has it: its id, or — where ids are per connection — its sender and time.
   *
   * Let go by its age as the next one comes, and by number in a burst: no copy asks after a minute. By number alone, a
   * busy day left the table full for as long as the daemon ran.
   */
  noteRouted(envelope: MessageEnvelope, agentId: string): void {
    const key = sameMessageKey(envelope);
    const now = Date.now();
    const agents = new Set(this.routedTo.get(key)?.agents).add(agentId);
    // Taken out first: a key given again keeps its old place in a Map, and the oldest have to be at the front.
    this.routedTo.delete(key);
    this.routedTo.set(key, { agents, at: now });
    for (const [oldest, { at }] of this.routedTo) {
      if (now - at < CLAIM_TTL_MS && this.routedTo.size <= CLAIM_MAX_ENTRIES) break;
      this.routedTo.delete(oldest);
    }
  }

  /** How many routes are remembered, for the same reason as `claimEntries`. */
  routedEntries(): number {
    return this.routedTo.size;
  }

  /** Whether another copy routed this message to an agent other than `desk`, by name or by reply. */
  routedElsewhere(envelope: MessageEnvelope, desk: string): boolean {
    const seen = this.routedTo.get(sameMessageKey(envelope));
    if (!seen || Date.now() - seen.at >= CLAIM_TTL_MS) return false;
    return [...seen.agents].some((agent) => agent !== desk);
  }

  mentionPolicy(): AgentMentionPolicy {
    return {
      enabled: this.deps.config.agents.mentionsEnabled,
      maxHops: this.deps.config.agents.mentionMaxHops,
    };
  }

  /**
   * Whether this sender is let in by name — on an allowlist, paired, or signed in here — rather than through an open door.
   *
   * Asked by `/restart`, which reaches past the conversation it is typed in. Everyone who gets to a hook got
   * through `admit`, and on an `open` connection that says nothing about who they are; nor does a bot's. As
   * if the door were closed to everyone not named: what `allowlist` mode asks, which issues no pairing code.
   */
  admitsByName(envelope: MessageEnvelope): boolean {
    if (envelope.senderIsBot) return false;
    // Signed in to this daemon's own dashboard: an account is a name the daemon checked itself, and no allowlist of
    // a chat app's ids holds it. Without this an admin's `/mention` in a room made in the dashboard was refused.
    if (envelope.senderVerified === true) return true;
    const { gatewayId, senderId, chatId } = envelope;
    const staticAllowlist = this.listed(gatewayId, this.deps.config.security.access.allowlist);
    return this.deps.access.check({ gatewayId, senderId, chatId, mode: "allowlist", staticAllowlist, ...(envelope.senderAlso ? { alsoKnownAs: envelope.senderAlso } : {}) }).action === "allow";
  }

  /**
   * Whether a command typed by this person would be taken, asked without a message of theirs: a press on a button,
   * which anybody in a room can make under a bot's message. Somebody known by name. The only others a door lets in
   * are an open agent's strangers, who have three commands and no more (`open-door.ts`). Asks the door nothing that
   * changes it: no pairing code is made for a press.
   */
  takesCommandsFrom(who: Pick<MessageEnvelope, "gatewayId" | "chatId" | "senderId" | "senderAlso">): boolean {
    return this.admitsByName(who as MessageEnvelope);
  }

  /** Who a list kept in a file names on this connection, as messages there carry them (`listedOn`). */
  private listed(gatewayId: string, entries: readonly string[]): string[] {
    return entries.length === 0 ? [] : listedOn(gatewayId, entries, this.deps.config.gateways.map((one) => one.id));
  }

  /**
   * Agents may narrow the daemon allowlist further (§17.2 item 7), with the spellings the daemon's own list takes
   * (`listedOn`), and by any id of the sender's, as there. Only the bare id matched here, so `telegram:nouva:123` —
   * the spelling to use once a daemon runs bots on several platforms — refused the very person it named.
   *
   * Whoever an app writes for is on the list by any account of theirs, however it is written there: the list says who
   * may use the agent, and the account their connection was made with is not one they ever wrote to it from.
   */
  senderAuthorized(agent: LoadedAgent, envelope: MessageEnvelope): boolean {
    const allowlist = agent.config.senderAllowlist;
    if (allowlist.length === 0) return true;
    // The daemon's own events, for work a person started — a mission's turn, a job's end, an answered approval — are
    // `nouride:system`, on no allowlist: refused here, a mission stayed `running` for good and a job's report was lost.
    if (isSystemEvent(envelope)) return true;
    if (isAppChat(envelope)) {
      const accounts = this.deps.config.people.map(idsOf).find((ids) => ids.includes(envelope.senderId)) ?? [envelope.senderId];
      return accounts.some((account) => {
        const at = account.indexOf(":");
        return allowlist.some((entry) => canonicalPersonId(entry) === account) || this.listed(account.slice(0, at), allowlist).includes(account.slice(at + 1));
      });
    }
    const named = this.listed(envelope.gatewayId, allowlist);
    return [envelope.senderId, ...(envelope.senderAlso ?? [])].some((id) => named.includes(id));
  }

  /**
   * Whether this chat should be told a message of theirs was dropped, and what to say.
   *
   * A drop used to be a `log.warn` and nothing else, so from the sender's side the message simply
   * vanished — no reply, no error, indistinguishable from the agent ignoring them.
   *
   * Throttled per chat, because the failure arrives in batches — twenty messages dropped by one full
   * queue must not become twenty apologies. One notice covers the burst; the rest are in the log.
   *
   * `duplicate` and `shutdown` say nothing: a duplicate is the *same* message the sender already sent,
   * and during shutdown the gateways are already closing, so the notice would fail on its way out.
   *
   * Returns the text rather than sending it. Speaking is the voice's job, and an admission gate that
   * could reach a gateway would be a gate that can start conversations.
   */
  noticeDropped(envelope: MessageEnvelope, reason: DropReason): string | null {
    const text = droppedNotice(reason);
    if (!text) return null;

    return this.dropNotices.check({ chat: `${envelope.gatewayId}:${envelope.chatId}` }).ok ? text : null;
  }

  /**
   * What the chat is told where nobody can say who wrote a message (`MessageEnvelope.senderHidden`), and null where it
   * was told today. By the platform's chat: each of our bots there has a copy, and one of them says it.
   */
  noticeHidden(envelope: MessageEnvelope): string | null {
    if (!envelope.senderHidden) return null;
    return this.hiddenNotices.check({ chat: `${envelope.gateway}:${envelope.chatId}` }).ok ? envelope.senderHidden : null;
  }
}

/**
 * What a claim is kept by. On the platform, not the instance: the instance is exactly what differs between the copies
 * being collapsed. A message id is unique within a platform's chat.
 */
function claimKey(envelope: MessageEnvelope, agentId: string): string {
  return `${envelope.gateway}:${envelope.chatId}:${envelope.id}:${agentId}`;
}

/** One message as all its copies have it: the platform's id, or where each bot numbers it its own way, who and when. */
function sameMessageKey(envelope: MessageEnvelope): string {
  return envelope.idsPerConnection
    ? `${envelope.gateway}:${envelope.chatId}:${envelope.senderId}:${envelope.timestamp}`
    : `${envelope.gateway}:${envelope.chatId}:${envelope.id}`;
}
