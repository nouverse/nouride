/**
 * A room's bar, one row: its agents' faces, its name with how many agents are in it, and one button, which opens its
 * settings (`RoomSettings.tsx`). The name opens them too. What the bar held before (the agents' tags, who answers,
 * adding an agent, a menu) is in them.
 *
 * A topic's bar goes back to the room it was made in and says which that is.
 */

import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { ChevronLeft, Hash, Settings2 } from "lucide-react";
import type { ChatListRoom, OpenRoom, RoomTopic, UntaggedAnswer } from "@nouride/wire";
import { StackedAvatars } from "@/commons/components/chat/Avatars";
import { cn } from "@/commons/lib/utils";
import type { ChatListData } from "../hooks/use-chat-list";
import type { RoomKind } from "../hooks/use-open-chat";
import { HEADER, HEADER_BUTTON } from "./AgentHeader";
import { RoomSettings } from "./RoomSettings";

export function RoomHeader({ room, data, answers, onDelete, deleting }: { room: OpenRoom; data: ChatListData; /** Who answers there with no tag, by the newest word of it the page has. */ answers: UntaggedAnswer; onDelete: (kind: RoomKind) => void; deleting: boolean }) {
  const [open, setOpen] = useState(false);
  const members = room.members.map((member) => member.agentId);
  const name = room.title ?? members.map(data.nameOf).join(", ");
  const { topic } = room;
  const parent = topic ? data.list.data?.rooms.find((one) => one.chatId === topic.of) : undefined;
  const settings = topic ? "Topic settings" : "Room settings";
  const here = `${members.length === 1 ? "1 agent" : `${members.length} agents`} and you`;

  return (
    <header className={HEADER}>
      {parent ? (
        <Link to="/chat/room/$chatId" params={{ chatId: parent.chatId }} className="btn btn-ghost btn-square size-11 shrink-0 rounded-[14px]" aria-label="Back to the room">
          <ChevronLeft size={22} aria-hidden="true" />
        </Link>
      ) : (
        <Link to="/chat" className="btn btn-ghost btn-square size-11 shrink-0 rounded-[14px] md:hidden" aria-label="Back to chats">
          <ChevronLeft size={22} aria-hidden="true" />
        </Link>
      )}
      {/* The faces, the name and the line under it are one press: the button is the name, and reaches over all three. As
          wide as they are; on a phone, up to the settings' button. */}
      <div className="relative flex min-w-0 items-center max-md:flex-1 gap-1.5 rounded-[14px] py-1 pr-2 pl-1 hover:bg-base-content/[0.06] has-focus-visible:outline-2 has-focus-visible:outline-primary sm:gap-2.5">
        <StackedAvatars faces={data.faces(members)} />
        <div className="flex min-w-0 flex-col gap-0.5 pl-1">
          <h2 className="flex min-w-0 items-center font-display text-lg font-medium tracking-tight text-base-content">
            {topic ? <Hash size={17} className="mr-1 shrink-0 text-secondary" aria-hidden="true" /> : null}
            <button type="button" className="min-w-0 truncate text-left outline-none after:absolute after:inset-0" title={settings} aria-haspopup="dialog" onClick={() => setOpen(true)}>
              {name}
            </button>
          </h2>
          <p className="truncate text-xs text-base-content/65">{topic ? `${topicWords(topic, parent, data.nameOf)} · ${here}` : here}</p>
        </div>
      </div>
      <button type="button" className={cn(HEADER_BUTTON, "ml-auto w-11 px-0 sm:w-9")} aria-label={settings} title={settings} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <Settings2 size={18} aria-hidden="true" />
      </button>
      <RoomSettings open={open} room={room} name={name} answers={answers} data={data} onClose={() => setOpen(false)} onDelete={onDelete} deleting={deleting} />
    </header>
  );
}

/** What a topic's bar says it is: "Topic in Launch · Research · Done". */
function topicWords(topic: RoomTopic, parent: ChatListRoom | undefined, nameOf: (agentId: string) => string): string {
  const from = parent ? `Topic in ${parent.title || parent.members.map(nameOf).join(", ")}` : "Topic";
  return [from, topic.tag, topic.doneAt ? "Done" : undefined].filter(Boolean).join(" · ");
}
