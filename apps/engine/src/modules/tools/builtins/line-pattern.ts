/**
 * Whether a line holds what a model's pattern describes, in time that grows with the line's length.
 *
 * A regular expression runs in the daemon's one thread and to its end: nothing can stop it. `(\s*\w+\s*)+=` is a way to
 * look for an assignment, and on a line of forty words without one the engine goes on for years, trying one way through
 * the pattern after the other, with every chat, turn and page waiting.
 *
 * So it is asked where a pattern leaves it few ways on a line that long, which is most searches. For the others all ways
 * are followed at once: at each character, the places in the pattern a match could have come to, each kept once however
 * many ways lead there. Where a character leads from such a set is worked out the first time and remembered.
 *
 * What a pattern means stays the engine's word: it judges whether one is valid, and what a letter, a class or an escape
 * stands for.
 */

/** One character, a condition on the place between two, or parts put together. */
type Part =
  | { one: (code: number) => boolean }
  | { here: (before: number, after: number) => boolean }
  | { look: Part; behind: boolean; not: boolean }
  | { row: Part[] }
  | { either: Part[] }
  | { times: Part; min: number; max: number };

/** A place in a pattern, and what it takes to get from it to the next. The last one has neither. */
interface Place {
  one?: (code: number) => boolean;
  here?: (before: number, after: number) => boolean;
  /** A look-around, by its number, and whether it has to hold. */
  look?: { number: number; holds: 0 | 1 };
  next: number[];
}

/** The places a match could have come to between two characters, the last one passed, and where the next one leads. */
interface Stand {
  waiting: readonly number[];
  passed: number;
  leads: Lead[];
}

/** Whether a match ends here, and what stands after the next character. */
interface Lead {
  ends: boolean;
  to: Stand;
}

/** No character: a line's beginning or its end. */
const NONE = -1;
const WORD = "a".charCodeAt(0);
const OTHER = " ".charCodeAt(0);
/** The most the engine may have to try on one line: some twenty milliseconds. */
const MOST_TRIES = 20_000_000;
/** `{1,1000}` of something is written out, and so is a thousand of that: past this many places a pattern is refused. */
const MOST_PLACES = 2000;
const MOST_LOOKS = 8;
/** How many stands are remembered: some patterns have more of them than there are characters to read. */
const MOST_STANDS = 1000;
/** How many places are looked at before everything else gets a turn. */
const SLICE = 100_000;

/** One character of a pattern as it is written: a class, an escape, a letter. */
const CHARACTER = /\[(?:[^\]\\]|\\[^])*\]|\\(?:x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|c[a-zA-Z]|[0-3][0-7]{0,2}|[4-7][0-7]?|[^])|[^]/y;
const REPEAT = /(?:([*+?])|\{(\d+)(,(\d*))?\})\??/y;
const GROUP = /\((\?(?::|<?[=!]|<(?![=!])[^>]*>))?/y;
const REFERS_BACK = /\\(?:([1-9]\d*)|k<[^>]*>)/y;

const isWord = (code: number): boolean => code !== NONE && /\w/.test(String.fromCharCode(code));

/** Reads a pattern the engine has taken for valid. */
class PatternReader {
  private at = 0;
  private readonly groups: number;

  constructor(private readonly source: string, private readonly flags: string) {
    this.groups = (source.replace(/\[(?:[^\]\\]|\\[^])*(?:\]|$)|\\[^]/g, "").match(/\((?!\?)|\(\?<(?![=!])/g) ?? []).length;
  }

  either(): Part {
    const rows: Part[][] = [[]];
    while (this.at < this.source.length && this.source[this.at] !== ")") {
      if (this.take(/\|/y)) rows.push([]);
      else rows.at(-1)!.push(this.repeated(this.part()));
    }
    return rows.length === 1 ? { row: rows[0]! } : { either: rows.map((row) => ({ row })) };
  }

  private take(pattern: RegExp): RegExpExecArray | null {
    pattern.lastIndex = this.at;
    const found = pattern.exec(this.source);
    if (found) this.at += found[0].length;
    return found;
  }

  private repeated(part: Part): Part {
    const found = this.take(REPEAT);
    if (!found) return part;
    const [, sign, from, to, last] = found;
    if (sign) return { times: part, min: sign === "+" ? 1 : 0, max: sign === "?" ? 1 : Infinity };
    return { times: part, min: Number(from), max: to === undefined ? Number(from) : last ? Number(last) : Infinity };
  }

  private part(): Part {
    const group = this.take(GROUP);
    if (group) {
      if (this.source[this.at] === "?") throw new Error(`\`${this.source.slice(this.at - 1, this.at + 4)}\` is a kind of group \`grep\` does not know`);
      const inner = this.either();
      this.at += 1;
      const kind = group[1] ?? "";
      return /[=!]$/.test(kind) ? { look: inner, behind: kind.includes("<"), not: kind.endsWith("!") } : inner;
    }
    if (this.take(/\^/y)) return { here: (before) => before === NONE };
    if (this.take(/\$/y)) return { here: (_, after) => after === NONE };
    const edge = this.take(/\\[bB]/y)?.[0];
    if (edge) return { here: (before, after) => (isWord(before) !== isWord(after)) === (edge === "\\b") };
    const back = this.take(REFERS_BACK);
    if (back && (back[1] ? Number(back[1]) <= this.groups : /\(\?<(?![=!])/.test(this.source))) {
      throw new Error(`\`${back[0]}\` refers back to what a group found, which \`grep\` does not do: write out what to look for`);
    }
    if (back) this.at -= back[0].length;
    return { one: this.character(this.take(CHARACTER)![0]) };
  }

  /** What a character of the pattern stands for, asked of the engine itself: the case it ignores, a class, an escape. */
  private character(written: string): (code: number) => boolean {
    const asIs = written.length > 1 || written === "." || /[\w\u0080-\uffff]/.test(written);
    const engine = new RegExp(`^(?:${asIs ? "" : "\\"}${written})$`, this.flags);
    const known = new Uint8Array(256);
    return (code) => {
      if (code > 255) return engine.test(String.fromCharCode(code));
      known[code] ||= engine.test(String.fromCharCode(code)) ? 1 : 2;
      return known[code] === 1;
    };
  }
}

/** In how many ways the engine may try a part from one place of a line this long, at the most. */
function ways(part: Part, length: number): number {
  if ("row" in part) return part.row.reduce((all, one) => all * ways(one, length), 1);
  if ("either" in part) return part.either.reduce((all, one) => all + ways(one, length), 0);
  if ("look" in part) return ways(part.look, length);
  if (!("times" in part)) return 1;
  const each = ways(part.times, length);
  if (part.max === Infinity) return each === 1 ? length + 1 : Infinity;
  return (part.max - part.min + 1) * each ** part.max;
}

/** Every way through one pattern, or through the inside of one look-around, followed over a line. */
class Follower {
  readonly places: Place[] = [{ next: [] }];
  private readonly start: number;
  private readonly reached: Uint32Array;
  private round = 0;
  private stands = new Map<string, Stand>();
  private first: Stand;
  /** How much was done since the last turn, for the whole pattern. */
  private work = 0;

  /** `looks` gets the look-arounds in it, the inner ones first. Backwards, what is found is where a match begins. */
  constructor(whole: Part, looks: Follower[], readonly backward = false) {
    this.start = this.build(whole, 0, looks);
    this.reached = new Uint32Array(this.places.length);
    this.first = this.stand([], NONE);
  }

  private add(place: Place): number {
    if (this.places.length > MOST_PLACES) throw new Error("it is too long, or repeats too much of itself, for `grep` to follow");
    return this.places.push(place) - 1;
  }

  private build(part: Part, next: number, looks: Follower[]): number {
    const before = (after: number, one: Part) => this.build(one, after, looks);
    if ("one" in part || "here" in part) return this.add({ ...part, next: [next] });
    if ("row" in part) return this.backward ? part.row.reduce(before, next) : part.row.reduceRight(before, next);
    if ("either" in part) return this.add({ next: part.either.map((one) => before(next, one)) });
    if ("look" in part) {
      const number = looks.push(new Follower(part.look, looks, !part.behind)) - 1;
      if (number >= MOST_LOOKS) throw new Error("it looks around in more places than `grep` follows");
      return this.add({ look: { number, holds: part.not ? 0 : 1 }, next: [next] });
    }
    let at = next;
    if (part.max === Infinity) {
      at = this.add({ next: [next] });
      this.places[at]!.next.push(before(at, part.times));
    } else {
      for (let more = part.min; more < part.max; more += 1) at = this.add({ next: [next, before(at, part.times)] });
    }
    for (let one = 0; one < part.min; one += 1) at = before(at, part.times);
    return at;
  }

  private stand(waiting: number[], passed: number): Stand {
    const key = `${passed} ${waiting.sort((a, b) => a - b).join()}`;
    const known = this.stands.get(key);
    if (known) return known;
    if (this.stands.size >= MOST_STANDS) {
      this.stands.clear();
      this.first = this.stand([], NONE);
    }
    const stand: Stand = { waiting, passed, leads: [] };
    this.stands.set(key, stand);
    return stand;
  }

  /** Where `code` leads from here, with the look-arounds that hold at this place as the bits of `holding`. */
  private lead({ waiting, passed }: Stand, code: number, holding: number): Lead {
    const open = [...waiting, this.start];
    const after = new Set<number>();
    let ends = false;
    this.round += 1;
    for (let index = open.pop(); index !== undefined; index = open.pop()) {
      if (this.reached[index] === this.round) continue;
      this.reached[index] = this.round;
      this.work += 1;
      const { one, here, look, next } = this.places[index]!;
      if (one) {
        if (code !== NONE && one(code)) after.add(next[0]!);
      } else if (next.length === 0) ends = true;
      else if (here ? (this.backward ? here(code, passed) : here(passed, code)) : !look || ((holding >> look.number) & 1) === look.holds) open.push(...next);
    }
    return { ends, to: this.stand([...after], code === NONE ? NONE : isWord(code) ? WORD : OTHER) };
  }

  /** Tells `found` of each place of the line where a match ends, or begins, until it has heard enough. */
  *over(line: string, holds: readonly Uint8Array[], found: (at: number) => boolean): Generator<void, void> {
    let stand = this.first;
    for (let step = 0; step <= line.length; step += 1) {
      const at = this.backward ? line.length - step : step;
      const code = step === line.length ? NONE : line.charCodeAt(this.backward ? at - 1 : at);
      let holding = 0;
      for (let number = 0; number < holds.length; number += 1) holding |= holds[number]![at]! << number;
      // A letter past the first 256 is worked out each time: there are too many of them to remember.
      const key = code > 255 ? NONE : (code === NONE ? 256 : code) + 257 * holding;
      let lead = stand.leads[key];
      if (!lead) {
        lead = this.lead(stand, code, holding);
        if (key !== NONE) stand.leads[key] = lead;
      }
      if (lead.ends && found(at)) return;
      stand = lead.to;
      if ((this.work += 1) > SLICE) {
        this.work = 0;
        yield;
      }
    }
  }
}

/**
 * Where a line has a match for `source`, asked line by line: a place at one end of it, or -1 where there is none. A long
 * line may take a while: `turn` is awaited in between. Throws where the pattern is none, or is one this cannot follow.
 */
export function linePattern(source: string, ignoreCase: boolean, mostTries = MOST_TRIES): (line: string, turn: () => Promise<void>) => number | Promise<number> {
  const flags = ignoreCase ? "i" : "";
  const engine = new RegExp(source, flags);
  const pattern = new PatternReader(source, flags).either();
  const looks: Follower[] = [];
  const whole = new Follower(pattern, looks);

  /** The longest line the engine is asked about. */
  let quick = -1;
  for (let more = 2 ** 26; more >= 1; more /= 2) {
    const length = quick + more;
    if ((length + 1) * ways(pattern, length) * whole.places.length <= mostTries) quick = length;
  }

  function* followed(line: string): Generator<void, number> {
    const holds: Uint8Array[] = [];
    for (const look of looks) {
      const table = new Uint8Array(line.length + 1);
      yield* look.over(line, holds, (at) => ((table[at] = 1), false));
      holds.push(table);
    }
    let found = -1;
    yield* whole.over(line, holds, (at) => ((found = at), true));
    return found;
  }

  return (line, turn) => {
    if (line.length <= quick) return line.search(engine);
    const run = followed(line);
    const first = run.next();
    if (first.done) return first.value;
    return (async () => {
      for (;;) {
        await turn();
        const more = run.next();
        if (more.done) return more.value;
      }
    })();
  };
}
