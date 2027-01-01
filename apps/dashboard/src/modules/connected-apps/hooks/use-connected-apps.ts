/** What the pages of connected apps read: the connections themselves, and the people an app can act for. */

import { useQuery } from "@tanstack/react-query";
import type { PersonRecord } from "@nouride/wire";
import { api } from "@/commons/lib/api";
import { wholeOf } from "../lib/connections";

export const CONNECTED_APPS = ["mcp-server"];

/** `every`: how often to look again, in milliseconds, while something is waited for. */
export const useConnectedApps = (every: number | false = false) => useQuery({ queryKey: CONNECTED_APPS, queryFn: api.mcpServer, select: wholeOf, refetchInterval: every });

interface ActsFor {
  /** The people an app can act for, the reader first: each has an account of theirs, which is who an agent is told it speaks for. */
  people: PersonRecord[];
  /** The same with one more, for a connection that acts for somebody who has no account any more. */
  withAlso: (key: string) => PersonRecord[];
  /** The reader's own key, where they are one of the people. */
  mine: string | undefined;
  nameOf: (key: string) => string;
  loading: boolean;
  error: unknown;
}

export function useActsFor(): ActsFor {
  const all = useQuery({ queryKey: ["people"], queryFn: api.people });
  const me = useQuery({ queryKey: ["people-me"], queryFn: api.peopleMe });
  const list = all.data?.people ?? [];
  const mine = me.data?.person?.key;
  const withAccount = list.filter((person) => (person.ids?.length ?? 0) > 0);
  const people = [...withAccount.filter((person) => person.key === mine), ...withAccount.filter((person) => person.key !== mine)];
  const nameOf = (key: string) => list.find((person) => person.key === key)?.name ?? key;
  return {
    people,
    withAlso: (key) => (key === "" || people.some((person) => person.key === key) ? people : [{ key, name: nameOf(key) }, ...people]),
    mine,
    nameOf,
    loading: all.isPending || me.isPending,
    error: all.error,
  };
}
