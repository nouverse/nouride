/**
 * What is waiting on the person, counted once (0.8.24): the approvals an agent is blocked on, the missions that wait
 * for an answer, the steps of automations that wait for one, the people asking to talk to the agents, the skills an agent wrote that wait for a review, and, for
 * whoever may decide them, the facts the nightly pass proposes and the documents an agent saved for a collection.
 * Home says it by kind in its greeting and its first card, the browser tab carries the total in its title, and each
 * part is a badge where it is answered: approvals, missions and waiting steps on Work, a request on Access, a skill on Skills, facts
 * and documents on Memory. One source, so they never disagree.
 *
 * The same keys and intervals the pages use, so answering something on its page clears it everywhere. `retry: false`:
 * a daemon with access control off answers 501, one with the reflection loop off an empty queue, and retrying a settled
 * "this is not on" only delays the rest.
 */

import { useQueries, useQuery } from "@tanstack/react-query";
import { api } from "@/commons/lib/api";
import type { MissionView } from "@nouride/wire";
import { couldNotRead } from "@/commons/lib/held-read";
import { waitsForReader } from "@/commons/lib/mission-waits";
import { canWrite, useMe } from "@/commons/lib/session";
import { useOpenConnections } from "./use-open-connections";
import { useWaitingSteps } from "./use-waiting-steps";

export interface NeedsYou {
  approvals: number;
  /** Missions waiting on a person for anything but a tool's approval, which `approvals` already counts. */
  missions: number;
  /** Steps of automations that wait for a person's answer before their run goes on. */
  steps: number;
  requests: number;
  skills: number;
  /** Facts the nightly pass proposes, waiting for a yes or a no. An operator's to decide, so counted for one only. */
  facts: number;
  /** Documents an agent saved for a collection, waiting to be added; each collection's, by its id. An operator's too. */
  documents: { collection: string; name: string; count: number }[];
  total: number;
  /** Why one of these could not be read, where one could not: a total of none is then no "nothing waits". */
  unread: unknown;
}

/** The week's missions, as Home and the count read them: under `["missions"]`, so a change to one refreshes it. */
export const MOVING_MISSIONS = ["missions", "home"] as const;

/**
 * The missions waiting on the reader (`mission-waits.ts`): one waiting for anything but a tool's approval, which is
 * counted and answered as one, or its model, which it tries again by itself; and one at work that asked a question.
 * Not one they only read: it reports to a chat of theirs and waits for its own person, so it is nothing they can answer.
 */
export function missionsWaiting<T extends Pick<MissionView, "seen" | "waitKind" | "changeable" | "status" | "startedAt"> & { answers?: MissionView["answers"] }>(missions: readonly T[]): T[] {
  return missions.filter(waitsForReader);
}

export function useNeedsYou(): NeedsYou {
  const approvals = useQuery({ queryKey: ["approvals"], queryFn: api.approvals, refetchInterval: 5_000, retry: false });
  const access = useQuery({ queryKey: ["access"], queryFn: () => api.access(), refetchInterval: 15_000, retry: false });
  // A request on an agent's connection that is open to everyone is not one: the Access page lists none of them, and a
  // count of them would point at a list that has nothing. Counted once it is known whose they are; every one, where that
  // cannot be told, so a real request is never hidden. Nor is somebody who wrote where only who is let in is answered
  // (`told`): they asked for nothing, and a locked door that counts each stranger is a badge nobody can keep clear.
  const opened = useOpenConnections();
  const drafts = useQuery({ queryKey: ["skill-drafts"], queryFn: api.skillDrafts, refetchInterval: 30_000, retry: false });
  const waitingSteps = useWaitingSteps();
  const missions = useQuery({ queryKey: MOVING_MISSIONS, queryFn: () => api.missions(), refetchInterval: 15_000, retry: false });
  // The Memory page's own keys, so deciding there clears the count here. A minute apart: nothing in them expires.
  const operator = canWrite(useMe().data ?? null);
  const proposals = useQuery({ queryKey: ["memory-proposals"], queryFn: api.memoryProposals, enabled: operator, refetchInterval: 60_000, retry: false });
  const knowledge = useQuery({ queryKey: ["knowledge"], queryFn: api.knowledge, enabled: operator, refetchInterval: 60_000, retry: false });
  const collections = (knowledge.data?.collections ?? []).filter((collection) => !collection.archived);
  const pending = useQueries({
    queries: collections.map((collection) => ({
      queryKey: ["knowledge-pending", collection.id],
      queryFn: () => api.pendingDocuments(collection.id),
      enabled: operator,
      refetchInterval: 60_000,
      retry: false,
    })),
  });
  const documents = collections
    .map((collection, at) => ({ collection: collection.id, name: collection.name, count: pending[at]?.data?.pending.length ?? 0 }))
    .filter((one) => one.count > 0);
  const counts = {
    approvals: approvals.data?.pending?.length ?? 0,
    missions: missionsWaiting(missions.data?.missions ?? []).length,
    steps: waitingSteps.data?.waiting.length ?? 0,
    requests: opened.known || opened.failed ? (access.data?.senders ?? []).filter((sender) => sender.status === "pending" && sender.told && !opened.onOpen(sender.gatewayId)).length : 0,
    skills: drafts.data?.pending?.length ?? 0,
    facts: operator ? (proposals.data?.proposals.length ?? 0) : 0,
  };
  const waitingDocuments = operator ? documents : [];
  const total = counts.approvals + counts.missions + counts.steps + counts.requests + counts.skills + counts.facts + waitingDocuments.reduce((sum, one) => sum + one.count, 0);
  const unread = [approvals, missions, waitingSteps, access, drafts, proposals, knowledge, ...pending].find(couldNotRead)?.error ?? null;
  return { ...counts, documents: waitingDocuments, total, unread };
}

/** A count as a badge and the browser's tab draw it: past 99 it is "99+", where three digits and more widened the badge over its icon. */
export function shownCount(n: number): string {
  return n > 99 ? "99+" : String(n);
}

/** What waits on Work: the count its menu item, its first tab and that tab's greeting all say, so they never disagree. */
export function workWaiting(needs: Pick<NeedsYou, "approvals" | "missions" | "steps">): number {
  return needs.approvals + needs.missions + needs.steps;
}
