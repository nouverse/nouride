/**
 * What the panel that asks an agent about its mission says before anything was said: what a word there does to the
 * mission, and two questions a person has of one that stands as this one does. A question changes nothing whatever the
 * state; what becomes of an instruction depends on it (`open-note.ts` in the engine tells the agent the same).
 *
 * Pure.
 */

import type { MissionDetail } from "@nouride/wire";
import { readsOnly } from "@/commons/lib/by-person";
import { isDraft } from "@/commons/lib/mission-waits";

export interface Opening {
  /** What a question does there, and what an instruction does. */
  hint: string;
  questions: readonly [string, string];
}

const A_QUESTION = "Ask anything about it: a question changes nothing.";

/** What becomes of an instruction written there. */
function instruction({ mission, reopens }: Pick<MissionDetail, "mission" | "reopens">): string {
  if (readsOnly(mission)) return `Only ${mission.person?.name ?? "an admin"} can change it.`;
  if (isDraft(mission)) return "What you want different is changed in the draft.";
  if (mission.seen === "working" || mission.seen === "needs_you") return "An instruction is passed to the mission as a note from you.";
  return reopens ? "It has ended, so what is still missing goes with Continue on its page." : "It has ended, so what is still missing is a new mission.";
}

function questions({ mission }: Pick<MissionDetail, "mission">): Opening["questions"] {
  if (isDraft(mission)) return ["What will it do?", "Is anything missing before it starts?"];
  if (mission.seen === "done") return ["What came out of it?", "What is left for me to do?"];
  if (mission.seen === "ended") return ["Why did it end?", "What is still missing?"];
  if (mission.seen === "needs_you" && !readsOnly(mission)) return ["What does it need from me?", "What would you choose?"];
  return ["How far is it?", "Is anything waiting for me?"];
}

export const openingOf = (detail: Pick<MissionDetail, "mission" | "reopens">): Opening => ({ hint: `${A_QUESTION} ${instruction(detail)}`, questions: questions(detail) });
