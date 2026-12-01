/**
 * Whether a group's unaddressed message may be answered at all — `groups_require_mention` — which of our agents the
 * group named to answer it, and the command a group sets both with, `/mention` (`hooks/builtins/mention.ts`).
 *
 * Three places can say whether a tag is needed, and the nearest wins: the group itself (`room-mention.store.ts`), the
 * connection (`[gateways.<platform>.<name>] groups_require_mention`), the daemon (`[agents] groups_require_mention`).
 * A group with no row of its own is decided exactly as before the row could exist. Only the group names an agent.
 *
 * A room made in the dashboard is not held to the daemon's: that setting is for groups on the chat apps, where every one
 * of our bots gets a copy of everything. A dashboard room has a member list, so the router can answer an untagged
 * message there by it — the orchestrator when it is a member, else a room of one's member, else nobody — and an owner
 * who asked for tags in Telegram groups had their own rooms fall silent. The room's own `/mention` still wins.
 *
 * `/mention` is about the group, not about an agent, and that changes how it has to arrive. Every one of our bots in
 * the group is handed its own copy, and in a room several of them share an untagged message reaches nobody
 * (`answerUnaddressed`, `inbound.ts`) — so the one command that changes the tagging rule would itself need a tag. It
 * is answered before routing instead (`answerGroupCommand`), and once: whichever copy comes first takes it
 * (`firstCopy`). It is answered by the orchestrator, through its own bot, so a group hears one voice whichever bot's
 * copy came first — on a live group `/mention` was answered by Nouva's bot and `/mention off` by Nestor's (0.7.18).
 */

import type { AgentRegistry } from "@nouride/persona";
import type { GlobalConfig, LoadedAgent, MessageEnvelope } from "@nouride/shared";
import type { HookRegistry } from "@/modules/hooks/registry.ts";
import type { GroupMentionHookPort, MentionSource } from "@/modules/hooks/types.ts";
import { isPlatformMention, parseCommand } from "@/modules/hooks/parse.ts";
import { isEdit } from "./edit-rules.ts";
import { isSystemEvent } from "./deps.ts";
import type { RoomsPort } from "@/modules/rooms/rooms.store.ts";
import type { RoomMentionPort } from "./room-mention.store.ts";

interface Sources {
  config: Pick<GlobalConfig, "agents" | "gateways">;
  roomMention?: Pick<RoomMentionPort, "get">;
  /** The rooms made in the dashboard: one of them is not a chat-app group, whatever the daemon says of those. */
  rooms?: Pick<RoomsPort, "get">;
}

/**
 * Does an unaddressed message in this chat need a mention, and who said so.
 *
 * Keyed by the room as the platform sees it — `envelope.gateway` is the platform, not our connection — so every bot in
 * the group reads the same answer. The connection is the one the message arrived on.
 */
export function requireMentionHere(
  sources: Sources,
  envelope: Pick<MessageEnvelope, "gateway" | "gatewayId" | "chatId">,
): { requireMention: boolean; source: MentionSource; answerer?: string } {
  const own = sources.roomMention?.get(envelope.gateway, envelope.chatId);
  if (own) return { requireMention: own.requireMention, source: "group", ...(own.answerer ? { answerer: own.answerer } : {}) };
  const instance = sources.config.gateways.find((gateway) => gateway.id === envelope.gatewayId)?.groupsRequireMention;
  if (instance !== undefined) return { requireMention: instance, source: "gateway" };
  // Keyed by the connection, as the room was made on it: only the dashboard's own makes one.
  if (sources.rooms?.get(envelope.gatewayId, envelope.chatId)) return { requireMention: false, source: "room" };
  return { requireMention: sources.config.agents.groupsRequireMention ?? false, source: "daemon" };
}

/**
 * What `/mention` is handed: the store, the precedence above, who may change it, and the once-per-group claim.
 *
 * `claim` is the pipeline's one-turn-per-message table (`Admission.claim`), keyed here on what every copy of one
 * message shares. Where each bot numbers a message its own way (`idsPerConnection`, a Telegram group) the id differs
 * per copy, so the key is who sent it and when — the platform stamps every copy with the same time.
 */
export function groupMentionHookPort(o: {
  config: Sources["config"];
  store: RoomMentionPort;
  rooms?: Sources["rooms"];
  mayChange: (envelope: MessageEnvelope) => boolean;
  claim: (envelope: MessageEnvelope, key: string) => boolean;
  /** The agents that can answer, and what each is tagged with on a platform: what a name after `/mention` is read against. */
  agents: () => { id: string; name: string }[];
  tags: (platform: MessageEnvelope["gateway"]) => Record<string, string>;
  /** Who answers a message here that tags nobody, as the router routes one (`InboundRouter.untaggedAnswerer`). */
  answers: (envelope: MessageEnvelope) => string | null;
}): GroupMentionHookPort {
  return {
    here: (envelope) => {
      const here = requireMentionHere({ config: o.config, roomMention: o.store, ...(o.rooms ? { rooms: o.rooms } : {}) }, envelope);
      const answers = here.requireMention ? null : o.answers(envelope);
      // The agent the room named and that can no longer answer: said, so the room knows why somebody else does.
      const gone = here.answerer && here.answerer !== answers ? { gone: here.answerer } : {};
      return { requireMention: here.requireMention, source: here.source, answers, ...gone };
    },
    set: (envelope, choice, actor) =>
      choice === null ? o.store.clear(envelope.gateway, envelope.chatId) : (o.store.set(envelope.gateway, envelope.chatId, choice, actor), true),
    agents: (envelope) => {
      const tags = o.tags(envelope.gateway);
      return o.agents().map((agent) => ({ ...agent, ...(tags[agent.id] ? { tag: tags[agent.id]! } : {}) }));
    },
    mayChange: o.mayChange,
    firstCopy: (envelope, command) => {
      const said = envelope.idsPerConnection ? `${envelope.senderId}@${envelope.timestamp}` : envelope.id;
      return o.claim({ ...envelope, id: said }, command);
    },
  };
}

/**
 * Whether a group command was addressed to the bot it arrived on by the bot's name stuck to the command:
 * `/mention@NovelistBot`, which the adapter hands on as `/mention` with `mentionsSelf`. A tag among its arguments is
 * not that: `/mention @NovelistBot` tags that bot too, and is the room given to it, whoever's copy takes it.
 */
function addressedHere(envelope: Pick<MessageEnvelope, "mentionsSelf">, args: readonly string[]): boolean {
  return envelope.mentionsSelf === true && !args.some(isPlatformMention);
}

/**
 * How long another bot's copy of a group command waits, so the orchestrator's own copy is the one that answers. Its
 * bot may not be in the group — nothing says which groups a bot was invited to — so after this the copy that came
 * first answers anyway, through the orchestrator's bot or, where that cannot send here, its own.
 */
const DESK_FIRST_MS = 1_500;

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Answer a command about the group before anyone is routed. True when it was one.
 *
 * Not one: an edit (words, never a command — `edits.ts`), a bot's message, the daemon's own events, and a command
 * still carrying another bot's name (`/mention@otherbot`). Our own bot's name is taken off by the adapter, so a suffix
 * left here is somebody else's — that bot's own copy is the one to answer it.
 *
 * Run as the orchestrator and spoken through its bot where it has one (`Voice.reply`), else as the connection's own
 * agent or the first enabled one: the hook needs an agent to run as, and a group command says nothing about which.
 *
 * But a command addressed to one bot is that bot's to answer (`addressedHere`): `/mention@NovelistBot`, as a platform's
 * command menu writes it in a group, was answered by the orchestrator, through the orchestrator's bot, and the person
 * who had named the novelist's read that as the wrong agent taking over.
 */
export async function answerGroupCommand(
  o: {
    hooks: HookRegistry;
    registry: AgentRegistry;
    config: Pick<GlobalConfig, "gateways" | "daemon">;
    reply: (envelope: MessageEnvelope, text: string, fromAgent: string) => Promise<unknown>;
    /** Whether a connection is up — another bot's copy waits for the orchestrator's only when its bot can answer. */
    connected: (gatewayId: string) => boolean;
    /** Its answer once it was said, for a chat that is read from its records (`chat-queue.ts`). */
    answered?: (envelope: MessageEnvelope, agentId: string, command: string, reply: string) => void;
    /** `DESK_FIRST_MS` unless given (`PipelineDeps.copiesWaitMs`). */
    waitMs?: number;
  },
  envelope: MessageEnvelope,
): Promise<boolean> {
  if (isEdit(envelope) || envelope.senderIsBot || isSystemEvent(envelope)) return false;
  const command = parseCommand(envelope.text);
  if (!command || !o.hooks.aboutTheGroup(command.command, envelope.chatType)) return false;
  if (envelope.text.trim().split(/\s+/)[0]!.includes("@")) return false;
  const named = o.config.daemon.orchestrator;
  const desk = named ? o.registry.enabled().find((candidate) => candidate.config.id === named) : undefined;
  const owner = o.config.gateways.find((gateway) => gateway.id === envelope.gatewayId)?.agent;
  const addressed = addressedHere(envelope, command.args) && owner ? o.registry.get(owner) : undefined;
  if (desk && !addressed) {
    const own = o.config.gateways.find((gateway) => gateway.enabled && gateway.platform === envelope.gateway && gateway.agent === desk.config.id);
    // Another bot's copy: the orchestrator's own goes first, so the claim is its.
    if (own && own.id !== envelope.gatewayId && o.connected(own.id)) await pause(o.waitMs ?? DESK_FIRST_MS);
  }
  const agent: LoadedAgent | undefined = addressed ?? desk ?? (owner ? o.registry.get(owner) : undefined) ?? o.registry.enabled()[0];
  if (!agent) return false;
  const result = await o.hooks.run(command.command, command.args, agent, envelope);
  if (result.reply) {
    await o.reply(envelope, result.reply, agent.config.id);
    o.answered?.(envelope, agent.config.id, envelope.text.trim(), result.reply);
  }
  return true;
}
