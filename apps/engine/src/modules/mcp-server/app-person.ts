/**
 * Whom a connection acts for: the person People knows by its key, by the one dashboard account of theirs it was set up
 * under. What an app reaches and what it may do is asked of both at each call, so an account that may do less, is let in
 * no more or is gone changes what the app can do at once, and no other account of that person takes its place.
 */

import type { Person } from "@nouride/shared";
import { idsOf } from "@/modules/people/match.ts";
import type { McpToken } from "./tokens.store.ts";

export interface AppPerson {
  /** The account it acts by, as People writes one: the dashboard's where it has one, else the first chat of theirs. */
  id: string;
  name: string;
  /** Every account of theirs. */
  ids: string[];
}

/** What an app is told whose person is gone: said by every tool that acts for them. */
export const NO_PERSON = "The person this app asks for has no account in Nouride any more. Connect the app again.";

const isWeb = (id: string): boolean => id.startsWith("web:");

/** The dashboard account somebody in People has now, by their key: the first of theirs that is there. Null for none. */
export function accountOf(people: readonly Person[], key: string, isThere: (account: string) => boolean): string | null {
  const person = people.find((one) => one.key === key);
  return (person && idsOf(person).find((id) => isWeb(id) && isThere(id.slice("web:".length)))) ?? null;
}

/** That person, or null where People has them no more, or neither the account the app acts by nor a chat for one without. */
export function appPerson(people: readonly Person[], { person: key, account }: Pick<McpToken, "person" | "account">): AppPerson | null {
  const person = people.find((one) => one.key === key);
  const ids = person ? idsOf(person) : [];
  const id = ids.find((one) => (account === null ? !isWeb(one) : one === account));
  return person && id ? { id, name: person.name, ids } : null;
}
