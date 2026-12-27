/**
 * Copy a piece of text, and say so for two seconds.
 *
 * There were two of these. The chat's cleared its timer when the button went away; another page's did not, so leaving
 * it inside those two seconds set state on a component that was gone. One button now, with the chat's timer, and each
 * place keeps its own size through `className`. `iconOnly` draws no word: its name is then said by its label, and the
 * tick alone says it copied. `what` names the text for a reader who cannot see it is beside one of several.
 */

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { copyText } from "@/commons/lib/clipboard";

export function CopyButton({
  text,
  what,
  className = "btn btn-ghost btn-xs shrink-0 gap-1 rounded-lg",
  iconOnly = false,
  onCopied,
}: {
  text: string;
  what?: string;
  className?: string;
  iconOnly?: boolean;
  /** Told once it was tried: whether the browser copied it. */
  onCopied?: (ok: boolean) => void;
}) {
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
      {...(iconOnly ? { "aria-label": name, title: name } : what ? { "aria-label": `${name}: ${what}` } : {})}
      onClick={() => {
        void copyText(text).then((ok) => {
          if (ok) setCopied(true);
          onCopied?.(ok);
        });
      }}
      className={className}
    >
      {copied ? <Check size={12} className="text-success" /> : <Copy size={12} />}
      {iconOnly ? null : <span className={copied ? "text-success" : undefined}>{name}</span>}
    </button>
  );
}
