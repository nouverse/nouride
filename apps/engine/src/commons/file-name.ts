/**
 * A file's name from a chat, a browser or another app, made fit to be written and shown, in whatever language it is.
 *
 * It comes from somebody else, so nothing of it may lead out of a folder, hide the file, pass for another name, or mean
 * something to a shell. A letter of any script does none of that, nor does a curled apostrophe: only plain letters were
 * kept once, and "catatan ä.md" was "catatan _.md" for the person who sent it, for the agent, and on the disk.
 */

import { extname } from "@nouride/runtime";

/**
 * What is not seen: a line's end, or a mark that turns the rest of a name around, so that a program reads as a picture.
 * The two that only join letters stay, which Persian is written with, and a picture of a family.
 */
export const UNSEEN = /(?!\p{Join_Control})\p{C}/gu;
/** Of the plain characters, those that may mean something to a shell or a path: all but letters, digits, `.`, `_`, `-`. */
const UNFIT = /[^\P{ASCII}A-Za-z0-9._-]/gu;
/** The same but for spaces and brackets, for a name shown as its person typed it. */
const UNFIT_TYPED = /[^\P{ASCII}A-Za-z0-9._\-()[\] ]/gu;

/** How many bytes of a name are kept. A disk takes 255, and what a stored file has in front of its name needs some. */
const MOST_BYTES = 150;
/** The longest ending that says what a file is, dot included. */
const LONGEST_ENDING = 12;

/** The last part of `raw`, as it can be kept. Empty where nothing of it can. */
export function fitName(raw: string, { typed = false } = {}): string {
  const last = raw.split(/[/\\]/).at(-1)!;
  // One letter, one way to write it, and one space: a Mac sends "ä" as an "a" and a mark, and puts a space of its own in
  // the name of a screenshot. First, since a few letters written so are a plain character that is not kept.
  const plain = last.normalize("NFC").replace(/\p{Z}/gu, " ").trim();
  const kept = plain.replace(UNSEEN, "_").replace(typed ? UNFIT_TYPED : UNFIT, "_");
  return shortened(kept.replace(/^\.+/, "").trim());
}

/** Cut to what is kept of a name, never within a letter. The ending stays: it says what the file is. */
export function shortened(name: string): string {
  if (Buffer.byteLength(name) <= MOST_BYTES) return name;
  const own = extname(name);
  const ending = own.length <= LONGEST_ENDING ? own : "";
  let kept = "";
  let room = MOST_BYTES - Buffer.byteLength(ending);
  for (const letter of name.slice(0, name.length - ending.length)) {
    room -= Buffer.byteLength(letter);
    if (room < 0) break;
    kept += letter;
  }
  return `${kept}${ending}`;
}
