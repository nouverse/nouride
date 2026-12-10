import { createFileRoute } from "@tanstack/react-router";
import ChatPage from "@/modules/chat/index.page";

/**
 * A conversation, by its id, and `?artifact=` an artifact open beside it (`<agent>/<path>`), so leaving the page's full
 * screen comes back to it as it was.
 *
 * Never a message: `?initialMessage=…` was one, and it was the auto-send-on-refresh bug: the message was in the URL, so
 * every reload sent it again. The message lives in the daemon from the moment it is accepted.
 */
export const Route = createFileRoute("/chat/$sessionId")({
  validateSearch: (search: Record<string, unknown>): { artifact?: string } => (typeof search.artifact === "string" && search.artifact ? { artifact: search.artifact } : {}),
  component: ChatSessionRoute,
});

function ChatSessionRoute() {
  const { sessionId } = Route.useParams();
  const { artifact } = Route.useSearch();
  return <ChatPage sessionId={sessionId} {...(artifact ? { artifact } : {})} />;
}
