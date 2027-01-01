/**
 * A draft's fields on their way to a file: a person's corrections applied at approval, and credentials scrubbed from
 * what the pass wrote. Pure, and out of `index.ts`, which composes the loop and owns no text.
 */

import { redact } from "@nouride/secrets";
import type { DraftEdits, SkillDraft, SkillFile } from "./types.ts";

/** The draft's fields with a human's corrections applied. Anything absent keeps what the model wrote. */
export function applyEdits(
  draft: SkillDraft,
  edits: DraftEdits,
): { name: string; description: string; requires: string; needsTools: string; body: string } {
  return {
    name: (edits.name ?? draft.name).trim().toLowerCase(),
    description: (edits.description ?? draft.description).trim(),
    requires: (edits.requires ?? draft.requires).trim(),
    needsTools: (edits.needsTools ?? draft.needsTools).trim(),
    body: (edits.body ?? draft.body).trim(),
  };
}

/** Scrub the two fields that end up in a file every agent reads on every turn. */
export function redactAll(
  body: string,
  description: string,
): { body: string; description: string; hits: string[] } {
  const scrubbedBody = redact(body);
  const scrubbedDescription = redact(description);
  return {
    body: scrubbedBody.text,
    description: scrubbedDescription.text,
    hits: [...new Set([...scrubbedBody.hits, ...scrubbedDescription.hits])],
  };
}

/**
 * What a draft written over a waiting one keeps of it beside the body, where none of it is: the files it would write and
 * delete, and the skills it would retire. Without them a body pointed at a file nobody ever made, and an approved merge
 * left the skill it had merged beside itself. What this draft says of a file wins, a deletion first.
 *
 * Its own name is not kept among the retired: a lesson learned with a skill answers the proposal to archive it. Scrubbed
 * like the body: a file goes into the pool, where every agent that follows the pointer reads it.
 */
export function carriedOver(
  waiting: SkillDraft | null,
  draft: { name: string; files: readonly SkillFile[]; removeFiles?: readonly string[] },
): { files?: SkillFile[]; removeFiles?: string[]; retire?: string[] } {
  const written = new Map((waiting?.files ?? []).map((file) => [file.path, file.content]));
  const removed = new Set(waiting?.removeFiles ?? []);
  for (const file of draft.files) {
    written.set(file.path, redact(file.content).text);
    removed.delete(file.path);
  }
  for (const path of draft.removeFiles ?? []) {
    written.delete(path);
    removed.add(path);
  }
  const retire = (waiting?.retire ?? []).filter((name) => name !== draft.name);
  return {
    ...(written.size > 0 ? { files: [...written].map(([path, content]) => ({ path, content })) } : {}),
    ...(removed.size > 0 ? { removeFiles: [...removed] } : {}),
    ...(retire.length > 0 ? { retire } : {}),
  };
}
