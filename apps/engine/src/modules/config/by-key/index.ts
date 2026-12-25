/**
 * The install's settings and each agent's own, by their key: what `nouride config get` reads, and whose an agent may.
 *
 * One object for the daemon, made at boot and handed to both sides of the command: the control route that answers it,
 * and the `nouride` tool, which says no to an agent before anything runs.
 */

import type { SettingCommand } from "@nouride/cli-kit";
import { readSettings, type SettingOf, type SettingsRead, type SettingsReadDeps } from "./read.ts";
import { notTheirs } from "./whose.ts";

export class SettingKeys {
  constructor(private readonly deps: SettingsReadDeps) {}

  read(of: SettingOf): SettingsRead {
    return readSettings(this.deps, of);
  }

  /** Why this agent may not have it done, said before anybody is asked and before anything runs; null where it may. */
  refused(agentId: string, command: SettingCommand): string | null {
    return notTheirs(agentId, command, this.deps.config.daemon.orchestrator);
  }
}
