/**
 * A setting read and changed by its key (`routes/setting-keys.ts`): `nouride config get`, `set` and `reset`, for the
 * install and for one agent.
 */

/** A setting's value as JSON carries it. */
export type SettingValue = string | number | boolean | SettingValue[] | { [key: string]: SettingValue };

export interface SettingRead {
  /** Its whole path as the file has it, `missions.per_agent`. */
  key: string;
  /** The agent whose setting it is; absent for the install's. */
  agent?: string;
  /** What is in force now. Null: nothing is set, and nothing stands in for it. */
  value: SettingValue | null;
  /** The file itself says it. False: `value` is the default, or what `follows` names. */
  set: boolean;
  /** An agent's that its pack leaves out: the install's setting whose value `value` is. */
  follows?: string;
  /** What the file says already and the running daemon does not: it waits for a restart. */
  waiting?: { value: SettingValue | null };
  default: SettingValue | null;
  /** What it may be, in words: "a whole number from 0 to 4", "one of careful, balanced, trusted". */
  takes: string;
  description: string;
  /** The companion setting, or the trap. */
  caveat?: string;
  /** It holds the name of a saved secret, never the secret. */
  secretName?: true;
  /** A change applies as it is saved; false, it waits for a restart. */
  live: boolean;
}

export interface SettingsReadAnswer {
  /** The one setting of a key, or every one under a table. */
  settings: SettingRead[];
}

/** One setting's change, as the command sends it. */
export interface SettingChangeRequest {
  action: "set" | "reset";
  key: string;
  /** For `set`: the value as it was typed. */
  value?: string;
  /** The agent whose setting it is; absent for the install's. */
  agent?: string;
  /** The agent that runs the command through its `nouride` tool, and the approval a person said yes to. Neither, from a person's terminal. */
  asker?: string;
  approval?: string;
}

export interface SettingChangedAnswer {
  /** The setting as it reads now that it is saved. */
  setting: SettingRead;
  /** What it was: what the file said, where that was still waiting for a restart. */
  was: SettingValue | null;
  /** What to know beside the new value, which is saved all the same: more than the machine has room for, or fewer run. */
  caution?: string;
}
