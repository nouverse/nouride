/**
 * Outbound text shaping, shared by every platform.
 *
 * Lives on its own because both Discord and Telegram need it: having the Discord gateway import
 * from the Telegram one made one adapter depend on another for no reason, which is exactly the
 * coupling the adapter boundary exists to prevent.
 */

import { splitsCharacter } from "@nouride/shared";
import { FENCE, startsTable } from "./markdown.ts";

/**
 * Whether a message's text is sent at all: when there is something to say, or nothing else to send.
 *
 * `chunk("")` answers `["(empty response)"]` so a reply that produced no text still says something. A message carrying
 * a file is not that reply — `send` sends `text: ""` because the caption rides on the attachment — and before
 * this every file arrived behind a line of that placeholder. One rule for every adapter, so none drifts from the rest.
 */
export function sendsText(msg: { text: string; attachments?: readonly unknown[] }): boolean {
  return msg.text.trim() !== "" || (msg.attachments?.length ?? 0) === 0;
}

/**
 * A message's links written into its text, a line each under it (`OutboundMessage.links`): how a platform that draws
 * no buttons carries them, and how one that does carries a link it would not draw as a button.
 */
export function withLinkLines(text: string, links: readonly { label: string; url: string }[] | undefined): string {
  if (!links?.length) return text;
  const lines = links.map((link) => `${link.label}: ${link.url}`).join("\n");
  return text.trim() ? `${text}\n\n${lines}` : lines;
}

/**
 * Split on paragraph, then line, then a hard character boundary.
 *
 * Cutting mid-word is avoidable and looks broken; cutting mid-code-block is worse. Trying
 * the natural boundaries first keeps most splits invisible. The `limit * 0.5` guard stops a
 * single long line from producing a tiny fragment followed by a full one.
 *
 * A cut inside a fenced block closes it and reopens it in the next part. Without that, part one ends
 * with an unterminated ``` — every platform renders the rest of that message as code, and on Telegram,
 * where the text is converted to HTML, an unclosed `<pre>` is a malformed document the API rejects
 * outright. The message that most needs splitting is the one with a long code block in it, so this is
 * the common case rather than the edge one.
 *
 * A cut between a table's rows writes the table's head again in the next part. Without it those rows were
 * no table any more: the second message of a long one was a wall of pipes, with nothing to say what a
 * number was.
 *
 * `measure` is the length the platform counts — the source's own by default; see `chunkRendered`.
 */
export function chunk(text: string, limit: number, measure: (part: string) => number = (part) => part.length): string[] {
  let remaining = wholeCharacters(text);
  if (measure(remaining) <= limit) return [remaining || "(empty response)"];

  const parts: string[] = [];
  let open: Open | null = null;

  while (remaining.length > 0) {
    const part = nextPart(remaining, open, limit, measure);
    parts.push(part.text);
    ({ remaining, open } = whatIsLeft(remaining.slice(part.at), part.open));
  }

  return parts;
}

/** What a cut leaves open: the lines the next part begins with, and the line this one is closed by, if it needs one. */
interface Open {
  again: string;
  closing: string;
}

/** One part: what is sent, how much of the remaining text it took, and what it leaves open. */
interface Part {
  text: string;
  at: number;
  open: Open | null;
}

/**
 * What goes into the parts after a cut. Prose loses the blanks it was cut at; a listing loses its line break alone, since
 * its next line may be set in, and the line that would only close it goes, or a part of its own would hold nothing.
 */
function whatIsLeft(rest: string, open: Open | null): { remaining: string; open: Open | null } {
  if (!open) return { remaining: rest.trimStart(), open };
  const remaining = rest.replace(/^ /, "").replace(/^(?:[ \t]*\n)+/, "");
  const [line = ""] = remaining.split("\n", 1);
  if (open.closing && line.trim() === open.closing) return { remaining: remaining.slice(line.length).trimStart(), open: null };
  return { remaining, open };
}

/** How many times a part may be re-cut before it is sent as-is and left to the platform. */
const MAX_REFITS = 6;

/**
 * The longest part that fits as the platform measures it. One that overflows is cut again against a budget
 * scaled by how far it overflowed, and what that leaves stays in the text for the next part. Re-cutting a part
 * on its own sent its overflow as a message of its own: a long answer went out as a full part, a few words,
 * a full part, a few words — eleven messages where six held it, each paced a second behind the last.
 */
function nextPart(remaining: string, begun: Open | null, limit: number, measure: (part: string) => number): Part {
  let budget = limit;
  for (let refits = 0; ; refits += 1) {
    const part = cutAt(remaining, begun, budget);
    const size = measure(part.text);
    // Out of retries, or already as small as a cut can make it: send it and let the log carry the
    // rejection. Truncating here would lose words silently, which is worse than a visible failure.
    if (size <= limit || refits >= MAX_REFITS || part.at <= 1) return part;
    budget = Math.max(1, Math.min(budget - 1, Math.floor((part.text.length * limit) / size) - 1));
  }
}

/** The part a source budget of `budget` characters cuts from the front of `remaining`. */
function cutAt(remaining: string, begun: Open | null, budget: number): Part {
  const prefix = begun ? `${begun.again}\n` : "";
  let at = aboveHead(remaining, cutPoint(remaining, budget - prefix.length));
  let open = leftOpen(prefix + remaining.slice(0, at), remaining.slice(at));

  if (open?.closing) {
    // The closing fence is text the platform measures too, so it comes out of the budget rather
    // than being appended past it. A part cut inside a block used to come back `limit + 4`
    // characters long and be rejected outright — and the message that most needs splitting is
    // exactly the one with a long code block in it. Only a cut that actually lands inside a block
    // pays for the second pass.
    at = cutPoint(remaining, budget - prefix.length - open.closing.length - 1);
    open = leftOpen(prefix + remaining.slice(0, at), remaining.slice(at));
  }

  const piece = prefix + remaining.slice(0, at).trimEnd();
  return { text: open?.closing ? `${piece}\n${open.closing}` : piece, at, open };
}

/**
 * Where to cut: paragraph, then line, then word, then the budget itself.
 *
 * Never zero. A budget smaller than the fence bookkeeping would otherwise cut nothing, and the
 * caller's loop would never consume its input.
 */
function cutPoint(text: string, budget: number): number {
  if (text.length <= budget) return text.length;
  const window = text.slice(0, Math.max(1, budget));
  // In that order, each only in the second half of the window. This was the latest of the three, so any space after
  // a paragraph break won, and a reply was cut mid-sentence with its paragraph break a few hundred characters back —
  // and `\n\n` could never be chosen at all, since the `\n` inside it is always later (the 0.7.11 mutation sweep).
  for (const boundary of ["\n\n", "\n", " "]) {
    const cut = window.lastIndexOf(boundary);
    if (cut > budget * 0.5) return cut;
  }
  const hard = Math.max(1, budget);
  // Between the halves of an emoji it goes before it, or after one that is all there is room for.
  return !splitsCharacter(text, hard) ? hard : hard > 1 ? hard - 1 : 2;
}

/**
 * What is handed to a platform, with no half of a character in any of its texts: one that takes whole characters alone
 * refuses the message for it, and the message is lost. What is not text, a file above all, is left as it is.
 */
export function wholeCharacters<T>(sent: T): T {
  if (typeof sent === "string") return sent.toWellFormed() as T;
  if (Array.isArray(sent)) return sent.map(wholeCharacters) as T;
  if (sent === null || typeof sent !== "object" || Object.getPrototypeOf(sent) !== Object.prototype) return sent;
  return Object.fromEntries(Object.entries(sent).map(([name, value]) => [name, wholeCharacters(value)])) as T;
}

/** A cut right under a table's head goes above it: at the foot of a part, a head says nothing of the rows in the next one. */
function aboveHead(text: string, at: number): number {
  if (text[at] !== "\n") return at;
  const next = text.slice(at + 1).split("\n", 1)[0] as string;
  const last = text.lastIndexOf("\n", at - 1);
  if (last > 0 && startsTable(text.slice(last + 1, at), next)) return last;
  const first = last > 0 ? text.lastIndexOf("\n", last - 1) : -1;
  return first > 0 && next.includes("|") && startsTable(text.slice(first + 1, last), text.slice(last + 1, at)) ? first : at;
}

/**
 * Chunk against the length the platform actually counts, not the markdown it came from.
 *
 * `chunk` budgets the source, and every renderer here makes the text *longer* than the source:
 * `flattenTable` turns one grid row into a labelled record, and Telegram's HTML wraps a tag around
 * every mark. A 4091-character part rendered to 4127 characters of plain text and 4719 of HTML;
 * Telegram rejected both with `message is too long`, the buffered retry failed the same way, and the
 * reply — correctly written, correctly split — was dropped and never arrived.
 *
 * So the budget is the one the platform enforces. Chunking still happens on markdown, because that is
 * the only place a cut can land on a boundary rather than inside a tag; what changes is that a part
 * whose *rendered* form overflows is re-cut against a source budget scaled by how far it overflowed
 * (`nextPart`). Ordinary expansion converges in one pass, and the retries are bounded either way.
 */
export function chunkRendered(
  text: string,
  limit: number,
  render: (part: string) => string,
): string[] {
  return chunk(text, limit, (part) => render(part).length);
}

/** The longest lines written again at the top of a part: a head longer than this would be most of every part. */
const LONGEST_AGAIN = 500;

/**
 * What stands open at the end of this text, `rest` being what follows it: a fenced block that is not closed, or a table
 * whose next row comes next.
 */
function leftOpen(text: string, rest: string): Open | null {
  const lines = text.split("\n");
  let fence: { again: string; closing: string } | null = null;
  let table: string | null = null;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] as string;
    if (fence) {
      if (line.trimStart().startsWith(fence.closing)) fence = null;
      continue;
    }
    const opening = FENCE.exec(line);
    if (opening) {
      fence = { again: line.trim().length > LONGEST_AGAIN ? (opening[1] as string) : line.trim(), closing: opening[1] as string };
      table = null;
    } else if (table !== null && line.includes("|")) {
      continue;
    } else if (startsTable(line, lines[i + 1])) {
      table = `${line}\n${lines[i + 1] as string}`;
      i += 1;
    } else table = null;
  }
  if (fence) return fence;
  return table !== null && table.length <= LONGEST_AGAIN && /^\n[^\n|]*\|/.test(rest) ? { again: table, closing: "" } : null;
}
