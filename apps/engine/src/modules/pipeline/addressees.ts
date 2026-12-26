/**
 * Whom a message is for beyond the one agent routing chose: every agent it names, and each whose words it answers.
 *
 * Widened only by what the person did, a name or a reply. A fallback (`gateway_owner`, `orchestrator`) names one agent
 * by definition, and widening there would answer an unaddressed message several times over.
 */

import { createLogger, type LoadedAgent, type MessageEnvelope } from "@nouride/shared";
import { mentionedAgents } from "@/modules/router/index.ts";
import type { AgentMessageVerdict } from "@/modules/router/agent-mentions.ts";
import { isSystemEvent } from "./deps.ts";
import type { TurnContext } from "./turn-context.ts";

const log = createLogger("pipeline.addressees");

/** An agent the room holds, on a connection that knows who is in it; any agent where nothing knows (`roomAgents`). */
function here(ctx: TurnContext, envelope: MessageEnvelope): (agentId: string) => boolean {
  const members = ctx.roomAgents(envelope);
  return members ? (agentId) => members.includes(agentId) : () => true;
}

/**
 * The agents whose words a person's message answers, and so reaches with no tag (`Voice.replyAuthors`).
 *
 * Not another agent's in a chat with one agent's own bot: another agent's line can be there without that agent being in
 * the conversation, as an ask's progress is, and the bot's owner answers it. Nor one taken out of the room since it
 * said that: it answers there no more, whoever presses Reply under what it once said.
 */
export function repliedAgents(ctx: TurnContext, envelope: MessageEnvelope, verdict: AgentMessageVerdict, owner: string | undefined): string[] {
  if (verdict.kind !== "human") return [];
  const authors = ctx.voice.replyAuthors(envelope, owner).filter(here(ctx, envelope));
  return envelope.chatType === "dm" && owner ? authors.filter((agent) => agent === owner) : authors;
}

/**
 * Which agents this message runs, the one routing chose first.
 *
 * Those it names only where they **share this connection**. An agent with its own bot on this platform is handed its
 * own copy of the message and routes it itself; run from here as well, two connections would race for one turn. Those
 * it answers wherever they are: on a platform that tells every copy of the reply, each runs the one replied to, and the
 * claim keeps it to one turn; where only the replied bot's copy knows, it is that copy that runs it.
 */
export function addressees(ctx: TurnContext, envelope: MessageEnvelope, routed: LoadedAgent, replied: readonly string[]): LoadedAgent[] {
  // The daemon's own events name the one agent they are for in `mentions`, and their text quotes what nobody chose to
  // address — a job's log, its command. An `@name` printed by a job ran that agent too.
  if (isSystemEvent(envelope)) return [routed];
  const enabled = ctx.deps.registry.enabled();
  const answered = enabled.filter((agent) => replied.includes(agent.config.id));
  /**
   * Matched against the room's members, not every agent on the daemon: tagging `@nox` in a room Nox is not in ran Nox.
   * The prompt offers no non-member either, so the only way to write that tag is to know a name the room never
   * mentioned, and it reads as a word in a sentence rather than an address.
   *
   * Never widened by a name in a one-to-one chat, which is one agent's conversation with one person: nobody else is
   * there to be addressed, so a tag in it is something the person said, as routing reads it.
   */
  const reachable = here(ctx, envelope);
  const named = envelope.chatType === "dm" ? [] : mentionedAgents(envelope, enabled.filter((agent) => reachable(agent.config.id)));
  const shared = named.filter((agent) => ctx.voice.voiceGatewayId(agent.config.id, envelope.gatewayId, envelope.chatId) === envelope.gatewayId);
  // The routed agent is always in, whether or not it shares the connection: routing already said this message is for it.
  const targets = [...new Map([routed, ...answered, ...(named.length > 1 ? shared : [])].map((agent) => [agent.config.id, agent])).values()];
  if (targets.length === 1 && named.length > 1) {
    // On a shared connection that should never happen, so it is worth a line rather than a silent narrowing.
    log.debug("several agents addressed, one reachable", { chat_id: envelope.chatId, mentioned: named.map((agent) => agent.config.id), reachable: routed.config.id });
  }
  return targets;
}
