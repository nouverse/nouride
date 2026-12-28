/**
 * One tool call a connected app makes by itself, as one of its person's agents (`mcp-server/direct-tools.ts`): a
 * command, Nouride's own command line, a value kept as a secret. No model decides on it and no turn is around it, so it
 * leaves nothing in a conversation.
 *
 * In everything else it is that agent's call. The agent's own toolset has the tool, or there is nothing to call; the
 * executor's own `ToolCaller` makes it, so the gate, the approval level, the fixed list and the audit row are the ones
 * any call of the agent meets; and what needs a yes is asked of the app's person, in a chat of theirs. What the app
 * sends is outside content, as a webhook's payload is, and the call says which app made it (`ToolContext.app`).
 */

import { dirname, join } from "@nouride/runtime";
import { APP_GATEWAY_ID, type LoadedAgent, newId, sessionIdFor, type ToolContext, type ToolResult } from "@nouride/shared";
import { resultCharsFor } from "@/modules/llm/spill.ts";
import { ToolCaller } from "@/modules/llm/executor/tool-caller.ts";
import { MAX_TOOL_RESULT_TOKENS } from "@/modules/llm/executor/types.ts";
import { sharedToolsKeeper } from "@/modules/toolchain/shared-tools.ts";
import { resolveToolset } from "@/modules/tools/registry.ts";
import type { TurnContext } from "./turn-context.ts";

export interface DirectCall {
  agent: LoadedAgent;
  /** Where it is made: that connection's own place, for that person (`gateways/app.ts` `directChat`). */
  chatId: string;
  person: { id: string; name: string };
  app: NonNullable<ToolContext["app"]>;
  tool: "exec" | "nouride" | "secret_save";
  args: Record<string, unknown>;
  /** The longest it waits for its person's yes. */
  approvalWaitMs: number;
  signal: AbortSignal;
  /** Told while it is under way: that it waits for that yes, and the lines it prints. */
  heard?: (what: "waiting" | "output", line: string) => void;
}

export interface DirectAnswer {
  result: ToolResult;
  /** The question it was left waiting on: the same call made again takes the answer, or waits for it again. */
  leftOpen: string | null;
}

const toolsetOf = (ctx: TurnContext, agent: LoadedAgent) => resolveToolset(agent, ctx.tools, ctx.deps.config.security, ctx.toolsetDeps());

/** Whether an agent has that tool, so that a call can be made as it. */
export function agentHas(ctx: TurnContext, agentId: string, tool: DirectCall["tool"]): boolean {
  const agent = ctx.deps.registry.get(agentId);
  return agent !== undefined && toolsetOf(ctx, agent).get(tool) !== undefined;
}

/** The call made and what it gave, or null where the agent does not have that tool. */
export async function directCall(ctx: TurnContext, call: DirectCall): Promise<DirectAnswer | null> {
  const { agent, chatId, person, app, heard } = call;
  const toolset = toolsetOf(ctx, agent);
  if (!toolset.get(call.tool)) return null;
  const agentId = agent.config.id;
  const at = { gatewayId: APP_GATEWAY_ID, chatId };
  const sessionId = sessionIdFor({ agentId, ...at });
  const workspace = ctx.workspaceFor(agentId);
  const { config } = ctx.deps;
  const caller = new ToolCaller({
    llm: config.llm,
    timezone: config.daemon.timezone,
    commands: [],
    approvals: ctx.deps.approvals,
    approvalLevel: () => ctx.approvalLevel(agent, { gatewayId: APP_GATEWAY_ID, senderId: person.id }),
    onGrantUsed: (_agent, grantKey) => {
      if (!grantKey) return;
      ctx.deps.grants?.touch(agentId, grantKey);
      ctx.deps.toolGrants?.touch(grantKey);
    },
    binDir: join(dirname(config.daemon.dataDir), "bin"),
    sharedTools: (id) => sharedToolsKeeper(config.daemon.orchestrator ? ctx.deps.registry.get(config.daemon.orchestrator) : undefined, id),
    ...(ctx.deps.stoppedCallGraceMs === undefined ? {} : { stoppedCallGraceMs: ctx.deps.stoppedCallGraceMs }),
    ...(heard ? { onActivity: (kind, line) => (kind === "waiting" || kind === "output" ? heard(kind, line) : undefined) } : {}),
  });
  const result = await caller.run(
    {
      agent,
      toolset,
      gateway: "web",
      ...at,
      chatType: "dm",
      sessionId,
      senderId: person.id,
      senderName: person.name,
      workspaceDir: workspace.shared,
      privateDir: workspace.own,
      readOnlyRoots: ctx.readOnlyRoots(agent, sessionId),
      outsideContent: [`a call from ${app.name}`],
      signal: call.signal,
    },
    { id: newId("call"), name: call.tool, arguments: call.args },
    MAX_TOOL_RESULT_TOKENS,
    undefined,
    { app, approvalWaitMs: call.approvalWaitMs },
  );
  return { result: bothEnds(result, resultCharsFor(MAX_TOOL_RESULT_TOKENS)), leftOpen: caller.lastLeftOpen };
}

/** A result in the room one has: a long one by its two ends, since how it ended is what is read first, and no file keeps the rest for an app. */
function bothEnds(result: ToolResult, most: number): ToolResult {
  const { content } = result;
  if (content.length <= most) return result;
  const end = Math.floor(most / 2);
  return { ...result, content: `${content.slice(0, end)}\n\n[${content.length - 2 * end} characters in the middle are left out: ask for less at a time]\n\n${content.slice(-end)}` };
}
