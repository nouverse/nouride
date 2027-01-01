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
import type { ChatListRoom, OpenRoom, RoomTopic } from "@nouride/wire";
import { StackedAvatars } from "@/commons/components/chat/Avatars";
import { FromDevice } from "@/commons/components/chat/FromDevice";
import type { CopyShown } from "@/commons/lib/device-copy";
import { roomName } from "@/commons/lib/room-name";
import { cn } from "@/commons/lib/utils";
import type { ChatListData } from "../hooks/use-chat-list";
import { HEADER, HEADER_BUTTON } from "./AgentHeader";
import { RoomSettings } from "./RoomSettings";

interface HeaderProps {
  /** Null until it has been read. */
  room: OpenRoom | null;
  /** Its row in the reader's chat list, where it has one: the bar is drawn by it until the room has been read. */
  row: ChatListRoom | undefined;
  /** Set while the conversation under it is this device's copy: said in place of who is in the room. */
  copy?: CopyShown | undefined;
  data: ChatListData;
  onDelete: (room: OpenRoom) => void;
  deleting: boolean;
}

export function RoomHeader({ room, row, copy, data, onDelete, deleting }: HeaderProps) {
  // Asked for before the room has been read, its settings open once it has.
  const [open, setOpen] = useState(false);
  const known = room ?? row;
  const topic = known?.topic;
  const parent = topic ? data.list.data?.rooms.find((one) => one.chatId === topic.of) : undefined;
  const back = parent ? (
    <Link to="/chat/room/$chatId" params={{ chatId: parent.chatId }} className="btn btn-ghost btn-square size-11 shrink-0 rounded-[14px]" aria-label="Back to the room">
      <ChevronLeft size={22} aria-hidden="true" />
    </Link>
  ) : (
    <Link to="/chat" className="btn btn-ghost btn-square size-11 shrink-0 rounded-[14px] md:hidden" aria-label="Back to chats">
      <ChevronLeft size={22} aria-hidden="true" />
    </Link>
  );
  if (!known) return <header className={HEADER}>{back}</header>;
  const members = known.members.map((member) => (typeof member === "string" ? member : member.agentId));
  const name = roomName(known, data.nameOf);
  const settings = topic ? "Topic settings" : "Room settings";
  const here = `${members.length === 1 ? "1 agent" : `${members.length} agents`} and you`;

  return (
    <header className={HEADER}>
      {back}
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
          <p className="truncate text-xs text-base-content/65">{copy ? <FromDevice copy={copy} /> : topic ? `${topicWords(topic, parent, data.nameOf)} · ${here}` : here}</p>
        </div>
      </div>
      <button type="button" className={cn(HEADER_BUTTON, "ml-auto w-11 px-0 sm:w-9")} aria-label={settings} title={settings} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <Settings2 size={18} aria-hidden="true" />
      </button>
      {/* Who answers there with no tag, by the newest word of it the page has: the list is read every few seconds. */}
      {room ? <RoomSettings open={open} room={room} name={name} answers={row ?? room} data={data} onClose={() => setOpen(false)} onDelete={onDelete} deleting={deleting} /> : null}
    </header>
  );
}

/** What a topic's bar says it is: "Topic in Launch · Research · Done". */
function topicWords(topic: RoomTopic, parent: ChatListRoom | undefined, nameOf: (agentId: string) => string): string {
  const from = parent ? `Topic in ${roomName(parent, nameOf)}` : "Topic";
  return [from, topic.tag, topic.doneAt ? "Done" : undefined].filter(Boolean).join(" · ");
}
