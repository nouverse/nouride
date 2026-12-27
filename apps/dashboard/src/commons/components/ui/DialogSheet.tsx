/**
 * A dialog over the page's middle, and on a phone a sheet from the foot of the screen (`Sheet`): something to fill in or
 * to change whose page stays where it was under it. Start topic and a room's settings are each this.
 *
 * It is drawn for `value` while there is one, and for a moment after with what it held, so it is seen to go. Its head
 * names it and closes it, and stays while what is under it scrolls. It takes the focus as it opens, its first field
 * where it opens to be typed in (`field`; on a phone never, whose keyboard would take half the screen before it is
 * read), and gives it back to what opened it.
 */

import { useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { useOpenFocus } from "@/commons/components/ui/Drawer";
import { Leaving, overPage } from "@/commons/components/ui/OverPage";
import { Sheet } from "@/commons/components/ui/Sheet";
import { useWide } from "@/commons/hooks/use-wide";

interface Named {
  /** Its name, in its head and for whoever cannot see it. */
  label: string;
  onClose: () => void;
}

export function DialogSheet<T extends object | string>({ value, label, field = false, onClose, children }: Named & { value: T | null; field?: boolean; children: (value: T) => ReactNode }) {
  const wide = useWide();
  const last = useRef(value);
  if (value) last.current = value;
  if (wide) {
    return (
      <Leaving value={value}>
        {(shown) => (
          <DialogBox open={value !== null} label={label} field={field} onClose={onClose}>
            {children(shown)}
          </DialogBox>
        )}
      </Leaving>
    );
  }
  return (
    <Sheet open={value !== null} onClose={onClose} label={label} closeLabel="Close" lazy>
      <div className="min-h-0 scroll-py-4 overflow-y-auto overscroll-contain px-4 pt-2 pb-4">{last.current ? children(last.current) : null}</div>
    </Sheet>
  );
}

function DialogBox({ open, label, field, onClose, children }: Named & { open: boolean; field: boolean; children: ReactNode }) {
  const panel = useRef<HTMLDivElement>(null);
  useOpenFocus(open, panel, onClose, field);
  return overPage(
    <div ref={panel} className="modal modal-open outline-none" role="dialog" aria-label={label} tabIndex={-1}>
      <div className="modal-box flex max-h-[90dvh] max-w-lg flex-col gap-4 overflow-hidden rounded-[26px] p-6">
        <div className="flex items-center gap-3">
          <h2 className="min-w-0 flex-1 font-display text-xl font-medium tracking-tight">{label}</h2>
          <button type="button" className="btn btn-ghost btn-square size-9 rounded-xl" aria-label="Close" onClick={onClose}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        {/* A little wider than what is in it: a box that scrolls cuts off a field's ring at its edge. */}
        <div className="-m-1 min-h-0 overflow-y-auto overscroll-contain p-1">{children}</div>
      </div>
      <button type="button" className="modal-backdrop" aria-label="Close" onClick={onClose} />
    </div>,
  );
}
