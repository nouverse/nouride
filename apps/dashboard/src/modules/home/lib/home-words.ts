/**
 * Home's words: the greeting's line of what is going on, who asked, and where a mission on the road is. Pure, so each
 * mix of counts is tested without a page.
 */

import type { MissionView } from "@nouride/wire";
import { howLong } from "@/commons/lib/format";

const counted = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** "2 answers and 12 facts wait for you": what waits, by its kind. Null with nothing waiting. */
export function waitWords(answers: number, facts: number): string | null {
  const parts = [answers > 0 ? counted(answers, "answer") : null, facts > 0 ? counted(facts, "fact") : null].filter((part): part is string => part !== null);
  if (parts.length === 0) return null;
  return `${parts.join(" and ")} ${answers + facts === 1 ? "waits" : "wait"} for you`;
}

/** "7 agents awake · 1 mission on the road · 2 answers and 12 facts wait for you": each part left out at zero. */
export function summaryLine(awake: number, onRoad: number, answers: number, facts: number): string {
  return [awake > 0 ? `${counted(awake, "agent")} awake` : null, onRoad > 0 ? `${counted(onRoad, "mission")} on the road` : null, waitWords(answers, facts)].filter(Boolean).join(" · ");
}

/**
 * Who asked, in a line: "Claude and Nix each asked you something". Each name once, in the order they came. Where what
 * waits has no agent behind it (someone asking to talk, a skill to review), or is facts alone, the line says that.
 */
export function askedLine(askers: readonly string[], answers: number, facts: number): string {
  const names = [...new Set(askers)];
  if (names.length === 1) return `${names[0]} asked you something`;
  if (names.length === 2) return `${names[0]} and ${names[1]} each asked you something`;
  if (names.length === 3) return `${names[0]}, ${names[1]} and ${names[2]} each asked you something`;
  if (names.length > 3) return `${names[0]}, ${names[1]} and ${names.length - 2} others each asked you something`;
  if (answers > 0) return answers === 1 ? "Something needs your answer" : `${answers} things need your answer`;
  return facts === 1 ? "A fact waits for your yes or no" : `${facts} facts wait for your yes or no`;
}

/**
 * A row of Home's road, after the agent's name: where it is, "Nix · at step 5 of 9". Held up says only how far, its
 * mark saying the rest; one that has stated no steps says how long it has worked. One opened again after its end waits
 * its turn as a new one does, and had started long before.
 */
export function roadRowLine(mission: Pick<MissionView, "status" | "startedAt" | "workedMs" | "checklist">, name: string): string {
  const list = mission.checklist;
  if (mission.status === "queued") return `${name} · ${mission.startedAt === null ? "starts" : "goes on"} soon`;
  if (mission.status === "checking") return `${name} · checking the work`;
  if (list && list.total > 0) return mission.status === "waiting" ? `${name} · ${list.done} of ${list.total} steps` : `${name} · at step ${Math.min(list.done + 1, list.total)} of ${list.total}`;
  return `${name} · ${howLong(mission.workedMs ?? 0)} so far`;
}

/** What waits on a page of its own, in a line each: who asks to talk, a skill to review, documents for a collection. */
export function waitsElsewhere(needs: { requests: number; skills: number; documents: readonly { name: string; count: number }[] }): { page: "access" | "skills" | "knowledge"; label: string }[] {
  return [
    ...(needs.requests > 0 ? [{ page: "access" as const, label: needs.requests === 1 ? "1 person asks to talk to your agents" : `${needs.requests} people ask to talk to your agents` }] : []),
    ...(needs.skills > 0 ? [{ page: "skills" as const, label: needs.skills === 1 ? "1 new skill waits for your review" : `${needs.skills} new skills wait for your review` }] : []),
    ...needs.documents.map((one) => ({ page: "knowledge" as const, label: one.count === 1 ? `1 document waits to be added to ${one.name}` : `${one.count} documents wait to be added to ${one.name}` })),
  ];
}
