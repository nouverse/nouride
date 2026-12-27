import { createFileRoute } from "@tanstack/react-router";
import NewAutomationPage from "@/modules/automations/new.page";

/** `?gateway=…&chat=…` is where its result goes, which a room's Scheduled sends; the person may still pick another. */
export const Route = createFileRoute("/automations/new")({
  validateSearch: (search: Record<string, unknown>): { gateway?: string; chat?: string } =>
    typeof search.gateway === "string" && typeof search.chat === "string" ? { gateway: search.gateway, chat: search.chat } : {},
  component: NewAutomationRoute,
});

function NewAutomationRoute() {
  const { gateway, chat } = Route.useSearch();
  return <NewAutomationPage gatewayId={gateway} chatId={chat} />;
}
