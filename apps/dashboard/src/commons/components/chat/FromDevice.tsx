/**
 * The one line that says a chat is drawn from this device (`lib/device-copy.ts`) and not from its Nouride yet: as of
 * when, and whether it is being read again or cannot be just now. It stands where an agent's state does, which is not
 * known yet either, and goes as the daemon answers. Near it that is before the line has faded in, so nothing is seen.
 */

import type { CopyShown } from "@/commons/lib/device-copy";
import { cn } from "@/commons/lib/utils";
import { clockWhen } from "@/commons/lib/when";

export function FromDevice({ copy, className }: { copy: CopyShown; className?: string }) {
  const words = `As of ${clockWhen(copy.at)} · ${copy.away ? "no connection" : "updating"}`;
  return (
    <span className={cn("min-w-0 animate-fade-late truncate text-xs font-normal text-base-content/65", className)} title={words} data-from-device="">
      {words}
    </span>
  );
}
