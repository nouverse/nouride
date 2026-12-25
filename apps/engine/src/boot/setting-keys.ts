/**
 * The settings by their key (`modules/config/by-key`), and what the rest of the daemon says about a value: which tools
 * there are, which secrets are saved, who may be the orchestrator and what an agent may be called.
 */

import type { AgentRegistry } from "@nouride/persona";
import type { SecretStore } from "@nouride/secrets";
import type { GlobalConfig } from "@nouride/shared";
import { SettingKeys } from "@/modules/config/by-key/index.ts";
import { orchestratorRefusal } from "@/modules/setup/agent-access.ts";
import { cleanName, NAME_MAX } from "@/modules/setup/identity-name.ts";
import { TURN_GIVEN_TOOLS } from "@/modules/tools/registry.ts";

export function buildSettingKeys(input: {
  config: GlobalConfig;
  configPath: string;
  registry: AgentRegistry;
  secrets: Pick<SecretStore, "has">;
  /** The daemon's tools by name, read when it is asked: they are built after this. */
  tools: () => Iterable<string>;
}): SettingKeys {
  return new SettingKeys({
    config: input.config,
    configPath: input.configPath,
    registry: input.registry,
    tools: () => [...input.tools(), ...TURN_GIVEN_TOOLS],
    secretSet: (name) => input.secrets.has(name),
    notOrchestrator: (agentId) => orchestratorRefusal(input.registry, agentId),
    notAName: (name) => (cleanName(name) === name ? null : `a name is one line of 1 to ${NAME_MAX} characters`),
  });
}
