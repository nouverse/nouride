import { createFileRoute } from "@tanstack/react-router";
import ConnectionPage, { isConnectionStep, type ConnectionStep } from "@/modules/connected-apps/connection.page";

// `?step=`: the step of setting it up that is open; without one, what it may do.
export const Route = createFileRoute("/connected-apps/$id")({
  validateSearch: (search: Record<string, unknown>): { step?: ConnectionStep } => (isConnectionStep(search.step) ? { step: search.step } : {}),
  component: ConnectionRoute,
});

function ConnectionRoute() {
  const { id } = Route.useParams();
  return <ConnectionPage key={id} id={id} step={Route.useSearch().step} />;
}
