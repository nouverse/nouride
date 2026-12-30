/**
 * Coding-CLI accounts (0.8.1): what the Models page lists under Coding CLIs — each CLI, its accounts, and the agents on
 * each with whether they can answer. An agent's account is its `[external] profile`.
 *
 * Every account is signed in once, on the page, and every agent put on it answers with that sign-in. Two ways, by
 * what the CLI can do:
 * - **a token** — a CLI with a `sharedLogin` (Claude Code's `setup-token`) prints a long-lived token, kept in the secret
 *   store and handed to each agent's CLI on that account as it starts.
 * - **files** — any other CLI (Codex's ChatGPT sign-in, Antigravity's Google one) keeps its sign-in in files: they are
 *   kept in a folder of the account's and written into each agent's folder as its CLI starts, what a CLI refreshed
 *   copied back after its turn (`account-sign-in.ts`). An agent may still sign in by itself on its Brain tab, as each
 *   had to before; an account signed in here is written over that at its CLI's next start.
 *
 * Either way the agent runs inside the CLI itself, signed in with the CLI's own sign-in; nothing takes a sign-in out of
 * a CLI for anything else but asking its maker how much of the account is used (`account-use.ts`), the request the
 * CLI's own usage command makes.
 */

import type { CliPart, CliPreset, CliRow, CliVersionView } from "@nouride/acp";
import { PROFILE_NAME } from "@nouride/persona";
import type { LoadedAgent } from "@nouride/shared";
import { accountsOf } from "./rotation.ts";
import type { SignInGlance } from "./sign-in-checks.ts";
import type { ScannedCli } from "./scan.ts";

export interface CliAccountView {
  name: string;
  /** Whether it was signed in here: its token kept, or its sign-in's files. */
  signedIn: boolean;
  /** `on`: the account the agent's CLI runs on now, where it moved off this one at a limit (`rotation.ts`). */
  agents: { id: string; name: string; signedIn: boolean | null; checkedAt?: number; checking?: true; on?: string; refused?: string }[];
  /** Agents that start on another account and move on to this one at a limit; absent where none does. */
  next?: { id: string; name: string }[];
  /** The limits this account is at now, a sentence a model; absent where it is at none. */
  limits?: string[];
}

export interface CliAccountsView {
  id: string;
  name: string;
  /** Who makes it: "Anthropic". */
  maker?: string;
  /** Its maker's terms for the account it signs in with (`CliRow.terms`). */
  terms?: string;
  /** Nouride can set it to ask before a command (`modes.risky`); a page says so of one it cannot. */
  asks?: true;
  installed: boolean;
  version?: string;
  /** The package `version` is of, and where that version stands against the ones this Nouride was tested with (0.8.24). */
  package?: string;
  standing?: CliVersionView;
  /** What it runs on, the CLI itself first (`parts.ts`). */
  parts?: CliPart[];
  install: string;
  /** Signed in once for every agent on an account, or once per agent. */
  shared: boolean;
  /**
   * A limit of its accounts is told: its connector marks a message refused for one, or its use is read. So an agent
   * given several accounts moves to its next when one is used up (`rotation.ts`). Absent: nothing would ever move it.
   */
  moves?: true;
  /** Whether Nouride can run its sign-in here, and what to know beside it. */
  canLogin: boolean;
  loginNote?: string;
  accounts: CliAccountView[];
  /** Nouride installs it itself, from its card: a package, or its maker's script. */
  installs?: true;
  /** Nouride installed the one that is there, and its card takes it off (`ScannedCli.uninstalls`). */
  uninstalls?: true;
  /** Its own sandbox cannot start on this host (`ScannedCli.sandboxRefused`). */
  sandboxRefused?: { presets: CliPreset[]; said: string; needs?: "namespace"; by?: "service" };
  /** Its version failed its check and this one passed before it: offered back. */
  wayBack?: string;
}

export interface AccountsDeps {
  file?: { load(): Record<string, string[]>; save(accounts: Record<string, string[]>): void };
  /** The secret store, for shared accounts' tokens. Absent: none can be shared (a test's service). */
  tokens?: { get(name: string): string | undefined; set(name: string, value: string): Promise<void>; delete(name: string): Promise<boolean> };
  /** Whether an account of a CLI whose sign-in is files was signed in here (`account-sign-in.ts`). Absent: none was. */
  signedIn?: (row: CliRow, account: string) => boolean;
  /** That sign-in, gone with the account. */
  forget?: (cli: string, account: string) => void;
}

/** Where a shared account's token is kept in the secret store: a name of its own, the CLI's and the account's. */
const tokenSecretName = (cli: string, account: string) => `cli-${cli}-${account}`;

const profileOf = (agent: LoadedAgent) => agent.config.external?.profile ?? "default";

export class CliAccounts {
  constructor(private readonly deps: AccountsDeps) {}

  /** A shared account's token, for the CLI of an agent on it; undefined where none is kept. */
  token(row: CliRow, account: string): string | undefined {
    return row.sharedLogin ? this.deps.tokens?.get(tokenSecretName(row.id, account)) : undefined;
  }

  async keepToken(row: CliRow, account: string, token: string): Promise<void> {
    if (!this.deps.tokens) throw new Error("this daemon keeps no secrets");
    await this.deps.tokens.set(tokenSecretName(row.id, account), token);
    this.add(row.id, account);
  }

  /** Each account's token as the secret store names it, with whose sign-in it is: what the Secrets page says uses it. */
  tokenSecrets(rows: readonly CliRow[]): { name: string; usedBy: string }[] {
    return rows.flatMap((row) => this.names(row.id).filter((account) => this.token(row, account) !== undefined).map((account) => ({ name: tokenSecretName(row.id, account), usedBy: `${row.name}'s sign-in (account ${account})` })));
  }

  /** The accounts added for a CLI on the Models page, which any of its agents may pick. */
  names(cli: string): string[] {
    return this.deps.file?.load()[cli] ?? [];
  }

  add(cli: string, name: string): { ok: true } | { ok: false; error: string } {
    if (!PROFILE_NAME.test(name)) return { ok: false, error: "An account's name is lowercase letters, digits and dashes, at most 24." };
    const kept = this.deps.file?.load() ?? {};
    if (!(kept[cli] ?? []).includes(name)) this.deps.file?.save({ ...kept, [cli]: [...(kept[cli] ?? []), name].sort() });
    return { ok: true };
  }

  /**
   * An account no agent uses, and its token with it — `tokenRemoved` says whether one was kept to remove, and
   * `tokenError` why it stayed: the account is off the list by then, so a store that failed is said, not thrown past the
   * audit row (an account once vanished with its secret still kept). Refused, `users` names the agents that
   * use it, for the dashboard's words at its route (0.8.20).
   */
  async remove(cli: string, name: string, agents: readonly LoadedAgent[]): Promise<{ ok: true; tokenRemoved: boolean; tokenError?: string } | { ok: false; error: string; users: string[]; todo: string }> {
    // One that only moves on to it at a limit uses it too: removed, that agent would later move to a signed-out account.
    const using = agents.filter((agent) => agent.config.external?.cli === cli && accountsOf(agent.config.external).includes(name));
    const users = using.map((agent) => agent.config.displayName);
    if (users.length > 0) {
      const one = users.length === 1;
      const todo = using.every((agent) => profileOf(agent) === name) ? `Move ${one ? "it" : "them"} to another account first.` : `Take it off ${one ? "that agent's" : "those agents'"} accounts on the Brain tab first.`;
      return { ok: false, error: `${users.join(", ")} ${one ? "uses" : "use"} it. ${todo}`, users, todo };
    }
    const kept = this.deps.file?.load() ?? {};
    this.deps.file?.save({ ...kept, [cli]: (kept[cli] ?? []).filter((entry) => entry !== name) });
    this.deps.forget?.(cli, name);
    try {
      return { ok: true, tokenRemoved: (await this.deps.tokens?.delete(tokenSecretName(cli, name))) ?? false };
    } catch (err) {
      return { ok: true, tokenRemoved: false, tokenError: err instanceof Error ? err.message : String(err) };
    }
  }

  /**
   * Every CLI with its accounts — the ones added, and the ones a pack names — and each account's agents with whether
   * they can answer: what `check` knows now of the CLI on the account that agent answers with, and whether it is
   * being asked again. Nothing here waits for a CLI.
   */
  list(
    rows: readonly CliRow[],
    scanned: readonly ScannedCli[],
    agents: readonly LoadedAgent[],
    check: (agent: LoadedAgent) => SignInGlance,
    turn?: { says(cli: string, account: string): string[]; accountOf(agentId: string): string | undefined },
    refused?: (agentId: string) => string | null,
  ): CliAccountsView[] {
    const kept = this.deps.file?.load() ?? {};
    const views: CliAccountsView[] = [];
    for (const row of rows) {
      const scan = scanned.find((entry) => entry.id === row.id);
      const users = agents.filter((agent) => agent.config.external?.cli === row.id);
      // Every account an agent may move to is an account of the CLI, listed whether or not it was added by hand.
      const names = [...new Set([...(kept[row.id] ?? []), ...users.flatMap((agent) => agent.config.external?.accounts ?? [profileOf(agent)])])].sort();
      const accounts: CliAccountView[] = [];
      for (const name of names) {
        const on: CliAccountView["agents"] = [];
        for (const agent of users.filter((entry) => profileOf(entry) === name)) {
          const known = check(agent);
          // Moved to another of its accounts, at a limit here: said beside it, under the account it starts on.
          const now = turn?.accountOf(agent.config.id);
          const why = refused?.(agent.config.id) ?? null;
          on.push({
            id: agent.config.id,
            name: agent.config.displayName,
            signedIn: known.signedIn,
            ...(known.checkedAt !== undefined ? { checkedAt: known.checkedAt } : {}),
            ...(known.checking ? { checking: true as const } : {}),
            ...(now && now !== name ? { on: now } : {}),
            // Signed in, and its last message refused all the same: the card said signed in, and only the chat said why.
            ...(why ? { refused: why } : {}),
          });
        }
        const limits = turn?.says(row.id, name) ?? [];
        const next = users.filter((agent) => profileOf(agent) !== name && accountsOf(agent.config.external!).includes(name)).map((agent) => ({ id: agent.config.id, name: agent.config.displayName }));
        accounts.push({ name, signedIn: row.sharedLogin ? this.token(row, name) !== undefined : (this.deps.signedIn?.(row, name) ?? false), agents: on, ...(next.length > 0 ? { next } : {}), ...(limits.length > 0 ? { limits } : {}) });
      }
      views.push({
        id: row.id,
        name: row.name,
        ...(row.experimental ? { experimental: true as const } : {}),
        ...(row.modes?.risky ? { asks: true as const } : {}),
        ...(row.maker ? { maker: row.maker } : {}),
        ...(row.terms ? { terms: row.terms } : {}),
        installed: scan?.installed ?? false,
        ...(scan?.version ? { version: scan.version } : {}),
        ...(row.package ? { package: row.package } : {}),
        ...(scan?.standing ? { standing: scan.standing } : {}),
        ...(scan?.parts ? { parts: scan.parts } : {}),
        install: row.install,
        shared: Boolean(row.sharedLogin),
        ...(row.limit || row.readUse || row.use ? { moves: true as const } : {}),
        canLogin: Boolean(row.sharedLogin ?? row.login?.length),
        ...(row.loginNote ? { loginNote: row.loginNote } : {}),
        accounts,
        ...(scan?.installs ? { installs: true as const } : {}),
        ...(scan?.uninstalls ? { uninstalls: true as const } : {}),
        ...(scan?.installed && scan.sandboxRefused ? { sandboxRefused: scan.sandboxRefused } : {}),
      });
    }
    return views;
  }
}
