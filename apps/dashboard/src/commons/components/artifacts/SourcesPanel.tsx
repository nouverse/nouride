/**
 * Where the figures of an artifact's page come from, in the one side panel (`ArtifactSide`): its data files, each
 * opened as a table of its first rows, and the calculation behind each figure, opened to the SQL or the formula worked
 * through. It shows what the agent wrote beside the page (`sources.json`) and counts nothing itself: every number here
 * is the file's, and a thing the file names that is wrong or not there is said in words, never drawn as empty. Opening
 * a calculation outlines the figure it feeds on the page (`onOutline`); closing it, or leaving, takes the outline off.
 * Nothing in it writes, so a person who may only read the page has the same panel.
 */

import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import type { ArtifactCalculation, ArtifactSourceFile, ArtifactSources } from "@nouride/wire";
import { SegmentedTabs } from "@/commons/components/ui/SegmentedTabs";
import { Spinner } from "@/commons/components/ui/Spinner";
import { api } from "@/commons/lib/api";
import { formatBytes } from "@/commons/lib/format";
import { cn } from "@/commons/lib/utils";
import { ArtifactSide } from "./ArtifactSide";
import { useSources } from "./use-sources";
import { showsError } from "@/commons/lib/held-read";

const ENTRY = "rounded-2xl border border-base-content/10 bg-base-100";
const ROW = "flex min-h-14 w-full items-center gap-3 rounded-2xl px-3 py-2 text-left";
const MARK = "grid size-8 shrink-0 place-items-center rounded-lg font-mono text-[11px] font-bold";
const count = (n: number, one: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : `${one}s`}`;

/** The first rows of one file, as the engine read them: with how many the file has, and a line where that is not what `sources.json` says. */
function Rows({ agentId, path, file }: { agentId: string; path: string; file: ArtifactSourceFile }) {
  const rows = useQuery({ queryKey: ["artifact-source-rows", agentId, path, file.path], queryFn: () => api.artifactSourceRows(agentId, path, file.path), retry: false });
  if (rows.isPending) return <Spinner />;
  if (showsError(rows) || !rows.data) return <p role="alert" className="border-t border-base-content/10 px-3 py-2.5 text-[13px] text-error">{rows.error?.message}</p>;
  const table = rows.data;
  return (
    <div className="border-t border-base-content/10 px-3 pt-2.5 pb-3 text-[13px]">
      <div className="overflow-x-auto overscroll-x-contain">
        <table className="w-full border-collapse text-[12.5px]">
          <thead>
            <tr>{table.columns.map((name, i) => <th key={i} className="border-b border-base-content/10 px-2 py-1.5 text-left font-bold whitespace-nowrap text-base-content/65">{name}</th>)}</tr>
          </thead>
          <tbody>
            {table.rows.map((row, r) => <tr key={r}>{row.map((value, c) => <td key={c} className="border-b border-base-content/10 px-2 py-1.5 whitespace-nowrap">{value}</td>)}</tr>)}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-base-content/65" data-source-rows-note="">
        {table.shown === table.total ? `All ${count(table.total, "row")}.` : `The first ${table.shown.toLocaleString("en-US")} of ${count(table.total, "row")}.`}
        {table.total !== file.rows ? ` The list of sources says ${count(file.rows, "row")}.` : ""}
      </p>
    </div>
  );
}

function FileEntry({ file, agentId, path, open, onToggle }: { file: ArtifactSourceFile; agentId: string; path: string; open: boolean; onToggle: () => void }) {
  const kind = /\.json$/i.test(file.path) ? "JSON" : "CSV";
  const sub = file.there ? `${count(file.rows, "row")} · ${count(file.columns.length, "column")} · ${formatBytes(file.bytes)}` : "Named in the list of sources, but not in the folder";
  const head = (
    <>
      <span aria-hidden="true" className={cn(MARK, kind === "JSON" ? "bg-warning/15 text-warning" : "bg-success/15 text-success")}>{kind}</span>
      <span className="min-w-0 flex-1">
        <b className="block truncate text-sm">{file.path}</b>
        <span className={cn("text-[13px]", file.there ? "text-base-content/65" : "text-error")}>{sub}</span>
      </span>
    </>
  );
  // A file that is not there has nothing to open: it is said, and is no control.
  if (!file.there) return <div className={cn(ENTRY, ROW)} data-source-file={file.path}>{head}</div>;
  return (
    <div className={cn(ENTRY, open && "border-secondary/30")} data-source-file={file.path}>
      <button type="button" className={ROW} aria-expanded={open} onClick={onToggle}>
        {head}
        <ChevronDown aria-hidden="true" className={cn("size-4 shrink-0 text-base-content/65 transition-transform", open && "rotate-180")} />
      </button>
      {open ? <Rows agentId={agentId} path={path} file={file} /> : null}
    </div>
  );
}

function CalculationEntry({ one, all, open, onToggle }: { one: ArtifactCalculation; all: ArtifactCalculation[]; open: boolean; onToggle: () => void }) {
  const from = one.from ? `from ${one.from.split("/").at(-1)}${one.rows !== undefined ? ` · ${count(one.rows, "row")}` : ""}` : null;
  const uses = one.uses?.length ? one.uses.map((id) => all.find((other) => other.id === id)?.name ?? id).join(" and ") : null;
  return (
    <div className={cn(ENTRY, open && "border-secondary/30")} data-source-calculation={one.id}>
      <button type="button" className={ROW} aria-expanded={open} onClick={onToggle}>
        <span aria-hidden="true" className={cn(MARK, "bg-secondary/10 text-sm text-secondary")}>ƒ</span>
        <span className="min-w-0 flex-1">
          <b className="block truncate text-sm">{one.name}</b>
          <span className="text-[13px] text-base-content/65">{from ?? uses ?? ""}</span>
        </span>
        <span className="max-w-[45%] text-right text-sm font-extrabold break-words">{one.result}</span>
      </button>
      {open ? (
        <div className="border-t border-base-content/10 px-3 pt-2.5 pb-3 text-[13px]">
          <pre className="overflow-x-auto rounded-xl bg-base-200 p-2.5 font-mono text-[12.5px] leading-relaxed whitespace-pre-wrap" data-source-how="">{one.how}</pre>
          {one.rows !== undefined ? <p className="mt-2 text-base-content/65">Rows used: <b className="text-base-content">{one.rows.toLocaleString("en-US")}</b></p> : null}
          {uses ? <p className="mt-1 text-base-content/65">From: <b className="text-base-content">{uses}</b></p> : null}
        </div>
      ) : null}
    </div>
  );
}

function Problems({ problems }: { problems: string[] }) {
  if (problems.length === 0) return null;
  return (
    <div role="alert" className="mx-4 mb-2 rounded-2xl border border-error/30 bg-error/10 px-3 py-2.5 text-[13px]" data-source-problems="">
      <p className="font-bold text-error">{problems.length === 1 ? "One thing is wrong in the list of sources" : `${problems.length} things are wrong in the list of sources`}</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-4">{problems.map((problem, i) => <li key={i}>{problem}</li>)}</ul>
    </div>
  );
}

function Tabs({ sources, agentId, path, onOutline }: { sources: ArtifactSources; agentId: string; path: string; onOutline: (id: string | null) => void }) {
  const [tab, setTab] = useState<"files" | "calculations">(sources.calculations.length > 0 ? "calculations" : "files");
  const [file, setFile] = useState<string | null>(null);
  const [calculation, setCalculation] = useState<string | null>(null);
  // What is outlined on the page goes with the panel, however it goes.
  const outlined = useRef<{ id: string | null; take: (id: string | null) => void }>({ id: null, take: onOutline });
  outlined.current = { id: calculation, take: onOutline };
  useEffect(() => () => { if (outlined.current.id !== null) outlined.current.take(null); }, []);

  const choose = (id: string | null) => {
    setCalculation(id);
    onOutline(id);
  };
  const toTab = (next: "files" | "calculations") => {
    if (next === "files" && calculation !== null) choose(null);
    setTab(next);
  };
  return (
    <div className="flex flex-col gap-2 px-4 pb-4">
      <SegmentedTabs
        label="Sources"
        fill
        value={tab}
        onChange={toTab}
        tabs={[
          { value: "files", label: `Files · ${sources.files.length}` },
          { value: "calculations", label: `Calculations · ${sources.calculations.length}` },
        ]}
      />
      {tab === "files" ? (
        sources.files.length === 0 ? <p className="text-[13px] text-base-content/65">No data files are listed.</p> : sources.files.map((one) => <FileEntry key={one.path} file={one} agentId={agentId} path={path} open={file === one.path} onToggle={() => setFile(file === one.path ? null : one.path)} />)
      ) : sources.calculations.length === 0 ? (
        <p className="text-[13px] text-base-content/65">No calculations are listed.</p>
      ) : (
        sources.calculations.map((one) => <CalculationEntry key={one.id} one={one} all={sources.calculations} open={calculation === one.id} onToggle={() => choose(calculation === one.id ? null : one.id)} />)
      )}
    </div>
  );
}

export function SourcesPanel({ agentId, path, version, onOutline, onClose }: { agentId: string; path: string; /** The page's own version: its sources are read again when it changes. */ version?: string | number; onOutline: (id: string | null) => void; onClose: () => void }) {
  const sources = useSources(agentId, path, version);
  return (
    <ArtifactSide title="Sources" note="The data files of this artifact and the calculation behind each figure. Choose a calculation to see which figure on the page it is." onClose={onClose}>
      {sources.loading ? <Spinner /> : null}
      {sources.failed ? <p role="alert" className="mx-4 text-[13px] text-error">{sources.failed}</p> : null}
      {!sources.loading && !sources.failed && !sources.data ? <p className="mx-4 text-[13px] text-base-content/65">This artifact names no sources.</p> : null}
      <Problems problems={sources.problems} />
      {sources.data ? <Tabs sources={sources.data} agentId={agentId} path={path} onOutline={onOutline} /> : null}
    </ArtifactSide>
  );
}
