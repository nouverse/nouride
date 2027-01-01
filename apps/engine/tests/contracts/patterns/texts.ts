/**
 * Texts to try a regular expression on: its own parts, said over and over. For each part it repeats without end, what leads
 * up to it and then that part many times, with an end that fits nothing; and each of its beginnings, many times over. A
 * pattern whose work grows faster than the text shows it on one of these: `\s+$` on blanks with a word behind them,
 * `<!--[\s\S]*?-->` on comments nobody closed.
 */

interface Item {
  /** What it takes, as a few examples: one of a class, each way of a group. */
  examples: string[];
  /** The ways of a group, to go into. */
  ways: Item[][];
  endless: boolean;
  optional: boolean;
}

/** Characters a class is tried with, its own first. */
const TRIED = [" ", "a", "1", "-", ".", "/", "\n", "A", "_", "é", "<", '"', "“", "„", "«", "「", "\t", "\r", "\u2028", "@", "=", "(", "\u0301", "👍", "\u0001"];

class Reader {
  private at = 0;

  constructor(private readonly source: string, private readonly flags: string) {}

  ways(): Item[][] {
    const ways: Item[][] = [[]];
    while (this.at < this.source.length && this.source[this.at] !== ")") {
      if (this.source[this.at] === "|") {
        this.at += 1;
        ways.push([]);
        continue;
      }
      const item = this.atom();
      this.count(item);
      ways.at(-1)!.push(item);
    }
    return ways;
  }

  private atom(): Item {
    const from = this.at;
    const char = this.source[this.at]!;
    if (char === "(") return this.group();
    if (char === "^" || char === "$") return this.nothing(1);
    if (char === "[") {
      this.at += 1;
      while (this.source[this.at] !== "]") this.at += this.source[this.at] === "\\" ? 2 : 1;
      this.at += 1;
      return this.oneOf(this.source.slice(from, this.at));
    }
    if (char === ".") {
      this.at += 1;
      return this.oneOf(".");
    }
    if (char !== "\\") {
      const whole = String.fromCodePoint(this.source.codePointAt(from)!);
      this.at += whole.length;
      return { examples: [whole], ways: [], endless: false, optional: false };
    }
    const long = /^\\(?:p\{[^}]*\}|P\{[^}]*\}|u\{[^}]*\}|u[\da-f]{4}|x[\da-f]{2}|c[a-z]|k<[^>]*>|\d+|[^])/i.exec(this.source.slice(from))![0];
    this.at += long.length;
    if (/^\\(?:[bB]|k<|[1-9])/.test(long)) return this.nothing(0);
    return this.oneOf(long);
  }

  private group(): Item {
    const opened = /^\((?:\?(?:<?[=!]|<[^>]*>|:))?/.exec(this.source.slice(this.at))![0];
    this.at += opened.length;
    const ways = this.ways();
    this.at += 1;
    if (/^\(\?<?[=!]/.test(opened)) return this.nothing(0);
    return { examples: ways.map((way) => lead(way)), ways, endless: false, optional: false };
  }

  private nothing(skipped: number): Item {
    this.at += skipped;
    return { examples: [""], ways: [], endless: false, optional: false };
  }

  private oneOf(source: string): Item {
    const own = [...source].filter((one) => !"[]^\\".includes(one));
    const fits = new RegExp(`^${source}$`, this.flags.replace(/[gy]/g, ""));
    const examples = [...own.slice(0, 3), ...TRIED].filter((one, index, all) => fits.test(one) && all.indexOf(one) === index);
    return { examples: examples.slice(0, 5), ways: [], endless: false, optional: false };
  }

  private count(item: Item): void {
    const said = /^(?:[*+?]|\{\d+(?:,\d*)?\})\??/.exec(this.source.slice(this.at))?.[0];
    if (!said) return;
    this.at += said.length;
    const [least, most] = said.startsWith("*") ? [0, Infinity] : said.startsWith("+") ? [1, Infinity] : said.startsWith("?") ? [0, 1] : counts(said);
    item.optional = least === 0;
    item.endless = most > 1000;
    if (least > 1) item.examples = item.examples.map((one) => one.repeat(Math.min(least, 40)));
  }
}

function counts(said: string): [number, number] {
  const [, least, comma, most] = /^\{(\d+)(,?)(\d*)\}/.exec(said)!;
  return [Number(least), most ? Number(most) : comma ? Infinity : Number(least)];
}

/** The shortest text that goes through these. */
const lead = (items: readonly Item[]): string => items.map((item) => (item.optional ? "" : (item.examples[0] ?? ""))).join("");

/** What is repeated, and what stands before and behind it. */
export interface Tried {
  before: string;
  again: string;
}

const COMMON = [" ", "\n", "\t", " \n", "\r", "\r\n", "a", "1", "a ", "a.", "a-", "/", "/a", "-", ".", "[", "(", "<", '"', "'", "`", "*", "_", "\\", "=", ":", "{", "|", ";", "&", "#", "@", "$", "é"];

export function textsFor(source: string, flags: string): Tried[] {
  const found = new Map<string, Tried>();
  const add = (before: string, again: string) => {
    if (again) found.set(`${before}\u0000${again}`, { before, again });
  };
  for (const token of COMMON) add("", token);
  const into = (ways: readonly Item[][], outer: string): void => {
    for (const way of ways) {
      let before = outer;
      for (const [index, item] of way.entries()) {
        for (const example of item.examples.slice(0, 6)) {
          if (item.endless) add(before, example);
          add("", before + example);
          add("", `${before + example} `);
          add("", ` ${before + example}`);
        }
        const next = way.slice(index + 1).find((one) => !one.optional);
        // Two parts that take the same go on into each other: the second is tried behind the first.
        if (item.endless && next?.endless) for (const example of next.examples.slice(0, 3)) add(before + (item.examples[0] ?? ""), example);
        into(item.ways, before);
        before += item.optional && !item.endless ? "" : (item.examples[0] ?? "");
      }
    }
  };
  into(new Reader(source, flags).ways(), "");
  return [...found.values()];
}
