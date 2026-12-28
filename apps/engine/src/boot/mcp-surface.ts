/**
 * What the apps a person connected reach over the MCP server (`modules/mcp-server`), over the parts of a running
 * daemon: the pipeline does an app's work for it, as it does a person's.
 */

import { type AgentRuntimeStatus, APP_GATEWAY_ID, type LoadedAgent, LOCAL_GATEWAY_ID, type Tool } from "@nouride/shared";
import type { TransientSecrets } from "@nouride/secrets";
import { egressValues, maskAll, pieceMasker, type Values } from "@/commons/egress.ts";
import type { ChatEventsPort } from "@/modules/chat-events/chat-events.store.ts";
import type { EventsPort } from "@/modules/events/events.store.ts";
import type { AppGateway } from "@/modules/gateways/app.ts";
import { appPerson } from "@/modules/mcp-server/app-person.ts";
import { type AgentWork, AppConversations } from "@/modules/mcp-server/conversations.ts";
import { createSurface, type McpSurface } from "@/modules/mcp-server/surface.ts";
import type { McpToken } from "@/modules/mcp-server/tokens.store.ts";
import { WorkDoor } from "@/modules/mcp-server/work-door.ts";
import type { Memory } from "@/modules/memory/index.ts";
import { inboxId, type InboxPort } from "@/modules/pipeline/inbox.store.ts";
import type { Pipeline } from "@/modules/pipeline/index.ts";
import { TurnContext } from "@/modules/pipeline/turn-context.ts";
import { describePeers } from "@/modules/router/agent-mentions.ts";
import type { AppPlace } from "@/modules/tools/app-place.ts";
import type { TurnsPort } from "@/modules/turns/turns.store.ts";
import type { UsersPort } from "@/modules/users/users.store.ts";
import { actorInChat, adminsHere } from "@/modules/web/control/whose.ts";
import { appCalls, type AppCallsDeps } from "./app-calls.ts";
import { appFiles, type AppFilesDeps } from "./app-files.ts";
import { appNews, type AppNewsSources } from "./app-news.ts";
import { appWork, type AppWorkDeps } from "./app-work.ts";

/** Where an app's messages go in, what the inbox says became of them, and what it may hear of: the turn machine's (`boot/turn-machine.ts`). */
export interface AppDoor extends AppNewsSources {
  gateway: AppGateway;
  inbox: InboxPort;
  /** Every credential the daemon knows, for what an app reads to be masked of as what a chat is sent is. */
  knownSecrets: () => Values;
  /** Where a value an app sends for a call of its own is held, beside the credentials people send in chat. */
  held: TransientSecrets;
  /** Where what is made for a person's app is told, and whose it is (`person-chat.ts`). */
  placeFor: (owner: string, app: string) => AppPlace;
}

export interface McpSurfaceDeps extends Omit<AppWorkDeps, "placeFor" | "notTaken" | "pipeline" | "users"> {
  registry: { get(id: string): LoadedAgent | undefined; status(id: string): AgentRuntimeStatus };
  memory: Memory;
  builtinTools: ReadonlyMap<string, Tool>;
  apps: AppDoor;
  pipeline: Pick<Pipeline, "agentStatus" | "takesFrom" | "cancelTurn" | "stopBackgroundFor" | "runningHere" | "chatTypeOf"> & AppCallsDeps["pipeline"];
  settings: AppCallsDeps["settings"];
  uploads: AppFilesDeps["uploads"];
  /** How a file an app names by its address is fetched: a test gives its own. */
  fetching?: AppFilesDeps["fetching"];
  turns: TurnsPort;
  events: EventsPort;
  chatEvents: ChatEventsPort;
  /** The dashboard's accounts, for what an app's person may do. */
  users: Pick<UsersPort, "byId" | "comesIn"> | undefined;
  /** The clock an app's calls in a minute are counted by: a test moves its own. */
  now?: () => number;
}

export function mcpSurface(deps: McpSurfaceDeps): McpSurface {
  const { config, registry, pipeline, apps, chatEvents } = deps;
  const work: AgentWork = {
    status: (agentId) => pipeline.agentStatus(agentId),
    about: (agentId) => describePeers([agentId], (id) => registry.get(id))[agentId] ?? agentId,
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
  /** As they may on the dashboard, where they have an account there; somebody known by a chat alone acts in it as they are. */
  const acts = (token: McpToken): boolean => {
    const account = appPerson(config.people, token)?.id;
    if (!account?.startsWith("web:")) return true;
    return actorInChat({ users: deps.users, ctx: { config } }, { gatewayId: LOCAL_GATEWAY_ID, senderId: account.slice("web:".length) }).acts;
  };
  const people = () => config.people;
  const takesFrom = (agentId: string, senderId: string) => pipeline.takesFrom(agentId, { gatewayId: APP_GATEWAY_ID, senderId });
  const notTaken: AppWorkDeps["notTaken"] = ({ person }, agentId) =>
    takesFrom(agentId, person.id) ? null : `${registry.get(agentId)?.config.displayName || agentId} does not take messages from ${person.name}.`;
  const door = new WorkDoor({
    agents: registry,
    status: work.status,
    off: (agentId) => registry.get(agentId)?.config.enabled !== true || registry.status(agentId) === "error",
    takesFrom,
    messagesPerMinute: () => config.security.rateLimit.messagesPerMinute,
    ...(deps.now ? { now: deps.now } : {}),
  });
  return createSurface({
    happenings: appNews({ events: deps.events, missions: deps.missions, onQuestion: apps.onQuestion, onMission: apps.onMission }),
    acts,
    people,
    isAdmin: ({ person }) => adminsHere(deps.users, config.people).includes(person),
    ...appWork({ ...deps, placeFor: apps.placeFor, notTaken }),
    calls: appCalls({ ...deps, held: apps.held, door, maxWaitSeconds: config.mcpServer.maxWaitSeconds }),
    memory: deps.memory,
    tools: deps.builtinTools,
    agents: registry,
    mask: (value) => maskAll(value, egressValues(apps.knownSecrets())),
    conversations: new AppConversations({
      people,
      agents: registry,
      work,
      sessions: deps.sessions,
      turns: deps.turns,
      events: deps.events,
      approvals: () => deps.approvals.pending(),
      door,
      files: appFiles(deps),
      maxWaitSeconds: () => config.mcpServer.maxWaitSeconds,
      masker: () => pieceMasker(apps.knownSecrets()),
    }),
  });
}
