/**
 * Control API — the surface the CLI drives.
 *
 * Guarded by a token generated into `data/.control-token` (0640: the launcher's group reads it) on first boot, which the CLI
 * reads when it runs on the same machine. That replaces the earlier unauthenticated dev
 * endpoint: "local only" is not enforceable when the daemon binds 0.0.0.0 in a container, and an
 * open route that runs tools and spends model budget is not something to leave to a comment.
 *
 * Every route here is an operator action, so every route is audited.
 *
 * This file wires; it does not handle. Each `register*Routes` below owns one domain, and the order
 * they are called in is load-bearing — Hono matches routes in registration order, so a module whose
 * paths are more specific has to run before one that ends in a wildcard segment. The two that
 * actually collide are called out where they are registered.
 */

import { Hono } from "hono";
import type { Principal } from "@/modules/users/auth.ts";
import { controlGuard } from "./guard.ts";
import { marked } from "./marks.ts";
import { packed } from "./packed.ts";
import type { ControlApp, ControlDeps, ControlEnv } from "./types.ts";
import { registerSetupRoutes } from "./routes/setup.ts";
import { registerFileRoutes } from "./routes/files.ts";
import { registerSettingKeyRoutes } from "./routes/setting-keys.ts";
import { registerSkillRootRoutes } from "./routes/skill-roots.ts";
import { registerFolderRoutes } from "./routes/folders.ts";
import { registerMachineGroupRoutes } from "./routes/machine-groups.ts";
import { registerDiagnosticRoutes } from "./routes/diagnostics.ts";
import { registerLogRoutes } from "./routes/logs.ts";
import { registerSystemRoutes } from "./routes/system.ts";
import { registerConversationRoutes } from "./routes/conversations.ts";
import { registerConversationNameRoutes } from "./routes/conversation-name.ts";
import { registerConversationPinRoutes } from "./routes/conversation-pins.ts";
import { registerChatListRoutes } from "./routes/chat-list.ts";
import { registerChatRoutes } from "./routes/chat.ts";
import { registerChatChoiceRoutes } from "./routes/chat-choices.ts";
import { registerChatOpenRoute } from "./routes/chat-open.ts";
import { registerNotesRoutes } from "./routes/notes.ts";
import { registerMissionRoutes } from "./routes/missions.ts";
import { registerRoomTopicRoutes } from "./routes/room-topics.ts";
import { registerRoomRoutes } from "./routes/rooms.ts";
import { registerAuthRoutes, signInLimits } from "./routes/auth.ts";
import { registerDeviceRoutes } from "./routes/devices.ts";
import { registerGatewayRoutes } from "./routes/gateways.ts";
import { registerGatewayProfileRoutes } from "./routes/gateway-profile.ts";
import { registerProviderRoutes } from "./routes/providers.ts";
import { registerSecretRoutes } from "./routes/secrets.ts";
import { registerUserRoutes } from "./routes/users.ts";
import { registerApprovalRoutes } from "./routes/approvals.ts";
import { registerAccessRoutes } from "./routes/access.ts";
import { registerPolicyRoutes } from "./routes/policy.ts";
import { registerJobQuietRoutes } from "./routes/job-quiet.ts";
import { registerQuietHoursRoutes } from "./routes/quiet-hours.ts";
import { registerMissionSettingsRoutes } from "./routes/mission-settings.ts";
import { registerTierRoutes } from "./routes/tiers.ts";
import { registerDelegateRoutes } from "./routes/delegate.ts";
import { registerMentionRoutes } from "./routes/mentions.ts";
import { registerLiveEditRoutes } from "./routes/live-edits.ts";
import { registerSteeringRoutes } from "./routes/steering.ts";
import { registerWebSearchRoutes } from "./routes/web-search.ts";
import { registerPeopleRoutes } from "./routes/people.ts";
import { registerGroupRoutes } from "./routes/groups.ts";
import { registerKnownChatRoutes } from "./routes/known-chats.ts";
import { registerJobRoutes } from "./routes/jobs.ts";
import { registerCronRoutes } from "./routes/cron.ts";
import { registerSignInRoutes } from "./routes/sign-ins.ts";
import { registerWebhookRoutes } from "./routes/webhooks.ts";
import { registerAutomationRoutes } from "./routes/automations.ts";
import { registerDraftRoutes } from "./routes/drafts.ts";
import { registerSkillHubRoutes } from "./routes/skills-hub.ts";
import { registerMcpCatalogRoutes } from "./routes/mcp-catalog.ts";
import { registerMcpOAuthRoutes } from "./routes/mcp-oauth.ts";
import { registerMcpRoutes } from "./routes/mcp.ts";
import { registerMcpHeaderRoutes } from "./routes/mcp-headers.ts";
import { registerSkillRoutes } from "./routes/skills.ts";
import { registerMemoryRoutes } from "./routes/memory.ts";
import { registerMemoryDocumentRoutes } from "./routes/memory-documents.ts";
import { registerMemoryProposalRoutes } from "./routes/memory-proposals.ts";
import { registerMemoryTagRoutes } from "./routes/memory-tags.ts";
import { registerKnowledgeRoutes } from "./routes/knowledge.ts";
import { registerKnowledgeWaitingRoutes } from "./routes/knowledge-waiting.ts";
import { registerTurnRoutes } from "./routes/turns.ts";
import { registerPreviewRoutes } from "./routes/preview.ts";
import { registerArtifactRoutes } from "./routes/artifacts.ts";
import { registerArtifactAgentRoutes } from "./routes/artifact-agent.ts";
import { registerArtifactTextRoutes } from "./routes/artifact-text.ts";
import { registerArtifactSourcesRoutes } from "./routes/artifact-sources.ts";
import { registerArtifactShareRoutes } from "./routes/artifact-shares.ts";
import { registerActiveArtifactRoutes } from "./routes/active-artifact.ts";
import { registerEventRoutes } from "./routes/events.ts";
import { registerMcpServerRoutes } from "./routes/mcp-server.ts";
import { registerLlmGatewayRoutes } from "./routes/llm-gateway.ts";
import { registerAgentIdentityRoutes } from "./routes/agent-identity.ts";
import { registerAgentPinRoutes } from "./routes/agent-pins.ts";
import { registerAgentRoutes } from "./routes/agents.ts";
import { registerAgentDeleteRoutes } from "./routes/agent-delete.ts";
import { registerTransferRoutes } from "./routes/transfer.ts";
import { registerAgentToolRoutes } from "./routes/agent-tools.ts";
import { registerAgentPublicRoutes } from "./routes/agent-public.ts";
import { registerCliJobRoutes } from "./routes/cli-jobs.ts";
import { registerExternalAgentRoutes } from "./routes/external-agents.ts";
import { registerAgentCliLimitsRoute } from "./routes/agent-cli-limits.ts";
import { registerAnsweredByRoutes } from "./routes/answered-by.ts";
import { registerUpdateRoutes } from "./routes/update.ts";
import { registerHeapRoutes } from "./routes/heap.ts";
import { registerApplianceRoutes } from "./routes/appliance.ts";
import { registerLicenseRoutes } from "./routes/license.ts";

export { ensureControlToken } from "./token.ts";
export type { ControlDeps } from "./types.ts";

export function mountControlRoutes(app: Hono, deps: ControlDeps): void {
  const control: ControlApp = new Hono<{
    Variables: { principal: Principal };
    Bindings: ControlEnv;
  }>();

  control.use("*", packed);
  control.use("*", marked);
  control.use("*", controlGuard(deps));

  registerSetupRoutes(control, deps);
  // `/llm-gateway` — the switch the setup wizard and the LLM Gateway page turn; its own prefix.
  registerLlmGatewayRoutes(control, deps);
  // Before `registerAgentRoutes`: `/agents/:id/files` has to be matched before that module's
  // catch-all `POST /agents/:id/:action`.
  registerFileRoutes(control, deps);
  // `/config/settings`: one setting by its key, beside the whole file the module above serves.
  registerSettingKeyRoutes(control, deps);
  // Before it too: `POST /agents/:id/skill-roots` is three segments.
  registerSkillRootRoutes(control, deps);
  // And `POST /agents/:id/folders`, for the same reason.
  registerFolderRoutes(control, deps);
  // And `POST /agents/:id/machine-groups`.
  registerMachineGroupRoutes(control, deps);
  registerDiagnosticRoutes(control, deps);
  registerLogRoutes(control, deps);
  registerSystemRoutes(control, deps);
  registerConversationRoutes(control, deps);
  registerConversationNameRoutes(control, deps);
  registerConversationPinRoutes(control, deps);
  registerChatListRoutes(control, deps);
  registerChatRoutes(control, deps);
  registerChatChoiceRoutes(control, deps);
  // `/chat/open` asks the routes around it, by this same app.
  registerChatOpenRoute(control, deps);
  registerNotesRoutes(control, deps);
  registerMissionRoutes(control, deps);
  registerRoomRoutes(control, deps);
  registerRoomTopicRoutes(control, deps);
  // A device token's trade spends the password's allowance per address: a guessed token is a guessed password.
  const limits = signInLimits();
  registerAuthRoutes(control, deps, limits);
  registerDeviceRoutes(control, deps, limits);
  registerGatewayRoutes(control, deps);
  registerGatewayProfileRoutes(control, deps);
  registerProviderRoutes(control, deps);
  registerSecretRoutes(control, deps);
  registerSignInRoutes(control, deps);
  registerUserRoutes(control, deps);
  registerApprovalRoutes(control, deps);
  registerAccessRoutes(control, deps);
  registerPolicyRoutes(control, deps);
  registerJobQuietRoutes(control, deps);
  registerQuietHoursRoutes(control, deps);
  registerMissionSettingsRoutes(control, deps);
  // Before `registerAgentRoutes`, whose `/agents/:id/:action` would claim `/agents/:id/tiers`.
  registerTierRoutes(control, deps);
  // Before the agent module, for its `/agents/:id/delegate` — the agent module ends in `POST /agents/:id/:action`.
  registerDelegateRoutes(control, deps);
  registerMentionRoutes(control, deps);
  registerSteeringRoutes(control, deps);
  registerLiveEditRoutes(control, deps);
  registerWebSearchRoutes(control, deps);
  registerPeopleRoutes(control, deps);
  registerGroupRoutes(control, deps);
  registerKnownChatRoutes(control, deps);
  registerJobRoutes(control, deps);
  registerCronRoutes(control, deps);
  registerWebhookRoutes(control, deps);
  registerAutomationRoutes(control, deps);
  // `/update*` — its own prefix, and registered before the agent module for the rule this file
  // keeps rather than for a collision that exists today.
  registerUpdateRoutes(control, deps);
  // `/heap*` — the daemon's own memory by kind; admin only, for `nouride doctor --heap`.
  registerHeapRoutes(control, deps);
  // `/appliance/*` — forwarded to the Device-only plugin; its own prefix, before the agent module.
  registerApplianceRoutes(control, deps);
  // `/license*` — the license this Nouride holds, and taking one; its own prefix too.
  registerLicenseRoutes(control, deps);
  // Last, because it ends in `POST /agents/:id/:action`.
  // `/skills/drafts*` before `/skills/:name/source`, for the same reason: the two do not collide
  // today, and specific-before-generic is the rule rather than the current segment counts.
  registerDraftRoutes(control, deps);
  registerSkillHubRoutes(control, deps);
  registerMcpCatalogRoutes(control, deps);
  // `/agents/:id/mcp/:server/oauth*` and `/mcp/oauth/finish` — before the agent module, specific paths first.
  registerMcpOAuthRoutes(control, deps);
  // Before the agent routes: `POST /agents/:id/mcp` would otherwise be their `/agents/:id/:action`.
  registerMcpRoutes(control, deps);
  registerMcpHeaderRoutes(control, deps);
  // `/skills*` — the pool-wide view. Registered before the agent module, which owns the per-agent
  // `/agents/:id/skills`: different prefixes, so nothing collides today, and specific-first is the
  // rule this file keeps rather than something to rediscover.
  registerSkillRoutes(control, deps);
  // `/memories*` — its own prefix, so nothing here collides. Before the agent module for the same
  // reason everything else is: specific paths first, as a rule rather than as a fact about today's
  // segment counts.
  registerMemoryRoutes(control, deps);
  registerMemoryDocumentRoutes(control, deps);
  registerMemoryProposalRoutes(control, deps);
  registerMemoryTagRoutes(control, deps);
  // `/knowledge*` — the knowledge base (0.8.20): its own prefix.
  registerKnowledgeRoutes(control, deps);
  registerKnowledgeWaitingRoutes(control, deps);
  registerTurnRoutes(control, deps);
  // `/preview/*`: a page an agent wrote, under a policy of its own (`web/server.ts`).
  registerPreviewRoutes(control, deps);
  registerArtifactRoutes(control, deps);
  registerArtifactAgentRoutes(control, deps);
  registerArtifactTextRoutes(control, deps);
  registerArtifactSourcesRoutes(control, deps);
  registerArtifactShareRoutes(control, deps);
  registerActiveArtifactRoutes(control, deps);
  registerEventRoutes(control, deps);
  registerMcpServerRoutes(control, deps);
  // Before the agent module: its `/agents/:id/:action` would take `tools` and `default` as actions.
  registerAgentDeleteRoutes(control, deps);
  registerTransferRoutes(control, deps);
  registerAgentToolRoutes(control, deps);
  // Before `registerAgentRoutes` too: `/agents/:id/public` is not one of its actions.
  registerAgentPublicRoutes(control, deps);
  registerExternalAgentRoutes(control, deps);
  registerAgentCliLimitsRoute(control, deps);
  registerAnsweredByRoutes(control, deps);
  registerCliJobRoutes(control, deps);
  // Before `registerAgentRoutes` as well: `name` and `headline` are not actions of an agent.
  registerAgentIdentityRoutes(control, deps);
  registerAgentPinRoutes(control, deps);
  registerAgentRoutes(control, deps);

  app.route("/api/control", control);
}
