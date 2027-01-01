import { createFileRoute } from "@tanstack/react-router";
import ConnectedAppsPage from "@/modules/connected-apps/index.page";

export const Route = createFileRoute("/connected-apps/")({ component: ConnectedAppsPage });
