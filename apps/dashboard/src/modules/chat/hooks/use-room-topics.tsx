/**
 * A room's topics, pins and message menus, put together for the page of the open conversation: what its messages can
 * do, the brief over its chat, the drawer with every topic, and the form that starts one. In a conversation with one
 * agent there is none of it, and for an account that only looks nothing in it that would be refused.
 */

import { useMemo, useState, type ReactNode } from "react";
import type { Room } from "@nouride/wire";
import { useSeen } from "@/commons/hooks/use-seen";
import { boxOf, putBefore } from "@/commons/lib/chat-box";
import type { RoomActions, SaidMessage } from "@/commons/lib/room-actions";
import { useWho } from "@/commons/lib/session";
import { RoomBrief } from "../components/RoomBrief";
import { StartTopicDialog, type TopicStart } from "../components/StartTopic";
import { TopicsPanel } from "../components/TopicsPanel";
import { foldTopics, quoted, quotedShort, tagsFor, type TopicRoom } from "../lib/topics";
import type { ChatListData } from "./use-chat-list";
import { useRoomPins } from "./use-room-pins";

interface RoomTopics {
  actions: RoomActions | null;
  brief: (room: Room) => ReactNode;
  panel: ReactNode;
  dialog: ReactNode;
}

const NOTHING: RoomTopics = { actions: null, brief: () => null, panel: null, dialog: null };

/** Shows a message of the open conversation, or says it is not on the page: older than what is drawn, or gone. */
function goTo(id: string): boolean {
  const message = [...document.querySelectorAll<HTMLElement>("[data-message]")].find((one) => one.dataset.message === id);
  message?.scrollIntoView({ block: "center", behavior: "smooth" });
  return message !== undefined;
}

export function useRoomTopics(chatId: string | undefined, data: ChatListData, writes: boolean): RoomTopics {
  const who = useWho();
  const { unread } = useSeen();
  const { pins, toggle } = useRoomPins(chatId);
  const [start, setStart] = useState<TopicStart | null>(null);
  const [panelFor, setPanelFor] = useState<string | null>(null);
  const rooms = data.list.data?.rooms;
  const { topicsOf } = useMemo(() => foldTopics(rooms ?? []), [rooms]);

  if (!chatId) return NOTHING;
  const here = rooms?.find((room) => room.chatId === chatId);
  // A topic started from a topic is its neighbour: they are one level deep.
  const parentId = here?.topic?.of ?? chatId;
  const topics = topicsOf(parentId);

  const isUnread = (room: TopicRoom) => unread(`room:${room.chatId}`, room.at, room.last?.from === "agent");
  const openForm = (from?: SaidMessage) => {
    setPanelFor(null);
    setStart({ parentId, ...(from ? { from } : {}) });
  };
  const reply = (message: SaidMessage) => {
    putBefore(boxOf(who, { roomChatId: chatId }), quotedShort(message.who, message.text));
    // Once the box has grown to the words.
    requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>("[data-composer]")?.focus());
  };
  const onNew = writes ? () => openForm() : undefined;

  return {
    actions: writes ? { startTopic: openForm, reply, togglePin: ({ id }) => toggle(id), isPinned: (id) => pins.some((pin) => pin.id === id) } : null,
    brief: (room) => (
      <RoomBrief
        room={room}
        topics={room.topic ? null : topics}
        pins={pins}
        nameOf={data.nameOf}
        isUnread={isUnread}
        isFolded={panelFor === chatId}
        onUnpin={writes ? toggle : undefined}
        onGoTo={goTo}
        onNewTopic={onNew}
        onAllTopics={() => setPanelFor(chatId)}
      />
    ),
    panel: <TopicsPanel open={panelFor === chatId} onClose={() => setPanelFor(null)} onNew={onNew} topics={topics} nameOf={data.nameOf} isUnread={isUnread} />,
    dialog: (
      <StartTopicDialog
        start={start}
        members={here?.members ?? []}
        tags={tagsFor(topics)}
        onClose={() => setStart(null)}
        // A person's own words are asked again as they are; an agent's are quoted, to be asked about.
        onMade={(made, from) => from && putBefore(boxOf(who, { roomChatId: made }), from.from === "agent" ? quoted(from.who, from.text) : from.text)}
      />
    ),
  };
}
