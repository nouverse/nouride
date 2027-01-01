import { createFileRoute } from "@tanstack/react-router";
import LetInPage from "@/modules/connected-apps/let-in.page";

// `?asked=`: what an app asked, by the id the daemon sent the browser here with.
export const Route = createFileRoute("/let-in")({
  validateSearch: (search: Record<string, unknown>): { asked?: string } => (typeof search.asked === "string" ? { asked: search.asked } : {}),
  component: LetInRoute,
});

function LetInRoute() {
  const { asked = "" } = Route.useSearch();
  return <LetInPage key={asked} id={asked} />;
}
