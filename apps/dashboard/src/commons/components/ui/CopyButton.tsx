/**
 * Copy a piece of text, and say so for two seconds.
 *
 * There were two of these. The chat's cleared its timer when the button went away; the Integrations
 * page's did not, so leaving the page inside those two seconds set state on a component that was gone.
 * One button now, with the chat's timer, and each place keeps its own size through `className`. `iconOnly` draws no
 * word: its name is then said by its label, and the tick alone says it copied.
 */

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { copyText } from "@/commons/lib/clipboard";

export function CopyButton({ text, className = "btn btn-ghost btn-xs shrink-0 gap-1 rounded-lg", iconOnly = false }: { text: string; className?: string; iconOnly?: boolean }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2_000);
    return () => clearTimeout(timer);
  }, [copied]);

  const name = copied ? "Copied" : "Copy";
  return (
    <button
      type="button"
      {...(iconOnly ? { "aria-label": name, title: name } : {})}
      onClick={() => {
        void copyText(text).then((ok) => ok && setCopied(true));
      }}
      className={className}
    >
      {copied ? <Check size={12} className="text-success" /> : <Copy size={12} />}
      {iconOnly ? null : <span className={copied ? "text-success" : undefined}>{name}</span>}
    </button>
  );
}
