/**
 * External agents' coding CLIs (`routes/external-agents.ts`): which this box has, one agent's CLI settings, its
 * sign-in, and the accounts each CLI is signed in on.
 */

import type { CliPart, CliStanding, CliUse, CliVersionView } from "@nouride/acp";

/** An external agent's coding CLI, on its row of the agents (0.8.1). */
export interface AgentExternal {
  cli: string;
  profile: string;
  /** As the CLI is called; absent before 0.8.1's accounts. */
  name?: string;
  /** Whether its Nouride skills reach the CLI. */
  skills?: boolean;
  /** They do not, and would with the CLI signed in as an account on the Models page: its HOME is every agent's. */
  skillsWithAccount?: true;
  /** The model its pack sets the CLI to; null for the CLI's own default. */
  model?: string | null;
  /** The CLI's own default, as its last session named it; null before its first. */
  cliDefault?: string | null;
}

export interface ScannedCli {
  id: string;
  name: string;
  /** Not yet run on a real account: offered with an Experimental label. */
  experimental?: true;
  /** Who makes it: "Anthropic". */
  maker?: string;
  command: string;
  installed: boolean;
  version?: string;
  install: string;
  /** Whether a sign-in can be run for it from here. */
  login: boolean;
  loginNote?: string;
  /** The package that carries it, and the versions of it this Nouride was tested with (0.8.24). */
  package?: string;
  tested?: { lowest: string; highest: string };
  /** The newest published, where the server could ask. */
  newest?: string;
  standing?: CliVersionView;
  /** What it runs on, the CLI itself first; absent where nothing of it could be read. */
  parts?: CliPart[];
  /** Nouride installs it itself, from its card: a package, or its maker's script. Absent: some other way. */
  installs?: true;
  /** Installed, and by Nouride, in the install's own folders: what its card's Uninstall takes off. Absent: not Nouride's to remove. */
  uninstalls?: true;
  /**
   * Its own sandbox cannot start on this host, which refuses the user namespace it needs (`needs`: one at all, where
   * absent one with root in it): a command it runs in that sandbox on these presets fails.
   */
  sandboxRefused?: { presets: CliPreset[]; said: string; needs?: "namespace"; by?: "service" };
}

/** Where a coding CLI's version stands (`cliStanding` in `@nouride/acp`). */
export type { CliStanding };

/** One thing a coding CLI runs on: the CLI itself, its connector, the runtime, a dependency (`@nouride/acp`). */
export type { CliPart };

/** A CLI's standing with what an update installs and brings (`cliStanding` in `@nouride/acp`). */
export type { CliVersionView };

/** Whether this box can hold a CLI's session: what the agents' commands may hold, and what one needs. */
export interface CliRoom {
  enough: boolean;
  bytes: number;
  needs: number;
}

export interface CliLoginView {
  running: boolean;
  output: string;
  links: string[];
  /** What it exited with; null while it runs. */
  exitCode: number | null;
  /** Ended signed in: exited 0, not stopped, and where it prints a token, the token was taken. */
  signedIn: boolean;
  /** Stopped before it signed in, whatever it exited with. Absent from a build before it was said. */
  stopped?: boolean;
  /** The profile it signs in. */
  profile?: string;
}

/** One sign-in of an agent's CLI, kept for it: whether it is signed in, as the CLI said when asked. */
export interface CliProfile {
  name: string;
  /** The one the agent answers with. */
  inUse: boolean;
  /** As last found. Null where the CLI did not get as far as saying, or was never asked yet (`checking`). */
  signedIn: boolean | null;
  reason: string | null;
  /** When that was found; absent where the CLI was never asked. */
  checkedAt?: number;
  /** Being asked again now: what is shown is the answer before, until this one lands. */
  checking?: true;
}

export type CliPreset = "folder" | "risky" | "all";

export interface AgentCli {
  cli: string;
  profile: string;
  /** The accounts it moves through when one reaches its limit, in order, `profile` first; one where it has the one. */
  accounts?: string[];
  /** The account its CLI is on now, where that is not `profile`. */
  on?: string;
  /** The percent of a limit used at which it moves to its next account before a message is refused; absent: only then. */
  moveAt?: number;
  /** Its CLI says how much of an account's limits is used as it works, so moving on early can be set for it. */
  saysUse?: boolean;
  permissions: CliPreset;
  /**
   * It is the orchestrator: what its CLI asks, an admin alone answers.
   */
  asksAdmin?: true;
  /**
   * The agents here run as the daemon's own user (a Mac, a container without theirs): nothing holds a CLI to its
   * folder, so Free in its folder is free of the folder too.
   */
  sharesUser?: true;
  /**
   * Its pack names no model of Nouride's (an install on a subscription alone): while its CLI cannot answer, signed out
   * or at its account's limit, nothing answers in its place.
   */
  noModel?: true;
  model: string | null;
  /**
   * Its CLI's lighter and stronger models, which work it hands off as small or hard runs on; null where that work runs
   * on `model`.
   */
  smallModel: string | null;
  highModel: string | null;
  /** The models its CLI offered when its last session opened, suggested in the model field; none before its first. */
  models: { value: string; name?: string }[];
  /** The agent's `[llm] effort`, else `[llm.defaults] effort`; null where neither is set. */
  effort: string | null;
  /** The efforts its CLI offered for the model its last session was on, `current` on the one it is set to; none before its first. */
  efforts: { value: string; name?: string; current?: string }[];
  /** What its effort can be set to here (0.8.7), and the install's `[llm.defaults] effort` that "default" follows. */
  effortChoices: string[];
  effortDefault: string | null;
  /** Why it cannot answer now — not installed, not signed in — or null. */
  unavailable: string | null;
  /** Why its CLI refused its last message, in the CLI's words, until one is answered; null for none. Absent before. */
  refused?: string | null;
  /** That it cannot, in the page's words (0.8.23); `unavailable` is its CLI's own, under Details. */
  plain?: string | null;
  /** The version to go back to, where its CLI's new version failed its check (0.8.24). */
  wayBack?: string | null;
  login: CliLoginView | null;
}

/** One account of a coding CLI, and the agents on it with whether each can answer. */
export interface CliAccountView {
  name: string;
  /** Whether it was signed in on the page, its token or its sign-in's files kept; null from a daemon before that was so. */
  signedIn: boolean | null;
  /**
   * `signedIn`: as last found, null where its CLI was never asked or could not say; `checkedAt`, when; `checking`,
   * asked again now. `on`: the account the agent's CLI runs on now, where it moved off this one at a limit. `refused`:
   * why its CLI refused the agent's last message, in its own words, until one is answered.
   */
  agents: { id: string; name: string; signedIn: boolean | null; checkedAt?: number; checking?: true; on?: string; refused?: string }[];
  /** Agents that start on another account and move on to this one at a limit; absent where none does. */
  next?: { id: string; name: string }[];
  /** The limits this account is at now, a sentence a model; absent where it is at none. */
  limits?: string[];
}

/**
 * An account's use as last read of its maker or said by its CLI (`said`), and when; `use` null where it is not known.
 * `agents`: where each agent on the account signs in by itself, each one's own, the account's then null.
 */
export interface CliAccountUse {
  use: CliUse | null;
  at: number | null;
  said?: boolean;
  agents?: { id: string; use: CliUse | null; at: number | null; said?: boolean }[];
}

/**
 * The limits of the account a coding-CLI agent answers with now, for the ring in its chat's header: its CLI, that
 * account, the window the ring shows (its shortest that holds for the agent's model, or a longer one used up) and when
 * it starts again, null where none is known, and
 * every account it has in the order it moves through them, each with its use as last read or said and, where it is at
 * a limit now, when it is free.
 */
export interface AgentCliLimits {
  cli: string;
  cliName: string;
  account: string;
  shown: { usedPercent: number; resetsAt: number | null } | null;
  accounts: { name: string; use: CliUse | null; at: number | null; said?: boolean; share: number; freeAt: number | null }[];
}

export interface CliAccountsView {
  id: string;
  name: string;
  /** Not yet run on a real account: offered with an Experimental label. */
  experimental?: true;
  /** Nouride can set it to ask before it runs a command; a page says so of one it cannot. */
  asks?: true;
  /** Who makes it: "Anthropic". */
  maker?: string;
  /** Its maker's terms for the account it signs in with, where its row names the page. */
  terms?: string;
  installed: boolean;
  version?: string;
  package?: string;
  standing?: CliVersionView;
  /** What it runs on, the CLI itself first. */
  parts?: CliPart[];
  install: string;
  /** Signed in once for every agent on an account, or once per agent. */
  shared: boolean;
  /** A limit of its accounts is told (a refusal's shape, or a read of its use): an agent with several moves to its next. */
  moves?: true;
  canLogin: boolean;
  loginNote?: string;
  accounts: CliAccountView[];
  /** Nouride installs it itself (`ScannedCli.installs`). */
  installs?: true;
  /** Nouride installed the one that is there, and takes it off (`ScannedCli.uninstalls`). */
  uninstalls?: true;
  /** Its own sandbox cannot start on this host (`ScannedCli.sandboxRefused`). */
  sandboxRefused?: { presets: CliPreset[]; said: string; needs?: "namespace"; by?: "service" };
  /** Its version failed its check and this one passed before it: offered back. */
  wayBack?: string;
}

/** Where a coding CLI's install, update or uninstall stands. */
export type CliJobPhase = "waiting" | "installing" | "removing" | "checking" | "done" | "failed";

/**
 * A coding CLI installed, updated or uninstalled by the daemon, as its card and `nouride agents
 * install|update|uninstall` read it (`external-agents/cli-jobs.ts`). Kept for a while after it ends, so a page opened
 * again says how it went.
 */
export interface CliJobView {
  cli: string;
  action: "install" | "update" | "uninstall";
  phase: CliJobPhase;
  /** The version it installs, where one is named. */
  to?: string;
  /** The version there before, where there was one. */
  from?: string;
  /** False where there was nothing to do: installed already, at that version already, or not there to take off. */
  changed: boolean;
  /** The installer's last lines, and how many it printed in all: a reader prints only those it has not seen. */
  output: string[];
  lines: number;
  startedAt: number;
  endedAt?: number;
  /** Done: the version there now, where it was read. */
  version?: string;
  /** Failed: what went wrong and what to do about it, in plain words for the page, and why in the installer's or the check's own. */
  plain?: string;
  todo?: string;
  problem?: string;
  /** Failed with a version that passed before: the way back. */
  wayBack?: string;
}
