/**
 * A room's bar: its name, its members as the `@name` a person types to reach each, who answers a message that tags
 * nobody (the router's own answer, from `/chat-list`) and, for an admin, the choice of who does (`RoomAnswer.tsx`),
 * adding an agent, and a menu to rename it, take an agent out, or delete it.
 *
 * Members are shown as their tags rather than faces alone: a tag is typed, and `@nero` here is the same string the router
 * matches. On a phone the tags give way to their names in a line under the room's, and who answers is picked from the
 * room's menu.
 *
 * A topic's bar goes back to the room it was made in, says which that is, and its menu marks it as done.
 */

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { AtSign, ChevronLeft, CircleCheck, Ellipsis, Hash, Pencil, RotateCcw, Trash2, UserMinus } from "lucide-react";
import type { ChatListRoom, Room, RoomTopic } from "@nouride/wire";
import { AgentAvatar } from "@/commons/components/agents/AgentAvatar";
import { AgentSelect } from "@/commons/components/agents/AgentSelect";
import { AgentTag } from "@/commons/components/chat/AgentTag";
import { StackedAvatars } from "@/commons/components/chat/Avatars";
import { useConfirm } from "@/commons/components/ui/confirm";
import { DropdownMenu } from "@/commons/components/ui/DropdownMenu";
import { useToast } from "@/commons/components/ui/toast";
import { useWide } from "@/commons/hooks/use-wide";
import { api } from "@/commons/lib/api";
import { canWrite, isAdmin, useMe } from "@/commons/lib/session";
import { cn } from "@/commons/lib/utils";
import type { ChatListData } from "../hooks/use-chat-list";
import { HEADER_BUTTON } from "./AgentHeader";
import { NameForm } from "./NameForm";
import { RoomAnswerChoices, RoomAnswerMenu, useRoomAnswer, type RoomAnswer } from "./RoomAnswer";

const MENU = "rounded-2xl border border-base-content/[0.08] bg-base-100 p-1.5 shadow-soft";

/** What a change to the room has to refresh: the list beside it, and the room's own header and transcript. */
function useRoomRefresh(chatId: string) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: ["rooms"] });
    void queryClient.invalidateQueries({ queryKey: ["chat-list"] });
    void queryClient.invalidateQueries({ queryKey: ["transcript", "room", chatId] });
  };
}

export function RoomHeader({ room, data, said, onDelete, deleting }: { room: Room; data: ChatListData; /** Who answers there with no tag, and the room's own choice of it, as the chat list says them. */ said: Pick<ChatListRoom, "mention" | "untagged"> | undefined; onDelete: () => void; deleting: boolean }) {
  const toast = useToast();
  const refresh = useRoomRefresh(room.chatId);
  const [renaming, setRenaming] = useState(false);
  const members = room.members.map((member) => member.agentId);
  const name = room.title ?? members.map(data.nameOf).join(", ");
  const { topic } = room;
  const parent = topic ? data.list.data?.rooms.find((one) => one.chatId === topic.of) : undefined;
  const untagged = said?.untagged;
  // An admin's to change, as `/mention` in the room is: anyone else reads who answers.
  const me = useMe().data ?? null;
  const admin = isAdmin(me);
  const answer = useRoomAnswer(room, said, { name, nameOf: data.nameOf, refresh });
  const rename = useMutation({
    mutationFn: (title: string | null) => api.renameRoom(room.chatId, title),
    onSuccess: () => {
      setRenaming(false);
      refresh();
    },
    onError: (error: unknown) => toast.error("Could not rename the room", error),
  });

  return (
    <header className="z-20 flex shrink-0 flex-col gap-2.5 border-b border-base-content/[0.08] bg-base-100/80 px-2 py-2.5 backdrop-blur-xl sm:px-5 sm:py-3">
      <div className="flex min-w-0 items-center gap-1.5 sm:gap-2.5">
        {parent ? (
          <Link to="/chat/room/$chatId" params={{ chatId: parent.chatId }} className="btn btn-ghost btn-square size-11 shrink-0 rounded-[14px]" aria-label="Back to the room">
            <ChevronLeft size={22} aria-hidden="true" />
          </Link>
        ) : (
          <Link to="/chat" className="btn btn-ghost btn-square size-11 shrink-0 rounded-[14px] md:hidden" aria-label="Back to chats">
            <ChevronLeft size={22} aria-hidden="true" />
          </Link>
        )}
        <StackedAvatars faces={data.faces(members)} />
        {renaming ? (
          <NameForm label={topic ? "Topic name" : "Room name"} name={room.title ?? ""} placeholder={topic ? "Topic name" : "Room name"} saving={rename.isPending} // A topic is known by its name: emptied, it keeps the one it had.
            onSave={(title) => (topic && title === null ? setRenaming(false) : rename.mutate(title))} onClose={() => setRenaming(false)} className="flex-1 pl-1" />
        ) : (
          <>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5 pl-1">
              <h2 className="min-w-0 truncate font-display text-lg font-medium tracking-tight text-base-content">
                {topic ? <Hash size={17} className="mr-1 inline-block align-[-2px] text-secondary" aria-hidden="true" /> : null}
                {name}
              </h2>
              <p className="truncate text-xs text-base-content/65">
                <span className="md:hidden">{members.map(data.nameOf).join(", ")} and you</span>
                <span className="max-md:hidden">
                  {topic ? topicWords(topic, parent, data.nameOf) : "A room"} · {members.length === 1 ? "1 agent" : `${members.length} agents`} and you
                </span>
              </p>
            </div>
            {/* Neither for an account that only looks: all in them would be refused. */}
            {canWrite(me) ? (
              <>
                <AddAgentMenu room={room} data={data} refresh={refresh} />
                <RoomMenu room={room} data={data} refresh={refresh} answer={admin ? answer : null} onRename={() => setRenaming(true)} onDelete={onDelete} deleting={deleting} />
              </>
            ) : null}
          </>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 max-md:hidden">
        <ul aria-label="In this room" className="contents">
          {members.map((agentId) => {
            const look = data.looks.get(agentId);
            return (
              <li key={agentId} className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full border border-base-content/[0.08] bg-base-100 py-0.5 pr-2.5 pl-0.5 text-xs">
                {look ? <AgentAvatar look={look} name={data.nameOf(agentId)} size="xxs" className="rounded-full" /> : null}
                <AgentTag agentId={agentId} bare className="truncate font-mono">
                  @{agentId}
                </AgentTag>
                {untagged === agentId ? <span className="shrink-0 text-secondary">answers when nobody is tagged</span> : null}
              </li>
            );
          })}
        </ul>
        {admin ? <RoomAnswerMenu answer={answer} /> : null}
      </div>
    </header>
  );
}

/** What a topic's bar says it is: "Topic in Launch · Research · Done". */
function topicWords(topic: RoomTopic, parent: ChatListRoom | undefined, nameOf: (agentId: string) => string): string {
  const from = parent ? `Topic in ${parent.title || parent.members.map(nameOf).join(", ")}` : "Topic";
  return [from, topic.tag, topic.doneAt ? "Done" : undefined].filter(Boolean).join(" · ");
}

/** Marks a topic as done, or opens it again: done, it stays in its room, after the open ones. */
function TopicDone({ room, refresh, close }: { room: Room; refresh: () => void; close: () => void }) {
  const toast = useToast();
  const done = Boolean(room.topic?.doneAt);
  const change = useMutation({
    mutationFn: () => api.setTopicDone(room.chatId, !done),
    onSuccess: refresh,
    onError: (error: unknown) => toast.error("Could not change the topic", error),
  });
  return (
    <li>
      <button type="button" className="min-h-11 gap-3 rounded-xl text-sm" onClick={() => { close(); change.mutate(); }}>
        {done ? <RotateCcw size={16} aria-hidden="true" /> : <CircleCheck size={16} aria-hidden="true" />} {done ? "Open again" : "Mark as done"}
      </button>
    </li>
  );
}

/** Add agent: every agent not in the room yet, with the tag it will be reached by. */
function AddAgentMenu({ room, data, refresh }: { room: Room; data: ChatListData; refresh: () => void }) {
  const toast = useToast();
  const members = room.members.map((member) => member.agentId);
  const available = data.agents.filter((agent) => !members.includes(agent.id));
  // A phone's bar has no room for both words: one letter of them was drawn.
  const wide = useWide();
  const addMember = useMutation({
    mutationFn: (agentId: string) => api.addRoomMember(room.chatId, agentId),
    onSuccess: (result, agentId) => {
      refresh();
      if (result.added) toast.success(`${data.nameOf(agentId)} joined the room`);
    },
    onError: (error: unknown) => toast.error("Could not add the agent", error),
  });
  if (available.length === 0) return null;
  // The agent picker every form has, as the header's button: a name typed finds one among a dozen, and each row says
  // the tag it will be reached by.
  return (
    <AgentSelect
      label="Add an agent to this room"
      placeholder={wide ? "Add agent" : "Add"}
      className={cn(HEADER_BUTTON, "font-semibold max-sm:w-auto max-sm:px-3")}
      width={280}
      disabled={addMember.isPending}
      picks={available.map((agent) => ({ value: agent.id, name: agent.displayName || agent.id, about: agent.headline ?? null, look: data.looks.get(agent.id), detail: `@${agent.id}` }))}
      value=""
      onChange={(agentId) => addMember.mutate(agentId)}
    />
  );
}

/** The room's menu: rename it, take an agent out, delete it — each asked first where it cannot be undone. */
function RoomMenu({ room, data, refresh, answer, onRename, onDelete, deleting }: { room: Room; data: ChatListData; refresh: () => void; /** Who answers with no tag, for an admin on a phone; null for anyone else. */ answer: RoomAnswer | null; onRename: () => void; onDelete: () => void; deleting: boolean }) {
  const toast = useToast();
  const { ask, dialog } = useConfirm();
  const kind = room.topic ? "topic" : "room";
  const hasTopics = data.list.data?.rooms.some((one) => one.topic?.of === room.chatId);
  const members = room.members.map((member) => member.agentId);
  const removeMember = useMutation({
    mutationFn: (agentId: string) => api.removeRoomMember(room.chatId, agentId),
    onSuccess: (_result, agentId) => {
      refresh();
      toast.info(`${data.nameOf(agentId)} left the room`, "What it already said stays in the room.");
    },
    onError: (error: unknown) => toast.error("Could not remove the agent", error),
  });
  return (
    <>
      <DropdownMenu trigger={<Ellipsis size={17} aria-hidden="true" />} triggerClassName={cn(HEADER_BUTTON, "w-11 px-0 sm:w-9")} ariaLabel="More for this room" width={260} menuClassName={MENU}>
        {(close) => (
          <MenuPages answer={answer} close={close}>
            {(whoAnswers) => (
              <>
                <li>
                  <button type="button" className="min-h-11 gap-3 rounded-xl text-sm" onClick={() => { close(); onRename(); }}>
                    <Pencil size={16} aria-hidden="true" /> Rename {kind}
                  </button>
                </li>
                {room.topic ? <TopicDone room={room} refresh={refresh} close={close} /> : null}
                {whoAnswers}
                {members.length > 1
                  ? members.map((agentId) => (
                      <li key={agentId}>
                        <button
                          type="button"
                          className="min-h-11 gap-3 rounded-xl text-sm"
                          disabled={removeMember.isPending}
                          onClick={async () => {
                            close();
                            const confirmed = await ask({
                              title: `Take ${data.nameOf(agentId)} out of this room?`,
                              body: <>It stops getting messages here. What it already said stays in the room.</>,
                              confirmLabel: "Take out",
                            });
                            if (confirmed) removeMember.mutate(agentId);
                          }}
                        >
                          <UserMinus size={16} aria-hidden="true" /> Take {data.nameOf(agentId)} out
                        </button>
                      </li>
                    ))
                  : null}
                <li>
                  <button
                    type="button"
                    className="min-h-11 gap-3 rounded-xl text-sm text-error"
                    disabled={deleting}
                    onClick={async () => {
                      close();
                      const confirmed = await ask({
                        title: `Delete this ${kind}?`,
                        body: (
                          <>
                            The {kind}, its history, and every member&apos;s conversation in it are deleted: {members.join(", ")}. Anything running here is cancelled. {hasTopics ? "Its topics stay, each a room of its own. " : null}There is no undo.
                          </>
                        ),
                        confirmLabel: `Delete ${kind}`,
                      });
                      if (confirmed) onDelete();
                    }}
                  >
                    <Trash2 size={16} aria-hidden="true" /> Delete {kind}
                  </button>
                </li>
              </>
            )}
          </MenuPages>
        )}
      </DropdownMenu>
      {dialog}
    </>
  );
}

/**
 * The room's menu and, on a phone, a second page of it: who answers with no tag. From a laptop up that is picked
 * beside the members' tags, which a phone does not draw. Drawn only while the menu is open, so it opens on its first
 * page each time.
 */
function MenuPages({ answer, close, children }: { answer: RoomAnswer | null; close: () => void; /** The menu's first page, handed the entry that opens the second to put among its own. */ children: (whoAnswers: ReactNode) => ReactNode }) {
  const [picking, setPicking] = useState(false);
  if (picking && answer) {
    return (
      <>
        <li>
          <button type="button" className="min-h-11 gap-3 rounded-xl text-sm" onClick={() => setPicking(false)}>
            <ChevronLeft size={16} aria-hidden="true" /> Back
          </button>
        </li>
        <RoomAnswerChoices answer={answer} close={close} />
      </>
    );
  }
  return children(
    answer ? (
      <li className="md:hidden">
        <button type="button" className="min-h-11 gap-3 rounded-xl text-sm" onClick={() => setPicking(true)}>
          <AtSign size={16} aria-hidden="true" /> Who answers with no tag
        </button>
      </li>
    ) : null,
  );
}
