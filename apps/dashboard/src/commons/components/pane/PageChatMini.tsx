/**
 * The page's chat minimized (`PageChat`): the field alone where the panel stood, sent into the conversation the page
 * came from as the person's own message. Over it, a line: what the agent is doing and for how long while it works,
 * what it answered once a turn ends (closed by the person), why a message was refused, or that it waits for a yes, which
 * is answered on the conversation's own card in the panel, opened from here. The field is the conversation's box (`chat-box.ts`), one with
 * the panel's: files attached there wait here too, counted, and go with what is sent from here, as does the message it answers.
 */

import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowUp, ChevronUp, Paperclip, Reply, X } from "lucide-react";
import type { ChatTurn, OpenPage } from "@nouride/wire";
import { Markdown } from "@/commons/components/ui/Markdown";
import { ErrorNote } from "@/commons/components/ui/ui";
import { useAttachments } from "@/commons/hooks/use-attachments";
import { useChatBox } from "@/commons/hooks/use-chat-box";
import { useConversation, type Conversation } from "@/commons/hooks/use-conversation";
import { api } from "@/commons/lib/api";
import { takeMessage, useAnswers, useWords } from "@/commons/lib/chat-box";
import type { ChatAsks } from "@/commons/lib/chat-draft";
import { formatElapsed, newestStep } from "@/commons/lib/steps";
import { askedHere } from "@/commons/lib/asked-here";

const ROUND = "btn btn-ghost btn-circle btn-sm min-h-11 min-w-11 shrink-0 text-base-content/65 hover:text-base-content sm:min-h-9 sm:min-w-9";
/** What goes with the message besides its words, pressed to be shown in the panel. */
const WITH = "btn btn-ghost btn-sm -ml-1 min-h-11 shrink-0 gap-1 rounded-full px-2 text-xs sm:min-h-9";
const LINE = "pointer-events-auto flex w-full items-start gap-2 rounded-2xl border border-base-content/10 bg-base-100/95 px-3 py-2 text-sm shadow-soft";

/** The conversation's turn at work, else its newest: an answer recorded beside a turn at work (a side question's) is not what the agent is doing. */
function newestTurn(conversation: Conversation): ChatTurn | undefined {
  const atWork = conversation.liveTurns.find((turn) => turn.status === "running");
  if (atWork) return atWork;
  return [...conversation.turns, ...conversation.liveTurns].reduce<ChatTurn | undefined>((newest, turn) => (!newest || turn.startedAt >= newest.startedAt ? turn : newest), undefined);
}

/** A turn that ended with no answer: only a failed one is the agent's not managing it. */
function endedSaid({ status, error }: ChatTurn, who: string): string {
  if (status === "cancelled") return "Stopped before it finished.";
  if (status === "interrupted") return "Nouride restarted while this answer was being written.";
  return `${who} could not do it${error ? `: ${error}` : "."}`;
}

export function PageChatMini({ from, agentId, who, asks, page, grip, onOpen, onClose }: { from: string; agentId: string; who: string; asks: ChatAsks; page: () => OpenPage; grip?: ReactNode; onOpen: () => void; onClose: () => void }) {
  const { box, outcomeOf } = useChatBox({ sessionId: from });
  const conversation = useConversation({ sessionId: from, agentId, chat: box, onSession: () => {} });
  const [words, setWords] = useWords(box);
  const [answers] = useAnswers(box);
  const { files, ready, unsent } = useAttachments(box);
  // The panel holds the files: said on the way there, since a Send that stays off says nothing by itself.
  const failed = files.some((file) => file.status === "error");
  const canSend = !unsent && (words.trim() !== "" || ready.length > 0 || asks.rows.length > 0);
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
  const waits = (approvals.data?.pending ?? []).some((request) => askedHere(request, chatId, conversation.session?.gatewayId));
  const answered = turn && !working && (turn.endedAt ?? 0) > since && closedFor !== turn.id ? turn : undefined;

  const line = waits ? (
    <div className={LINE} data-page-chat-line="waits" role="status">
      <p className="min-w-0 flex-1 font-semibold text-accent">{who} waits for your yes.</p>
      <button type="button" className="btn btn-accent btn-xs rounded-full" onClick={onOpen}>
        Answer
      </button>
    </div>
  ) : conversation.pending.length > 0 || working ? (
    <p className={LINE} data-page-chat-line="working" role="status">
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere] line-clamp-3">
        {working ? `${who} is at work · ${newestStep(turn.steps, !approvals.data)} · ${formatElapsed(Math.max(0, now - turn.startedAt))}` : `Sending to ${who}…`}
      </span>
    </p>
  ) : conversation.error ? (
    <div className="pointer-events-auto rounded-xl bg-base-100 shadow-soft" data-page-chat-line="refused">
      <ErrorNote error={conversation.error} />
    </div>
  ) : answered ? (
    <div className={LINE} data-page-chat-line={answered.status} role="status">
      {/* The answer drawn as the chat draws it: as plain text its code spans and bold read as backticks and stars. */}
      <div className="max-h-40 min-w-0 flex-1 overflow-y-auto" data-page-chat-reply>
        {answered.status === "done" ? <Markdown source={answered.reply.trim()} compact /> : <p>{endedSaid(answered, who)}</p>}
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
          if (!canSend) return;
          const message = takeMessage(box, asks);
          conversation.send(message.text, { files: message.files, answers: message.answers, page: page(), outcome: outcomeOf(message, who) });
        }}
        data-page-chat-field
      >
        {grip ? <span className="-ml-2">{grip}</span> : null}
        {answers ? (
          <button type="button" className={WITH} aria-label="This message is a reply. Show what it answers" title="A reply" onClick={onOpen} data-page-chat-answers>
            <Reply size={14} aria-hidden="true" />
          </button>
        ) : null}
        {files.length > 0 ? (
          <button type="button" className={failed ? `${WITH} text-error` : WITH} aria-label={failed ? "A file was not uploaded. Show it" : `${files.length === 1 ? "1 file goes" : `${files.length} files go`} with this message. Show ${files.length === 1 ? "it" : "them"}`} title={failed ? "A file was not uploaded" : "Attached to this message"} onClick={onOpen} data-page-chat-files={files.length}>
            <Paperclip size={14} aria-hidden="true" />
            {files.length}
          </button>
        ) : null}
        {/* Short enough for a phone's field between its three buttons, where the long one was cut mid-word; an agent's
            long name ends in an ellipsis. Read whole as the field's name. */}
        <input
          className="min-w-0 flex-1 bg-transparent text-sm text-ellipsis outline-none placeholder:text-base-content/65"
          placeholder={`Ask ${who} for a change…`}
          aria-label={`Ask ${who} to change this page`}
          // One line: words written on several in the panel read with a space where each ends, not run together.
          value={words.replace(/\s*\n\s*/g, " ")}
          onChange={(event) => setWords(event.target.value)}
        />
        <button type="submit" className="btn btn-primary btn-circle btn-sm min-h-11 min-w-11 sm:min-h-9 sm:min-w-9" aria-label="Send" disabled={!canSend}>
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
