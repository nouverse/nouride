/**
 * The coding app that answers an agent, on its Brain tab: which one, its version and where that stands, the way to
 * install it where it is not there yet, and what stands in its way now: that it cannot answer, or that it refused the
 * agent's last message.
 */

import { AlertTriangle, Terminal } from "lucide-react";
import type { AgentCli, ScannedCli } from "@nouride/wire";
import { AskAgentButton } from "@/commons/components/agents/AskAgentButton";
import { CliJob, CliJobLog, useCliJob } from "@/commons/components/agents/CliJob";
import { CliOwnBadge, CliPartsLine } from "@/commons/components/agents/CliParts";
import { CliStanding, CliVersionNumbers } from "@/commons/components/agents/CliStanding";
import { ExperimentalNote } from "@/commons/components/agents/ExperimentalCli";
import { Details } from "@/commons/components/ui/Details";
import { Card } from "@/commons/components/ui/ui";
import { byInstaller, setUpMessage } from "@/commons/lib/set-up";

export function CodingCliCard({ row, data, cliName, agentName, admin, signedOut }: { /** Its CLI as the server's scan found it; absent while that is read. */ row: ScannedCli | undefined; data: AgentCli; cliName: string; agentName: string; admin: boolean; /** Said on the account it is about, so not here too. */ signedOut: boolean }) {
  // Its CLI's install or update, for an admin: the lines it printed go in this card's Details.
  const job = useCliJob(row?.id ?? "", admin && row !== undefined);
  return (
    <Card title="Coding CLI">
      <div className="space-y-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <Terminal size={16} className="text-base-content/60" aria-hidden="true" />
          <span className="font-semibold">{cliName}</span>
          {row?.installed ? (
            // The CLI's own version, as the files installed say it; its connector's is the line under it.
            <CliOwnBadge parts={row.parts} />
          ) : row ? (
            <span className="badge badge-sm badge-warning font-mono">not installed</span>
          ) : null}
        </div>
        {row?.experimental ? <ExperimentalNote name={cliName} /> : null}
        {row?.installed ? <CliPartsLine parts={row.parts} /> : null}
        {row?.installed ? <CliStanding name={cliName} cli={row.id} admin={admin} wayBack={data.wayBack} pkg={row.package} version={row.version} standing={row.standing} ownDetails={false} /> : null}
        {/* Not there yet: installed from here by an admin where Nouride can, else asked of the orchestrator, else whoever runs the server. */}
        {row && !row.installed ? (
          <div className="space-y-2">
            <p className="text-base-content/70 text-xs">{cliName} is not set up on this server yet.</p>
            {row.installs ? (
              admin ? <CliJob cli={row.id} name={cliName} offer={{ kind: "install" }} /> : <p className="text-base-content/70 text-xs">An admin of this server can install it here.</p>
            ) : byInstaller(row.install) ? (
              <AskAgentButton task="to set it up" message={setUpMessage(cliName)} />
            ) : (
              <p className="text-base-content/70 text-xs">Whoever runs this server needs to set this up.</p>
            )}
          </div>
        ) : null}
        {row ? (
          // The card's one Details: what its installer printed is in it too, and it opens when a job failed.
          <Details open={job?.phase === "failed"}>
            <p className="font-mono">{row.command}</p>
            {row.installed ? <CliVersionNumbers pkg={row.package} version={row.version} standing={row.standing} parts={row.parts} /> : null}
            {!row.installed ? <p className="break-all font-mono">{row.install}</p> : null}
            <CliJobLog job={job} />
          </Details>
        ) : null}
        {/* Not signed in is said on the profile it is about, below, and not there yet just over it; anything else here. */}
        <CliTrouble data={data} cliName={cliName} agentName={agentName} said={signedOut || (row !== undefined && !row.installed)} />
      </div>
    </Card>
  );
}

/**
 * What stands in its way, under its CLI: that it cannot answer, in the page's words with its CLI's under Details; or
 * that it answers, and its CLI refused its last message all the same, in the CLI's words, which carry what to change.
 */
function CliTrouble({ data, cliName, agentName, said }: { data: AgentCli; cliName: string; agentName: string; /** Why it cannot answer is on the page already. */ said: boolean }) {
  return (
    <>
      {/* In the page's words: why is its CLI's own, an install command or a process's error, under Details. */}
      {data.unavailable && !said ? (
        <div className="alert alert-warning bg-warning/10 border border-warning/30 text-warning rounded-xl p-3 text-xs">
          <AlertTriangle size={16} className="shrink-0" aria-hidden="true" />
          {data.plain ? (
            <div className="min-w-0 space-y-1">
              <span>{data.plain}</span>
              <Details>
                <p className="break-words">{data.unavailable}</p>
              </Details>
            </div>
          ) : (
            <span>{data.unavailable}</span>
          )}
        </div>
      ) : null}
      {/* It answers, and its last message was refused all the same: the CLI's words carry what to change. */}
      {data.refused && !data.unavailable ? (
        <div className="alert alert-warning bg-warning/10 border border-warning/30 text-warning rounded-xl p-3 text-xs" data-cli-refused>
          <AlertTriangle size={16} className="shrink-0" aria-hidden="true" />
          <div className="min-w-0 space-y-1 break-words">
            <span className="font-semibold">
              {cliName} did not answer {agentName}'s last message{data.noModel ? "." : `, so ${agentName}'s own model answered it.`}
            </span>{" "}
            <span>{data.refused}</span>
          </div>
        </div>
      ) : null}
    </>
  );
}
