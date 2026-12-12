/**
 * Chats: the list of every conversation beside the one that is open.
 *
 * From a tablet's width up the two sit side by side. On a phone the list is the page until a conversation is opened,
 * and the conversation is then the whole screen with a way back (`chat-place.ts` tells the shell, which steps its own
 * header and tab bar aside). An address with nothing open — `/chat` on a laptop — is a new chat with the orchestrator,
 * as it always was; `/chat?agent=…` is a new chat with that agent.
 *
 * An artifact a reply made opens beside the conversation from a laptop's width up (`?artifact=`), filling the rest of
 * the window, the list of chats put away while it is open; on a phone it opens full screen, on its own address.
 */

import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "@/commons/lib/api";
import { cn } from "@/commons/lib/utils";
import { ArtifactView } from "@/commons/components/artifacts/ArtifactView";
import { besideOf, besideValue, OpenArtifactContext, type ArtifactAt } from "@/commons/components/artifacts/beside";
import { SideDivider } from "@/commons/components/artifacts/SideDivider";
import { sideWidthStyle, useSideWidth } from "@/commons/components/artifacts/side-width";
import { useLaptop } from "@/commons/hooks/use-wide";
import { ChatList } from "./components/ChatList";
import { OpenConversation } from "./components/OpenConversation";
import { GroupConversation } from "./components/GroupConversation";
import { useChatList } from "./hooks/use-chat-list";
import { groupKey } from "./lib/chat-list";

export default function ChatPage({
  sessionId,
  roomChatId,
  agent,
  draft,
  group,
  artifact,
}: {
  /** An artifact open beside the conversation, as its address says it (`besideValue`). */
  artifact?: string;
  sessionId?: string;
  roomChatId?: string;
  agent?: string;
  draft?: string;
  group?: { platform: string; chatId: string };
} = {}) {
  const data = useChatList();
  // The same rule the shell reads from the address (`chatOpen`): a conversation, a room, a group, or a new chat named.
  const open = Boolean(sessionId || roomChatId || group || agent || draft);
  // What this browser had last seen of the conversation open now, as the list said it on opening: kept with which
  // conversation it is, so the one opened next is not drawn with the last one's.
  const openId = sessionId ?? roomChatId ?? (group ? groupKey(group) : "");
  const [seenAt, setSeenAt] = useState<{ openId: string; at: number } | null>(null);
  const lastSeen = seenAt?.openId === openId ? seenAt.at : undefined;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const laptop = useLaptop();
  const beside = sessionId && laptop ? besideOf(artifact) : null;
  /** Open beside the conversation from a laptop's width up; on a phone, full screen with the way back here. */
  const openArtifact = (at: ArtifactAt) => {
    if (!sessionId) return;
    // The page a person opens from the conversation is the one it is about from here on. Let go of, a page opened
    // again from its card stayed let go: "add a line under its title" then had no page to mean, and the agent went
    // looking for one. Refused quietly where it cannot be (a reader's account, another agent's page).
    void api.pointArtifact(sessionId, at.path, at.agentId).then(
      () => queryClient.invalidateQueries({ queryKey: ["active-artifact", sessionId] }),
      () => undefined,
    );
    if (laptop) void navigate({ to: "/chat/$sessionId", params: { sessionId }, search: { artifact: besideValue(at) } });
    else void navigate({ to: "/artifacts/$agentId/$", params: { agentId: at.agentId, _splat: at.path }, search: { from: sessionId } });
  };
  const agentName = beside ? data.nameOf(beside.agentId) : undefined;
  /** How wide the conversation stands beside a page: set by the line between them, its own 28rem until it is. */
  const sized = useSideWidth("left");

  return (
    <OpenArtifactContext.Provider value={sessionId ? openArtifact : null}>
    <div className="flex h-full min-h-0 w-full overflow-hidden" data-side-row="">
      <ChatList
        data={data}
        onOpened={(at) => setSeenAt({ openId, at })}
        open={{ ...(sessionId ? { sessionId } : {}), ...(roomChatId ? { roomChatId } : {}), ...(group ? { group: groupKey(group) } : {}) }}
        className={cn(
          "flex h-full min-h-0 w-full shrink-0 flex-col border-base-content/[0.08] bg-base-100/50 md:w-[19rem] md:border-r lg:w-[21rem]",
          open && "max-md:hidden",
          beside && "hidden",
        )}
      />
      {/* A region, not a `<section>`: a page's sections are its cards, and the phone check wants room under the last card,
          where this is the whole pane down to the box to write in. */}
      <div
        role="region"
        aria-label="Conversation"
        className={cn("flex h-full min-h-0 min-w-0 flex-1 flex-col bg-base-100/30", !open && "max-md:hidden")}
        {...(beside ? { "data-side-chat": "", style: sideWidthStyle(sized.width, "28rem") } : {})}
      >
        {group ? (
          <GroupConversation key={groupKey(group)} platform={group.platform} chatId={group.chatId} data={data} lastSeen={lastSeen} />
        ) : (
          <OpenConversation
            {...(sessionId ? { sessionId } : {})}
            {...(roomChatId ? { roomChatId } : {})}
            {...(agent ? { agent } : {})}
            {...(draft ? { draft } : {})}
            data={data}
            lastSeen={lastSeen}
          />
        )}
      </div>
      {beside && sessionId ? <SideDivider sized={sized} /> : null}
      {beside && sessionId ? (
        <div role="region" aria-label="The page beside the chat" className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
          <ArtifactView
            key={besideValue(beside)}
            at={beside}
            mode="beside"
            from={sessionId}
            {...(agentName ? { agentName } : {})}
            onClose={() => void navigate({ to: "/chat/$sessionId", params: { sessionId }, search: {} })}
          />
        </div>
      ) : null}
    </div>
    </OpenArtifactContext.Provider>
  );
}
