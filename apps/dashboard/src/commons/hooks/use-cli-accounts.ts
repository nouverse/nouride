/**
 * The coding CLIs with their accounts (`GET /cli-accounts`), for every page that lists them: Models, an agent's Brain
 * tab, the new agent form, setup.
 *
 * The daemon answers at once with what it last found of each agent's sign-in, and asks a CLI again behind that where
 * the answer is old or was never made: that agent says `checking`. The list is asked again here while any does, so
 * an answer lands on its row without a reload. It waited for every CLI before answering, with nothing drawn: ten
 * seconds on a box of four agents.
 */

import { useQuery } from "@tanstack/react-query";
import type { CliAccountsView } from "@nouride/wire";
import { api } from "@/commons/lib/api";

/** How soon the list is asked again while a sign-in is being checked: a check of a CLI that is up takes about that. */
const CHECKED_AGAIN_MS = 2_000;

type Checked = { signedIn: boolean | null; checking?: true };

/** Whether any agent's sign-in on these CLIs is being asked now. */
export const stillChecking = (clis: readonly CliAccountsView[] | undefined): boolean =>
  (clis ?? []).some((cli) => cli.accounts.some((account) => account.agents.some((agent) => agent.checking === true)));

/**
 * What a row says of one sign-in: it answers, it cannot, or nothing is known yet and its CLI is being asked. One being
 * asked again keeps the answer it had: "cannot answer" for a second on every look taught nobody anything.
 */
export const signInStands = (found: Checked): "answers" | "cannot" | "asking" =>
  found.signedIn === true ? "answers" : found.signedIn === null && found.checking ? "asking" : "cannot";

/**
 * One agent's own accounts of its CLI (`GET /agents/:id/cli/profiles`), for its Brain tab: answered at once with what
 * was last found of each, and asked again while any of them is still being checked.
 */
export function useAgentCliProfiles(agentId: string) {
  return useQuery({
    queryKey: ["agent-cli-profiles", agentId],
    queryFn: () => api.agentCliProfiles(agentId),
    staleTime: 60_000,
    retry: false,
    refetchInterval: (query) => (query.state.data?.profiles.some((profile) => profile.checking === true) ? CHECKED_AGAIN_MS : false),
  });
}

export function useCliAccounts(options: { enabled?: boolean; staleTime?: number } = {}) {
  return useQuery({
    queryKey: ["cli-accounts"],
    queryFn: () => api.cliAccounts(),
    retry: false,
    ...options,
    refetchInterval: (query) => (stillChecking(query.state.data?.clis) ? CHECKED_AGAIN_MS : false),
  });
}
