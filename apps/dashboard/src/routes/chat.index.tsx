import { createFileRoute } from "@tanstack/react-router";
import { fillFromDevice } from "@/commons/lib/device-copy";
import ChatPage from "@/modules/chat/index.page";
import { parseChatSearch, type ChatSearch } from "@/commons/lib/start-with";

/** Its search parameters: the agent a new chat starts with (the Office's Open chat), a draft for the box, and what its pane has open. */
export const Route = createFileRoute("/chat/")({
  validateSearch: (search: Record<string, unknown>): ChatSearch => parseChatSearch(search),
  loader: () => fillFromDevice([], { frame: true }),
  component: ChatIndexRoute,
});

function ChatIndexRoute() {
  const { agent, draft, pane } = Route.useSearch();
  return <ChatPage {...(agent ? { agent } : {})} {...(draft ? { draft } : {})} {...(pane ? { pane } : {})} />;
}
