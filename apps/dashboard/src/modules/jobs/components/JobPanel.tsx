/**
 * One piece of work, open: what came of it, what it was given, how it went, and the technical part folded at the end.
 * Beside the list it is a card that stays in the window and scrolls inside itself; where the page has room for one
 * column it is the page, with the way back to the list over it.
 *
 * Drawn from its row in the list until its own answer is in, so pressing a row shows it at once.
 */

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import type { BackgroundJob } from "@nouride/wire";
import { Expandable } from "@/commons/components/ui/ListCard";
import { Markdown } from "@/commons/components/ui/Markdown";
import { DetailLoading } from "@/commons/components/ui/Skeleton";
import { EmptyState, ErrorNote } from "@/commons/components/ui/ui";
import { usePageSubject } from "@/commons/hooks/use-page-subject";
import { usePanelRoom } from "@/commons/hooks/use-panel-room";
import { api } from "@/commons/lib/api";
import { ApiError } from "@/commons/lib/api.client";
import { ago, howLong, lasted } from "@/commons/lib/format";
import { jobTitle, ranFor } from "@/commons/lib/job-words";
import { clockWhen } from "@/commons/lib/when";
import { showsError } from "@/commons/lib/held-read";
import type { OpenJob } from "../hooks/use-open-job";
import { givenOf, placedAt } from "../lib/job";
import { JobAnswer, PRINTED } from "./JobAnswer";
import { HandedOver, JobBadge, type FaceOf } from "./JobParts";
import { JobSteps } from "./JobSteps";
import { JobTechnical } from "./JobTechnical";

const RUNNING_MS = 3_000;
const SETTLED_MS = 20_000;

/** A brief is thousands of characters: its first lines, about eight, and a way to the rest. */
const GIVEN_SHOWN = "max-h-[13rem]";

const gone = (error: unknown): boolean => error instanceof ApiError && error.status === 404;

function Given({ job, faceOf }: { job: BackgroundJob; faceOf: FaceOf }) {
  const { heading, parts, code } = givenOf(job, (id) => faceOf(id).name);
  return (
    <section className="mt-[1.625rem]">
      <h3 className="mb-2 text-[17px] leading-normal">{heading}</h3>
      <Expandable maxHeight={GIVEN_SHOWN}>
        <div className="space-y-3">
          {parts.map(({ label, text }) => (
            <div key={label ?? ""} className="text-base-content/85 [&>div]:text-[15px]">
              {label ? <p className="mb-0.5 text-[13px] font-bold text-base-content/65">{label}</p> : null}
              {code ? <pre className={PRINTED}>{text}</pre> : <Markdown source={text} />}
            </div>
          ))}
        </div>
      </Expandable>
    </section>
  );
}

/** What stands where one is opened that is not there: swept since, or a coding app's own, which is listed while it runs. */
function Gone({ job }: { job: BackgroundJob | undefined }) {
  return (
    <EmptyState
      pose="lost"
      title={job?.cli ? "It has ended" : "It is not here any more"}
      description={job?.cli ? `${job.cli} started it by itself, so nothing of it is kept here.` : "What your agents hand to each other or leave running is kept for a while, then cleared."}
    />
  );
}

/**
 * What is under the panel's foot fades out there while there is more of it. Cut off between two paragraphs, with no
 * bar to its side until it is scrolled, it read as the end.
 */
function MoreBelow({ panel }: { panel: RefObject<HTMLElement | null> }) {
  const end = useRef<HTMLSpanElement>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    if (!panel.current || !end.current || typeof IntersectionObserver === "undefined") return undefined;
    const watch = new IntersectionObserver((seen) => setMore(seen.at(-1)?.isIntersecting === false), { root: panel.current });
    watch.observe(end.current);
    return () => watch.disconnect();
  }, [panel]);
  return (
    <>
      <span ref={end} aria-hidden="true" className="block h-px" />
      {more ? <span aria-hidden="true" data-more-below="" className="pointer-events-none sticky -bottom-[1.625rem] -mx-7 -mt-14 block h-14 bg-linear-to-t from-base-100 to-transparent" /> : null}
    </>
  );
}

export function JobPanel({ id, row, open, alone, faceOf, now }: { id: string; row: BackgroundJob | undefined; open: OpenJob; alone: boolean; faceOf: FaceOf; now: number }) {
  const panel = useRef<HTMLElement>(null);
  usePanelRoom(panel);
  // Another one is read from its top.
  useLayoutEffect(() => {
    if (panel.current) panel.current.scrollTop = 0;
  }, [id]);
  return (
    <section
      ref={panel}
      aria-label="What is open"
      className="min-w-0 beside:sticky beside:top-[5.25rem] beside:max-h-[var(--panel-room,calc(100dvh-7rem))] beside:overflow-y-auto beside:rounded-[22px] beside:border beside:border-base-content/[0.08] beside:bg-base-100 beside:px-7 beside:py-[1.625rem] beside:shadow-soft beside:[scrollbar-width:thin]"
      data-job-panel={id}
    >
      {alone ? (
        <button type="button" onClick={open.toList} className="mb-4 inline-flex min-h-11 items-center gap-2 rounded-full bg-base-content/[0.07] px-[1.125rem] text-[15px] font-bold transition-colors hover:bg-base-content/[0.12]">
          <ArrowLeft size={18} aria-hidden="true" /> Helpers
        </button>
      ) : null}
      <Shown key={id} id={id} row={row} open={open} alone={alone} faceOf={faceOf} now={now} />
      {alone ? null : <MoreBelow panel={panel} />}
    </section>
  );
}

function Shown({ id, row, open, alone, faceOf, now }: { id: string; row: BackgroundJob | undefined; open: OpenJob; alone: boolean; faceOf: FaceOf; now: number }) {
  const found = useQuery({
    queryKey: ["jobs", "detail", id],
    queryFn: () => api.job(id),
    refetchInterval: (query) => (gone(query.state.error) ? false : query.state.data?.job.status === "running" ? RUNNING_MS : SETTLED_MS),
    retry: (count, error) => !gone(error) && count < 2,
  });
  const job = found.data?.job ?? row;
  usePageSubject(job ? jobTitle(job) : undefined);
  if (gone(found.error)) return <Gone job={job} />;
  if (!job) return showsError(found) ? <ErrorNote error={found.error} /> : <DetailLoading cards={2} />;

  const running = job.status === "running";
  // Where it is the whole page its name is the page's heading.
  const Title = alone ? "h1" : "h2";
  return (
    <article className="animate-fade">
      <header>
        <p className="text-sm font-bold">
          <HandedOver job={job} faceOf={faceOf} />
        </p>
        <Title className="mt-1 text-2xl leading-tight text-balance [overflow-wrap:anywhere]">{jobTitle(job)}</Title>
        <p className="mt-3 flex flex-wrap items-center gap-x-3.5 gap-y-2 text-sm text-base-content/65">
          <JobBadge job={job} />
          <span>{running ? ago(job.startedAt, now) : clockWhen(placedAt(job), now)}</span>
          <span>{running ? `${howLong(ranFor(job, now))} so far` : `took ${lasted(ranFor(job))}`}</span>
        </p>
      </header>
      <JobAnswer job={job} whole={found.data} faceOf={faceOf} open={open} />
      <Given job={job} faceOf={faceOf} />
      <JobSteps steps={found.data?.steps ?? []} running={running} />
      <JobTechnical job={job} turnId={found.data?.turnId} faceOf={faceOf} />
    </article>
  );
}
