/**
 * Home's first card: what waits for the person, as who asked and two counts, the answers and the memory facts. Home
 * answers none of them itself: it says what waits and where. The answers' count opens Work, where an approval, a
 * mission's question and a step of an automation are answered; the facts' count opens Memory's proposals. What waits on another
 * page (someone asking to talk, a skill to review, a document for a collection) is counted with the answers and named
 * under them, each with its own way there, so nothing a card of Home's once led to is left without a link.
 */

import { Link } from "@tanstack/react-router";
import { Mascot, type Pose } from "@/commons/components/brand/Mascot";
import { ErrorNote } from "@/commons/components/ui/ui";
import { askedLine } from "../lib/home-words";
import { HomeCard, QuietCard } from "./HomeCard";

/** A count is a chip that opens where it is answered: pressed, it lights as a chip does. */
const COUNT = "inline-flex items-baseline gap-1.5 rounded-2xl border border-base-content/10 bg-base-200/60 px-3 py-1.5 text-sm text-base-content transition-colors hover:border-secondary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary/50";
const NUMBER = "font-display text-lg leading-none text-primary";
const ELSEWHERE = "link link-hover block w-fit text-sm text-base-content/70 [overflow-wrap:anywhere]";

/** Something that waits on a page of its own, not on Work. */
export interface WaitsElsewhere {
  page: "access" | "skills" | "knowledge";
  label: string;
}

function Elsewhere({ one }: { one: WaitsElsewhere }) {
  if (one.page === "access") return <Link to="/access" data-elsewhere="access" className={ELSEWHERE}>{one.label}</Link>;
  if (one.page === "skills") return <Link to="/skills" data-elsewhere="skills" className={ELSEWHERE}>{one.label}</Link>;
  return <Link to="/memories" search={{ tab: "knowledge" }} data-elsewhere="knowledge" className={ELSEWHERE}>{one.label}</Link>;
}

export function WaitingForYou({
  askers,
  answers,
  facts,
  elsewhere,
  unread,
  resting,
}: {
  /** The agents that asked, by name, as they came. */
  askers: readonly string[];
  /** Everything that waits for an answer but the facts, whichever page answers it. */
  answers: number;
  facts: number;
  /** The part of `answers` that is not answered on Work, each with its page. */
  elsewhere: readonly WaitsElsewhere[];
  /** Why a part of it could not be read, where one could not: said in place of "nothing". */
  unread: unknown;
  /** This visit's quiet cat and its line. */
  resting: { pose: Pose; line: string };
}) {
  return (
    <HomeCard name="waiting" tone="needs" title="Waiting for you">
      {answers + facts > 0 ? (
        <>
          <div className="flex items-start justify-between gap-3">
            <p data-asked className="font-display text-lg leading-snug font-medium text-base-content [overflow-wrap:anywhere]">
              {askedLine(askers, answers, facts)}
            </p>
            <Mascot pose="pointing" decorative className="-mt-1 w-16 shrink-0 sm:w-20" />
          </div>
          <div className="mt-auto flex flex-wrap gap-2">
            {answers > 0 ? (
              <Link to="/work" data-count="answers" className={COUNT}>
                <b className={NUMBER}>{answers}</b> {answers === 1 ? "answer" : "answers"}
              </Link>
            ) : null}
            {facts > 0 ? (
              <Link to="/memories" search={{ tab: "proposals" }} data-count="facts" className={COUNT}>
                <b className={NUMBER}>{facts}</b> {facts === 1 ? "memory fact" : "memory facts"}
              </Link>
            ) : null}
          </div>
          {elsewhere.length > 0 ? (
            <div className="space-y-1">
              {elsewhere.map((one) => (
                <Elsewhere key={`${one.page}-${one.label}`} one={one} />
              ))}
            </div>
          ) : null}
        </>
      ) : unread ? (
        <ErrorNote error={unread} />
      ) : (
        <QuietCard title="Nothing is waiting for you" line={resting.line} pose={<Mascot pose={resting.pose} decorative className="w-20 shrink-0 sm:w-24" />} />
      )}
    </HomeCard>
  );
}
