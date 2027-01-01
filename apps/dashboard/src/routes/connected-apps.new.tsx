import { createFileRoute } from "@tanstack/react-router";
import ConnectPage from "@/modules/connected-apps/connect.page";

// `?app=`: the app that was picked, for what it may do.
export const Route = createFileRoute("/connected-apps/new")({
  validateSearch: (search: Record<string, unknown>): { app?: string } => (typeof search.app === "string" ? { app: search.app } : {}),
  component: NewConnectionRoute,
});

function NewConnectionRoute() {
  return <ConnectPage app={Route.useSearch().app} />;
}
