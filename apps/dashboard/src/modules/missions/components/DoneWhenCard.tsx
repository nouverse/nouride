/**
 * What decides a mission is done, beside its work and under its folder: folded to one line ("10 checks pass, then a
 * reviewer signs it off") until opened, as the brief is. Open, it is the daemon's start notice in full: the commands
 * that must pass, and the reviewer. Ten commands open at the top of the page pushed the result down it.
 *
 * A draft's is open: it is read before the start. What refused its last result opens it by itself, a check or the reviewer: that is the one thing here a person came to read. A check put in
 * place of another on the way has that one under it, with who agreed.
 */

import { useState } from "react";
import type { MissionAnswered, MissionView } from "@nouride/wire";
import { Card } from "@/commons/components/ui/ui";
import { ago } from "@/commons/lib/format";
import { fullWhen } from "@/commons/lib/when";
import { doneWhen } from "../lib/board";
import { answerTitle, stoodBefore } from "../lib/follow-up";
import { refusedLast } from "../lib/mission";
import { useCalled } from "./MissionFace";

/** The check one took the place of, and whose yes that was. */
function InPlaceOf({ old, asked }: { old: string; asked: MissionAnswered }) {
  const called = useCalled();
  const at = asked.answeredAt ?? asked.at;
  return (
    <p className="mt-1 pl-2.5 text-[13px] text-base-content/70 [overflow-wrap:anywhere]" data-in-place-of>
      In place of <code className="font-mono text-xs">{old}</code>. {answerTitle(asked, (id) => called(id).name, "agreed")}{" "}
      <time dateTime={new Date(at).toISOString()} title={fullWhen(at)}>
        {ago(at)}
      </time>
      .
    </p>
  );
}

/** What refused its last result: a check's output as a terminal shows it, the reviewer's words as words. */
function RefusedLast({ lastCheck }: { lastCheck: string }) {
  const { by, title, said } = refusedLast(lastCheck);
  return (
    <div className="space-y-1" data-refused-last={by}>
      <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-error">{title}</p>
      {by === "reviewer" ? (
        <p className="max-h-48 overflow-auto rounded-lg bg-base-200/70 px-2.5 py-2 leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{said}</p>
      ) : (
        <pre className="max-h-48 overflow-auto rounded-lg bg-base-200/70 p-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-all">{said}</pre>
      )}
    </div>
  );
}

export function DoneWhenCard({ mission, unfolded = false }: { mission: MissionView; unfolded?: boolean }) {
  const [open, setOpen] = useState(unfolded || Boolean(mission.lastCheck));
  const said = doneWhen(mission);
  return (
    <Card title="Done when" description={`${said.charAt(0).toUpperCase()}${said.slice(1)}.`} folded={{ open, toggle: () => setOpen((was) => !was) }}>
      <div className="space-y-3 text-sm" data-done-when>
        {mission.checks.length > 0 && (
          <div className="space-y-1">
            <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-base-content/65">Checks that must pass</p>
            <ul className="space-y-1">
              {mission.checks.map((check) => (
                <li key={check}>
                  <p className="rounded-lg bg-base-200/70 px-2.5 py-1 font-mono text-xs break-all">{check}</p>
                  {stoodBefore(check, mission.answers).map(({ old, asked }) => (
                    <InPlaceOf key={asked.at} old={old} asked={asked} />
                  ))}
                </li>
              ))}
            </ul>
          </div>
        )}
        {/* A reviewer's brief names paths with no place to break: one ran 140 px out of this card. */}
        <p className="text-base-content/80 [overflow-wrap:anywhere]">
          <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-base-content/65">Reviewer · </span>
          {mission.reviewOn ? (mission.review ?? "checks the result against the goal") : "none"}
        </p>
        {mission.lastCheck && <RefusedLast lastCheck={mission.lastCheck} />}
      </div>
    </Card>
  );
}
