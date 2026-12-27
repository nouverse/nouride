/**
 * Characters a person does not see, or that turn the words after them round, written out where somebody decides by what
 * they read: a question about `telegram:nova:` and a right-to-left mark before `666` showed another number.
 */

/**
 * Every space but the plain one, a line break and a tab; control and format characters; and what is drawn as nothing: every
 * character Unicode lets a font leave out (a filler, a variation selector), and three it counts as symbols that show
 * nothing all the same (a Braille cell with no dots, an object's place, a note with no head).
 */
const UNSEEN = /(?![ \n\t])[\s\p{C}\p{Default_Ignorable_Code_Point}\u2800\uFFFC\u{1D159}]/gu;

/** What is part of an emoji a person sees: the joiner inside one of several (a family, a flag), and the selector that colours one (a heart, a number in its key). */
export const JOINED_EMOJI = /(?<=[\p{Extended_Pictographic}\u{FE0F}\u{1F3FB}-\u{1F3FF}])\u200D(?=\p{Extended_Pictographic})|(?<=\p{Extended_Pictographic})\uFE0F|(?<=[0-9#*])\uFE0F(?=\u20E3)/gu;

/** More empty lines together than stand between two parts of a text, or more spaces than set a line in: enough of them, and what comes after is out of sight. */
const GAP = /\n(?:[ \t]*\n){3,}/g;
const WIDE_GAP = /[ \t]{80,}/g;

/** `text` with each of those as its code, `\u{202e}`, a gap as how many empty lines or spaces it is, and the rest as it is. */
export function writtenOut(text: string): string {
  const drawn = new Set([...text.matchAll(JOINED_EMOJI)].map((found) => found.index));
  const shown = text.replace(UNSEEN, (one, at: number) => (drawn.has(at) ? one : `\\u{${one.codePointAt(0)!.toString(16)}}`));
  return shown.replace(GAP, (gap) => `\n[${gap.split("\n").length - 2} empty lines]\n`).replace(WIDE_GAP, (gap) => `[${gap.length} spaces]`);
}

/** The same on one line, for what has no lines of its own, such as a command's words: a line break and a tab as a program writes them. */
export function writtenOnOneLine(text: string): string {
  return writtenOut(text.replaceAll("\n", "\\n").replaceAll("\t", "\\t"));
}
