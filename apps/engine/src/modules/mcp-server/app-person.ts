/**
 * Whom a connection acts for: the person People knows by its key. What an app reaches and what it may do is asked of
 * them at each call, so one whose accounts changed, or who is gone, changes what their app can do at once.
 */

import type { Person } from "@nouride/shared";
import { idsOf } from "@/modules/people/match.ts";
import type { McpToken } from "./tokens.store.ts";

export interface AppPerson {
  /** The account it acts by, as People writes one: the dashboard's where they have one. */
  id: string;
  name: string;
  /** Every account of theirs. */
  ids: string[];
}

/** What an app is told whose person is gone: said by every tool that acts for them. */
export const NO_PERSON = "The person this app asks for has no account in Nouride any more. Connect the app again.";

/** That person, or null where People has them no more, or has no account of theirs. */
export function appPerson(people: readonly Person[], token: Pick<McpToken, "person">): AppPerson | null {
  const person = people.find((one) => one.key === token.person);
  const ids = person ? idsOf(person) : [];
  const id = ids.find((one) => one.startsWith("web:")) ?? ids[0];
  return person && id ? { id, name: person.name, ids } : null;
}
