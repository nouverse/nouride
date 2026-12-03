/**
 * The way back to the newest message, over the foot of a conversation its reader has scrolled up in.
 *
 * On the Chats page, where a conversation is months long and its end a long way down. Not in the chat that floats over
 * a page: it is a few messages tall, and a button over them would cover what is being read.
 */

import { ArrowDown } from "lucide-react";
import { newWords } from "@/commons/lib/unread-line";

/** `count`: what agents said since the reader last saw the conversation (`unread-line.ts`), on the way down to it. */
export function ToNewest({ onPress, count }: { onPress: () => void; count?: number | undefined }) {
  return (
    // Drawn after the conversation's box and taking no room: the button stands over the box's foot, above whatever
    // is under it (the plan, the composer), however tall that is.
    <div className="relative">
      <button
        type="button"
        onClick={onPress}
        aria-label={count ? `Go to the newest message, ${newWords(count)}` : "Go to the newest message"}
        title={count ? newWords(count) : "Newest message"}
        className={
          count
            ? "btn btn-sm absolute bottom-3 left-1/2 z-10 -translate-x-1/2 gap-1.5 rounded-full border border-primary/30 bg-base-100 px-3 text-primary shadow-soft animate-fade max-sm:min-h-11"
            : "btn btn-circle btn-sm absolute bottom-3 left-1/2 z-10 -translate-x-1/2 border border-base-content/[0.08] bg-base-100 text-base-content/70 shadow-soft animate-fade hover:text-base-content max-sm:size-11"
        }
      >
        <ArrowDown size={16} aria-hidden="true" />
        {count ? <span data-new-count="">{count}</span> : null}
      </button>
    </div>
  );
}
