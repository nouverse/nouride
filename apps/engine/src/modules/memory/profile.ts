/**
 * A profile (`people/<key>.md`) and the shared file (`shared.md`): facts under headings, each saying
 * where it came from and who may read it — `docs/SPEC.md` §12.3.
 *
 * ```markdown
 * ---
 * type: person
 * name: Alex
 * ---
 *
 * ## Work
 * - Uses a MacBook Pro. ([[2026-09-20-1405-nix]]) {alex}
 * - The porch light goes off at 22:00. ([[2026-09-26-1310-nix]]) {alex, sam, in telegram:nouva:-1001}
 * - Takes the early train on Fridays. ([[…-0900-nix]], [[…-1405-nix]]) {alex}
 * ```
 *
 * The `{…}` list is the source conversation's audience — who took part, and the group chat it was in
 * — so the file alone decides who may read a fact, even after the episode is compacted or gone. A line
 * with no list was written by a person, not the nightly pass. A fact merged from several conversations names each, the
 * newest first: it goes when any of them is deleted. What a line says of its fact besides, between the words and the
 * conversations, is `fact-marks.ts`'s.
 *
 * Facts are addressed by number, in file order, the way the nightly pass is shown them: numbers are
 * stable for the length of one pass, which is all an operation needs.
 *
 * Pure.
 */

import { oneLine } from "@nouride/shared";
import { inDoubtWith, markFor, readMarks, readTogether, renderMarks, type FactMarks } from "./fact-marks.ts";
import { parseFront, renderFront, type Front } from "./frontmatter.ts";

/** Who took part in the conversation a fact came from, and the group chat when it was one. */
export interface Readers {
  people: string[];
  chat?: string;
  /** Kept to its people's direct chats: not read in a group, even on a turn its person speaks (`followsItsPerson`). */
  direct?: true;
}

export interface Fact extends FactMarks {
  /** 1-based, in file order. */
  n: number;
  section: string;
  text: string;
  /** The episode it came from, the newest of them for a merged fact. */
  source?: string;
  /** The other episodes a merged fact came from, newest first. */
  older?: string[];
  readers?: Readers;
}

/** `against`: a kept fact, by its number, that what is written disagrees with. Both stay, each marked with the other. */
export type FactOperation =
  | { op: "add"; section: string; text: string; against?: number }
  | { op: "update"; n: number; text: string; against?: number }
  | { op: "remove"; n: number };

/**
 * Where an operation's result came from, stamped on the line it writes: the episode, and who may read
 * it. A fact told to a tool mid-conversation has readers but no episode yet.
 */
export interface Provenance {
  source?: string;
  older?: string[];
  readers: Readers;
}

/**
 * A stamp, or one that goes by the fact an operation replaces (`undefined` for an addition) and by the operation, asked
 * for each line written.
 */
export type Stamp = Provenance | ((replaced?: Fact, operation?: FactOperation) => Provenance);

/** Every conversation a fact came from. */
export const sourcesOf = (fact: { source?: string; older?: readonly string[] }): string[] => [...(fact.source ? [fact.source] : []), ...(fact.older ?? [])];

/**
 * What a rewording keeps of the fact it replaces, which a stamp made for this conversation knows nothing of: the mark
 * of one kept to direct chats, and every conversation a merged one came from.
 */
export function keptOn({ older: named = [], ...provenance }: Provenance, replaced?: Fact): Provenance {
  const older = [...new Set([...named, ...(replaced?.older ? sourcesOf(replaced) : [])])].filter((id) => id !== provenance.source);
  return {
    ...provenance,
    ...(older.length ? { older: older.sort().reverse() } : {}),
    ...(replaced?.readers?.direct ? { readers: { ...provenance.readers, direct: true as const } } : {}),
  };
}

/**
 * The fact a number stood for when it was read, as the facts are now: by its words, the same number first among twins.
 * Undefined when it is gone. A number held over a wait names whatever moved onto that line.
 */
export function findFact(facts: readonly Fact[], was: { n: number; text: string }): Fact | undefined {
  const same = facts.filter((fact) => fact.text === was.text);
  return same.find((fact) => fact.n === was.n) ?? same[0];
}

const HEADING = /^##\s+(\S(?:.*\S)?)\s*$/;
const FACT = /^[-*]\s+(.*?)(?:(?<!\s)\s+\(\[\[([^[\]|]+)\]\]((?:, \[\[[^[\]|]+\]\])*)\))?(?:(?<!\s)\s+\{([^{}]*)\})?$/;
const factIn = (line: string) => FACT.exec(line.trimEnd());
/** Where a fact goes when a person or a model names no heading. */
const DEFAULT_SECTION = "Notes";

/** How a line says its fact is kept to direct chats. Two words, so it is never a person's key. */
const DIRECT_ONLY = "direct only";

function renderReaders(readers: Readers): string {
  return `{${[...readers.people, ...(readers.chat ? [`in ${readers.chat}`] : []), ...(readers.direct ? [DIRECT_ONLY] : [])].join(", ")}}`;
}

function parseReaders(raw: string): Readers {
  const readers: Readers = { people: [] };
  for (const item of raw.split(",").map((part) => part.trim()).filter(Boolean)) {
    if (item.startsWith("in ")) readers.chat = item.slice(3).trim();
    else if (item === DIRECT_ONLY) readers.direct = true;
    else readers.people.push(item);
  }
  return readers;
}

/** A fact as its line says it, without its number and heading. */
type FactLine = Omit<Fact, "n" | "section">;

function renderFact(fact: FactLine): string {
  const text = oneLine(fact.text);
  const sources = sourcesOf(fact).map((id) => `[[${id}]]`).join(", ");
  return `- ${text}${renderMarks(fact)}${sources ? ` (${sources})` : ""}${fact.readers ? ` ${renderReaders(fact.readers)}` : ""}`;
}

/** Every fact in a document body, numbered. Anything that is not a bullet under a heading is prose, and not a fact. */
export function factsOf(body: string): Fact[] {
  const facts: Fact[] = [];
  let section = DEFAULT_SECTION;
  for (const line of body.split("\n")) {
    const heading = HEADING.exec(line);
    if (heading) {
      section = heading[1]!;
      continue;
    }
    const match = factIn(line);
    if (!match || !match[1]!.trim()) continue;
    const older = [...(match[3] ?? "").matchAll(/\[\[([^[\]|]+)\]\]/g)].map((link) => link[1]!);
    facts.push({
      n: facts.length + 1,
      section,
      ...readMarks(match[1]!.trim()),
      ...(match[2] ? { source: match[2] } : {}),
      ...(older.length ? { older } : {}),
      ...(match[4] !== undefined ? { readers: parseReaders(match[4]) } : {}),
    });
  }
  return facts;
}

export interface ProfileText {
  front: Front;
  body: string;
}

export function readProfile(text: string): ProfileText {
  const parsed = parseFront(text);
  return parsed ?? { front: {}, body: text };
}

export function writeProfile(profile: ProfileText): string {
  return renderFront(profile.front, profile.body);
}

export interface ApplyResult {
  body: string;
  applied: FactOperation[];
  rejected: { operation: FactOperation; reason: string }[];
}

/** Which line each fact is on, by the number `factsOf` gives it. */
function numberedLines(lines: readonly string[]): { n: number; line: number }[] {
  const numbered: { n: number; line: number }[] = [];
  for (const [index, line] of lines.entries()) {
    if (HEADING.test(line)) continue;
    const match = factIn(line);
    if (match && match[1]!.trim()) numbered.push({ n: numbered.length + 1, line: index });
  }
  return numbered;
}

/**
 * The body after a change: removed lines gone, blank runs folded, and a heading left with nothing under
 * it dropped — removing the last follow-up left an empty `## Follow-ups` in the profile for good.
 */
const tidy = (lines: readonly string[]) => {
  const kept = lines.filter((line) => line !== "\u0000");
  const emptied = kept.filter((line, index) => {
    if (!HEADING.test(line)) return true;
    const next = kept.slice(index + 1).find((after) => after.trim());
    return next !== undefined && !HEADING.test(next);
  });
  return `${emptied.join("\n").replace(/\n{3,}/g, "\n\n").trim()}\n`;
};

/**
 * Apply operations to one subject's body. Numbers refer to the facts before any of them ran, so a batch reads the
 * way the model wrote it; a number that names no fact, or a fact already changed in this batch, is
 * rejected rather than guessed at. An add whose text is already there is skipped as done.
 *
 * What an operation writes over a fact in doubt has none of its marks: the doubt was about the words it had.
 */
export function applyFacts(body: string, operations: readonly FactOperation[], provenance?: Stamp, subject = ""): ApplyResult {
  const lines = body.split("\n");
  const numbered = numberedLines(lines);
  const facts = factsOf(body);
  const existing = new Set(facts.map((fact) => fact.text.toLowerCase()));
  /** The facts this batch changes, each as it is to read: `null` for one removed. */
  const touched = new Map<number, FactLine | null>();
  const additions: { section: string; fact: FactLine }[] = [];
  const disagreeing: { fact: FactLine; against: number }[] = [];
  const result: ApplyResult = { body, applied: [], rejected: [] };
  const stamp = (operation: FactOperation, replaced?: Fact) => {
    const from = typeof provenance === "function" ? provenance(replaced, operation) : provenance;
    return from ? { ...(from.source ? { source: from.source } : {}), ...(from.older ? { older: from.older } : {}), readers: from.readers } : {};
  };

  for (const operation of operations) {
    if (operation.op === "add") {
      const text = oneLine(operation.text);
      if (!text) {
        result.rejected.push({ operation, reason: "an add with no text" });
        continue;
      }
      if (existing.has(text.toLowerCase())) continue;
      existing.add(text.toLowerCase());
      const fact: FactLine = { text, ...stamp(operation) };
      additions.push({ section: operation.section.trim() || DEFAULT_SECTION, fact });
      if (operation.against) disagreeing.push({ fact, against: operation.against });
      result.applied.push(operation);
      continue;
    }
    if (!facts[operation.n - 1]) {
      result.rejected.push({ operation, reason: `no fact ${operation.n}` });
      continue;
    }
    if (touched.has(operation.n)) {
      result.rejected.push({ operation, reason: `fact ${operation.n} was already changed in this batch` });
      continue;
    }
    const fact: FactLine | null = operation.op === "remove" ? null : { text: operation.text, ...stamp(operation, facts[operation.n - 1]) };
    touched.set(operation.n, fact);
    if (operation.op === "update" && operation.against && fact) disagreeing.push({ fact, against: operation.against });
    result.applied.push(operation);
  }

  // Marked last, when every fact this batch changes is known: words it rewrites or drops are not disagreed with any more.
  const taken = new Set(facts.flatMap((fact) => fact.doubts ?? []));
  const marked = new Map<number, FactLine>();
  for (const { fact, against } of disagreeing) {
    const kept = marked.get(against) ?? facts[against - 1];
    if (!kept || touched.has(against) || !readTogether(subject, fact, kept)) continue;
    const mark = markFor(fact.text, kept.text, taken);
    taken.add(mark);
    fact.doubts = [mark];
    marked.set(against, { ...kept, doubts: [...(kept.doubts ?? []), mark] });
  }

  for (const [n, fact] of [...touched, ...marked]) lines[numbered[n - 1]!.line] = fact ? renderFact(fact) : "\u0000";
  let out = lines.filter((line) => line !== "\u0000");
  for (const section of new Set(additions.map((added) => added.section))) {
    out = insertUnder(out, section, additions.filter((added) => added.section === section).map((added) => renderFact(added.fact)));
  }
  result.body = tidy(out);
  return result;
}

/**
 * Replace facts by number, or drop them (`null`), each with its own source and readers — what
 * consolidation does, where one batch joins facts that came from different conversations. Every line
 * that is not one of these facts, prose a person wrote included, stays where it was.
 */
export function rewriteFacts(body: string, changes: ReadonlyMap<number, FactLine | null>): string {
  const lines = body.split("\n");
  for (const { n, line } of numberedLines(lines)) {
    if (!changes.has(n)) continue;
    const fact = changes.get(n);
    lines[line] = fact ? renderFact(fact) : "\u0000";
  }
  return tidy(lines);
}

/** One subject's file without the marks whose other half is gone, its fact removed, reworded or no longer read by the same people. */
export function withoutLoneMarks(subject: string, text: string): string {
  const { front, body } = readProfile(text);
  const facts = factsOf(body);
  const settled = facts.flatMap((fact): [number, FactLine][] => {
    if (!fact.doubts) return [];
    const others = inDoubtWith(subject, fact, facts);
    const { doubts, ...rest } = fact;
    const left = doubts!.filter((mark) => others.some((other) => other.doubts!.includes(mark)));
    return left.length === doubts!.length ? [] : [[fact.n, left.length ? { ...rest, doubts: left } : rest]];
  });
  return settled.length ? writeProfile({ front, body: rewriteFacts(body, new Map(settled)) }) : text;
}

/** Every line that is not a fact, headings and a person's own prose, put through `rewrite`. */
export function rewriteProse(body: string, rewrite: (line: string) => string): string {
  return body.split("\n").map((line) => (factsOf(line).length ? line : rewrite(line))).join("\n");
}

/** Lines added at the end of a heading's facts, the heading created at the end when there is none. */
function insertUnder(lines: string[], section: string, added: string[]): string[] {
  const wanted = section.toLowerCase();
  const start = lines.findIndex((line) => HEADING.exec(line)?.[1]?.toLowerCase() === wanted);
  if (start === -1) {
    const trimmed = [...lines];
    while (trimmed.length && !trimmed[trimmed.length - 1]!.trim()) trimmed.pop();
    return [...trimmed, ...(trimmed.length ? [""] : []), `## ${section}`, ...added];
  }
  let end = start + 1;
  while (end < lines.length && !HEADING.test(lines[end]!)) end += 1;
  let last = end;
  while (last > start + 1 && !lines[last - 1]!.trim()) last -= 1;
  return [...lines.slice(0, last), ...added, ...lines.slice(last)];
}

/**
 * A body without the facts that came from any of these episodes, and what those said — what deleting a conversation
 * does to the profiles it fed.
 */
export function withoutSources(body: string, sources: ReadonlySet<string>): { body: string; removed: string[] } {
  const removed: string[] = [];
  const kept = body.split("\n").filter((line) => {
    const [fact] = factsOf(line);
    if (!fact || !sourcesOf(fact).some((id) => sources.has(id))) return true;
    removed.push(fact.text);
    return false;
  });
  return { body: kept.join("\n"), removed };
}
