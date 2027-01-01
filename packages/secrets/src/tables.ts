/**
 * The passwords and keys in a text's tables: a cell in a column that is called one (`| User | Password |`), or after one in
 * its row (`| Password | … |`). No pattern finds the first, since what names it is lines away.
 *
 * One pass over the lines. A line of dashes under a line of bars makes that one the head of a table, up to the next line
 * without a bar.
 */

import { namesPassword, namesSecret } from "./labelled.ts";
import { passwordAlone, plausibleAmongWords } from "./plausible.ts";

interface Cell {
  start: number;
  end: number;
  said: string;
}

const AROUND = /[\s*_`"']/;

/** The cells of one line, each without the blanks and the marks around what it says. */
function cellsOf(line: string, at: number): Cell[] {
  const cells: Cell[] = [];
  for (let from = 0; from <= line.length; ) {
    let bar = line.indexOf("|", from);
    // A bar that is escaped is one of the cell's own.
    while (bar > 0 && line[bar - 1] === "\\") bar = line.indexOf("|", bar + 1);
    if (bar === -1) bar = line.length;
    let [start, end] = [from, bar];
    while (start < end && AROUND.test(line[start]!)) start += 1;
    while (end > start && AROUND.test(line[end - 1]!)) end -= 1;
    cells.push({ start: at + start, end: at + end, said: line.slice(start, end) });
    from = bar + 1;
  }
  return cells;
}

const underHead = (line = ""): boolean => line.includes("--") && /^[\s|:+-]+$/.test(line);

/** What a column is called for. Read with its head and kept: a title as long as a page would be gone over again for every row. */
const holds = ({ said }: Cell): "password" | "secret" | null => (namesPassword(said) ? "password" : namesSecret(said) ? "secret" : null);

/** Where each secret stands that a table names. */
export function secretsInTables(text: string): { start: number; end: number }[] {
  if (!text.includes("|")) return [];
  const found: { start: number; end: number }[] = [];
  const lines = text.split("\n");
  let head: ReturnType<typeof holds>[] | null = null;
  let at = 0;
  for (const [n, line] of lines.entries()) {
    const cells = line.includes("|") ? cellsOf(line, at) : null;
    at += line.length + 1;
    if (underHead(line)) continue;
    if (!cells) head = null;
    else if (underHead(lines[n + 1])) head = cells.map(holds);
    else {
      for (const [column, { start, end, said }] of cells.entries()) {
        if (!said || /\s/.test(said)) continue;
        const under = head?.[column] ?? null;
        // A line of a program has bars as well, and is no row for that.
        const before = (head || line.trimStart().startsWith("|")) && cells[column - 1]?.said || "";
        // A word too, in a column of passwords. Beside the word for one it may as well say what kind of field that is.
        if (under === "password" ? passwordAlone(said) : (under === "secret" || namesSecret(before)) && plausibleAmongWords(said)) found.push({ start, end });
      }
    }
  }
  return found;
}
