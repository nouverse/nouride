/** What the pages of connected apps read: the connections themselves, and the people an app can act for. */

import { useQuery } from "@tanstack/react-query";
import type { PersonRecord } from "@nouride/wire";
import { api } from "@/commons/lib/api";

export const CONNECTED_APPS = ["mcp-server"];

/** `every`: how often to look again, in milliseconds, while something is waited for. */
export const useConnectedApps = (every: number | false = false) => useQuery({ queryKey: CONNECTED_APPS, queryFn: api.mcpServer, refetchInterval: every });

/** The people an app can act for, the reader first: each has an account of theirs, which is who an agent is told it speaks for. */
export function useActsFor(): { people: PersonRecord[]; nameOf: (key: string) => string; loading: boolean; error: unknown } {
  const all = useQuery({ queryKey: ["people"], queryFn: api.people });
  const me = useQuery({ queryKey: ["people-me"], queryFn: api.peopleMe });
  const list = all.data?.people ?? [];
  const mine = me.data?.person?.key;
  const withAccount = list.filter((person) => (person.ids?.length ?? 0) > 0);
  return {
    people: [...withAccount.filter((person) => person.key === mine), ...withAccount.filter((person) => person.key !== mine)],
    nameOf: (key) => list.find((person) => person.key === key)?.name ?? key,
    loading: all.isPending || me.isPending,
    error: all.error,
  };
}
