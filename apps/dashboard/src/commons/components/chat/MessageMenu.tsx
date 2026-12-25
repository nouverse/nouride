/**
 * The menu of one message in a room: Start topic, Reply, Pin, Copy. Opened with a right click, with a long press on a
 * phone, or with its button, which shows as the message is pointed at. The button moves down a long message with the
 * reader: a menu whose button is out of sight closes itself.
 */

import { Copy, Ellipsis, Hash, Pin, PinOff, Reply } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import { DropdownMenu } from "@/commons/components/ui/DropdownMenu";
import { useToast } from "@/commons/components/ui/toast";
import type { Entry } from "@/commons/lib/interleave";
import { useRoomActions, type RoomActions, type SaidMessage } from "@/commons/lib/room-actions";
import { splitThinking } from "@/commons/lib/steps";

const MENU = "rounded-[18px] border border-base-content/[0.08] bg-base-100 p-1.5 shadow-soft";
const ITEM = "min-h-11 content-center gap-3 rounded-xl text-sm font-medium";

function saidIn(entry: Entry, nameOf: (agentId: string) => string): SaidMessage | null {
  if (entry.kind === "message") {
    const { id, senderName, text, at } = entry.message;
    return text.trim() ? { id, who: senderName?.trim() || "Someone", text, at, from: "person" } : null;
  }
  if (entry.kind !== "turn") return null;
  const text = entry.turn.question?.text ?? splitThinking(entry.turn.reply).content;
  return text.trim() ? { id: entry.turn.id, who: nameOf(entry.turn.agentId), text, at: entry.at, from: "agent" } : null;
}

export function MessageMenu({ entry, nameOf, children }: { entry: Entry; nameOf: (agentId: string) => string; children: ReactNode }) {
  const actions = useRoomActions();
  const said = actions ? saidIn(entry, nameOf) : null;
  if (!actions || !said) return children;

  const openByPress = (event: MouseEvent<HTMLDivElement>) => {
    // A link has a menu of its own.
    if ((event.target as Element).closest("a, button")) return;
    const isLongPress = (event.nativeEvent as PointerEvent).pointerType === "touch";
    // Words selected with a mouse are being copied. A long press selects the word under it by itself.
    if (isLongPress) window.getSelection()?.removeAllRanges();
    else if (window.getSelection()?.toString()) return;
    const button = event.currentTarget.querySelector<HTMLButtonElement>("[data-message-menu] button");
    if (!button) return;
    event.preventDefault();
    button.click();
  };

  return (
    <div className="group/message relative scroll-mt-4 rounded-2xl" data-message={said.id} onContextMenu={openByPress}>
      {children}
      <span data-message-menu="" className={`pointer-events-none absolute -top-1 bottom-0 ${said.from === "agent" ? "right-0" : "left-0"}`}>
        <span className="sticky top-2 block rounded-xl bg-base-100 opacity-0 transition-opacity group-hover/message:opacity-100 focus-within:opacity-100 has-[[aria-expanded=true]]:opacity-100 [@media(hover:hover)]:pointer-events-auto">
        <DropdownMenu
          trigger={<Ellipsis size={16} aria-hidden="true" />}
          triggerClassName="grid size-9 place-items-center rounded-xl text-base-content/65 hover:bg-base-content/[0.06] hover:text-base-content"
          ariaLabel="More for this message"
          width={208}
          align={said.from === "agent" ? "end" : "start"}
          menuClassName={MENU}
        >
          {(close) => <MenuItems said={said} actions={actions} close={close} />}
        </DropdownMenu>
        </span>
      </span>
    </div>
  );
}

function MenuItems({ said, actions, close }: { said: SaidMessage; actions: RoomActions; close: () => void }) {
  const toast = useToast();
  const isPinned = actions.isPinned(said.id);
  const press = (act: (message: SaidMessage) => void) => () => {
    close();
    act(said);
  };
  const copy = () => {
    navigator.clipboard.writeText(said.text).then(
      () => toast.success("Copied"),
      (error: unknown) => toast.error("Could not copy the message", error),
    );
  };
  return (
    <>
      <li>
        <button type="button" className={`${ITEM} bg-secondary/10 text-secondary`} onClick={press(actions.startTopic)}>
          <Hash size={16} aria-hidden="true" /> Start topic
        </button>
      </li>
      <li>
        <button type="button" className={ITEM} onClick={press(actions.reply)}>
          <Reply size={16} aria-hidden="true" /> Reply
        </button>
      </li>
      <li>
        <button type="button" className={ITEM} onClick={press(actions.togglePin)}>
          {isPinned ? <PinOff size={16} aria-hidden="true" /> : <Pin size={16} aria-hidden="true" />} {isPinned ? "Unpin" : "Pin"}
        </button>
      </li>
      <li>
        <button type="button" className={ITEM} onClick={press(copy)}>
          <Copy size={16} aria-hidden="true" /> Copy
        </button>
      </li>
    </>
  );
}
