/**
 * A room's settings, in one place: its name, who answers a message that tags nobody, the agents in it, whether a topic
 * is done, and deleting it. The room's bar has the one button that opens them, and its name does too.
 *
 * Each is saved as it is changed: there is no Save. An agent taken out and the room deleted are asked about first. Who
 * answers is an admin's, as `/mention` in the room is, and anyone else reads it. An account that only looks reads all
 * of it: the daemon refuses every change it would ask for.
 */

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CircleCheck, RotateCcw, Trash2 } from "lucide-react";
import type { OpenRoom, UntaggedAnswer } from "@nouride/wire";
import { AgentMultiSelect } from "@/commons/components/agents/AgentMultiSelect";
import { WhoAnswers } from "@/commons/components/chat/WhoAnswers";
import { useConfirm } from "@/commons/components/ui/confirm";
import { DialogSheet } from "@/commons/components/ui/DialogSheet";
import { useToast } from "@/commons/components/ui/toast";
import { useAgentPicks } from "@/commons/hooks/use-agent-picks";
import { useShownMutation } from "@/commons/hooks/use-shown-mutation";
import { orchestratorFirst } from "@/commons/lib/agents";
import { api } from "@/commons/lib/api";
import { canWrite, isAdmin, useMe } from "@/commons/lib/session";
import { cn } from "@/commons/lib/utils";
import type { ChatListData } from "../hooks/use-chat-list";
import { kindOf, type RoomKind } from "../lib/topics";
import { composing } from "@/commons/lib/enter-sends";

/** As the daemon holds a name to. */
const NAME_MAX = 100;

interface SettingsProps {
  room: OpenRoom;
  /** What it is called: its name, or its agents' where it has none. */
  name: string;
  /** Who answers there with no tag, by the newest word of it the page has. */
  answers: UntaggedAnswer;
  data: ChatListData;
  onClose: () => void;
  onDelete: (room: OpenRoom) => void;
  deleting: boolean;
}

export function RoomSettings({ open, onClose, ...settings }: SettingsProps & { open: boolean }) {
  return (
    <DialogSheet value={open ? settings.room : null} label={settings.room.topic ? "Topic settings" : "Room settings"} onClose={onClose}>
      {() => <Settings open={open} {...settings} />}
    </DialogSheet>
  );
}

/** Every place that shows the room, read again: resolved once each has been. */
function useRoomRefresh(chatId: string) {
  const queryClient = useQueryClient();
  return () => Promise.all([["rooms"], ["chat-list"], ["transcript", "room", chatId], ["groups"]].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
}

function Settings({ open, room, name, answers, data, onDelete, deleting }: Omit<SettingsProps, "onClose"> & { open: boolean }) {
  const me = useMe().data ?? null;
  const writes = canWrite(me);
  const kind = kindOf(room);
  const members = room.members.map((member) => member.agentId);
  const refresh = useRoomRefresh(room.chatId);
  const { ask, dialog } = useConfirm();
  const agents = orchestratorFirst(data.agents, data.orchestrator).map((agent) => ({ id: agent.id, name: data.nameOf(agent.id) }));
  const hasTopics = data.list.data?.rooms.some((one) => one.topic?.of === room.chatId);

  const remove = async () => {
    const confirmed = await ask({
      title: `Delete this ${kind}?`,
      body: (
        <>
          The {kind}, its history, and every member&apos;s conversation in it are deleted: {members.map(data.nameOf).join(", ")}. Anything running here is cancelled. {hasTopics ? "Its topics stay, each a room of its own. " : null}There is no undo.
        </>
      ),
      confirmLabel: `Delete ${kind}`,
    });
    if (confirmed) onDelete(room);
  };

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {writes ? (
        <RoomName room={room} open={open} emptied={room.topic ? "Topic name" : members.map(data.nameOf).join(", ")} refresh={refresh} />
      ) : (
        <Setting title="Name">
          <p className="text-sm [overflow-wrap:anywhere]">{name}</p>
        </Setting>
      )}
      <Setting title="Who answers a message with no tag">
        <WhoAnswers
          room={{ gatewayId: room.gatewayId, chatId: room.chatId, name, dashboard: true, agents: members, ...answers }}
          agents={agents}
          orchestrator={data.orchestrator}
          editable={isAdmin(me)}
          onChanged={refresh}
          className="w-full"
        />
      </Setting>
      <Setting title={`Agents in this ${kind}`}>
        <RoomAgents room={room} kind={kind} members={members} nameOf={data.nameOf} ask={ask} refresh={refresh} writes={writes} />
      </Setting>
      {writes ? (
        <div className="-mx-3 flex flex-col items-start">
          {room.topic ? <TopicDone room={room} refresh={refresh} /> : null}
          <button type="button" className={cn(ROW, "text-error hover:bg-error/10")} disabled={deleting} onClick={() => void remove()}>
            <Trash2 size={17} aria-hidden="true" /> Delete {kind}
          </button>
        </div>
      ) : null}
      {dialog}
    </div>
  );
}

/** What is done to the room as a whole, a row each. */
const ROW = "btn btn-ghost h-11 min-h-11 gap-2.5 rounded-[14px] px-3 text-sm font-semibold";

function Setting({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <h3 className="font-sans text-sm font-semibold">{title}</h3>
      {children}
    </div>
  );
}

/**
 * Its name, saved on Enter, as the field is left, and as the settings are put away around it. Escape puts back the name
 * it has and leaves the settings open. Emptied, a room goes by its agents' names (`emptied`); a topic is known by
 * its name, and keeps the one it has.
 */
function RoomName({ room, open, emptied, refresh }: { room: OpenRoom; open: boolean; emptied: string; refresh: () => Promise<unknown> }) {
  const toast = useToast();
  const held = room.title ?? "";
  /** What is typed and not the room's name yet; null while the field shows the name it has. */
  const [typed, setTyped] = useState<string | null>(null);
  /** The name on its way, so one saved by Enter is not sent again as the field is left. */
  const going = useRef<string | null>(null);
  const rename = useMutation({
    mutationFn: (next: string) => api.renameRoom(room.chatId, next || null),
    onSuccess: async (_answer, next) => {
      toast.success(next ? `Renamed to ${next}` : "Named after its agents");
      await refresh();
      setTyped((now) => (now?.trim() === next ? null : now));
    },
    onError: (error: unknown) => toast.error(`Could not rename the ${room.topic ? "topic" : "room"}`, error),
    onSettled: () => (going.current = null),
  });
  const save = () => {
    const next = typed?.trim() ?? held;
    if (next === held || (next === "" && room.topic)) return setTyped(null);
    if (next === going.current) return;
    going.current = next;
    rename.mutate(next);
  };
  const latest = useRef(save);
  latest.current = save;
  // Put away by a swipe or by Escape, or with the page gone back from, the field is never told that it was left.
  useEffect(() => (open ? () => latest.current() : undefined), [open]);

  return (
    <label className="flex flex-col gap-1.5 text-sm font-semibold">
      Name
      <input
        className="input w-full rounded-[14px] font-medium"
        value={typed ?? held}
        maxLength={NAME_MAX}
        placeholder={emptied}
        onChange={(event) => setTyped(event.target.value)}
        onBlur={save}
        onKeyDown={(event) => {
          if (composing(event)) return;
          if (event.key === "Enter") save();
          if (event.key !== "Escape" || typed === null) return;
          // The field's own: the settings close on the next one.
          event.stopPropagation();
          setTyped(null);
        }}
      />
    </label>
  );
}

/** The agents in the room: one more joins at a press, one is taken out once asked about, and the last one stays. */
function RoomAgents({ room, kind, members, nameOf, ask, refresh, writes }: { room: OpenRoom; kind: RoomKind; members: string[]; nameOf: ChatListData["nameOf"]; ask: ReturnType<typeof useConfirm>["ask"]; refresh: () => Promise<unknown>; writes: boolean }) {
  const toast = useToast();
  const { picks } = useAgentPicks();
  const join = useMutation({
    mutationFn: (agentId: string) => api.addRoomMember(room.chatId, agentId),
    onSuccess: async (result, agentId) => {
      if (result.added) toast.success(`${nameOf(agentId)} joined the ${kind}`);
      await refresh();
    },
    onError: (error: unknown) => toast.error("Could not add the agent", error),
  });
  const leave = useMutation({
    mutationFn: (agentId: string) => api.removeRoomMember(room.chatId, agentId),
    onSuccess: async (_result, agentId) => {
      toast.info(`${nameOf(agentId)} left the ${kind}`, `What it already said stays in the ${kind}.`);
      await refresh();
    },
    onError: (error: unknown) => toast.error("Could not remove the agent", error),
  });
  const change = async (next: string[]) => {
    const joins = next.find((agentId) => !members.includes(agentId));
    if (joins) return join.mutate(joins);
    const leaves = members.find((agentId) => !next.includes(agentId));
    if (!leaves) return;
    const confirmed = await ask({
      title: `Take ${nameOf(leaves)} out of this ${kind}?`,
      body: <>It stops getting messages here. What it already said stays in the {kind}.</>,
      confirmLabel: "Take out",
    });
    if (confirmed) leave.mutate(leaves);
  };
  return <AgentMultiSelect label={`Agents in this ${kind}`} picks={picks} selected={members} least={1} onChange={writes ? (next) => void change(next) : undefined} disabled={join.isPending || leave.isPending} />;
}

/** Marks a topic as done, or opens it again: done, it stays in its room, after the open ones. */
function TopicDone({ room, refresh }: { room: OpenRoom; refresh: () => Promise<unknown> }) {
  const toast = useToast();
  const done = Boolean(room.topic?.doneAt);
  const change = useShownMutation({
    mutationFn: () => api.setTopicDone(room.chatId, !done),
    onSuccess: refresh,
    onError: (error: unknown) => toast.error("Could not change the topic", error),
  });
  return (
    <button type="button" className={ROW} disabled={change.isPending} onClick={() => change.mutate()}>
      {done ? <RotateCcw size={17} aria-hidden="true" /> : <CircleCheck size={17} aria-hidden="true" />} {done ? "Open again" : "Mark as done"}
    </button>
  );
}
