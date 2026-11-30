/**
 * What this tab holds of the person signed in, let go of when their session ends: signed out here, ended under the
 * open page (signed out elsewhere, expired), or taken over by another person's (signed in as them in another tab).
 *
 * None of those reloads the page, so what it kept in memory was still there for whoever came next. A change an agent
 * wrote for the last person's page (`live-edit.ts`) was offered on theirs: one for something being made names
 * nothing, so it fits every page that makes one. And what the last person's pages had loaded was drawn at once from
 * the query cache, until each list was asked again, and stayed where the daemon refused the new person.
 *
 * Not what is kept in the browser's storage under a person's own name (an automation's unsaved draft): that is said
 * on its row to be this browser's, and is read back only for that person.
 */

import type { QueryClient } from "@tanstack/react-query";
import { forgetLiveEdits } from "./live-edit";

/** Who is signed in and whether the install is set up: asked with or without a session, and what the gate decides by. */
const NOBODYS = new Set(["me", "setup"]);

export function forgetPerson(queryClient: QueryClient): void {
  queryClient.removeQueries({ predicate: (query) => !NOBODYS.has(String(query.queryKey[0])) });
  forgetLiveEdits();
}
