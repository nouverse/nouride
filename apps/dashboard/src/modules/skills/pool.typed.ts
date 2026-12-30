/** A text as typed and not saved, and the one it was typed over: a save is refused when the file holds another. */
export interface Typed {
  text: string;
  base: string;
}

/** A skill's texts as typed and not saved, its `SKILL.md` by name and a support file by name and path, and a write to it: null takes the name out. */
export interface UnsavedTexts {
  texts: Record<string, Typed>;
  keep: (name: string, next: Typed | null) => void;
}
