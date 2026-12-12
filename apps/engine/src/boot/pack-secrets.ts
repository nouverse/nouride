/**
 * What names a secret besides the install's config, and what deleting one takes it out of: each pack's `exec_secrets`,
 * with the ones no command of its agent is handed as the pack stands (`outOfReach`), for the Secrets page to say.
 *
 * Read at each use: a pack reloaded with `exec` turned on is handed its credentials from then, and the page says so at
 * its next load.
 */

import type { AgentRegistry } from "@nouride/persona";
import { join } from "@nouride/runtime";
import type { GlobalConfig } from "@nouride/shared";
import { cliRows } from "@/modules/config/global/external-clis.ts";
import type { PackSecrets } from "@/modules/config/settings/types.ts";
import { outOfReach } from "@/modules/external-agents/credentials.ts";

export function packSecrets(registry: Pick<AgentRegistry, "all" | "reload">, config: Pick<GlobalConfig, "externalClis">): PackSecrets[] {
  const rows = cliRows(config.externalClis);
  return registry.all().map((agent) => {
    const row = rows.find((known) => known.id === agent.config.external?.cli);
    return {
      agentId: agent.config.id,
      configPath: join(agent.dir, "config.toml"),
      reload: () => registry.reload(agent.config.id),
      secrets: agent.config.execSecrets.map((secret) => secret.name),
      onCli: Boolean(agent.config.external),
      commands: Object.fromEntries(agent.config.execSecrets.map((secret) => [secret.name, secret.commands])),
      outOfReach: outOfReach(agent, row ? [row.command, ...row.args] : null).map((secret) => secret.name),
    };
  });
}
