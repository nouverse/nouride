/**
 * All that was said between a mission and the people it works for, newest first, in one list: what its agent asked with
 * the answer under it, the notes it was given, and the yeses it wanted. A question and its answer are under the agent's
 * face, a note under a pencil, so that the two are never taken for each other. A long question shows its first line and
 * opens on demand.
 */

import { useEffect, useRef, useState, type ReactNode } from "react";
import { PencilLine } from "lucide-react";
import type { MissionAnswered, MissionCheckChange, MissionSettled, MissionTold, MissionView } from "@nouride/wire";
import { askedAs } from "@/commons/components/approvals/ApprovalParts";
import { Clamped } from "@/commons/components/ui/Clamped";
import { Lit } from "@/commons/components/ui/Lit";
import { Markdown } from "@/commons/components/ui/Markdown";
import { ago } from "@/commons/lib/format";
import { openQuestion } from "@/commons/lib/mission-waits";
import { questionParts } from "@/commons/lib/question";
import { fullWhen } from "@/commons/lib/when";
import { answerReadSaid, answerTitle, ENTRIES_SHOWN, lettered, noteTitle, readSaid, SETTLED_SAID, wantsCheck, wantsSaid, type Entry } from "../lib/follow-up";
import { TwoChecks } from "./CheckChange";
import { MissionFace, useCalled } from "./MissionFace";
import { NoteFiles } from "./NoteFiles";

const MORE = "cursor-pointer py-1 text-[13px] font-semibold text-secondary hover:underline max-sm:min-h-11";
const LINE = "border-base-content/[0.09]";

interface About {
  mission: MissionView;
  /** The name its agent goes by. */
  agent: string;
  now: number;
}

/** Words as they are drawn here: their links are pressed, as in a chat. */
const words = (text: string) => <Markdown source={text} />;

function When({ at, now }: { at: number; now: number }) {
  return (
    <time dateTime={new Date(at).toISOString()} title={fullWhen(at)}>
      {ago(at, now)}
    </time>
  );
}

const Who = ({ said, children }: { said: string; children?: ReactNode }) => (
  <p className="text-[13px] text-base-content/70">
    <b className="font-semibold text-base-content">{said}</b> {children}
  </p>
);

/** What was answered, set in from what was asked. */
const Answer = ({ children }: { children: ReactNode }) => (
  <div className="mt-2 border-l-[3px] border-secondary pl-3" data-answer>
    {children}
  </div>
);

function Note({ note, mission, agent, now }: About & { note: MissionTold }) {
  const called = useCalled();
  return (
    <>
      <Who said={noteTitle(note, agent, (id) => called(id).name)}>
        <When at={note.at} now={now} /> · {readSaid(note, agent, mission.endedAt !== null)}
      </Who>
      <Clamped text={note.text} drawn={words} lines={6} more="Show the whole note" moreClassName="text-secondary" />
      <NoteFiles missionId={mission.id} of={note.id} files={note.files ?? []} agent={agent} />
    </>
  );
}

/** A question it asked and its answer; or the check it wanted replaced (`check`) and the yes or no to that. */
function Question({ asked, check, mission, agent, now }: About & { asked: MissionAnswered; check?: MissionCheckChange | undefined }) {
  const [open, setOpen] = useState(false);
  const called = useCalled();
  const { first, rest } = questionParts(asked.question);
  // Agree and Refuse are its card's two buttons, not something it offered to pick from.
  const options = check ? [] : lettered(asked.options);
  const read = answerReadSaid(asked, agent, mission.endedAt !== null);
  return (
    <>
      <Who said={check ? wantsCheck(agent, true) : `${agent} asked`}>
        <When at={asked.at} now={now} />
      </Who>
      <p className="leading-normal font-semibold">{first}</p>
      {open && (
        <div className="mt-1.5 space-y-2 text-sm text-base-content/85">
          {rest && <Markdown source={rest} />}
          {options.length > 0 && (
            <ul className="space-y-1">
              {options.map(({ letter, answer }) => (
                <li key={letter}>{answer}</li>
              ))}
            </ul>
          )}
          {check && <TwoChecks change={check} />}
        </div>
      )}
      {(rest || options.length > 0 || check) && (
        <button type="button" className={MORE} aria-expanded={open} onClick={() => setOpen((was) => !was)}>
          {open ? "Show less" : check ? "Show the two checks" : "Show the whole question"}
        </button>
      )}
      {asked.answer === undefined ? (
        <p className="text-[13px] text-base-content/70">{openQuestion(mission) === asked ? "Not answered yet" : "Not answered"}</p>
      ) : (
        <Answer>
          <Who said={answerTitle(asked, (id) => called(id).name)}>{read ? `· ${read}` : null}</Who>
          {check ? <p>{check.agreed ? "Agreed" : "Refused"}</p> : <Clamped text={asked.answer} drawn={words} lines={6} more="Show the whole answer" moreClassName="text-secondary" />}
          <NoteFiles missionId={mission.id} of={String(asked.at)} files={asked.files ?? []} agent={agent} />
        </Answer>
      )}
    </>
  );
}

function Yes({ settled, agent, now }: About & { settled: MissionSettled }) {
  const called = useCalled();
  const { question } = askedAs(settled);
  return (
    <>
      <Who said={wantsSaid(settled, agent, true)}>
        <When at={settled.at} now={now} />
      </Who>
      {question ? <p className="leading-normal font-semibold">{question}</p> : settled.about ? <p className="line-clamp-3 font-mono text-[13px] leading-normal [overflow-wrap:anywhere]">{settled.about}</p> : null}
      <Answer>
        {settled.answer !== "nobody" && <Who said={answerTitle(settled, (id) => called(id).name)} />}
        <p>{SETTLED_SAID[settled.answer]}</p>
      </Answer>
    </>
  );
}

function Row({ entry, fresh, onSeen, ...about }: About & { entry: Entry; /** It was just said, on this page: lit for a moment, and brought into view. */ fresh: boolean; onSeen: () => void }) {
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (fresh) row.current?.scrollIntoView({ block: "nearest" });
  }, [fresh]);
  return (
    <li ref={row} data-entry={entry.kind} className={`relative flex scroll-mt-20 gap-3 border-b py-4 text-[15px] ${LINE}`}>
      {fresh && <Lit state={entry.key} arrived onEnd={onSeen} className="-inset-x-2 inset-y-1 rounded-xl bg-secondary/15 ring-0 [animation-duration:2400ms]" />}
      {entry.kind === "note" ? (
        <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-secondary/15 text-secondary">
          <PencilLine size={16} />
        </span>
      ) : (
        <MissionFace agentId={about.mission.agentId} size="xs" />
      )}
      <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        {entry.kind === "note" ? <Note note={entry.note} {...about} /> : entry.kind === "question" ? <Question asked={entry.asked} check={entry.asked.check} {...about} /> : <Yes settled={entry.settled} {...about} />}
      </div>
    </li>
  );
}

export function History({ entries, fresh, onSeen, ...about }: About & { entries: readonly Entry[]; fresh: string | null; onSeen: () => void }) {
  const [all, setAll] = useState(false);
  const earlier = entries.length - ENTRIES_SHOWN;
  if (entries.length === 0) {
    return <p className="mt-4 text-sm text-base-content/70 first:mt-0">{about.mission.endedAt === null ? `What ${about.agent} asks and what it is told stays here. Nothing yet.` : `${about.agent} asked nothing, and was told nothing.`}</p>;
  }
  return (
    <>
      <ol className={`mt-[18px] border-t first:mt-0 first:border-t-0 last:[&>li:last-child]:border-b-0 last:[&>li:last-child]:pb-0 first:[&>li:first-child]:pt-0 ${LINE}`} data-history>
        {(all ? entries : entries.slice(0, ENTRIES_SHOWN)).map((entry) => (
          <Row key={entry.key} entry={entry} fresh={entry.key === fresh} onSeen={onSeen} {...about} />
        ))}
      </ol>
      {earlier > 0 && (
        <button type="button" className="min-h-11 w-full cursor-pointer pt-3.5 text-center text-[13px] font-semibold text-secondary hover:underline" aria-expanded={all} onClick={() => setAll((was) => !was)}>
          {all ? "Show less" : `Show ${earlier} earlier`}
        </button>
      )}
    </>
  );
}
