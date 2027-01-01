/**
 * What the agent of a conversation is doing, in the bar over it: the one pill every place draws an agent's state
 * with, and beside it the words that say more where there is room. An agent that was deleted is in no state: its bar
 * says so in words alone.
 *
 * In a bar too narrow for both, the words beside the pill go first and then the pill is cut short, in its own place: the
 * state it says is whole on a pointer's rest. The words take only what the pill leaves (`basis-0`): shrunk beside it,
 * they took a hundredth of a pixel of it too, and a browser draws "Waiting for y…" for that. Their space from the pill
 * is an indent of their own, so that it goes with them.
 *
 * What waits for a person while the agent does something else is the mark beside the pill, and stays when the words go.
 * It is a link where the bar is a page's; in a small panel the bar is itself pressed, and it is only said.
 *
 * Of a conversation drawn from this device, what its agent does is not known until the daemon says so: the line that
 * says what it is drawn from stands in the pill's place (`FromDevice`).
 */

import { STATE_WORDS, StatusPill } from "@/commons/components/agents/agent-status-badge";
import { NeedsMark, NeedsSaid } from "@/commons/components/agents/NeedsMark";
import { cn } from "@/commons/lib/utils";
import type { ConversationNow } from "./Conversation";
import { FromDevice } from "./FromDevice";

export function ChatStatus({ status, compact, className }: { status: ConversationNow["status"]; compact?: boolean | undefined; className?: string | undefined }) {
  if (status.copy) return <FromDevice copy={status.copy} {...(className ? { className } : {})} />;
  if (!status.state && !status.words) return null;
  const words = `${status.words ?? ""}${status.more ?? ""}`;
  return (
    <span className={cn("flex min-w-0 items-center text-xs font-semibold text-base-content/65", className)} data-chat-status="">
      {status.state ? <StatusPill state={status.state} title={[STATE_WORDS[status.state], status.title ?? words].filter(Boolean).join(": ")} compact={compact} className="min-w-0 shrink" /> : null}
      {status.needs ? <span className="ml-2 flex shrink-0">{compact ? <NeedsSaid needs={status.needs.what} className="text-[11px]" /> : <NeedsMark agent={status.needs.of} needs={status.needs.what} />}</span> : null}
      {status.words ? (
        <span className={cn("min-w-0 grow basis-0 truncate", status.state && "indent-2")} title={words}>
          {status.words}
          {status.more ? <span className="max-sm:hidden">{status.more}</span> : null}
        </span>
      ) : null}
    </span>
  );
}
