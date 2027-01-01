import { createFileRoute } from "@tanstack/react-router";
import { fillFromDevice } from "@/commons/lib/device-copy";
import ChatPage from "@/modules/chat/index.page";

/**
 * A group from a chat app, by its app and its chat: the same group whichever of our bots heard it. Read here, answered
 * on its app.
 */
export const Route = createFileRoute("/chat/group/$platform/$chatId")({
  loader: () => fillFromDevice([], { frame: true }),
  component: ChatGroupRoute,
});

function ChatGroupRoute() {
  const { platform, chatId } = Route.useParams();
  return <ChatPage group={{ platform, chatId }} />;
}
