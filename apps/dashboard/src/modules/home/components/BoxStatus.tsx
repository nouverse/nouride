/**
 * The box on Home (0.8.24): what Overview's header said — the version, how long it has been up, whether everything is
 * working, an update and a restart — at the top, and the daemon's own warnings under the greeting.
 */

import { AlertTriangle } from "lucide-react";
import type { HealthPayload } from "@nouride/wire";
import { useEditionHere } from "@/commons/hooks/use-update";
import { healthWarnings, warningParts } from "@/commons/lib/health-warnings";
import { EditionBadge } from "@/commons/components/ui/EditionBadge";
import { CopyButton } from "@/commons/components/ui/CopyButton";
import { RestartButton } from "@/commons/components/box/RestartButton";
import { CliUpdateBadge } from "./CliUpdateBadge";
import { UpdateBadge } from "./UpdateBadge";

function uptime(seconds: number): string {
  if (Math.round(seconds) < 60) return `${Math.round(seconds)}s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(seconds / 3600);
  if (hours < 24) return `${hours}h`;
  return `${Math.round(seconds / 86400)}d`;
}

/** Whether the box is well, in words, from `/health` and its warnings. */
function stateOf(health: HealthPayload, warnings: number): { words: string; well: boolean } {
  if (health.status === "ok") return warnings === 0 ? { words: "Everything is working", well: true } : { words: "Working, with something to look at", well: false };
  if (health.status === "starting") return { words: health.phase ? `Starting: ${health.phase}` : "Starting", well: false };
  return { words: "Not everything is working", well: false };
}

/**
 * The box in one line, at the top of Home in the greeting's corner: whether
 * everything is working, the version and how long it has been up, the update badge, a coding CLI's where one is out,
 * and Restart.
 */
export function BoxLine({ health, agents = [] }: { health: HealthPayload; agents?: readonly { external?: { cli: string } | undefined }[] }) {
  const state = stateOf(health, healthWarnings(health).length);
  const edition = useEditionHere(health.edition);
  return (
    <div className="flex flex-wrap items-center gap-2 lg:justify-end">
      {/* Two pieces that wrap between them, each kept on one line: in one pill, a phone broke both halves in two. */}
      <span className="flex items-center gap-2 whitespace-nowrap rounded-full border border-base-content/[0.08] bg-base-100/70 px-3 py-1.5 text-xs">
        <span className={`status size-2 rounded-full ${state.well ? "status-success" : "status-warning"}`} aria-hidden="true" />
        <span className="font-semibold text-base-content">{state.words}</span>
      </span>
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap px-1 text-xs text-base-content/65">
        <span className="font-mono">v{health.version}</span> <EditionBadge edition={edition} /> <span>· Up for {uptime(health.uptime)}</span>
      </span>
      <UpdateBadge />
      <CliUpdateBadge agents={agents} />
      <RestartButton />
    </div>
  );
}

/** One warning: its words, the command it asks for as a block to copy, and a link to the docs where it gives one. */
function WarningLine({ warning }: { warning: string }) {
  return warningParts(warning).map((part, index) => {
    const key = `${index}-${part.kind}`;
    if (part.kind === "command") {
      return (
        <span key={key} className="my-1.5 flex items-center gap-2 rounded-xl bg-base-300/70 px-3 py-2 text-base-content">
          <code className="min-w-0 flex-1 select-all font-mono text-xs [overflow-wrap:anywhere]">{part.value}</code>
          <CopyButton text={part.value} />
        </span>
      );
    }
    if (part.kind === "link") {
      return (
        <a key={key} href={part.value} target="_blank" rel="noreferrer noopener" className="link font-medium">
          Read the docs
        </a>
      );
    }
    return <span key={key}>{part.value} </span>;
  });
}

/** The daemon's own warnings, which `/health` stays "ok" over: a card under the greeting, only while there are some. */
export function BoxWarnings({ health }: { health: HealthPayload }) {
  const warnings = healthWarnings(health);
  if (warnings.length === 0) return null;
  return (
    <div role="alert" className="flex items-start gap-3 rounded-[22px] border border-warning/30 bg-warning/10 p-4 text-warning">
      <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
      <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
        <p className="text-sm font-semibold">Something to look at</p>
        <ul className="list-inside list-disc space-y-0.5 text-sm">
          {warnings.map((warning) => (
            <li key={warning}>
              <WarningLine warning={warning} />
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
