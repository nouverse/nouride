/**
 * The question a mission waits on, or asked while it works on: the question itself, what its agent said after it, what
 * it offers to pick from, and a box for words of the reader's own. An option and words are sent together, for the
 * question on screen: where another has been asked since, the daemon refuses it and what was written stays.
 */

import type { MissionAnswered, MissionView } from "@nouride/wire";
import { Markdown } from "@/commons/components/ui/Markdown";
import { questionParts } from "@/commons/lib/question";
import { cn } from "@/commons/lib/utils";
import type { AnswerDraft } from "../hooks/use-answer-draft";
import { answerWords, lettered } from "../lib/follow-up";
import { AskCard } from "./AskCard";

/** What its agent does until the answer comes, where that is known: at a limit, say, it does neither of the two. */
function meanwhile(mission: MissionView, asked: MissionAnswered, agent: string): string {
  if (mission.seen === "working") return `${agent} works on the rest meanwhile.`;
  if (mission.waitKind !== "input") return "";
  return asked.finished ? `Everything else is done. ${agent} waits for your answer.` : `${agent} waits for your answer.`;
}

export function OpenQuestion({ mission, asked, agent, draft, pending, now, onAnswer }: { mission: MissionView; asked: MissionAnswered; agent: string; draft: AnswerDraft; pending: boolean; now: number; onAnswer: (words: string) => void }) {
  const { first, rest } = questionParts(asked.question);
  const options = lettered(asked.options);
  const answer = answerWords(draft.option, draft.words);
  // Sent to from the strip, a question with nothing to pick is typed into at once. One with options is only shown: on a
  // phone the keyboard would cover them.
  const typed = options.length === 0;
  return (
    <AskCard agentId={mission.agentId} said={`${agent} asks`} at={asked.at} now={now} kind="question" aim={typed ? undefined : "question"}>
      <p className="text-base leading-[1.45] font-semibold [overflow-wrap:anywhere]">{first}</p>
      {rest && (
        <div className="mt-1 text-base-content/85">
          <Markdown source={rest} />
        </div>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (answer) onAnswer(answer);
        }}
      >
        {options.length > 0 && (
          <div role="group" aria-label="What it offers" className="mt-3 grid gap-2">
            {options.map(({ letter, text, answer: whole }) => {
              const picked = draft.option === whole;
              return (
                <button
                  key={letter}
                  type="button"
                  aria-pressed={picked}
                  disabled={pending}
                  onClick={() => draft.pick(whole)}
                  className={cn(
                    "flex min-h-[46px] cursor-pointer items-center gap-3 rounded-[14px] border px-3.5 py-2 text-left text-sm transition-colors [overflow-wrap:anywhere] hover:border-secondary",
                    picked ? "border-secondary bg-secondary/20" : "border-base-content/20 bg-base-100",
                  )}
                >
                  <span className="font-mono text-[13px] font-medium text-secondary">{letter}</span>
                  <span className="min-w-0">{text}</span>
                </button>
              );
            })}
          </div>
        )}
        <label className="mt-2.5 block">
          <span className="sr-only">Your answer</span>
          <textarea
            className="textarea w-full rounded-[14px] bg-base-100 text-[15px] leading-normal"
            rows={2}
            value={draft.words}
            disabled={pending}
            data-aim={typed ? "question" : undefined}
            placeholder={typed ? "Your answer" : "Or answer in your own words"}
            onChange={(event) => draft.write(event.target.value)}
          />
        </label>
        {draft.stale && (
          <p role="status" className="mt-1.5 text-[13px] text-base-content/70">
            Written for the question before this one.
          </p>
        )}
        <div className="mt-2.5 flex items-center justify-between gap-3">
          <p className="min-w-0 text-[13px] text-base-content/70">{meanwhile(mission, asked, agent)}</p>
          <button type="submit" className="btn btn-primary h-11 px-5 text-sm disabled:text-base-content/45" disabled={pending || !answer}>
            Answer
          </button>
        </div>
      </form>
    </AskCard>
  );
}
