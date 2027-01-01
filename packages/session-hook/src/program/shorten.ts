/** A conversation made short enough to be saved, with no model to ask what matters in it: the ends of what was said say most. */

import { keepEnds } from "@nouride/shared/text";
import { LONGEST_SAVE, type SaidTurn } from "../apps.ts";

/** The first lines of a block of code that are kept: the rest is in the file it went to. */
const LINES_OF_CODE = 8;
/** Something said is not cut shorter than this: below it, whole messages go. */
const SHORTEST = 300;
/** Of the room, what each further try gives one message. */
const STEP = 0.8;

/** Both ends of a long text. It does not say how much went: of a text cut twice, that would be the second cut's alone. */
export const endsOf = (text: string, most: number): string => keepEnds(text, most, () => "[… the middle is left out …]");

/** `text` with each long block of code cut to its first lines. */
export function withoutLongCode(text: string): string {
  const out: string[] = [];
  let fence = "";
  let lines = 0;
  const leftOut = () => {
    if (lines > LINES_OF_CODE) out.push(`[… ${lines - LINES_OF_CODE} lines left out …]`);
  };
  for (const line of text.split("\n")) {
    const mark = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (!fence) {
      out.push(line);
      if (mark) [fence, lines] = [mark[1]!, 0];
    } else if (mark && mark[1]!.startsWith(fence) && !mark[2]!.trim()) {
      leftOut();
      out.push(line);
      fence = "";
    } else {
      lines += 1;
      if (lines <= LINES_OF_CODE) out.push(line);
    }
  }
  if (fence) leftOut();
  return out.join("\n");
}

const lengthOf = (turns: readonly SaidTurn[]): number => turns.reduce((sum, { text }) => sum + text.length, 0);

/**
 * `turns` in at most `most` characters. As they are where they fit; else without long code; else the longest cut in the
 * middle, all to one length, so a short question beside a long log stays whole; else the messages in the middle left out.
 */
export function shortened(turns: readonly SaidTurn[], most = LONGEST_SAVE): SaidTurn[] {
  if (lengthOf(turns) <= most) return [...turns];
  const plain = turns.map((turn) => ({ ...turn, text: withoutLongCode(turn.text) }));
  if (lengthOf(plain) <= most) return plain;
  let cut = plain;
  for (let longest = most * STEP; longest >= SHORTEST; longest *= STEP) {
    cut = plain.map((turn) => ({ ...turn, text: endsOf(turn.text, Math.floor(longest)) }));
    if (lengthOf(cut) <= most) return cut;
  }
  const first = cut.slice(0, 2);
  const mark = (left: number) => `[… ${left} messages left out …]\n`;
  let room = most - lengthOf(first) - mark(turns.length).length;
  let from = cut.length;
  while (from > first.length && cut[from - 1]!.text.length <= room) {
    from -= 1;
    room -= cut[from]!.text.length;
  }
  const last = cut.slice(from).map((turn, n) => (n === 0 ? { ...turn, text: `${mark(from - first.length)}${turn.text}` } : turn));
  return [...first, ...last];
}
