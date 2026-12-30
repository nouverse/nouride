/** A text as typed and not saved, and the one it was typed over: a save is refused when the file holds another. */
export interface Typed {
  text: string;
  base: string;
}

/** The text to keep, or what it is worked out from the one kept: null keeps none. */
export type TypedWrite = Typed | null | ((was: Typed | null) => Typed | null);

/** What a save leaves typed: nothing, unless more was typed while it was on its way, which was typed over `written`. */
export const afterSave = (sent: string, written: string) => (was: Typed | null) => (was && was.text !== sent ? { text: was.text, base: written } : null);

/** A skill's texts as typed and not saved, its `SKILL.md` by name and a support file by name and path, and a write to it: null takes the name out. */
export interface UnsavedTexts {
  texts: Record<string, Typed>;
  keep: (name: string, next: TypedWrite) => void;
}
