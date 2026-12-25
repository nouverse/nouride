/**
 * `nouride config get <key>`: a setting as it is now, the install's or, with `--agent`, one agent's own: its value, its
 * default, what it may be and what it does. A table's name (`missions`) lists every setting in it.
 *
 * Asked of the running daemon, not of the file: what is in force and what the file says differ while a change waits for
 * a restart, and only the daemon knows both. `config check`, `schema` and `explain` answer without one.
 */

import { BOLD, DIM, RESET, YELLOW, emit, say, settingCommand, usageError } from "@nouride/cli-kit";
import type { Client } from "@nouride/cli-kit";
import type { SettingRead, SettingsReadAnswer, SettingValue } from "@nouride/wire";

/** What `config`'s first word is when the running daemon answers it, and not the file. */
export function asksTheDaemon(action: string | undefined): boolean {
  return action === "get";
}

export async function configKeys(client: Client, args: string[]): Promise<void> {
  const command = settingCommand(["config", ...args]);
  if (!command || "refused" in command) usageError(`${command?.refused ?? "Which setting?"}.`, `${command?.usage ?? ""}. \`nouride config schema\` has every key of the install.`);
  const { settings } = await client.get<SettingsReadAnswer>(
    `/config/settings?key=${encodeURIComponent(command.key)}${command.agent ? `&agent=${encodeURIComponent(command.agent)}` : ""}`,
  );
  emit({ settings });
  const [only, ...rest] = settings;
  if (only && rest.length === 0) return whole(only);
  for (const setting of settings) say(`${BOLD}${setting.key}${RESET}  ${valueOf(setting)}\n${DIM}  ${firstSentence(setting.description)}${RESET}`);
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
