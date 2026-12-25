/** Every topic of a room, in a drawer: searched, narrowed by tag, open ones first. */

import { useState } from "react";
import { Hash } from "lucide-react";
import { FilterChips } from "@/commons/components/ui/FilterChips";
import { Drawer, DrawerHead } from "@/commons/components/ui/Drawer";
import { SearchInput } from "@/commons/components/ui/SearchInput";
import type { TopicRoom } from "../lib/topics";
import { TopicRow } from "./TopicRow";

const ALL = "";

interface TopicsPanelProps {
  open: boolean;
  onClose: () => void;
  /** Absent for an account that only looks. */
  onNew: (() => void) | undefined;
  topics: TopicRoom[];
  nameOf: (agentId: string) => string;
  isUnread: (room: TopicRoom) => boolean;
}

export function TopicsPanel({ open, onClose, ...rest }: TopicsPanelProps) {
  return (
    <Drawer open={open} onClose={onClose} side="right" label="Topics" lazy>
      <DrawerHead title="Topics" closeLabel="Close Topics" onClose={onClose} />
      <TopicsBody onClose={onClose} {...rest} />
    </Drawer>
  );
}

function TopicsBody({ onClose, onNew, topics, nameOf, isUnread }: Omit<TopicsPanelProps, "open">) {
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState(ALL);
  const tags = [...new Set(topics.flatMap(({ topic }) => topic.tag ?? []))];
  const chips = [{ value: ALL, label: "All", count: topics.length }, ...tags.map((one) => ({ value: one, label: one, count: topics.filter(({ topic }) => topic.tag === one).length }))];
  const asked = query.trim().toLowerCase();
  const shown = topics.filter(({ topic, title, last }) => (tag === ALL || topic.tag === tag) && `${title ?? ""} ${topic.tag ?? ""} ${last?.text ?? ""}`.toLowerCase().includes(asked));

  return (
    <>
      <div className="flex shrink-0 flex-col gap-2.5 px-4 pb-2">
        <SearchInput value={query} onChange={setQuery} placeholder="Search topics" className="input-md h-11 w-full sm:h-10" />
        {tags.length > 0 ? <FilterChips label="Which tag" chips={chips} value={tag} onChange={setTag} /> : null}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-3">
        {shown.map((room) => (
          <TopicRow key={room.chatId} room={room} nameOf={nameOf} unread={isUnread(room)} onOpen={onClose} />
        ))}
        {shown.length === 0 ? <p className="px-3 py-8 text-center text-sm text-base-content/65">{topics.length === 0 ? "No topics yet." : "No topic matches."}</p> : null}
      </div>
      {onNew ? (
        <div className="shrink-0 px-4 pt-2 pb-4">
          <button type="button" className="btn btn-primary w-full gap-2 rounded-[14px]" onClick={onNew}>
            <Hash size={16} aria-hidden="true" /> New topic
          </button>
        </div>
      ) : null}
    </>
  );
}
