/**
 * An answer being written to a mission's question: the option picked and the words added. Held by the page and not by
 * the question's card, so that a change of tab, the page's own refresh, or another question taking this one's place
 * loses nothing that was typed.
 */

import { useState } from "react";
import type { MissionAnswered } from "@nouride/wire";

export interface AnswerDraft {
  option: string | null;
  words: string;
  /** The words were written while another question stood here. */
  stale: boolean;
  /** Pressed again, an option is taken back. */
  pick: (option: string) => void;
  write: (words: string) => void;
  clear: () => void;
}

/** Each named by when its question was asked: a question's options are its own, and its words may still be meant. */
interface Kept {
  option: { of: number; text: string } | null;
  words: { of: number; text: string };
}

const NONE: Kept = { option: null, words: { of: 0, text: "" } };

export function useAnswerDraft(asked: MissionAnswered | null): AnswerDraft {
  const [kept, setKept] = useState<Kept>(NONE);
  const of = asked?.at ?? 0;
  const option = kept.option?.of === of ? kept.option.text : null;
  return {
    option,
    words: kept.words.text,
    stale: asked !== null && kept.words.text.trim() !== "" && kept.words.of !== of,
    pick: (text) => setKept((was) => ({ ...was, option: text === option ? null : { of, text } })),
    write: (text) => setKept((was) => ({ ...was, words: { of, text } })),
    clear: () => setKept(NONE),
  };
}
