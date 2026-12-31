/** A step of setting an app up, and what is copied from it: a text to paste, with the key in it kept from being read. */

import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { CopyButton } from "@/commons/components/ui/CopyButton";
import { cn } from "@/commons/lib/utils";

/** Its number, or a picture where it is the only one, beside its title, and what is to be done under the title; under both on a phone. */
export function Step({ mark, done, title, children }: { mark: ReactNode; done: boolean; title: ReactNode; children: ReactNode }) {
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3.5 gap-y-2.5 py-5 first:pt-0 last:pb-0" data-step={typeof mark === "number" ? mark : ""} data-done={done || undefined}>
      <span className={cn("grid size-8 place-items-center rounded-full text-sm font-bold", done ? "bg-success/15 text-success" : "bg-secondary/10 text-secondary")}>
        {done ? <Check size={16} strokeWidth={3} aria-label="Done" /> : mark}
      </span>
      {typeof title === "string" ? <h2 className="text-lg">{title}</h2> : title}
      <div className="col-start-2 min-w-0 space-y-3 max-sm:col-span-2 max-sm:col-start-1">{children}</div>
    </li>
  );
}

export const BOX = "overflow-hidden rounded-2xl border border-base-content/10 bg-base-200/50";
export const small = (main: boolean) => cn("btn btn-sm shrink-0 gap-1.5 rounded-full by-finger:min-h-11", main ? "btn-primary" : "btn-outline border-base-content/30");

/** A text to paste, with what is worth knowing of it and its Copy at its foot. */
export function Paste({ children, text, note, main = false, onCopied }: { children: ReactNode; text: string; note: string; main?: boolean; onCopied: (ok: boolean) => void }) {
  return (
    <div className={BOX}>
      <div className="space-y-2.5 px-4 py-3.5 font-mono text-[13px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{children}</div>
      <div className="flex items-center justify-between gap-3 border-t border-base-content/10 py-2 pr-2 pl-4">
        <span className="text-sm text-base-content/65">{note}</span>
        <CopyButton text={text} className={small(main)} onCopied={onCopied} />
      </div>
    </div>
  );
}

/** `text` with the key in it drawn as `shown`, in a colour of its own. */
export function WithKey({ text, value, shown }: { text: string; value: string; shown: string }) {
  const [before, ...after] = text.split(value);
  return (
    <>
      {before}
      {after.map((rest, at) => (
        <span key={at}>
          <span className="text-success">{shown}</span>
          {rest}
        </span>
      ))}
    </>
  );
}

/** Where the browser would not copy: the whole of it is there to be read, the key too. */
export const NotCopied = () => <p role="status" className="text-sm text-warning">The browser did not copy it. Select it here and copy it yourself.</p>;

/** What a step waits for, or that it came. */
export function Stands({ waiting, children }: { waiting: boolean; children: ReactNode }) {
  return (
    <p role="status" className="flex items-center gap-2.5 text-sm font-semibold">
      <span aria-hidden="true" className={cn("size-2.5 shrink-0 rounded-full", waiting ? "animate-pulse bg-secondary" : "bg-success")} />
      {children}
    </p>
  );
}
