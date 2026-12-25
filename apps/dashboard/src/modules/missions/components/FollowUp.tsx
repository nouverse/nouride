/**
 * The one place to talk to a mission's agent: what it waits for on top, then the box to tell it something, then all
 * that was said. One card, so that a question, its answer and a note are read in one list and never in three.
 *
 * What is being written, and which entry was just added, is this card's and the page keeps the card: another tab is
 * read and come back from with the words as they were left.
 */

import { useState } from "react";
import type { MissionDetail, MissionView } from "@nouride/wire";
import { useAnswerApproval } from "@/commons/hooks/use-answer-approval";
import { useMissionAct } from "@/commons/hooks/use-mission-act";
import { useNow } from "@/commons/hooks/use-now";
import { useAnswerDraft } from "../hooks/use-answer-draft";
import { useNoteDraft } from "../hooks/use-note-draft";
import { historyOf, noteKey, questionKey, yesKey, type Waits } from "../lib/follow-up";
import { History } from "./History";
import { OpenQuestion } from "./OpenQuestion";
import { TellBox } from "./TellBox";
import { WaitingYes } from "./WaitingYes";

/** How often "2 min ago" is said again. */
const CLOCK_MS = 15_000;

/** Whether a mission still reads what it is told: until it has ended, and never a draft, whose form says what it is to do. */
export const reads = (mission: Pick<MissionView, "seen">, draft: boolean): boolean => !draft && (mission.seen === "working" || mission.seen === "needs_you");

export function FollowUp({
  detail,
  waits,
  agent,
  writable,
  places,
  telling,
  onTelling,
  onSaid,
}: {
  detail: MissionDetail;
  waits: Waits;
  agent: string;
  writable: boolean;
  places: boolean;
  /** The box is open though something waits: the reader asked for it. */
  telling: boolean;
  onTelling: (open: boolean) => void;
  /** Something was said, so its record is not what the page holds. */
  onSaid: () => void;
}) {
  const { mission } = detail;
  const now = useNow(CLOCK_MS);
  const act = useMissionAct(mission.id);
  const approval = useAnswerApproval();
  const answer = useAnswerDraft(waits.question);
  const note = useNoteDraft();
  /** What was just said here, by its place in the history. */
  const [fresh, setFresh] = useState<string | null>(null);
  const asked = waits.question;

  return (
    <section aria-label="Follow-up" className="rounded-[22px] border border-secondary/30 bg-base-100 p-4 shadow-soft @2xl/mission:px-5 @2xl/mission:py-[18px]">
      {asked && (
        <OpenQuestion
          mission={mission}
          asked={asked}
          agent={agent}
          draft={answer}
          pending={act.isPending}
          now={now}
          onAnswer={(text) =>
            act.mutate(
              { verb: "answer", text, question: asked.at },
              {
                onSuccess: () => {
                  answer.clear();
                  setFresh(questionKey(asked));
                },
              },
            )
          }
        />
      )}
      {waits.approvals.map((request, at) => (
        <WaitingYes
          key={request.id}
          request={request}
          agent={agent}
          first={at === 0}
          pending={approval.isPending}
          now={now}
          onAnswer={(about, decision) => approval.mutate({ request: about, decision }, { onSuccess: () => setFresh(yesKey(about)), onSettled: onSaid })}
        />
      ))}
      {writable && reads(mission, false) && (
        <TellBox
          agent={agent}
          draft={note}
          folded={waits.n > 0 && !telling && !note.text && note.held.length === 0}
          places={places}
          pending={act.isPending}
          onOpen={() => onTelling(true)}
          onTell={() =>
            act.mutate(
              { verb: "tell", ...note.words() },
              {
                onSuccess: (said) => {
                  note.clear();
                  onTelling(false);
                  const last = said.mission.told.at(-1);
                  if (last) setFresh(noteKey(last));
                },
              },
            )
          }
        />
      )}
      <History entries={historyOf(detail, asked)} mission={mission} agent={agent} now={now} fresh={fresh} onSeen={() => setFresh(null)} />
    </section>
  );
}
