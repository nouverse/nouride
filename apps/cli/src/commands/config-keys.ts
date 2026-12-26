/**
 * `nouride config get <key>`: a setting as it is now, the install's or, with `--agent`, one agent's own: its value, its
 * default, what it may be and what it does. A table's name (`missions`) lists every setting in it. And `set` and
 * `reset`, which change one or put it back.
 *
 * Asked of the running daemon, not of the file: what is in force and what the file says differ while a change waits for
 * a restart, and only the daemon knows both. A change is its to make, so it follows at once where it can. `config
 * check`, `schema` and `explain` answer without one.
 */

import { BOLD, DIM, RESET, YELLOW, emit, fail, say, settingCommand, usageError } from "@nouride/cli-kit";
import type { Client, SettingCommand } from "@nouride/cli-kit";
import { AGENT_COMMAND } from "@nouride/shared";
import type { SettingChangedAnswer, SettingChangeRequest, SettingRead, SettingsReadAnswer, SettingValue } from "@nouride/wire";

/** What `config`'s first word is when the running daemon answers it, and not the file. */
export function asksTheDaemon(action: string | undefined): boolean {
  return action === "get" || action === "set" || action === "reset";
}

export async function configKeys(client: Client, args: string[]): Promise<void> {
  const command = settingCommand(["config", ...args]);
  if (!command || "refused" in command) usageError(`${command?.refused ?? "Which setting?"}.`, `${command?.usage ?? ""}. \`nouride config schema\` has every key of the install.`);
  if (command.action !== "get") return await change(client, command, command.action);
  const { settings } = await client.get<SettingsReadAnswer>(
    `/config/settings?key=${encodeURIComponent(command.key)}${command.agent ? `&agent=${encodeURIComponent(command.agent)}` : ""}`,
  );
  emit({ settings });
  const [only, ...rest] = settings;
  if (only && rest.length === 0) return whole(only);
  for (const setting of settings) say(`${BOLD}${setting.key}${RESET}  ${valueOf(setting)}\n${DIM}  ${firstSentence(setting.description)}${RESET}`);
}

/**
 * One setting changed. Run by an agent through its `nouride` tool, the call says which agent and brings the approval a
 * person said yes to; run by an agent any other way, nobody was asked, and it is not made.
 */
async function change(client: Client, command: SettingCommand, action: SettingChangeRequest["action"]): Promise<void> {
  const { NOURIDE_AGENT_ID: asker, NOURIDE_APPROVAL_ID: approval, [AGENT_COMMAND]: byAnAgent } = process.env;
  if (!asker && byAnAgent) fail("An agent changes a setting with its `nouride` tool, which asks a person first. This was run another way, so nothing was changed.");
  const { setting, was, caution } = await client.post<SettingChangedAnswer>("/config/settings", { ...command, action, ...(asker ? { asker, ...(approval ? { approval } : {}) } : {}) } satisfies SettingChangeRequest);
  emit({ setting, was, ...(caution ? { caution } : {}) });
  const whose = `${BOLD}${setting.key}${RESET}${setting.agent ? ` of ${setting.agent}` : ""}`;
  if (setting.waiting) say(`${whose} is saved as ${said(setting.waiting.value)}, and waits for a restart: it is ${said(setting.value)} until then. \`nouride restart\` restarts Nouride.`);
  else if (action === "reset") say(`${whose} is back to ${setting.follows ? "the install's" : "its default"}: ${said(setting.value)}. It was ${said(was)}.`);
  else say(`${whose} is ${said(setting.value)} now. It was ${said(was)}.`);
  if (caution) say(`${YELLOW}!${RESET} ${caution}`);
}

/** A value on one line: a text as it is, anything else as the file writes it. */
function said(value: SettingValue | null): string {
  if (value === null) return "not set";
  return typeof value === "string" ? value || '""' : JSON.stringify(value);
}

/** What is in force, and where it comes from when the agent's own is not set. */
function valueOf(setting: SettingRead): string {
  if (setting.follows) return `${said(setting.value)} ${DIM}(the install's ${setting.follows}: ${setting.agent} has none of its own)${RESET}`;
  const waits = setting.waiting ? ` ${YELLOW}(${said(setting.waiting.value)} after a restart: it is in the file already)${RESET}` : "";
  return `${said(setting.value)}${waits}`;
}

function whole(setting: SettingRead): void {
  say(`${BOLD}${setting.key}${RESET}${setting.agent ? ` ${DIM}of ${setting.agent}${RESET}` : ""}`);
  say(`${DIM}value   ${RESET}${valueOf(setting)}`);
  if (!setting.follows) say(`${DIM}default ${RESET}${said(setting.default)}`);
  say(`${DIM}takes   ${RESET}${setting.takes}`);
  say(`${DIM}applies ${RESET}${setting.live ? "as it is saved" : "after a restart"}`);
  say("");
  say(setting.description);
  if (setting.caveat) say(`\n${YELLOW}watch out${RESET}  ${setting.caveat}`);
}

function firstSentence(text: string): string {
  return /^.*?[.](?=\s|$)/s.exec(text)?.[0] ?? text;
}
