/**
 * Chats: the list of every conversation beside the one that is open.
 *
 * From a tablet's width up the two sit side by side. On a phone the list is the page until a conversation is opened,
 * and the conversation is then the whole screen with a way back (`chat-place.ts` tells the shell, which steps its own
 * header and tab bar aside). An address with nothing open — `/chat` on a laptop — is a new chat with the orchestrator,
 * as it always was; `/chat?agent=…` is a new chat with that agent.
 *
 * What a person opens from the conversation to look at (an artifact a reply made) opens in the pane beside it from a
 * laptop's width up (`?pane=<kind>:<id>`, `commons/components/pane`), filling the rest of the window, the list of
 * chats put away while it is open. Below that width the pane is the whole screen; an artifact opened from the chat on
 * a phone goes to its own address, full screen. A chat not begun has the pane too, for the one thing there is to open
 * in it: a file picked for its first message.
 */

import { useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "@/commons/lib/api";
import { cn } from "@/commons/lib/utils";
import { ArtifactPane } from "@/commons/components/artifacts/ArtifactPane";
import { ARTIFACT_KIND, artifactOfId } from "@/commons/components/artifacts/beside";
import { paneOf, paneValue, type PaneOpen } from "@/commons/components/pane/address";
import { OpenPaneContext } from "@/commons/components/pane/open";
import { FilePane } from "@/commons/components/files/FilePane";
import { FILE_KIND } from "@/commons/lib/chat-file";
import { DRAFT_KIND } from "@/commons/lib/draft-file";
import { DraftPane } from "@/commons/components/files/DraftPane";
import { Pane, type PaneKind } from "@/commons/components/pane/Pane";
import { SideDivider } from "@/commons/components/pane/SideDivider";
import { sideWidthStyle, useSideWidth } from "@/commons/components/pane/side-width";
import { useLaptop } from "@/commons/hooks/use-wide";
import { ChatList } from "./components/ChatList";
import { OpenConversation } from "./components/OpenConversation";
import { GroupConversation } from "./components/GroupConversation";
import { useChatList } from "./hooks/use-chat-list";
import { groupKey } from "./lib/chat-list";

/** What the pane beside a conversation shows, each kind by its name in the address. */
const KINDS: Readonly<Record<string, PaneKind>> = { [ARTIFACT_KIND]: ArtifactPane, [FILE_KIND]: FilePane, [DRAFT_KIND]: DraftPane };
/** Beside a chat not begun: only what is the browser's own. The other kinds are read from a conversation, and there is none yet. */
const NEW_CHAT_KINDS: Readonly<Record<string, PaneKind>> = { [DRAFT_KIND]: DraftPane };

export default function ChatPage({
  sessionId,
  roomChatId,
  agent,
  draft,
  group,
  pane,
  kinds: more,
}: {
  /** What else opens beside a conversation, of other modules' own: handed in by the route, as no module imports another. */
  kinds?: Readonly<Record<string, PaneKind>>;
  /** What is open in the pane beside the conversation, as its address says it (`paneValue`). */
  pane?: string;
  sessionId?: string;
  roomChatId?: string;
  agent?: string;
  draft?: string;
  group?: { platform: string; chatId: string };
} = {}) {
  const data = useChatList();
  // The same rule the shell reads from the address (`chatOpen`): a conversation, a room, a group, or a new chat named.
  const open = Boolean(sessionId || roomChatId || group || agent || draft);
  // What this browser had last seen of the conversation open now, and its row, as the list said it on opening: kept with
  // which conversation it is, so the one opened next is not drawn with the last one's.
  const openId = sessionId ?? roomChatId ?? (group ? groupKey(group) : "");
  const [seenAt, setSeenAt] = useState<{ openId: string; at: number; row: string } | null>(null);
  const seenHere = seenAt?.openId === openId ? { lastSeen: seenAt.at, readAs: seenAt.row } : {};
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const laptop = useLaptop();
  // A conversation with one agent has a pane, begun or not: a file picked for a new chat's first message opened
  // nothing, its row drawn with no way to. A room and a group have none.
  const paned = !roomChatId && !group;
  const shown = paned ? paneOf(pane) : null;
  const beside = laptop ? shown : null;
  const kinds = sessionId ? { ...KINDS, ...more } : NEW_CHAT_KINDS;
  /** Where the conversation stands, for what is open beside it to lead to its box. */
  const chat = useRef<HTMLDivElement>(null);
  const toBox = () => chat.current?.querySelector<HTMLTextAreaElement>("textarea:not(:disabled)")?.focus();
  /** This conversation's address with what its pane has open; a chat not begun is the agent it starts with. */
  const withPane = (next: PaneOpen | null) => {
    const search = next ? { pane: paneValue(next) } : {};
    if (sessionId) return void navigate({ to: "/chat/$sessionId", params: { sessionId }, search });
    void navigate({ to: "/chat", search: { ...(agent ? { agent } : {}), ...search } });
  };
  /** In the pane: beside the conversation from a laptop's width up, the whole screen below it. */
  const openPane = (next: PaneOpen) => {
    const at = next.kind === ARTIFACT_KIND ? artifactOfId(next.id) : null;
    if (at && sessionId) {
      // The page a person opens from the conversation is the one it is about from here on. Let go of, a page opened
      // again from its card stayed let go: "add a line under its title" then had no page to mean, and the agent went
      // looking for one. Refused quietly where it cannot be (a reader's account, another agent's page).
      void api.pointArtifact(sessionId, at.path, at.agentId).then(
        () => queryClient.invalidateQueries({ queryKey: ["active-artifact", sessionId] }),
        () => undefined,
      );
      // On a phone an artifact is its own page, full screen, with the way back here.
      if (!laptop) return void navigate({ to: "/artifacts/$agentId/$", params: { agentId: at.agentId, _splat: at.path }, search: { from: sessionId } });
    }
    withPane(next);
  };
  const closePane = () => withPane(null);
  /** How wide the conversation stands beside the pane: set by the line between them, its own 28rem until it is. */
  const sized = useSideWidth("left");

  // Below a laptop's width the pane is the whole screen, the conversation's chat over it; its bar leads back here.
  if (shown && !laptop) {
    return (
      <OpenPaneContext.Provider value={openPane}>
        <Pane open={shown} kinds={kinds} mode="full" from={sessionId ?? ""} onOpen={openPane} onClose={closePane} />
      </OpenPaneContext.Provider>
    );
  }

  return (
    <OpenPaneContext.Provider value={paned ? openPane : null}>
    <div className="flex h-full min-h-0 w-full overflow-hidden" data-side-row="">
      <ChatList
        data={data}
        onOpened={(at, row) => setSeenAt({ openId, at, row })}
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
        ref={chat}
        role="region"
        aria-label="Conversation"
        className={cn("flex h-full min-h-0 min-w-0 flex-1 flex-col bg-base-100/30", !open && "max-md:hidden")}
        {...(beside ? { "data-side-chat": "", style: sideWidthStyle(sized.width, "28rem") } : {})}
      >
        {group ? (
          <GroupConversation key={groupKey(group)} platform={group.platform} chatId={group.chatId} data={data} {...seenHere} />
        ) : (
          <OpenConversation
            {...(sessionId ? { sessionId } : {})}
            {...(roomChatId ? { roomChatId } : {})}
            {...(agent ? { agent } : {})}
            {...(draft ? { draft } : {})}
            data={data}
            {...seenHere}
          />
        )}
      </div>
      {beside ? <SideDivider sized={sized} /> : null}
      {beside ? (
        <div role="region" aria-label="Open beside the chat" className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
          <Pane open={beside} kinds={kinds} mode="beside" from={sessionId ?? ""} onOpen={openPane} onClose={closePane} onChat={toBox} />
        </div>
      ) : null}
    </div>
    </OpenPaneContext.Provider>
  );
}
