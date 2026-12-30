/**
 * External agents' coding CLIs (0.8.1) — `routes/external-agents.ts`: which this box has, one agent's CLI settings,
 * and its sign-in, run on the box and answered from here.
 */

import { control, post, request } from "./api.client";
import type { AgentCli, AgentCliLimits, CliAccountUse, CliAccountsView, CliJobView, CliLoginView, CliPreset, CliProfile, CliRoom, ScannedCli } from "@nouride/wire";

/** A coding CLI as it is listed: who makes it, then its name — "Anthropic: Claude Code" (0.8.1). */
export const cliLabel = (cli: { name: string; maker?: string }): string => (cli.maker ? `${cli.maker}: ${cli.name}` : cli.name);

const account = (cli: string, name: string) => `${control}/cli-accounts/${encodeURIComponent(cli)}/${encodeURIComponent(name)}`;

/** Some makers are asked through their CLI, which is given 30 seconds to start and answer. */
const USE_MS = 45_000;

export const externalAgentsApi = {
  /** Asks each CLI on each account's agents, so it takes seconds; `fresh` asks again. */
  cliAccounts: (fresh = false) => request<{ clis: CliAccountsView[] }>(`${control}/cli-accounts${fresh ? "?fresh=1" : ""}`),
  /** The account a coding-CLI agent answers with now and the ones it goes on with; 404 for an agent on a model. */
  agentCliLimits: (agent: string) => request<AgentCliLimits>(`${control}/agents/${encodeURIComponent(agent)}/cli-limits`, { timeoutMs: USE_MS }),
  /** Asks the account's maker, at most every few minutes; `use` null where it is not known. */
  cliAccountUse: (cli: string, name: string) => request<CliAccountUse>(`${account(cli, name)}/use`, { timeoutMs: USE_MS }),
  /** Admin only: which coding CLI answers an agent, on which account, or none for its own model again. */
  setAnsweredBy: (agent: string, to: { cli: string; profile?: string } | { cli: null }) => post<{ ok: true }>(`${control}/agents/${agent}/answered-by`, to),
  addCliAccount: (cli: string, name: string) => post<{ ok: true }>(`${control}/cli-accounts`, { cli, name }),
  removeCliAccount: (cli: string, name: string) => request<{ ok: true }>(account(cli, name), { method: "DELETE" }),
  startAccountLogin: (cli: string, name: string) => post<{ login: CliLoginView }>(`${account(cli, name)}/login`, {}),
  accountLogin: (cli: string, name: string) => request<{ login: CliLoginView | null }>(`${account(cli, name)}/login`),
  answerAccountLogin: (cli: string, name: string, text: string) => post<{ login: CliLoginView }>(`${account(cli, name)}/login/answer`, { text }),
  stopAccountLogin: (cli: string, name: string) => post<{ ok: true }>(`${account(cli, name)}/login/stop`, {}),
  /** Admin only: the daemon installs or updates the CLI as a job, and the card reads it until it ends (`external-agents/cli-jobs.ts`). */
  cliJob: (cli: string) => request<{ job: CliJobView | null }>(`${control}/external-clis/${encodeURIComponent(cli)}/job`),
  installCli: (cli: string) => post<{ job: CliJobView }>(`${control}/external-clis/${encodeURIComponent(cli)}/install`, {}),
  /** The program taken off the server; its accounts and their sign-ins stay. */
  uninstallCli: (cli: string) => post<{ job: CliJobView }>(`${control}/external-clis/${encodeURIComponent(cli)}/uninstall`, {}),
  /** To `version`, the way back; with none, to what is on offer. */
  updateCli: (cli: string, version?: string) => post<{ job: CliJobView }>(`${control}/external-clis/${encodeURIComponent(cli)}/update`, version ? { version } : {}),
  externalClis: (fresh = false) => request<{ room: CliRoom; clis: ScannedCli[] }>(`${control}/external-clis${fresh ? "?fresh=1" : ""}`),
  agentCli: (id: string) => request<AgentCli>(`${control}/agents/${id}/cli`),
  /** Admin only. An empty model is the key removed, its lighter and stronger ones too. */
  setAgentCli: (id: string, settings: Partial<{ profile: string | string[]; permissions: CliPreset; model: string; small_model: string; high_model: string; effort: string; move_at: number | null }>) => post<{ ok: true }>(`${control}/agents/${id}/cli`, settings),
  /** Asks the CLI on each profile, so it takes seconds; `fresh` asks again rather than take the last answer. */
  agentCliProfiles: (id: string, fresh = false) => request<{ profiles: CliProfile[]; separate: boolean; models: { value: string; name?: string }[] }>(`${control}/agents/${id}/cli/profiles${fresh ? "?fresh=1" : ""}`),
  /** On the profile the agent answers with, or on the one named — a new name is a new profile. */
  answerCliLogin: (id: string, text: string) => post<{ login: CliLoginView }>(`${control}/agents/${id}/cli/login/answer`, { text }),
  stopCliLogin: (id: string) => post<{ ok: true }>(`${control}/agents/${id}/cli/login/stop`, {}),
};
