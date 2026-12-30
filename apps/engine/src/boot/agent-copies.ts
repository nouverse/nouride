/**
 * What one agent has of another's by a copy, a sign-in or a file (`setup/agent-copies.ts`): the service behind
 * `agent_copy` and the Sign-ins on the Secrets page, and the tool, a no to it standing in the conversation it was said
 * in. What was allowed and still waited for a browser to close when the daemon stopped is taken up again.
 */

import type { AgentRegistry } from "@nouride/persona";
import type { GlobalConfig, Tool } from "@nouride/shared";
import type { AuditPort } from "@/commons/audit.store.ts";
import type { DaemonContext } from "@/commons/context.ts";
import { firstCopiesState } from "@/commons/daemon-state.ts";
import type { StateRows } from "@/commons/daemon-state.store.ts";
import { AgentCopies } from "@/modules/setup/agent-copies.ts";
import type { SignInRows } from "@/modules/setup/sign-ins.store.ts";
import type { SqliteApprovalGate } from "@/modules/tools/approvals.store.ts";
import { createAgentCopyTool } from "@/modules/tools/builtins/agent-copy.ts";

export function buildAgentCopies(input: {
  registry: AgentRegistry;
  stores: { signIns: SignInRows; audit: Pick<AuditPort, "record">; state: StateRows };
  config: GlobalConfig;
  approvals: Pick<SqliteApprovalGate, "deniedReasons" | "get">;
  ctx: Pick<DaemonContext, "backgroundTimers">;
}): { agentCopies: AgentCopies; agentCopyTool: Tool } {
  const agentCopies = new AgentCopies({ registry: input.registry, signIns: input.stores.signIns, audit: input.stores.audit, workspaceDir: input.config.daemon.workspaceDir, firstCopies: firstCopiesState(input.stores.state) });
  input.ctx.backgroundTimers.push(agentCopies.start());
  const agentCopyTool = createAgentCopyTool({
    copies: agentCopies,
    denied: (gatewayId, chatId, since) => input.approvals.deniedReasons(gatewayId, chatId, "agent-copy", since),
    approval: (id) => input.approvals.get(id),
    timezone: () => input.config.daemon.timezone,
  });
  return { agentCopies, agentCopyTool };
}
