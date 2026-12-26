/** The menu at the end of a conversation's row in History: Pin or Unpin, Rename, Delete conversation. */

import { Ellipsis, Pencil, Pin, PinOff, Trash2 } from "lucide-react";
import { DropdownMenu } from "@/commons/components/ui/DropdownMenu";

const ITEM = "min-h-11 gap-3 rounded-xl text-sm";

export function HistoryRowMenu({
  name,
  pinned,
  deleting,
  onPin,
  onRename,
  onDelete,
  onButton,
}: {
  /** What the conversation is called, which its button is named by. */
  name: string;
  pinned: boolean;
  deleting: boolean;
  onPin: (pinned: boolean) => void;
  onRename: () => void;
  onDelete: () => void;
  /** The menu's button as it is drawn, for the focus to go back to. */
  onButton: (button: HTMLButtonElement | null) => void;
}) {
  return (
    <DropdownMenu
      trigger={<Ellipsis size={16} aria-hidden="true" />}
      triggerClassName="btn btn-ghost btn-square size-11 rounded-xl text-base-content/65 hover:text-base-content sm:size-9"
      ariaLabel={`More for “${name}”`}
      width={220}
      menuClassName="rounded-2xl border border-base-content/[0.08] bg-base-100 p-1.5 shadow-soft"
      onButton={onButton}
    >
      {(close) => (
        <>
          <li>
            <button type="button" className={ITEM} onClick={() => { close(); onPin(!pinned); }}>
              {pinned ? <PinOff size={16} aria-hidden="true" /> : <Pin size={16} aria-hidden="true" />} {pinned ? "Unpin" : "Pin"}
            </button>
          </li>
          <li>
            <button type="button" className={ITEM} onClick={() => { close(); onRename(); }}>
              <Pencil size={16} aria-hidden="true" /> Rename
            </button>
          </li>
          <li>
            <button type="button" className={`${ITEM} text-error`} disabled={deleting} onClick={() => { close(); onDelete(); }}>
              <Trash2 size={16} aria-hidden="true" /> Delete conversation
            </button>
          </li>
        </>
      )}
    </DropdownMenu>
  );
}
