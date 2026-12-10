import { createFileRoute } from "@tanstack/react-router";
import ArtifactPage from "@/modules/artifacts/artifact.page";

/**
 * An artifact's own page, full screen: an `.html` file in an agent's folder, by its path there (`web/links.ts`,
 * `artifact`). `?from=` is the conversation it was opened from: its bar leads back there, and its field asks that
 * conversation's agent.
 */
export const Route = createFileRoute("/artifacts/$agentId/$")({
  staticData: { fullScreen: true },
  validateSearch: (search: Record<string, unknown>): { from?: string } => (typeof search.from === "string" && search.from ? { from: search.from } : {}),
  component: ArtifactRoute,
});

function ArtifactRoute() {
  const { agentId, _splat } = Route.useParams();
  const { from } = Route.useSearch();
  return <ArtifactPage key={`${agentId}/${_splat}`} agentId={agentId} path={_splat ?? ""} {...(from ? { from } : {})} />;
}
