/**
 * What goes with a person's note to a mission, or with their answer to its question: a picture, a file, a folder
 * (`NoteFile`). Whoever wrote the note, and whatever the mission's agent runs on, each is named by its path beside the
 * words, so an agent on a model, a coding CLI that takes pictures and one that takes text alone all open the same thing.
 */

import type { NoteFile } from "./types.ts";

/** One line for each thing that came with a note, by path; none where nothing did. */
export function withIt(files: readonly NoteFile[] | undefined): string[] {
  return (files ?? []).map((file) => `With it: ${file.path}${file.kind === "picture" ? " (a picture)" : file.kind === "folder" ? " (a folder)" : ""}`);
}

/** A note as it is handed over: its words, then what came with them. */
export function noteWords(text: string, files: readonly NoteFile[] | undefined): string {
  const lines = withIt(files);
  return lines.length > 0 ? `${text}\n\n${lines.join("\n")}` : text;
}
