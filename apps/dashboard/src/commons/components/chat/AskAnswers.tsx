/**
 * What the agents a turn asked answered (`ChatTurn.answers`), one line each: the asked agent's face and name, closed
 * until opened, then what it was asked and its own words.
 *
 * An asked agent's answer went to the agent that asked, which told the person in its own words: the chat showed
 * "asked Nox" among the steps and then a retelling, and what Nox had said was nowhere a person could read. Closed,
 * because the answer under it is still the one the person is reading for; the line is there to check it against.
 *
 * Inside the asking turn's column, above its answer, for an answer it waited for; on the turn a background answer woke,
 * for one that came back later. The daemon decides which turn each is on.
 */

import { useState, type CSSProperties } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { AskAnswer } from "@nouride/wire";
import { AgentAvatar } from "@/commons/components/agents/AgentAvatar";
import { Markdown } from "@/commons/components/ui/Markdown";
import { useAgentFace } from "@/commons/hooks/use-agent-face";
import { answerHeading } from "@/commons/lib/turn-display";

export function AskAnswers({ answers }: { answers?: AskAnswer[] | undefined }) {
  if (!answers?.length) return null;
  return (
    <div className="w-full space-y-1.5">
      {answers.map((answer) => (
        <AnswerLine key={answer.turnId} answer={answer} />
      ))}
    </div>
  );
}

function AnswerLine({ answer }: { answer: AskAnswer }) {
  const [open, setOpen] = useState(false);
  const face = useAgentFace(answer.agentId);
  const name = face?.name ?? answer.agentId;
  const words = answer.text.trim();
  const heading = answerHeading(answer.status, answer.update === true);
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <div
      className="w-full max-w-xl rounded-xl border border-base-content/[0.08] bg-base-200/50"
      data-answer-from={answer.agentId}
      style={face?.tint ? ({ "--agent-tint": face.tint } as CSSProperties) : undefined}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((was) => !was)}
        className="flex min-h-9 w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs text-base-content/75 transition-colors hover:bg-base-300/50 max-sm:min-h-11"
      >
        {face?.look ? (
          <span aria-hidden="true" className="shrink-0">
            <AgentAvatar look={face.look} name="" size="xxs" />
          </span>
        ) : null}
        <span className="min-w-0 flex-1 truncate font-medium">
          {heading.before}
          <span className="text-[color:var(--agent-tint,var(--color-base-content))]">{name}</span>
          {heading.after}
        </span>
        <Chevron size={14} className="shrink-0 text-base-content/50" aria-hidden="true" />
      </button>
      {open ? (
        <div className="space-y-2 border-t border-base-content/[0.06] px-3 pb-3 pt-2">
          <p className="line-clamp-2 text-[11px] leading-relaxed text-base-content/65 [overflow-wrap:anywhere]">
            <span className="font-semibold">Asked: </span>
            {answer.task}
          </p>
          {words ? (
            <div className="min-w-0 text-[13px] leading-relaxed text-base-content/90 [overflow-wrap:anywhere]">
              <Markdown source={words} />
            </div>
          ) : null}
          {answer.status !== "done" && answer.error ? <p className="text-[12px] italic text-base-content/65">{answer.error}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
