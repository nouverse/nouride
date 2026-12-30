/**
 * What names a secret besides the install's config, and what deleting one takes it out of: each pack's `exec_secrets`,
 * with the ones no command of its agent is handed as the pack stands (`outOfReach`), for the Secrets page to say.
 *
 * Read at each use: a pack reloaded with `exec` turned on is handed its credentials from then, and the page says so at
 * its next load.
 */

import { type AgentRegistry, mcpLibraryPath, parseMcpLibraryText } from "@nouride/persona";
import { fileExistsSync, join, readTextFileSync } from "@nouride/runtime";
import type { GlobalConfig, McpServerConfig } from "@nouride/shared";
import { cliRows } from "@/modules/config/global/external-clis.ts";
import type { PackSecrets, SecretUse, SettingsDeps } from "@/modules/config/settings/types.ts";
import { outOfReach } from "@/modules/external-agents/credentials.ts";

/** Both lists as the settings ask for them, read at each use. */
export function whatNamesASecret(registry: Pick<AgentRegistry, "all" | "reload">, config: Pick<GlobalConfig, "externalClis" | "daemon">): Required<Pick<SettingsDeps, "packs" | "mcpSecrets">> {
  return { packs: () => packSecrets(registry, config), mcpSecrets: () => mcpSecrets(registry, config.daemon.agentsDir) };
}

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

/** What of an MCP server, or of an agent's word on one, names a secret. */
type NamesSecrets = Pick<McpServerConfig, "authSecret" | "envSecrets" | "headerSecrets">;

/**
 * Each secret an MCP server is reached with, and which server: the library's own, on for an agent or not, and every
 * agent's in their place, switched off too. The library is its file as it is now, and one that does not load names
 * none: what its agents run with is still said.
 */
function mcpSecrets(registry: Pick<AgentRegistry, "all">, agentsDir: string): SecretUse[] {
  const uses = new Map<string, SecretUse>();
  const note = (server: string, from: NamesSecrets): void => {
    for (const name of [from.authSecret, ...Object.values(from.envSecrets ?? {}), ...Object.values(from.headerSecrets ?? {})]) {
      if (name) uses.set(`${server}\n${name}`, { name, usedBy: `MCP server ${server}` });
    }
  };
  for (const server of libraryServers(agentsDir)) note(server.name, server);
  for (const { config } of registry.all()) {
    for (const server of config.mcpServers) note(server.name, server);
    for (const [server, choice] of Object.entries(config.mcp ?? {})) note(server, choice);
  }
  return [...uses.values()];
}

function libraryServers(agentsDir: string): McpServerConfig[] {
  const path = mcpLibraryPath(agentsDir);
  try {
    return fileExistsSync(path) ? parseMcpLibraryText(readTextFileSync(path)) : [];
  } catch {
    return [];
  }
}
