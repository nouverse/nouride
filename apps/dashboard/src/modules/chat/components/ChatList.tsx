/**
 * The list beside the chat: every conversation a person can have here, and every group the agents are in elsewhere.
 *
 * Chats is what can be talked to from the dashboard — the orchestrator and the agents this account pinned first, then
 * agents and rooms by when they last moved, then agents nobody has talked to yet. Groups is what agents hear on
 * Telegram, Discord and WhatsApp, read here and answered there. On a phone this is the whole screen until a
 * conversation is opened; from a tablet's width up it stays beside the conversation.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { MessagesSquare, UsersRound } from "lucide-react";
import { ListHeading } from "@/commons/components/chat/ConversationRow";
import { PeopleFilter } from "@/commons/components/people/PeopleFilter";
import { SearchInput } from "@/commons/components/ui/SearchInput";
import { Count, SegmentedTabs } from "@/commons/components/ui/SegmentedTabs";
import { ListLoading } from "@/commons/components/ui/Spinner";
import { EmptyState } from "@/commons/components/ui/ui";
import { useWhose } from "@/commons/hooks/use-whose";
import type { ChatListData } from "../hooks/use-chat-list";
import { usePinnedGroups } from "../hooks/use-pinned";
import { useSeen } from "@/commons/hooks/use-seen";
import { FromDevice } from "@/commons/components/chat/FromDevice";
import { canWrite, isAdmin, useReader } from "@/commons/lib/session";
import { chatsView, groupKey, type ChatRow } from "../lib/chat-list";
import { foldTopics } from "../lib/topics";
import { EveryoneList } from "./EveryoneList";
import { ChatsRow } from "./ListRows";
import { GroupsTab } from "./GroupsTab";
import { StartMenu } from "./StartMenu";

/** What is open beside the list, to mark its row and keep it read. */
export interface OpenNow {
  sessionId?: string;
  roomChatId?: string;
  /** A group's `groupKey`. */
  group?: string;
}

const rowIsOpen = (row: ChatRow, open: OpenNow) =>
  row.kind === "agent"
    ? Boolean(open.sessionId && row.entry?.sessionId === open.sessionId)
    : row.kind === "gone"
      ? row.gone.sessionId === open.sessionId
      : row.kind === "room"
        ? row.room.chatId === open.roomChatId
        : groupKey(row.group) === open.group;

/** Whether a row's newest line is an agent's: a person's own message is not something to read. */
const fromAgent = (row: ChatRow) =>
  row.kind === "agent" ? row.entry?.last?.from === "agent" : row.kind === "room" ? row.room.last?.from === "agent" : row.kind === "group" && row.group.last?.from === "agent";

/**
 * `onOpened`: what this browser had last seen of the conversation just opened, said once as it opens and before it is
 * marked read, so the conversation can draw where its unread part begins (`unread-line.ts`); and which row that is, for
 * it to mark what is read there (`use-stream-marks.ts`).
 */
export function ChatList({ data, open: opened, className, onOpened }: { data: ChatListData; open: OpenNow; className?: string; onOpened?: (lastSeen: number, row: string) => void }) {
  const [tab, setTab] = useState<"chats" | "groups">(opened.group ? "groups" : "chats");
  // An admin reads their own by default; everyone's, one person's or nobody known's when they pick it beside the search.
  const { whose, setWhose, canPick } = useWhose("chat");
  const me = useReader();
  const copy = data.listCopy ?? data.agentsCopy;
  const [query, setQuery] = useState("");
  const [pinnedGroups] = usePinnedGroups();
  const seen = useSeen();
  const groups = data.list.data?.groups ?? [];
  const everyRoom = data.list.data?.rooms;
  const { rooms } = useMemo(() => foldTopics(everyRoom ?? []), [everyRoom]);
  // A topic is in its room's row, which is the one marked while the topic is open. A search finds it by its own name.
  const listed = query.trim() ? (everyRoom ?? []) : rooms;
  const openTopic = everyRoom?.find((room) => room.chatId === opened.roomChatId && room.topic);
  const parentId = openTopic?.topic?.of;
  const open = parentId && !listed.some((room) => room.chatId === openTopic.chatId) ? { ...opened, roomChatId: parentId } : opened;
  const pins = data.status.data?.pins.ids;
  const view = useMemo(
    () => chatsView({ agents: data.agents, orchestrator: data.orchestrator, pins: pins ?? [], list: data.list.data && { ...data.list.data, rooms: [...listed] }, pinnedGroups, query, nameOf: data.nameOf }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `nameOf` reads `agents`, which is here
    [data.agents, data.orchestrator, pins, data.list.data, listed, pinnedGroups, query],
  );

  // What is open is read: its row is marked up to its newest line, here and as that line moves.
  const openRow = [...view.pinned, ...view.recent].find((row) => rowIsOpen(row, open));
  const openGroup = open.group ? groups.find((group) => groupKey(group) === open.group) : undefined;
  const { markSeen, lastSeen } = seen;
  const openKey = openRow?.key ?? (openGroup ? `group:${groupKey(openGroup)}` : undefined);
  const openAt = openRow?.at ?? openGroup?.at;
  const openId = opened.sessionId ?? opened.roomChatId ?? opened.group;
  const told = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (openTopic) markSeen(`room:${openTopic.chatId}`, openTopic.at);
  }, [openTopic?.chatId, openTopic?.at, markSeen]);
  useEffect(() => {
    // Said before it is marked, once for each conversation opened: a reply that comes while it is open is read there. A
    // new chat with the same agent is another conversation in the same row.
    const before = openKey && told.current !== `${openKey} ${openId}` ? lastSeen(openKey) : undefined;
    if (openKey && before !== undefined) {
      told.current = `${openKey} ${openId}`;
      // The row is the room's, and what was last seen of it says nothing of its topic.
      if (!openTopic) onOpened?.(before, openKey);
    }
    if (openKey && openAt) markSeen(openKey, openAt);
  }, [openKey, openId, openAt, openTopic, markSeen, lastSeen, onOpened]);

  const latestGroup = groups.reduce((latest, group) => Math.max(latest, group.at), 0);
  const { lookedAtGroups } = seen;
  useEffect(() => {
    if (tab === "groups") lookedAtGroups();
  }, [tab, latestGroup, lookedAtGroups]);

  const unread = (row: ChatRow) => !rowIsOpen(row, open) && seen.unread(row.key, row.at, fromAgent(row));
  const loading = data.status.isPending || (data.list.isPending && !data.list.isError);

  return (
    <aside aria-label="Chats" className={className}>
      <div className="flex shrink-0 flex-col gap-3 px-3 pt-4 pb-2 sm:px-4">
        <div className="flex items-center justify-between gap-2 px-1">
          <h1 className="font-display text-2xl font-medium tracking-tight text-base-content">Chats</h1>
          {/* Beside a conversation its bar says it: here on a phone alone, where the list is the whole screen. */}
          {copy ? <FromDevice copy={copy} className="mr-auto md:hidden" /> : null}
          <StartMenu data={data} />
        </div>
        <div className="flex items-center gap-2">
          <SearchInput value={query} onChange={setQuery} placeholder={tab === "chats" ? "Search chats" : "Search groups"} className="w-full min-w-0 flex-1" />
          {canPick ? <PeopleFilter value={whose} onChange={setWhose} /> : null}
        </div>
        <SegmentedTabs
          fill
          label="What to list"
          value={tab}
          onChange={setTab}
          tabs={[
            { value: "chats", label: "Chats" },
            {
              value: "groups",
              label: "Groups",
              after: (
                <>
                  {/* As many as Groups' All: the groups, and the rooms made here. */}
                  {groups.length + rooms.length > 0 ? <Count n={groups.length + rooms.length} /> : null}
                  {tab !== "groups" && seen.groupsNew(latestGroup) ? <span role="img" aria-label="New activity" className="size-2 rounded-full bg-accent" /> : null}
                </>
              ),
            },
          ]}
        />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-3 sm:px-3">
        {loading ? (
          <div className="px-1 pt-2">
            <ListLoading count={5} />
          </div>
        ) : tab === "groups" ? (
          <GroupsTab data={data} rooms={listed} query={query} openRow={open.roomChatId ? `room:${open.roomChatId}` : open.group ? `group:${open.group}` : undefined} seen={seen} />
        ) : whose !== "mine" ? (
          <EveryoneList data={data} query={query} whose={whose} current={open.sessionId} />
        ) : data.agents.length === 0 ? (
          <EmptyState icon={MessagesSquare} title="No agents yet" description={isAdmin(me) ? "Make an agent on Agents, and you can talk to it here." : "An admin makes the first one on Agents."} />
        ) : view.pinned.length === 0 && view.recent.length === 0 && view.untouched.length === 0 && view.gone.length === 0 ? (
          <p className="px-3 py-8 text-center text-sm text-base-content/65">Nothing matches “{query.trim()}”.</p>
        ) : (
          <div className="flex flex-col gap-0.5">
            {view.pinned.map((row) => (
              <ChatsRow key={row.key} row={row} data={data} current={rowIsOpen(row, open)} unread={unread(row)} />
            ))}
            {view.pinned.length > 0 && (view.recent.length > 0 || view.untouched.length > 0) ? <div className="mx-3 my-1.5 h-px bg-base-content/[0.08]" data-under-pinned /> : null}
            {view.recent.map((row) => (
              <ChatsRow key={row.key} row={row} data={data} current={rowIsOpen(row, open)} unread={unread(row)} />
            ))}
            {view.recent.length === 0 && !view.pinned.some((row) => row.entry?.sessionId) && !query.trim() ? (
              <p className="flex items-center gap-2 px-3 py-2 text-[13px] text-base-content/65">
                <UsersRound size={14} aria-hidden="true" className="shrink-0" />
                {canWrite(me) ? "Nobody has been talked to here yet. Pick an agent to say hi." : "Nobody has been talked to here yet."}
              </p>
            ) : null}
            {view.untouched.length > 0 ? <ListHeading>Not talked to yet</ListHeading> : null}
            {view.untouched.map((row) => (
              <ChatsRow key={row.key} row={row} data={data} current={false} unread={false} />
            ))}
            {/* Kept to read: nothing more is written in them while no agent has the id. */}
            {view.gone.length > 0 ? <ListHeading>Deleted agents</ListHeading> : null}
            {view.gone.map((row) => (
              <ChatsRow key={row.key} row={row} data={data} current={rowIsOpen(row, open)} unread={false} />
            ))}
          </div>
        )}
        {data.list.isError ? <p className="px-3 pt-3 text-xs text-base-content/65">The latest messages could not be loaded. Showing your agents only.</p> : null}
      </div>
    </aside>
  );
}
