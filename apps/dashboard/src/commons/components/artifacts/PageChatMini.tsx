/**
 * The page's chat minimized (`PageChat`): the field alone where the panel stood, sent into the conversation the page
 * came from as the person's own message. Over it, a line: what the agent is doing and for how long while it works,
 * what it answered once a turn ends (closed by the person), or that it waits for a yes, which is answered on the
 * conversation's own card in the panel, opened from here. What is written in the field is the panel's box too.
 */

import { useEffect, useState, type ReactNode, type RefObject } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowUp, ChevronUp, X } from "lucide-react";
import type { ChatTurn, OpenPage } from "@nouride/wire";
import { Markdown } from "@/commons/components/ui/Markdown";
import { useConversation, type Conversation } from "@/commons/hooks/use-conversation";
import { api } from "@/commons/lib/api";
import { formatElapsed, newestStep } from "@/commons/lib/steps";

const ROUND = "btn btn-ghost btn-circle btn-sm min-h-11 min-w-11 shrink-0 text-base-content/65 hover:text-base-content sm:min-h-9 sm:min-w-9";
const LINE = "pointer-events-auto flex w-full items-start gap-2 rounded-2xl border border-base-content/10 bg-base-100/95 px-3 py-2 text-sm shadow-soft";

/** The conversation's newest turn, finished or at work. */
function newestTurn(conversation: Conversation): ChatTurn | undefined {
  return [...conversation.turns, ...conversation.liveTurns].reduce<ChatTurn | undefined>((newest, turn) => (!newest || turn.startedAt >= newest.startedAt ? turn : newest), undefined);
}

export function PageChatMini({ from, agentId, who, box, page, grip, onOpen, onClose }: { from: string; agentId: string; who: string; box: RefObject<string>; page: () => OpenPage; grip?: ReactNode; onOpen: () => void; onClose: () => void }) {
  const conversation = useConversation({ sessionId: from, agentId, onSession: () => {} });
  const [text, setText] = useState(() => box.current);
  // Since it was minimized: an answer read in the panel before is not said again over the field.
  const [since] = useState(() => Date.now());
  const [closedFor, setClosedFor] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const turn = newestTurn(conversation);
  const working = turn?.status === "running";
  useEffect(() => {
    if (!working) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [working]);
  const chatId = conversation.session?.chatId ?? turn?.chatId;
  const approvals = useQuery({ queryKey: ["approvals"], queryFn: api.approvals, refetchInterval: conversation.busy ? 2_000 : 15_000, retry: false });
  const waits = Boolean(chatId) && (approvals.data?.pending ?? []).some((request) => request.chatId === chatId);
  const answered = turn && !working && (turn.endedAt ?? 0) > since && closedFor !== turn.id ? turn : undefined;

  const line = waits ? (
    <div className={LINE} data-page-chat-line="waits" role="status">
      <p className="min-w-0 flex-1 font-semibold text-accent">{who} waits for your yes.</p>
      <button type="button" className="btn btn-accent btn-xs rounded-full" onClick={onOpen}>
        Answer
      </button>
    </div>
  ) : conversation.pending || working ? (
    <p className={LINE} data-page-chat-line="working" role="status">
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere] line-clamp-3">
        {working ? `${who} is at work · ${newestStep(turn.steps)} · ${formatElapsed(Math.max(0, now - turn.startedAt))}` : `Sending to ${who}…`}
      </span>
    </p>
  ) : answered ? (
    <div className={LINE} data-page-chat-line={answered.status} role="status">
      {/* The answer drawn as the chat draws it: as plain text its code spans and bold read as backticks and stars. */}
      <div className="max-h-40 min-w-0 flex-1 overflow-y-auto" data-page-chat-reply>
        {answered.status === "done" ? <Markdown source={answered.reply.trim()} compact /> : <p>{`${who} could not do it${answered.error ? `: ${answered.error}` : "."}`}</p>}
      </div>
      <button type="button" className="btn btn-ghost btn-xs btn-square shrink-0" aria-label="Close the answer" onClick={() => setClosedFor(answered.id)}>
        <X size={14} aria-hidden="true" />
      </button>
    </div>
  ) : null;

  return (
    <div className="flex flex-col gap-2">
      {line}
      <form
        className="pointer-events-auto flex w-full items-center gap-1 rounded-full border border-base-content/10 bg-base-200/95 py-1 pr-1 pl-3 shadow-soft"
        onSubmit={(event) => {
          event.preventDefault();
          if (!text.trim()) return;
          conversation.send(text.trim(), undefined, page());
          setText("");
          box.current = "";
        }}
        data-page-chat-field
      >
        {grip ? <span className="-ml-2">{grip}</span> : null}
        {/* Short enough for a phone's field between its three buttons, where the long one was cut mid-word; an agent's
            long name ends in an ellipsis. Read whole as the field's name. */}
        <input
          className="min-w-0 flex-1 bg-transparent text-sm text-ellipsis outline-none placeholder:text-base-content/65"
          placeholder={`Ask ${who} for a change…`}
          aria-label={`Ask ${who} to change this page`}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            box.current = event.target.value;
          }}
        />
        <button type="submit" className="btn btn-primary btn-circle btn-sm min-h-11 min-w-11 sm:min-h-9 sm:min-w-9" aria-label="Send" disabled={!text.trim()}>
          <ArrowUp size={16} aria-hidden="true" />
        </button>
        <button type="button" className={ROUND} aria-label="Show the chat" title="Show the chat" onClick={onOpen} data-page-chat-open>
          <ChevronUp size={18} aria-hidden="true" />
        </button>
        <button type="button" className={ROUND} aria-label="Close the chat" title="Close: it opens again from the bar" onClick={onClose} data-page-chat-close>
          <X size={16} aria-hidden="true" />
        </button>
      </form>
    </div>
  );
}
