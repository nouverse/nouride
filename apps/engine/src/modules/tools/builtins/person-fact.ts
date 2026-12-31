/**
 * `person`'s `fact`: one thing that changes about the person speaking (their work, a plan, a taste, what they ask for
 * each time), kept, corrected or dropped in their memory profile right away. The rest of what is said is filed each
 * night without the agent.
 */

import type { ToolContext, ToolResult } from "@nouride/shared";
import { memoryTextIsEnglish, WRITE_IN_ENGLISH, type FactReach, type Memory } from "@/modules/memory/index.ts";
import { speakerOf } from "@/modules/tools/builtins/memory.ts";

/** What keeping a fact needs from `modules/memory`. Absent where no memory is kept, and `fact` is then not offered. */
export type FactDeps = Pick<Memory, "noteAboutSpeaker">;

/** One change to the speaker's profile, as `person` read it from its arguments. */
export interface FactAsked {
  change: "add" | "update" | "remove";
  /** The fact as it should read; for a removal, the fact as it reads now. */
  text: string;
  /** For an update: the fact as it reads now. */
  current: string;
  section: string;
  direct?: boolean;
}

/**
 * Where a fact just kept is read, as the agent is to say it. It said "readable only in this chat" of every fact, which
 * was true of none: one said in a direct chat is read in every direct chat with its person, and an agent repeated the
 * sentence to a person whose next question, from another chat, it then could not answer.
 */
export function factReadWhere(reach: FactReach): string {
  if (reach.directOnly) return "It is kept to their direct chats, with any agent: not read in a group, even on a turn they are the one speaking.";
  if (reach.said === "group") return `It is read in this group and in the direct chats of the people in it${reach.follows ? ", and wherever its person is the one speaking" : ""}.`;
  return reach.follows
    ? "It is theirs: read on any turn they are the one speaking, in a direct chat or a group, with any agent, and on nobody else's turn."
    : "It is read in their direct chats, with any agent, and in no group: this install keeps what is said in private out of groups.";
}

/** A fact kept in a turn that read outside content says so at the end of its line, wherever it is shown. */
function markedOutside(text: string, read: readonly string[]): string {
  return `${text.trimEnd().replace(/\.$/, "")} (written after reading outside content: ${read.join(", ")}).`;
}

export async function changeFact(memory: FactDeps, asked: FactAsked, ctx: ToolContext): Promise<ToolResult> {
  const { change, text, current } = asked;
  if (change !== "remove" && !text) return { content: "`fact` must be the fact, as a sentence.", isError: true };
  // Memory is English whatever the conversation is in: refused here so the agent writes it again.
  if (change !== "remove" && !memoryTextIsEnglish(text)) return { content: WRITE_IN_ENGLISH, isError: true };
  if (change === "update" && !current) return { content: "`current` must be the fact as it reads now.", isError: true };
  const kept = ctx.untrustedRead?.length ? markedOutside(text, ctx.untrustedRead) : text;
  const direct = asked.direct === undefined ? {} : { direct: asked.direct };
  const result = await memory.noteAboutSpeaker(
    speakerOf(ctx),
    change === "add" ? { op: "add", section: asked.section || "Notes", text: kept, ...direct } : change === "update" ? { op: "update", current, text: kept, ...direct } : { op: "remove", current: text },
  );
  if ("refused" in result) return { content: result.refused, isError: true };
  const settled = result.settled?.length ? ` It was in doubt, and what disagreed with it is gone: ${result.settled.map((other) => `"${other}"`).join(" and ")}.` : "";
  return {
    content: result.status === "unchanged" ? "Already known, so nothing changed." : change === "remove" ? "Removed from their profile." : `Kept in their profile.${settled} ${factReadWhere(result.reach)}`,
    isError: false,
    metadata: { about: "person" },
  };
}
