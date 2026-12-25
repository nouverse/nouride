/**
 * What every card for an approval is made of, wherever it stands (Home, a chat, a mission's page): what would be done,
 * the question in its own words where it has them, and the answers it takes.
 */

import { Check, X } from "lucide-react";
import type { ApprovalDecision, ApprovalPreview, ApprovalRequest } from "@nouride/wire";
import { DiffCounts, DiffView } from "@/commons/components/ui/DiffView";
import { formatBytes } from "@/commons/lib/format";
import { cn } from "@/commons/lib/utils";

/** The command whole, from the call: its summary holds what a chat has room for. Antigravity calls it `CommandLine`. */
function wholeCommand(params: Record<string, unknown>, summary: string): string {
  const asked = params["command"] ?? params["CommandLine"];
  return Array.isArray(asked) ? asked.map(String).join(" ") : typeof asked === "string" ? asked : summary;
}

export function Preview({ preview, params }: { preview?: ApprovalPreview; params: Record<string, unknown> }) {
  // A call with no shape of its own is decided on by all it says, and a page has room for that.
  if (!preview || preview.kind === "params") {
    return (
      <pre className="bg-base-200/80 border border-base-content/10 max-h-40 overflow-y-auto rounded-xl p-3 font-mono text-xs whitespace-pre-wrap text-base-content/85 [overflow-wrap:anywhere]">
        {JSON.stringify(params, null, 2)}
      </pre>
    );
  }

  switch (preview.kind) {
    case "new_file":
      return (
        <div className="bg-base-200/70 border border-base-content/10 rounded-xl p-3 text-sm">
          <span className="font-mono font-semibold text-primary">{preview.path}</span>
          <span className="text-base-content/65">
            {" "}· new file · {preview.lines} lines, {formatBytes(preview.bytes)}
          </span>
        </div>
      );

    case "overwrite":
      return (
        <div className="bg-base-200/70 border border-warning/30 rounded-xl p-3 text-sm space-y-1">
          <div className="font-mono font-semibold text-base-content">{preview.path}</div>
          <div className="text-warning font-medium">
            replaces {preview.wasLines} lines ({formatBytes(preview.wasBytes)})
          </div>
          <div className="text-base-content/65">
            with {preview.lines} lines ({formatBytes(preview.bytes)})
          </div>
        </div>
      );

    case "edit":
      return (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-sm">
            <span className="font-mono font-semibold text-base-content">{preview.path}</span>
            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-base-300 text-base-content/80">
              <DiffCounts added={preview.added} removed={preview.removed} />
            </span>
          </div>
          {/* The same drawing as every diff here (`DiffView`): a persona's change too, whose one moved rule is the decision.
              Nothing folded: a kept line a persona change shows is what a reworded rule now covers, and is decided on. */}
          <DiffView rows={preview.hunk} context={Number.POSITIVE_INFINITY} className="max-h-48" />
          {preview.clipped && <div className="text-base-content/65 mt-1 text-xs italic">… clipped</div>}
        </div>
      );

    case "command":
      return (
        <div className="space-y-1.5">
          {/* Its lines as they are, and wrapped: read on a phone without moving it sideways, and a line that is a comment never runs into the next. */}
          <pre className="bg-base-200/90 border border-base-content/10 max-h-60 overflow-y-auto rounded-xl p-3 font-mono text-xs whitespace-pre-wrap text-base-content/95 font-semibold [overflow-wrap:anywhere]">
            {wholeCommand(params, preview.command)}
          </pre>
          {preview.shell && (
            <p className="text-[11px] font-medium text-warning flex items-center gap-1">
              <span>⚠️ Careful: this runs a whole script, not one command. Read all of it.</span>
            </p>
          )}
          {preview.cwd && <p className="text-base-content/65 font-mono text-xs [overflow-wrap:anywhere]">in {preview.cwd}</p>}
        </div>
      );

    case "files":
      return (
        <ul className="bg-base-200/70 border border-base-content/10 max-h-40 space-y-1 overflow-auto rounded-xl p-3 font-mono text-xs font-semibold text-base-content/85">
          {preview.paths.map((one) => (
            <li key={one} className="[overflow-wrap:anywhere]">
              {one}
            </li>
          ))}
          {preview.clipped && <li className="text-base-content/65 font-normal italic">… clipped</li>}
        </ul>
      );
  }
}

export interface Asked {
  /** The question whole, where it is a sentence of its own rather than a tool's use. */
  question?: string;
  /** Why it is asked, or what a yes would allow. */
  more?: string;
  /** Its question names whose it is, what it is and who gets it: its arguments under it would say it again. */
  whole: boolean;
}

/**
 * An agent asking for a folder, for a copy of what is another's or for a setting to be changed: its question is the
 * whole of it ("Nouva asks to read and write /home/peb/projects."), not a tool's use with the question under it. A
 * command that names another agent's private folder is asked as a copy is, and is shown as the command it is.
 *
 * Its first sentence is the question, then what a yes would allow. A name in quotes is read past whole, since a file may
 * be called what reads as the end of one.
 */
export function askedAs({ reason, hardlineClass, tool }: { reason?: string; hardlineClass?: string; tool: string }): Asked {
  const setting = tool === "nouride" && (hardlineClass === "setting" || hardlineClass === "admin-setting");
  const whole = setting || (hardlineClass === "agent-copy" && tool === "agent_copy") || (hardlineClass === "folder" && tool === "folder");
  if (!reason || !(whole || hardlineClass === "folder")) return { ...(reason ? { more: reason } : {}), whole };
  const question = /^(?:"[^"]*"|[^"])*?[.!?](?=\s+\p{Lu}|$)/su.exec(reason)?.[0] ?? reason;
  const more = reason.slice(question.length).trim();
  return { question, ...(more ? { more } : {}), whole };
}

/**
 * Every answer it takes, the yes first; `end`: at the row's end with the yes last, a finger's height on every screen.
 * Three of them are too many for a phone's row: there the yes has the one under the other two.
 */
export function ApprovalAnswers({ request, pending, onAnswer, end = false }: { request: ApprovalRequest; pending: boolean; onAnswer: (request: ApprovalRequest, decision: ApprovalDecision) => void; end?: boolean }) {
  const size = end ? "h-11 px-5 text-sm" : "btn-sm gap-1.5";
  const three = end && request.grantable;
  const answers = [
    <button key="once" type="button" className={cn("btn btn-primary", size, !end && "max-sm:flex-1", three && "col-span-2")} onClick={() => onAnswer(request, "allow-once")} disabled={pending}>
      {end ? null : <Check size={14} aria-hidden="true" />} Allow once
    </button>,
    request.grantable ? (
      <button key="always" type="button" className={cn("btn btn-ghost border border-base-content/10", size)} onClick={() => onAnswer(request, "allow-always")} disabled={pending}>
        Always allow
      </button>
    ) : null,
    <button key="deny" type="button" className={cn("btn btn-ghost border border-base-content/10 hover:border-error/30 hover:bg-error/10 hover:text-error", size)} onClick={() => onAnswer(request, "deny")} disabled={pending}>
      {end ? null : <X size={14} aria-hidden="true" />} Deny
    </button>,
  ];
  if (!end) return <div className="flex flex-wrap items-center gap-2">{answers}</div>;
  return (
    <div className="@container/answers">
      <div className={cn("justify-end gap-2", three ? "grid grid-cols-2 @sm/answers:flex" : "flex")}>{answers.reverse()}</div>
    </div>
  );
}
