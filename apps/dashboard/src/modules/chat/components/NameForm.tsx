/**
 * A conversation's name changed where it stands: on its row in History, and under its own menu. The field opens on the
 * name there is, all of it picked, so typing replaces it. Enter saves, Escape keeps the name as it was, and each has a
 * button too, a finger's size on a phone.
 */

import { useState } from "react";
import { Check, X } from "lucide-react";
import { cn } from "@/commons/lib/utils";

/** As the daemon holds it to: a list cuts a name long before this. */
const NAME_MAX = 100;

export function NameForm({
  label,
  name,
  placeholder,
  saving,
  onSave,
  onClose,
  className,
}: {
  label: string;
  /** What it is called now. */
  name: string;
  /** Read in an emptied field: what an empty name comes to. */
  placeholder: string;
  saving: boolean;
  /** The name typed, or null for an emptied field. Not called for the name it had already. */
  onSave: (name: string | null) => void;
  onClose: () => void;
  className?: string;
}) {
  const [typed, setTyped] = useState(name.slice(0, NAME_MAX));
  return (
    <form
      className={cn("flex min-w-0 items-center gap-1.5", className)}
      onSubmit={(event) => {
        event.preventDefault();
        const next = typed.trim();
        if (next === name.slice(0, NAME_MAX).trim()) onClose();
        else onSave(next || null);
      }}
    >
      <input
        autoFocus
        className="input input-sm h-11 min-w-0 flex-1 rounded-[12px] sm:h-10"
        value={typed}
        readOnly={saving}
        maxLength={NAME_MAX}
        aria-label={label}
        placeholder={placeholder}
        onFocus={(event) => event.target.select()}
        onChange={(event) => setTyped(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          // The field's own: the drawer it stands in closes on the same key.
          event.stopPropagation();
          onClose();
        }}
      />
      <button type="submit" className="btn btn-primary btn-square size-11 rounded-[12px] sm:size-10" aria-label="Save the name" disabled={saving}>
        <Check size={16} />
      </button>
      <button type="button" className="btn btn-ghost btn-square size-11 rounded-[12px] sm:size-10" aria-label="Keep the name" onClick={onClose}>
        <X size={16} />
      </button>
    </form>
  );
}
