/**
 * What approving a draft moves, in words — one source for `nouride skills` and the chat's `/drafts`.
 *
 * The first live weekly review was approved from the CLI, which said an archived skill was "in the pool — on for every
 * agent", and the chat said every approval put the skill in every agent's prompt. A move of something several agents
 * rely on must not read as one more improvement, before it is approved or after.
 */

/** What the words read of a draft. `retire` is absent from a daemon that predates merging and archiving. */
interface Moved {
  name: string;
  target: string | null;
  retire?: string[];
  agentId: string;
  triggerKind: string;
}

/** Before approving: "archives", "merges a, b into", "improves", or nothing for a new skill. */
export function draftVerb(draft: Moved): string {
  const retire = draft.retire ?? [];
  if (retire.includes(draft.name)) return "archives";
  if (retire.length > 0) return `merges ${retire.join(", ")} into`;
  return draft.target ? "improves" : "";
}

/** After approving, following the skill's name. A new skill is on for the agent that learned it (`agents:`), unless installed. */
export function approvedSentence(draft: Moved): string {
  const retire = draft.retire ?? [];
  if (retire.includes(draft.name)) {
    return `archived, and out of every prompt from the next message (skills/.archive/${draft.name}/; move it back to undo)`;
  }
  const others = retire.length > 0 ? `; ${retire.join(", ")} archived` : "";
  if (draft.target) return `updated: whoever has it reads the new version from the next message${others}`;
  if (draft.triggerKind === "external_install") return "is in the pool, on for every agent from the next message";
  return `is in the pool, on for ${draft.agentId} from the next message (\`nouride skills on ${draft.name} <agent>\` gives it to another)`;
}

/**
 * Said with an approval whose skill was written and whose agents could not be loaded again after it: the draft is
 * decided all the same, and nobody has the skill until they are. Why is the log's to say: the reason names a folder
 * on the machine, which a chat is not told.
 */
export const NOT_LOADED_AFTER_APPROVAL =
  "It is kept, but the agents could not be loaded again, so none of them has it yet. The log says why; once that is put right, restart Nouride.";
