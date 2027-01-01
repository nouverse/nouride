/**
 * The conversation open on the Chats page: the conversation itself (`commons/components/chat/Conversation.tsx`, the one
 * the floating chat draws too) with what is this page's own around it. The bar over it (an agent's, a room's), an
 * agent's History and its work notes in drawers either side, a room's pins, topics and schedules over its chat, deleting it, and its address: a new chat's first message
 * goes to its conversation's address, and a message written for the person leaves the address once it is in the box.
 */

import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Conversation } from "@/commons/components/chat/Conversation";
import { EmptyState } from "@/commons/components/ui/ui";
import type { Began } from "@/commons/hooks/use-conversation";
import { useWorkNotes } from "@/commons/hooks/use-notes";
import { useRoom } from "@/commons/hooks/use-room";
import { useChatAsks } from "@/commons/lib/chat-draft";
import { RoomActionsProvider } from "@/commons/lib/message-acts";
import { canWrite, useReader } from "@/commons/lib/session";
import type { ChatListData } from "../hooks/use-chat-list";
import { useOpenChat } from "../hooks/use-open-chat";
import { useRoomMoved } from "../hooks/use-room-moved";
import { useRoomTopics } from "../hooks/use-room-topics";
import { AgentHeader } from "./AgentHeader";
import type { FirstChoice } from "@/commons/components/chat/ChatChoice";
import { HistoryPanel } from "./HistoryPanel";
import { NoConversation } from "./NoConversation";
import { NotesPanel } from "./NotesPanel";
import { RoomHeader } from "./RoomHeader";

interface OpenProps {
  sessionId?: string;
  roomChatId?: string;
  agent?: string;
  draft?: string;
  data: ChatListData;
  lastSeen?: number;
  readAs?: string;
}

export function OpenConversation(props: OpenProps) {
  const { gone } = useRoom(props.roomChatId);
  if (!gone) return <OpenHere {...props} />;
  return (
    <NoConversation>
      <EmptyState pose="confused" title="This room is not here any more" description="It was deleted, or it is not one your account can open. Pick another from Chats." />
    </NoConversation>
  );
}

function OpenHere({ sessionId, roomChatId, agent, draft, data, lastSeen, readAs }: OpenProps) {
  const navigate = useNavigate();
  const asks = useChatAsks(sessionId);
  const reader = useReader();

  const open = useOpenChat({
    sessionId,
    onLeave: (room) => void navigate(room ? { to: "/chat/room/$chatId", params: { chatId: room } } : { to: "/chat" }),
  });

  /**
   * The agent's work notes, in a drawer on the right — a one-to-one conversation's, once the daemon has answered for
   * them: a room has a session per member, and a daemon that keeps none (501), or predates them (404), offers no toggle.
   */
  const workNotes = useWorkNotes(sessionId);
  /** Which conversation the drawer was opened in, so a new chat's first answer does not open it. */
  const [notesFor, setNotesFor] = useState<string | null>(null);
  const notesOpen = notesFor !== null && notesFor === sessionId && Boolean(workNotes.data);
  const closeNotes = () => setNotesFor(null);
  // History and the notes are drawers either side of the pane, one open at a time; a conversation picked in History opens
  // where it was, and the drawer is done.
  const [historyOpen, setHistoryOpen] = useState(false);
  useEffect(() => setHistoryOpen(false), [sessionId]);
  const toggleNotes = () => {
    // Opened, read again: what the agent wrote in a turn on another connection is there without waiting for one here.
    if (!notesOpen) void workNotes.refetch();
    setNotesFor(notesOpen ? null : (sessionId ?? null));
  };

  /**
   * A new chat's first message has its conversation, and the page goes there while that new chat is what the person is
   * looking at. One who had gone on to another page, or another chat, was pulled back here as the daemon answered.
   */
  const goToStarted = (id: string, _agent: string, { here }: Began) => {
    if (here) void navigate({ to: "/chat/$sessionId", params: { sessionId: id }, replace: true });
  };

  const roomEntry = roomChatId ? data.list.data?.rooms.find((one) => one.chatId === roomChatId) : undefined;
  // From the daemon's own word of its row on: as this device kept it, the row had moved since in the meantime.
  useRoomMoved(roomChatId, data.listCopy ? undefined : roomEntry?.at);

  /**
   * The model and effort picked for a conversation not begun, which go with its first message (`ChatChoice`). Another
   * agent, or a conversation that has begun, starts from nothing picked: a pick is one conversation's.
   */
  const [first, setFirst] = useState<FirstChoice>({});
  useEffect(() => setFirst({}), [agent, sessionId]);
  const writes = canWrite(reader);
  const topics = useRoomTopics(roomChatId, data, writes);

  return (
    <RoomActionsProvider value={topics.actions}>
      <Conversation
        {...(sessionId ? { sessionId } : {})}
        {...(roomChatId ? { roomChatId } : {})}
        {...(agent ? { agent } : {})}
        agents={data}
        answers={roomEntry}
        lastSeen={lastSeen}
        readAs={readAs}
        onSession={goToStarted}
        // Dropped from the address once it is in the box, so a reload does not put it back; the agent it named stays.
        {...(draft ? { draft: { text: draft, onTaken: () => void navigate({ to: "/chat", search: agent ? { agent } : {}, replace: true }) } } : {})}
        // What was picked on the page open beside the conversation (`chat-draft.ts`).
        asks={asks}
        firstChoice={() => first}
        header={(now) =>
          roomChatId ? (
            <>
              {/* Its own for each room: gone from one to another, what was open or typed in the first is put away with it. */}
              <RoomHeader key={roomChatId} room={now.room} row={roomEntry} copy={now.status.copy} data={data} onDelete={open.deleteRoom} deleting={open.deleting} />
              {now.room ? topics.brief(now.room) : null}
            </>
          ) : (
            <AgentHeader
              agentId={now.agentId}
              name={now.agentName}
              look={now.look}
              status={now.status}
              sessionId={sessionId}
              {...(writes && now.title !== undefined ? { title: now.title } : {})}
              {...(now.elsewhere ? { readOnly: now.elsewhere } : {})}
              gone={now.gone}
              starts={writes && !now.gone}
              history={{ open: historyOpen, toggle: () => { closeNotes(); setHistoryOpen((was) => !was); } }}
              {...(workNotes.data ? { notes: { open: notesOpen, count: workNotes.data.tasks.length, toggle: () => { setHistoryOpen(false); toggleNotes(); } } } : {})}
              {...(writes ? { choice: { first, onFirst: setFirst }, onDelete: open.deleteConversation } : {})}
              deleting={open.deleting}
            />
          )
        }
        aside={(now) => (
          <>
            {sessionId && workNotes.data ? (
              <NotesPanel
                key={sessionId}
                open={notesOpen}
                sessionId={sessionId}
                notes={workNotes.data}
                error={workNotes.error}
                editable={writes}
                onClose={closeNotes}
              />
            ) : null}

            {roomChatId ? topics.panel : <HistoryPanel open={historyOpen} onClose={() => setHistoryOpen(false)} agentId={now.agentId} agentName={now.agentName} gone={now.gone} current={sessionId} list={data.list.data} />}
          </>
        )}
      />
      {topics.dialog}
    </RoomActionsProvider>
  );
}
