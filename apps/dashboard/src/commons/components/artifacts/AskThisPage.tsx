/**
 * The field at the foot of a page full screen: "Ask Claude to change this page…", sent into the conversation the page
 * came from, as the person's own message. Over it, while the agent works, what it is doing and for how long; once it
 * is done, what it answered, which the person closes or reads whole in the chat. A yes it waits for is the chat's own
 * card, answered here. The page loads again by itself when the change is written (`ArtifactView`).
 */

import { useEffect, useState } from "react";
import { ArrowUp, X } from "lucide-react";
import { Mascot } from "@/commons/components/brand/Mascot";
import { Markdown } from "@/commons/components/ui/Markdown";
import { ApprovalCard } from "@/commons/components/approvals/ApprovalCard";
import { useAnswerApproval } from "@/commons/hooks/use-answer-approval";
import { formatElapsed } from "@/commons/lib/steps";
import type { useAskPage } from "./use-ask-page";

export function AskThisPage({ who, asking }: { who: string; asking: ReturnType<typeof useAskPage> }) {
  const [text, setText] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const answer = useAnswerApproval();
  const working = asking.asked?.state === "working" || asking.asked?.state === "sending";
  useEffect(() => {
    if (!working) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [working]);
  const asked = asking.asked;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-2 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      {asking.waitsFor.map((request) => (
        <div key={request.id} className="pointer-events-auto w-full max-w-xl" data-page-approval={request.id}>
          <ApprovalCard request={request} pending={answer.isPending} onAnswer={(one, decision) => answer.mutate({ request: one, decision })} />
        </div>
      ))}
      {asked ? (
        <div className="pointer-events-auto flex w-full max-w-xl items-start gap-2 rounded-2xl border border-base-content/10 bg-base-100/95 px-3 py-2 text-sm shadow-soft" data-asked={asked.state} role="status">
          {/* The answer drawn as the chat draws it: as plain text its code spans and bold read as backticks and stars. */}
          {asked.state === "done" && asked.reply ? (
            <div className="max-h-40 min-w-0 flex-1 overflow-y-auto" data-asked-reply>
              <Markdown source={asked.reply} compact />
            </div>
          ) : (
            <p className="min-w-0 flex-1 whitespace-pre-line [overflow-wrap:anywhere] line-clamp-6">
              {asked.state === "sending"
                ? `Sending to ${who}…`
                : asked.state === "working"
                  ? `${who} is at work${asked.step ? ` · ${asked.step}` : ""}${asked.startedAt ? ` · ${formatElapsed(Math.max(0, now - asked.startedAt))}` : ""}`
                  : asked.state === "failed"
                    ? `${who} could not do it${asked.reply ? `: ${asked.reply}` : "."}`
                    : `${who} is done.`}
            </p>
          )}
          {working ? null : (
            <button type="button" className="btn btn-ghost btn-xs btn-square shrink-0" aria-label="Close" onClick={asking.dismiss}>
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      ) : null}
      <form
        className="pointer-events-auto flex w-full max-w-xl items-center gap-2 rounded-full border border-base-content/10 bg-base-200/95 py-1.5 pl-3 pr-1.5 shadow-soft"
        onSubmit={(event) => {
          event.preventDefault();
          if (!text.trim() || working) return;
          asking.ask(text.trim());
          setText("");
        }}
        data-ask-page
      >
        <Mascot pose="head" decorative className="w-7 shrink-0" />
        <input
          className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-base-content/65"
          placeholder={`Ask ${who} to change this page…`}
          aria-label={`Ask ${who} to change this page`}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <button type="submit" className="btn btn-primary btn-circle btn-sm min-h-11 min-w-11 sm:min-h-9 sm:min-w-9" aria-label="Send" disabled={!text.trim() || working}>
          <ArrowUp size={16} aria-hidden="true" />
        </button>
      </form>
    </div>
  );
}
