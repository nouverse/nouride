/**
 * What matters in a room, over its chat: the messages pinned, its topics, and the automations that report here. One
 * line of three switches; the one pressed shows its first few, and pressed again puts them away. In a low window they
 * start put away, which leaves the chat its room. A topic has no topics of its own, so it has the other two.
 */

import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CalendarClock, ChevronRight, Pin, Plus, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { AutomationSummary, Room, RoomPin } from "@nouride/wire";
import { useKept } from "@/commons/hooks/use-kept";
import { useLow } from "@/commons/hooks/use-wide";
import { api } from "@/commons/lib/api";
import { whenNextRuns } from "@/commons/lib/automation-day";
import { cn } from "@/commons/lib/utils";
import { shortWhen } from "@/commons/lib/when";
import { startWords } from "@/commons/lib/automation-trigger";
import { preview } from "@/commons/lib/said";
import type { TopicRoom } from "../lib/topics";
import { TopicRow } from "./TopicRow";

const TABS = ["pins", "topics", "scheduled"] as const;
type Tab = (typeof TABS)[number];
type Shown = Tab | "none";
const LABELS: Record<Tab, string> = { pins: "Pins", topics: "Topics", scheduled: "Scheduled" };
const KEY = "nouride-room-brief";
const isShown = (value: unknown): value is Shown => value === "none" || TABS.some((tab) => tab === value);

const ROWS = 3;
const ROW = "flex min-h-12 w-full items-center gap-3 rounded-[14px] px-2 py-1.5 text-left transition-colors hover:bg-base-content/[0.05]";
const NEW = "flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-[14px] border border-dashed border-base-content/25 text-[13px] font-semibold hover:bg-base-content/[0.05]";

interface RoomBriefProps {
  room: Room;
  /** Null in a topic. */
  topics: TopicRoom[] | null;
  pins: RoomPin[];
  nameOf: (agentId: string) => string;
  isUnread: (room: TopicRoom) => boolean;
  /** The drawer with every topic is open: only the switches stay over it. */
  isFolded: boolean;
  /** Absent, as starting a topic is, for an account that only looks. */
  onUnpin: ((messageId: string) => void) | undefined;
  /** Shows the message in the chat, an older one once it is read. False: it is not there. */
  onGoTo: (messageId: string) => Promise<boolean>;
  onNewTopic: (() => void) | undefined;
  onAllTopics: () => void;
}

/** The automations that are on and send what they find to this room. */
function useScheduledHere(room: Room) {
  const list = useQuery({ queryKey: ["automations", "list", "mine"], queryFn: () => api.automations(), retry: false, staleTime: 60_000 });
  const reports = ({ delivery, target }: AutomationSummary) => (delivery.chatId ?? target.chatId) === room.chatId;
  return { timezone: list.data?.timezone ?? "UTC", scheduled: (list.data?.automations ?? []).filter((one) => one.enabled && one.delivery.mode !== "none" && reports(one)) };
}

export function RoomBrief({ room, topics, pins, nameOf, isUnread, isFolded, onUnpin, onGoTo, onNewTopic, onAllTopics }: RoomBriefProps) {
  const isLow = useLow();
  const [kept, keep] = useKept<Shown>(KEY, "topics", isShown);
  const [shownLow, setShownLow] = useState<Shown>("none");
  const [shown, setShown] = isLow ? [shownLow, setShownLow] : [kept, keep];
  const { timezone, scheduled } = useScheduledHere(room);
  const counts: Record<Tab, number> = { pins: pins.length, topics: topics?.length ?? 0, scheduled: scheduled.length };
  const tabs = TABS.filter((tab) => tab !== "topics" || topics);
  const open = isFolded ? undefined : tabs.find((tab) => tab === shown);
  const hasNew = topics?.some(isUnread) ?? false;

  return (
    <section aria-label="In this room" data-room-brief="" className="z-10 max-h-[50%] shrink-0 overflow-y-auto border-b border-base-content/[0.08] bg-base-100/80 px-2 py-1.5 sm:px-4">
      <div className="mx-auto w-full max-w-3xl">
        <div role="group" aria-label="Show" className="flex gap-1">
          {tabs.map((tab) => (
            <button
              key={tab}
              type="button"
              aria-expanded={open === tab}
              onClick={() => setShown(open === tab ? "none" : tab)}
              className={cn("flex min-h-9 items-center gap-1.5 rounded-xl px-3 text-[13px] font-semibold transition-colors", open === tab ? "bg-neutral text-neutral-content" : "text-base-content/80 hover:bg-base-content/[0.05]")}
            >
              {LABELS[tab]}
              <span className={cn("text-xs font-medium", open === tab ? "" : "text-base-content/65")}>{counts[tab]}</span>
              {tab === "topics" && hasNew ? <span role="img" aria-label="New" className="size-2 rounded-full bg-secondary" /> : null}
            </button>
          ))}
        </div>
        {/* With a phone's keyboard up there is room for the chat alone. */}
        <div className="[@media(max-height:30rem)]:hidden">
          {open === "pins" ? <Pins pins={pins} nameOf={nameOf} onUnpin={onUnpin} onGoTo={onGoTo} /> : null}
          {open === "topics" && topics ? <Topics topics={topics} nameOf={nameOf} isUnread={isUnread} onNew={onNewTopic} onAll={onAllTopics} /> : null}
          {open === "scheduled" ? <Scheduled room={room} scheduled={scheduled} timezone={timezone} writes={onNewTopic !== undefined} /> : null}
        </div>
      </div>
    </section>
  );
}

const Empty = ({ children }: { children: ReactNode }) => <p className="px-2 py-3 text-[13px] text-base-content/65">{children}</p>;

function Pins({ pins, nameOf, onUnpin, onGoTo }: { pins: RoomPin[]; nameOf: (agentId: string) => string } & Pick<RoomBriefProps, "onUnpin" | "onGoTo">) {
  /** Read here, whole: its message is not on the page to go to. */
  const [read, setRead] = useState<string | null>(null);
  const press = async (id: string) => setRead(read === id || (await onGoTo(id)) ? null : id);
  if (pins.length === 0) return <Empty>{onUnpin ? "Nothing pinned yet. Press … under a message, or hold it on a phone, then press Pin." : "Nothing pinned yet."}</Empty>;
  return (
    <ul className="pt-1">
      {pins.map((pin) => {
        const who = pin.agentId ? nameOf(pin.agentId) : (pin.name ?? "Someone");
        const whole = read === pin.id;
        return (
          <li key={pin.id} className="flex items-start">
            <button type="button" className={cn(ROW, "min-w-0 flex-1")} onClick={() => void press(pin.id)}>
              <Pin size={15} className="shrink-0 text-secondary" aria-hidden="true" />
              <span className="min-w-0 flex-1 leading-tight">
                <span className="block truncate text-xs font-semibold text-base-content/80">
                  {who} · {shortWhen(pin.at)}
                </span>
                <span className={cn("block text-sm", whole ? "whitespace-pre-wrap [overflow-wrap:anywhere]" : "truncate")}>{whole ? pin.text : preview(pin.text)}</span>
              </span>
            </button>
            {onUnpin ? (
              <button type="button" className="mt-1.5 grid size-9 shrink-0 place-items-center rounded-xl text-base-content/65 hover:bg-base-content/[0.05]" aria-label={`Unpin what ${who} said`} onClick={() => onUnpin(pin.id)}>
                <X size={15} aria-hidden="true" />
              </button>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function Topics({ topics, nameOf, isUnread, onNew, onAll }: { topics: TopicRoom[]; nameOf: (agentId: string) => string; isUnread: (room: TopicRoom) => boolean; onNew: (() => void) | undefined; onAll: () => void }) {
  return (
    <div className="pt-1">
      {topics.length === 0 ? <Empty>A topic keeps one subject apart, with its own history.</Empty> : null}
      {topics.slice(0, ROWS).map((room) => (
        <TopicRow key={room.chatId} room={room} nameOf={nameOf} unread={isUnread(room)} />
      ))}
      <div className="flex items-center gap-1 px-1 pt-1 pb-1.5">
        {onNew ? (
          <button type="button" className={NEW} onClick={onNew}>
            <Plus size={15} aria-hidden="true" /> New topic
          </button>
        ) : null}
        {topics.length > 0 ? (
          <button type="button" className="flex min-h-11 items-center gap-1 rounded-[14px] px-3 text-[13px] font-semibold text-base-content/80 hover:bg-base-content/[0.05]" onClick={onAll}>
            All topics <ChevronRight size={15} aria-hidden="true" />
          </button>
        ) : null}
      </div>
    </div>
  );
}

function Scheduled({ room, scheduled, timezone, writes }: { room: Room; scheduled: AutomationSummary[]; timezone: string; writes: boolean }) {
  return (
    <div className="pt-1">
      {scheduled.length === 0 ? <Empty>No automation reports here yet.</Empty> : null}
      {scheduled.map((one) => (
        <Link key={one.id} to="/automations/$id" params={{ id: one.id }} className={ROW}>
          <CalendarClock size={16} className="shrink-0 text-secondary" aria-hidden="true" />
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate text-sm font-semibold">{one.name}</span>
            <span className="block truncate text-[13px] text-base-content/65 first-letter:uppercase">{startWords(one.trigger, timezone)}</span>
          </span>
          {one.nextRunAt ? <span className="shrink-0 text-xs text-base-content/65">{whenNextRuns(one.nextRunAt, Date.now(), timezone)}</span> : null}
        </Link>
      ))}
      {writes ? (
        <div className="flex px-1 pt-1 pb-1.5">
          <Link to="/automations/new" search={{ gateway: room.gatewayId, chat: room.chatId }} className={NEW}>
            <Plus size={15} aria-hidden="true" /> New schedule
          </Link>
        </div>
      ) : null}
    </div>
  );
}
