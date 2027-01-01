/**
 * What only whoever runs the server asks of a piece of work, folded at its panel's foot: its id, the folder it worked
 * in, how a command ended, the files it wrote, its whole log and the record of its turn.
 */

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { BackgroundJob } from "@nouride/wire";
import { TurnRecord } from "@/commons/components/turns/TurnRecord";
import { TechnicalDetails } from "@/commons/components/ui/Details";
import { TextLoading } from "@/commons/components/ui/Skeleton";
import { ErrorNote } from "@/commons/components/ui/ui";
import { useKnownChats } from "@/commons/hooks/use-known-chats";
import { api } from "@/commons/lib/api";
import { formatBytes } from "@/commons/lib/format";
import { reportsTo } from "../lib/job";
import { PRINTED } from "./JobAnswer";
import type { FaceOf } from "./JobParts";
import { showsError } from "@/commons/lib/held-read";

const LINK = "inline-flex min-h-11 items-center text-left font-bold text-secondary hover:underline";

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <>
      <dt className="py-1 text-base-content/65">{name}</dt>
      <dd className="min-w-0 py-1 [overflow-wrap:anywhere]">{children}</dd>
    </>
  );
}

/** A log as it is written, shown from its end: what it came to is in its last lines. */
function Lines({ text }: { text: string }) {
  const box = useRef<HTMLPreElement>(null);
  useLayoutEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, []);
  return (
    <pre ref={box} className={`${PRINTED} max-h-[28rem] overflow-y-auto`}>
      {text || "Nothing written yet."}
    </pre>
  );
}

/** The end of its log, and the whole of a longer one as a file. */
function WholeLog({ job }: { job: BackgroundJob }) {
  const log = useQuery({ queryKey: ["jobs", "log", job.id], queryFn: () => api.jobLog(job.id), refetchInterval: job.status === "running" ? 5_000 : false });
  if (log.isPending) return <TextLoading />;
  if (showsError(log) || !log.data) return <ErrorNote error={log.error} />;
  const text = log.data.log;
  const longer = job.logBytes > new TextEncoder().encode(text).length + 1;
  return (
    <div className="space-y-2">
      <Lines text={text} />
      {longer ? (
        <a href={api.jobLogUrl(job.id)} download={`${job.id}.log`} className={LINK}>
          Download all of it ({formatBytes(job.logBytes)})
        </a>
      ) : null}
    </div>
  );
}

export function JobTechnical({ job, turnId, faceOf }: { job: BackgroundJob; turnId: string | undefined; faceOf: FaceOf }) {
  const { labelOf } = useKnownChats();
  const [log, setLog] = useState(false);
  const reports = reportsTo(job, (id) => faceOf(id).name, labelOf(job.gatewayId, job.chatId));
  const files = job.report?.files ?? [];
  return (
    <TechnicalDetails className="mt-[1.375rem] border-t border-base-content/[0.08] pt-2">
      <dl className="grid grid-cols-[6.875rem_minmax(0,1fr)] items-baseline gap-x-3 pb-1 text-sm">
        <Fact name="Job">
          <span className="font-mono text-[13px]">{job.id}</span>
        </Fact>
        <Fact name="Reports to">
          {reports ? (
            <Link {...reports.link} className="font-bold text-secondary hover:underline">
              {reports.words}
            </Link>
          ) : (
            "No chat"
          )}
        </Fact>
        {job.cwd ? (
          <Fact name="Folder">
            <span className="font-mono text-[13px]">{job.cwd}</span>
          </Fact>
        ) : null}
        {job.exitCode === null ? null : <Fact name="Exit code">{job.exitCode}</Fact>}
        {files.length > 0 ? (
          <Fact name="Files it wrote">
            <ul className="font-mono text-[13px]">
              {files.map((file) => (
                <li key={file}>{file}</li>
              ))}
            </ul>
          </Fact>
        ) : null}
        {job.cli ? null : (
          <Fact name="Full log">
            <button type="button" className={`${LINK} -my-2`} aria-expanded={log} onClick={() => setLog(!log)}>
              {log ? "Close the log" : "Open the whole log"}
            </button>
          </Fact>
        )}
      </dl>
      {log ? <WholeLog job={job} /> : null}
      {turnId ? (
        <div className="mt-3 text-xs">
          <TurnRecord turnId={turnId} />
        </div>
      ) : null}
    </TechnicalDetails>
  );
}
