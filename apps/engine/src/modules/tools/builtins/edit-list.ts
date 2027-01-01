/**
 * The changes an `edit` call asks for, checked before anything touches the file: one as `old_string` and
 * `new_string`, or several as `edits`.
 *
 * Pure, and apart from the tool for that reason: every refusal here is a sentence the model reads and
 * corrects from, and it can be tested without a workspace on disk.
 */

import { diagnoseEditMiss } from "@/modules/tools/builtins/edit-diagnostics.ts";

export interface ParsedEdit {
  oldString: string;
  newString: string;
  replaceAll: boolean;
}

/** Beyond this it is a rewrite, and `write` describes a rewrite better than a list of replacements. */
const MAX_EDITS = 50;

/** Whether a string argument says something: a model that fills every key sends `""` for the ones it does not use. */
const said = (value: unknown): boolean => value !== undefined && value !== null && value !== "";

/**
 * What a call asks for. `several` is the `edits` form: its refusals are numbered and say nothing was written, which a
 * single change has no need of.
 */
export function editsAsked(args: Record<string, unknown>): { list: ParsedEdit[]; several: boolean } | { error: string } {
  const one = said(args.old_string) || said(args.new_string);
  const listed = Array.isArray(args.edits) ? args.edits.length > 0 : said(args.edits);
  if (one && listed) {
    return { error: "One change goes in `old_string` and `new_string`, several go in `edits`: send one of the two, not both. Nothing was written." };
  }
  if (listed || (!one && args.edits !== undefined)) {
    const parsed = parseEdits(args.edits);
    return "error" in parsed ? parsed : { list: parsed.list, several: true };
  }
  if (typeof args.old_string !== "string" || typeof args.new_string !== "string") {
    return { error: "`old_string` and `new_string` must both be strings (or send several changes as `edits`)." };
  }
  if (args.old_string === args.new_string) {
    return { error: "`old_string` and `new_string` are identical, so there is nothing to do." };
  }
  return { list: [{ oldString: args.old_string, newString: args.new_string, replaceAll: args.replace_all === true }], several: false };
}

function parseEdits(raw: unknown): { list: ParsedEdit[] } | { error: string } {
  if (!Array.isArray(raw) || raw.length === 0) {
    return { error: "`edits` must be a non-empty array." };
  }
  if (raw.length > MAX_EDITS) {
    return { error: `At most ${MAX_EDITS} edits at once. Past that, write the file.` };
  }

  const list: ParsedEdit[] = [];
  for (const [index, entry] of raw.entries()) {
    if (typeof entry !== "object" || entry === null) {
      return { error: `Edit ${index + 1} must be an object.` };
    }
    const record = entry as Record<string, unknown>;
    if (typeof record.old_string !== "string" || typeof record.new_string !== "string") {
      return { error: `Edit ${index + 1}: \`old_string\` and \`new_string\` must both be strings.` };
    }
    if (record.old_string === record.new_string) {
      return { error: `Edit ${index + 1}: the two strings are identical, so there is nothing to do.` };
    }
    list.push({
      oldString: record.old_string,
      newString: record.new_string,
      replaceAll: record.replace_all === true,
    });
  }
  return { list };
}

/**
 * Every change applied to a copy of the text, in order, or the refusal of the first that cannot be.
 *
 * The refusal says *why*, because the bare sentence sent the model back to guess. The matcher is exact and
 * deliberately so: an exact match that refuses is the property that makes a failed edit harmless, and it is the
 * reason this repo has never corrupted a file the way a fuzzy apply does. `diagnoseEditMiss` finds where the text
 * nearly matched and names the difference, which turns a dead end into one retry.
 *
 * Of several, a refusal is numbered ("old_string was not found" is unhelpful when six were sent) and counted
 * against the text *as edited so far*: the state a later change has to match when an earlier one consumed the text
 * it was looking for.
 */
export function applyEdits(original: string, list: readonly ParsedEdit[], several: boolean): { text: string; replaced: number } | { error: string } {
  let text = original;
  let replaced = 0;
  for (const [index, edit] of list.entries()) {
    const which = several ? `Edit ${index + 1} of ${list.length}: ` : "";
    const occurrences = countOccurrences(text, edit.oldString);
    if (occurrences === 0) {
      const found = several ? "was not found. Nothing was written." : "was not found in the file.";
      return { error: `${which}\`old_string\` ${found}${diagnoseEditMiss(text, edit.oldString)}` };
    }
    // Refusing an ambiguous edit rather than picking the first match: a silent wrong replacement in the
    // wrong place is far harder to notice than an error here.
    if (occurrences > 1 && !edit.replaceAll) {
      return {
        error: several
          ? `${which}\`old_string\` appears ${occurrences} times. Add surrounding context or set replace_all. Nothing was written.`
          : `\`old_string\` appears ${occurrences} times. Include more surrounding context to make it unique, or set replace_all.`,
      };
    }
    // Handed over by a function: as a string, `$$` and `$&` in the new text are read as patterns and other text is saved.
    const asGiven = () => edit.newString;
    text = edit.replaceAll ? text.replaceAll(edit.oldString, asGiven) : text.replace(edit.oldString, asGiven);
    replaced += edit.replaceAll ? occurrences : 1;
  }
  return { text, replaced };
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let index = haystack.indexOf(needle);
  while (index !== -1) {
    count += 1;
    index = haystack.indexOf(needle, index + needle.length);
  }
  return count;
}
