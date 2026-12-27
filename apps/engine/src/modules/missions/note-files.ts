/**
 * What goes with a person's note to a mission, or with their answer to its question: a picture, a file, a folder
 * (`NoteFile`). Whoever wrote the note, and whatever the mission's agent runs on, each is named by its path beside the
 * words, so an agent on a model, a coding CLI that takes pictures and one that takes text alone all open the same thing.
 */

import { MASKED_SAID } from "./note-words.ts";
import type { NoteFile } from "./types.ts";

/** What a thing that came with a note is, said beside its path; a file needs no saying. */
function what(file: NoteFile): string {
  if (file.kind === "picture") return " (a picture)";
  if (file.kind === "file") return "";
  return file.closed ? " (a folder outside yours: ask for it with `folder` if the work needs it)" : " (a folder)";
}

/** One line for each thing that came with a note, by path; none where nothing did. */
export function withIt(files: readonly NoteFile[] | undefined): string[] {
  return (files ?? []).map((file) => `With it: ${file.path}${what(file)}`);
}

/**
 * Said to whoever sent the words, after where they went: what went with them, a folder the mission's agent may not open,
 * since naming one opens nothing, and that a credential was taken out. Null where there is nothing to say.
 */
export function alsoSaid(files: readonly NoteFile[] | undefined, masked: boolean): string | null {
  const named = (files ?? []).map((file) => (file.kind === "folder" ? file.path : file.name));
  const closed = (files ?? []).filter((file) => file.closed).map((file) => file.path);
  const said = [
    ...(named.length > 0 ? [`With it: ${named.join(", ")}.`] : []),
    ...(closed.length > 0 ? [`Its agent may not open ${closed.join(" or ")}, and naming a folder opens nothing: it asks for it if the work needs it.`] : []),
    ...(masked ? [MASKED_SAID] : []),
  ];
  return said.length > 0 ? said.join(" ") : null;
}

/** A note as it is handed over: its words, then what came with them. */
export function noteWords(text: string, files: readonly NoteFile[] | undefined): string {
  const lines = withIt(files);
  return lines.length > 0 ? `${text}\n\n${lines.join("\n")}` : text;
}
