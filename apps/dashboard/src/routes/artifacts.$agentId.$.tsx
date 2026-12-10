import { createFileRoute } from "@tanstack/react-router";
import ArtifactPage from "@/modules/artifacts/artifact.page";

/** An artifact's own page: an `.html` file in an agent's folder, by its path there (`web/links.ts`, `artifact`). */
export const Route = createFileRoute("/artifacts/$agentId/$")({ staticData: { fillsViewport: true }, component: ArtifactRoute });

function ArtifactRoute() {
  const { agentId, _splat } = Route.useParams();
  return <ArtifactPage key={`${agentId}/${_splat}`} agentId={agentId} path={_splat ?? ""} />;
}
