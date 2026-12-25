/** One topic, as a row that opens it: its tag, what was said last, and whether that is new. */

import { Link } from "@tanstack/react-router";
import { Check, Hash } from "lucide-react";
import { RowTag } from "@/commons/components/chat/ConversationRow";
import { shortWhen } from "@/commons/lib/when";
import type { TopicRoom } from "../lib/topics";

export interface TopicRowProps {
  room: TopicRoom;
  nameOf: (agentId: string) => string;
  unread: boolean;
  onOpen?: () => void;
}

export function TopicRow({ room, nameOf, unread, onOpen }: TopicRowProps) {
  const { topic, last } = room;
  const by = last?.name ? `${last.from === "agent" ? nameOf(last.name) : last.name}: ` : "";
  return (
    <Link
      to="/chat/room/$chatId"
      params={{ chatId: room.chatId }}
      {...(onOpen ? { onClick: onOpen } : {})}
      className="flex min-h-14 items-center gap-3 rounded-[14px] px-2 py-1.5 transition-colors hover:bg-base-content/[0.05]"
    >
      <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-xl bg-secondary/10 text-secondary">
        <Hash size={16} />
      </span>
      <span className="min-w-0 flex-1 leading-tight">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-sm font-semibold text-base-content">{room.title ?? "Topic"}</span>
          {topic.tag ? <RowTag>{topic.tag}</RowTag> : null}
          {topic.doneAt ? (
            <span className="inline-flex shrink-0 items-center gap-0.5 text-xs text-base-content/65">
              <Check size={12} aria-hidden="true" /> Done
            </span>
          ) : null}
        </span>
        <span className="block truncate text-[13px] text-base-content/65">{room.working ? "Working" : last ? `${by}${last.text}` : "Nothing said here yet"}</span>
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1 text-xs text-base-content/65">
        {shortWhen(room.at)}
        {unread ? <span role="img" aria-label="New" className="size-2.5 rounded-full bg-secondary" /> : null}
      </span>
    </Link>
  );
}
