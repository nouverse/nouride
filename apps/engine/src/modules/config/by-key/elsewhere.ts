/**
 * The settings that a command or a page of their own changes. Each is read by its key as any other is, and a change to it
 * is refused naming what makes it.
 *
 * Each has rules a key and a value do not carry. A connection is checked with its platform, a folder is opened to the
 * agent's user on disk, a machine group is given by root, a model that embeds is asked once before it is kept, and a
 * model for the nightly pass goes with its provider. Written here, the value would be in the file and its rules not kept.
 */

import type { SettingScope } from "./fields.ts";

const FOLDERS = "`nouride agent folder add <id> <path>` gives an agent a folder, and `nouride agent folder rm <id> <path>` takes one away";
const CLI = "`nouride agent external <id> <cli> [--profile <name>]` puts an agent on a coding CLI and its account, and `nouride agent internal <id>` takes it off";
const EMBEDS = "`nouride memory set semantic <provider>/<model>` asks the model once and turns the search on, and `nouride memory set semantic off` turns it off";
const PASS_MODEL = "`nouride memory set pass_model <provider>/<model>` sets the model with its provider, and takes small, default or high too";

/** What changes a setting, by its key or by the table it is in. */
const ELSEWHERE: Readonly<Record<SettingScope, Readonly<Record<string, string>>>> = {
  install: {
    gateways: "`nouride gateway add` makes a connection, and `nouride gateway rm <id>` takes one away",
    providers: "`nouride provider add <name>` makes a provider profile, and `nouride provider rm <name>` takes one away",
    people: "`nouride people set <key>` and `nouride people remove <key>` say who a person is",
    external_clis: "a person writes a coding CLI of their own into the config file, on the dashboard's Config page",
    "daemon.backup_seal": "a person sets the backup passphrase with `nouride secret seal --stdin`",
    "mcp_server.enabled": "`nouride mcp-server on` and `nouride mcp-server off` switch it",
    "security.access.mode": "`nouride access mode <pair|allowlist>` sets it",
    "security.access.allowlist": "`nouride access allow <gateway:sender>` lets somebody in",
    "memory.semantic": EMBEDS,
    "memory.pass_model": PASS_MODEL,
    "memory.pass_provider": PASS_MODEL,
  },
  agent: {
    "agent.enabled": "`nouride agent enable <id>` and `nouride agent disable <id>` switch an agent",
    channels: "a person writes them into the agent's config.toml, on its Files page",
    "external.cli": CLI,
    "external.profile": CLI,
    "security.exec_secrets": "`nouride secret give <name> --to <agent>` gives an agent's commands a secret, and `nouride secret take <name> --from <agent>` takes it away",
    "security.machine_groups": "`nouride agent machine-group add <id> <group>` gives an agent a group of this machine, and `nouride agent machine-group rm <id> <group>` takes it away",
    "workspace.roots": FOLDERS,
    "workspace.read_only_roots": FOLDERS,
    "workspace.skill_roots": "`nouride agent skill-root add <id> <path>` adds such a folder, and `nouride agent skill-root rm <id> <path>` takes one away",
  },
};

/** What changes this setting, in a sentence with no full stop; null where it is changed by its key. */
export function changedElsewhere(key: string, scope: SettingScope): string | null {
  const own = ELSEWHERE[scope];
  return own[key] ?? own[key.split(".").slice(0, -1).join(".")] ?? null;
}
