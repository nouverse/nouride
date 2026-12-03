import { createFileRoute } from "@tanstack/react-router";
import AgentToolsPage from "@/modules/agents/agent-tools.page";

export const Route = createFileRoute("/agents/$agentId/tools")({ component: RouteComponent });

function RouteComponent() {
  const { agentId } = Route.useParams();
  return <AgentToolsPage agentId={agentId} />;
}
