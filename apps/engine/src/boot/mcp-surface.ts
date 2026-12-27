/**
 * What the apps a person connected reach over the MCP server (`modules/mcp-server`), over the parts of a running
 * daemon: the pipeline does an app's work for it, as it does a person's.
 */

import { APP_GATEWAY_ID, type GlobalConfig, type LoadedAgent, type Tool } from "@nouride/shared";
import { egressValues, maskAll, type Values } from "@/commons/egress.ts";
import type { ChatEventsPort } from "@/modules/chat-events/chat-events.store.ts";
import type { EventsPort } from "@/modules/events/events.store.ts";
import type { AppGateway } from "@/modules/gateways/app.ts";
import { type AgentWork, AppConversations } from "@/modules/mcp-server/conversations.ts";
import { createSurface, type McpSurface } from "@/modules/mcp-server/surface.ts";
import type { Memory } from "@/modules/memory/index.ts";
import { inboxId, type InboxPort } from "@/modules/pipeline/inbox.store.ts";
import type { Pipeline } from "@/modules/pipeline/index.ts";
import { TurnContext } from "@/modules/pipeline/turn-context.ts";
import { describePeers } from "@/modules/router/agent-mentions.ts";
import type { SessionsPort } from "@/modules/sessions/sessions.store.ts";
import type { ApprovalGate } from "@/modules/tools/approval.ts";
import type { ApprovalReach } from "@/modules/tools/reachability.ts";
import type { TurnsPort } from "@/modules/turns/turns.store.ts";

/** Where an app's messages go in, and what the inbox says became of them: the turn machine's (`boot/turn-machine.ts`). */
export interface AppDoor {
  gateway: AppGateway;
  inbox: InboxPort;
  /** Every credential the daemon knows, for what an app reads to be masked of as what a chat is sent is. */
  knownSecrets: () => Values;
}

export function mcpSurface(deps: {
  config: GlobalConfig;
  registry: { get(id: string): LoadedAgent | undefined };
  memory: Memory;
  builtinTools: ReadonlyMap<string, Tool>;
  apps: AppDoor;
  pipeline: Pick<Pipeline, "agentStatus" | "takesFrom" | "cancelTurn" | "stopBackgroundFor" | "runningHere">;
  sessions: SessionsPort;
  turns: TurnsPort;
  events: EventsPort;
  chatEvents: ChatEventsPort;
  approvals: Pick<ApprovalGate, "pending">;
  reach: Pick<ApprovalReach, "notePoll">;
}): McpSurface {
  const { config, registry, pipeline, apps, chatEvents } = deps;
  const work: AgentWork = {
    status: (agentId) => pipeline.agentStatus(agentId),
    about: (agentId) => describePeers([agentId], (id) => registry.get(id))[agentId] ?? agentId,
    takesFrom: (agentId, senderId) => pipeline.takesFrom(agentId, { gatewayId: APP_GATEWAY_ID, senderId }),
    dispatch: (message) => {
      const { messageId } = apps.gateway.dispatch(message);
      return apps.inbox.find(inboxId(APP_GATEWAY_ID, message.chatId, messageId)) !== null;
    },
    open: (chatId) => apps.inbox.openIn(APP_GATEWAY_ID, chatId),
    newestAt: (chatId) => apps.inbox.newestIn(APP_GATEWAY_ID, chatId),
    dropped: (chatId, since) => chatEvents.forChat(APP_GATEWAY_ID, chatId, 20).filter((event) => event.kind === "dropped" && event.at >= since).at(-1)?.text ?? null,
    stop: (agentId, chatId) => {
      const turn = pipeline.cancelTurn(TurnContext.turnKey(agentId, chatId, APP_GATEWAY_ID));
      const { helpers, asked } = pipeline.stopBackgroundFor(agentId, chatId);
      return turn || helpers > 0 || asked.length > 0;
    },
    background: (agentId, chatId) => pipeline.runningHere(agentId, APP_GATEWAY_ID, chatId).rows.length,
    watched: () => deps.reach.notePoll(),
  };
  return createSurface({
    memory: deps.memory,
    tools: deps.builtinTools,
    agents: registry,
    mask: (value) => maskAll(value, egressValues(apps.knownSecrets())),
    conversations: new AppConversations({
      people: () => config.people,
      agents: registry,
      work,
      sessions: deps.sessions,
      turns: deps.turns,
      events: deps.events,
      approvals: () => deps.approvals.pending(),
      limits: () => ({ messagesPerMinute: config.security.rateLimit.messagesPerMinute, maxWaitSeconds: config.mcpServer.maxWaitSeconds }),
    }),
  });
}
