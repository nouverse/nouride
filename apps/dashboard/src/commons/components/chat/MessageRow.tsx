/**
 * One message of a conversation, and under it what can be done with it: Reply, Copy and, in a room, … with Start topic
 * and Pin. Each is an icon alone, its name in its label and under a pointer.
 *
 * With a pointer that hovers the row shows as the message is pointed at or has the keyboard's focus, and always under the
 * newest one. With a finger it stands under an agent's message, and a person's own bubble has none. It is small on every
 * screen, since it is under message after message; what a finger presses reaches past what is drawn. A finger held on any
 * message brings up all of it in a sheet (`Messages.tsx`).
 *
 * The frame is around the whole message; the row stands where the message puts it, under a person's bubble or at the foot
 * of an agent's column, beside its cat. A message drawn with no frame has no row.
 */

import { createContext, useContext, type ReactNode } from "react";
import { Ellipsis, Hash, Pin, PinOff, Reply } from "lucide-react";
import { CopyButton } from "@/commons/components/ui/CopyButton";
import { DropdownMenu } from "@/commons/components/ui/DropdownMenu";
import { useHold } from "@/commons/hooks/use-hold";
import { useMessageActs, useRoomActions, type MessageActs, type RoomActions } from "@/commons/lib/message-acts";
import type { SaidMessage } from "@/commons/lib/said";
import { cn } from "@/commons/lib/utils";

const SaidContext = createContext<SaidMessage | null>(null);

const MENU = "rounded-[18px] border border-base-content/[0.08] bg-base-100 p-1.5 shadow-soft";
const ITEM = "min-h-11 content-center gap-3 rounded-xl text-sm font-medium";
/** Between one message and the next. The row under a message takes most of its room from it. */
export const BETWEEN_MESSAGES = "space-y-5 by-finger:space-y-3.5";
/** Drawn back by its buttons' own padding, so the first icon lines up with the message's words. */
const ROW = "flex items-center gap-0.5 -mt-0.5 -mb-2.5 opacity-(--acts) has-[[aria-expanded=true]]:opacity-100 transition-opacity duration-150";
const ACT =
  "inline-flex h-6 items-center rounded-lg px-1.5 text-base-content/65 transition-colors hover:bg-base-content/[0.06] hover:text-base-content aria-expanded:bg-base-content/[0.06] aria-expanded:text-base-content [&_svg]:size-3.5";
/** Under an agent's message it is a finger's as well, each button pressed 44 px high; under a person's it is a mouse's alone. */
const FINGERS = {
  row: "by-finger:mt-0 by-finger:-mb-1 by-finger:-ml-[9px] by-finger:gap-1 by-finger:opacity-100",
  act: "by-finger:relative by-finger:min-w-8 by-finger:justify-center by-finger:before:absolute by-finger:before:-inset-x-0.5 by-finger:before:-inset-y-2.5 by-finger:before:content-['']",
};
const MOUSES = { row: "[@media(hover:none)]:hidden", act: "" };
/** The light on a message somebody goes to (`goToMessage`), over it and a little past its edges. */
const LIT =
  "data-lit:relative data-lit:after:pointer-events-none data-lit:after:absolute data-lit:after:-inset-x-2 data-lit:after:-inset-y-1.5 data-lit:after:animate-lit data-lit:after:rounded-[18px] data-lit:after:bg-secondary/15 data-lit:after:opacity-0 data-lit:after:[animation-duration:1600ms]";

/** Answers it, where something can be written and the daemon can find it by its id. */
export const replyTo = (said: SaidMessage | null, reply: MessageActs["reply"]): (() => void) | undefined => (said?.id && reply ? () => reply(said) : undefined);

/** What a message of a room can do besides, each with its picture. */
export function roomActsOf(said: SaidMessage, room: RoomActions | null): { title: string; icon: ReactNode; press: () => void }[] {
  const { id } = said;
  const may = room?.may;
  if (!id || !may) return [];
  const isPinned = room.isPinned(id);
  return [
    { title: "Start topic", icon: <Hash size={16} aria-hidden="true" />, press: () => may.startTopic(said) },
    { title: isPinned ? "Unpin" : "Pin", icon: isPinned ? <PinOff size={16} aria-hidden="true" /> : <Pin size={16} aria-hidden="true" />, press: () => may.togglePin(id) },
  ];
}

/** `isLast`: the newest message, where it has no id for the conversation to name it by. */
export function MessageFrame({ said, isLast = false, children }: { said: SaidMessage | null; isLast?: boolean; children: ReactNode }) {
  const { last, reply, show } = useMessageActs();
  const room = useRoomActions();
  const hold = useHold(() => said && show?.(said, "all"));
  if (!said) return children;
  const isNewest = isLast || (said.id !== undefined && said.id === last);
  const hasActs = said.text !== "" || replyTo(said, reply) !== undefined || roomActsOf(said, room).length > 0;
  return (
    <SaidContext.Provider value={said}>
      <div
        data-message={said.id}
        data-last={isNewest ? "" : undefined}
        className={cn("scroll-my-4", LIT, isNewest ? "[--acts:1]" : "[--acts:0] hover:not-has-[[data-message]:hover]:[--acts:1] has-[:focus-visible]:[--acts:1]")}
        {...(show && hasActs ? hold : {})}
      >
        {children}
      </div>
    </SaidContext.Provider>
  );
}

/** `end`: under a bubble on the right. */
export function MessageRow({ end = false }: { end?: boolean }) {
  const said = useContext(SaidContext);
  const { wide, reply, show } = useMessageActs();
  const room = useRoomActions();
  const answer = replyTo(said, reply);
  const more = said ? roomActsOf(said, room) : [];
  if (!said || (!answer && !said.text && more.length === 0)) return null;
  const { row, act } = said.from === "agent" ? FINGERS : MOUSES;
  return (
    <div data-message-row="" className={cn(ROW, end ? "-mr-1.5" : "-ml-1.5", row)}>
      {answer ? (
        <button type="button" className={cn(ACT, act)} aria-label="Reply" title="Reply" onClick={answer}>
          <Reply aria-hidden="true" />
        </button>
      ) : null}
      {said.text ? <CopyButton iconOnly text={said.text} className={cn(ACT, act)} /> : null}
      {more.length === 0 ? null : wide || !show ? (
        <DropdownMenu trigger={<Ellipsis aria-hidden="true" />} triggerClassName={cn(ACT, act)} ariaLabel="More for this message" width={208} align={end ? "end" : "start"} menuClassName={MENU}>
          {(close) =>
            more.map(({ title, icon, press }) => (
              <li key={title}>
                <button type="button" className={ITEM} onClick={() => (close(), press())}>
                  {icon} {title}
                </button>
              </li>
            ))
          }
        </DropdownMenu>
      ) : (
        <button type="button" className={cn(ACT, act)} aria-label="More for this message" aria-haspopup="dialog" onClick={() => show(said, "more")}>
          <Ellipsis aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

/** Says a message is pinned in its room: beside an agent's name, over a person's own bubble. */
export function PinnedMark() {
  const said = useContext(SaidContext);
  const room = useRoomActions();
  if (!said?.id || !room?.isPinned(said.id)) return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-secondary" data-pinned="">
      <Pin size={13} aria-hidden="true" />
      Pinned
    </span>
  );
}
