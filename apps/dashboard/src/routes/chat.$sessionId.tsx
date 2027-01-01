import { createFileRoute } from "@tanstack/react-router";
import { MISSION_KIND } from "@/commons/components/chat/mission-cards";
import { fillFromDevice } from "@/commons/lib/device-copy";
import ChatPage from "@/modules/chat/index.page";
import MissionPane from "@/modules/missions/mission.pane";

/** What opens beside a conversation that is another module's own. */
const KINDS = { [MISSION_KIND]: MissionPane };

/**
 * A conversation, by its id, and `?pane=` what is open in the pane beside it (`<kind>:<id>`), so leaving a page's full
 * screen comes back to it as it was.
 *
 * Never a message: `?initialMessage=…` was one, and it was the auto-send-on-refresh bug: the message was in the URL, so
 * every reload sent it again. The message lives in the daemon from the moment it is accepted.
 */
export const Route = createFileRoute("/chat/$sessionId")({
  validateSearch: (search: Record<string, unknown>): { pane?: string } => (typeof search.pane === "string" && search.pane ? { pane: search.pane } : {}),
  // On the page before it is drawn: what this device keeps of it (`device-copy.ts`), so one chat gives way to the next.
  loader: ({ params }) => fillFromDevice([{ sessionId: params.sessionId }], { frame: true }),
  component: ChatSessionRoute,
});

function ChatSessionRoute() {
  const { sessionId } = Route.useParams();
  const { pane } = Route.useSearch();
  return <ChatPage sessionId={sessionId} kinds={KINDS} {...(pane ? { pane } : {})} />;
}
