/**
 * A switch with what it does beside it — the shape the Box page's Updates card uses, so a toggle is
 * never a label with a pill stuck to its end.
 */

import { cn } from "@/commons/lib/utils";

export function ToggleRow({
  label,
  hint,
  checked,
  disabled,
  end = false,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  /** The switch at the row's far end, for a card whose other rows have what is pressed there too. */
  end?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label className={cn("flex cursor-pointer gap-3", end ? "flex-row-reverse items-center justify-between gap-5 by-finger:min-h-11" : "items-start")}>
      <input
        type="checkbox"
        className={cn("toggle shrink-0", end ? "toggle-success" : "toggle-primary toggle-sm mt-0.5")}
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="space-y-0.5">
        <span className={cn("block text-sm text-base-content", end ? "font-bold" : "font-medium")}>{label}</span>
        {hint ? <span className={cn("text-base-content/65 block leading-relaxed", end ? "text-sm text-pretty" : "text-xs")}>{hint}</span> : null}
      </span>
    </label>
  );
}
