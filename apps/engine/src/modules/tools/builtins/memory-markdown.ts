/**
 * The two ways a memory file is edited by hand or by a tool: add a block, or rewrite one heading.
 *
 * Moved here from `tools/builtins/memory.ts` when memory grew files outside the pack — a profile, a
 * topic — that are edited the same way as `MEMORY.md`. One implementation, so a heading matched in
 * one file is matched the same way in every other.
 *
 * Pure.
 */

/** A file's lines, whichever way they end: a `\r` left on one and its heading was no heading, so a section was written twice. */
const linesOf = (text: string) => text.split(/\r?\n/);

/** `text` with the line ends `source` has, so an edit of a Windows file does not leave it half one way and half the other. */
const endedAs = (source: string, text: string) => (source.includes("\r\n") ? text.replace(/\r?\n/g, "\r\n") : text);

/** `content` as a new block at the end. */
export function appendBlock(existing: string, content: string): string {
  return endedAs(existing, existing.trimEnd() ? `${existing.trimEnd()}\n\n${content.trim()}\n` : `${content.trim()}\n`);
}

/** A heading line's depth and text, or null when the line is not one. */
function headingOf(line: string): { depth: number; text: string } | null {
  const match = /^(#{1,6})\s+(.*)$/.exec(line);
  return match ? { depth: match[1]?.length ?? 0, text: match[2]?.trim() ?? "" } : null;
}

/** A code fence's line: its run of marks, and what follows it. */
const FENCE = /^[ \t]*(`{3,}|~{3,})(.*)$/;

/**
 * Each line's heading, or null. A line in a fenced code block is none: `# stop the old one` in a shell block ended its
 * section there, and a replace left the old commands behind. A block is closed by a run as long or longer of its own
 * mark. One never closed is no block: read as running to the end, replacing its section took every section behind it.
 */
function headingsOf(lines: readonly string[]): ReturnType<typeof headingOf>[] {
  const fences = lines.map((line) => FENCE.exec(line));
  const headings = lines.map(headingOf);
  /** The shortest run of each mark found to have no closing line: none as long or longer has one either. */
  const unclosed: Record<string, number> = {};
  for (let at = 0; at < lines.length; at++) {
    const [, marks, rest = ""] = fences[at] ?? [];
    // Backticks after a run of backticks are code within a line, not a block's start.
    if (!marks || (marks.startsWith("`") && rest.includes("`")) || marks.length >= (unclosed[marks[0]!] ?? Infinity)) continue;
    let end = at + 1;
    // From the line after, not from the top: a file of many blocks is otherwise read once for each.
    while (end < lines.length && !(fences[end]?.[1]!.startsWith(marks) && !fences[end]![2]!.trim())) end++;
    if (end === lines.length) {
      unclosed[marks[0]!] = marks.length;
      continue;
    }
    headings.fill(null, at, end + 1);
    at = end;
  }
  return headings;
}

/** A section name as it is matched: without its `#`s, case ignored. */
const wantedOf = (section: string) => section.replace(/^#+\s*/, "").trim().toLowerCase();

/** The heading `content` opens with — `Hardware` for a section sent whole as `## Hardware\n…` — or null. */
export function leadingHeading(content: string): string | null {
  return headingOf(linesOf(content.trim())[0] ?? "")?.text || null;
}

/** Whether `source` has a heading reading `section`, matched the way `replaceSection` matches it. */
export function hasSection(source: string, section: string): boolean {
  const wanted = wantedOf(section);
  return headingsOf(linesOf(source)).some((heading) => heading?.text.toLowerCase() === wanted);
}

/**
 * Replace a heading's body, up to the next heading at the same or shallower depth. Null when no
 * heading matches.
 *
 * "Same or shallower" is what makes nested content behave: rewriting `## Preferences` should take its
 * `###` subsections with it, but must stop at the next `##`.
 *
 * `content` may open with the section's own heading, and usually does — a model sends a section
 * whole. That heading replaces the old one (a rename, when its text differs) rather than landing
 * under it. It used to land under it: `## Hardware` sent with its heading read back as two, the next
 * replace rewrote only the first and empty one, and every older version stayed in the file below
 * its own copy of the heading. On a live agent that was one checkpoint four times and three
 * different answers to one question, all of it in every prompt.
 */
export function replaceSection(source: string, section: string, content: string): string | null {
  const lines = linesOf(source);
  const wanted = wantedOf(section);

  let startIndex = -1;
  let depth = 0;

  const headings = headingsOf(lines);
  for (const [index, heading] of headings.entries()) {
    if (heading?.text.toLowerCase() === wanted) {
      startIndex = index;
      depth = heading.depth;
      break;
    }
  }

  if (startIndex === -1) return null;

  let endIndex = lines.length;
  for (let index = startIndex + 1; index < lines.length; index++) {
    const heading = headings[index];
    if (heading && heading.depth <= depth) {
      endIndex = index;
      break;
    }
  }

  // A deeper heading first is a subsection of this one, and stays content.
  const [first = "", ...rest] = linesOf(content.trim());
  const lead = headingOf(first);
  const own = lead !== null && lead.depth <= depth;
  const heading = own ? `${"#".repeat(depth)} ${lead.text}` : (lines[startIndex] ?? `${"#".repeat(depth)} ${section}`);
  const body = own ? rest.join("\n").trim() : content.trim();
  const before = lines.slice(0, startIndex);
  const after = lines.slice(endIndex);

  // Joined as one kind first, or the body's own `\r\n` would hide its blank lines from the collapse.
  return endedAs(source, [...before, heading, "", linesOf(body).join("\n"), "", ...after].join("\n").replace(/\n{3,}/g, "\n\n"));
}
