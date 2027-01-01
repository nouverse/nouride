/**
 * What a person typed over a saved text that others write too: an agent, the nightly pass, another tab.
 *
 * The saved text is taken in only while nothing is typed. Typed words stay when it is read anew, and `opened` stays the
 * text they were typed over, so a save names it and the daemon refuses one that would write over the newer text.
 */

import { useState } from "react";

interface Typed {
  from: string;
  text: string;
}

export function useTypedText(saved: string) {
  const [typed, setTyped] = useState<Typed | null>(null);
  const unsaved = (held: Typed | null): held is Typed => held !== null && held.text !== held.from && held.text !== saved;
  const dirty = unsaved(typed);
  return {
    text: dirty ? typed.text : saved,
    opened: dirty ? typed.from : saved,
    dirty,
    type: (text: string) => setTyped((before) => ({ from: unsaved(before) ? before.from : saved, text })),
    /** Back to the saved text, as asked for. */
    drop: () => setTyped(null),
    /** `text` is what the file now holds. Kept as typing it would come back over the next change made to the file. */
    saved: (text: string) => setTyped((before) => (before?.text === text ? null : before)),
  };
}
