/**
 * Whose settings an agent may read and change: its own, and the orchestrator (`[daemon] orchestrator`) every agent's
 * and the install's. The install's any agent reads, as it reads the rest of the daemon through its `nouride` tool; a
 * pack is closed to the other agents on disk, and its settings are not opened to them here.
 *
 * Asked before a person is, so nobody is put a question about a change that is not the asker's to make.
 */

import type { SettingCommand } from "@nouride/cli-kit";

/** Why `asker` may not do this, naming who may; null where it may. With no full stop of its own: whoever shows it puts one. */
export function notTheirs(asker: string, command: SettingCommand, orchestrator: string | undefined): string | null {
  if (command.agent === asker || (orchestrator !== undefined && asker === orchestrator)) return null;
  const reads = command.action === "get";
  if (command.agent === undefined && reads) return null;
  const whose = command.agent === undefined ? "the install's settings" : `${command.agent}'s settings`;
  const who = orchestrator === undefined ? "a person does it on the dashboard, since this install has no orchestrator" : `ask ${orchestrator}, the orchestrator, to do it`;
  return `An agent ${reads ? "reads" : "changes"} its own settings only, and ${whose} are not yours to ${reads ? "read" : "change"}: ${who}`;
}
