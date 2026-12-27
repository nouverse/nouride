// @ts-check
/**
 * What the demos draw, as text: once at build time, so a page has its demo before any script runs, and again in the
 * browser whenever something in it changes. One way to write it, so the two are the same.
 *
 * Whatever a reader typed goes through `safe`.
 *
 * @typedef {{ press: string, label: string, tone?: 'yes' | 'no' }} Press  A button under a message, by the word its press is told by.
 */

/** @type {Readonly<Record<string, string>>} */
const HELD = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** @param {string} text */
export const safe = (text) => text.replace(/[&<>"']/g, (sign) => HELD[sign] ?? sign);

/** A mark with a backslash before it, which is only itself; `code`; **bold**; the end of a line. */
const MARKS = /\\([^\w\s])|`([^`]+)`|\*\*([^*]+)\*\*|\n/g;

/** Text as a chat app shows it: its marks, a fenced block, and its lines. @param {string} text */
export function rich(text) {
  /** @param {string} part */
  const marked = (part) =>
    safe(part.replace(/^\n+|\n+$/g, '')).replace(MARKS, (_, itself, code, bold) => itself ?? (code ? `<code>${code}</code>` : bold ? `<b>${bold}</b>` : '<br>'));
  return text
    .split(/```\n?([\s\S]*?)\n?```\n?/)
    .map((part, i) => (i % 2 ? `<pre>${safe(part)}</pre>` : marked(part)))
    .join('');
}

/** Text without a chat app's marks, on one line: for what reads it aloud. @param {string} text */
export const plain = (text) => text.replace(/[*`]|\\(?=[^\w\s])/g, '').replace(/\s+/g, ' ').trim();

/** One message of a chat with the buttons under it. @param {string} from  Who wrote it. @param {string} text @param {readonly Press[]} [buttons] */
export function message(from, text, buttons = []) {
  const under = buttons.map(({ press, label, tone }) => `<button type="button" class="demo-button" data-press="${press}"${tone ? ` data-tone="${tone}"` : ''}>${safe(label)}</button>`).join('');
  return `<li class="demo-msg"><b class="demo-from">${safe(from)}</b><div class="demo-said">${rich(text)}</div>${under ? `<div class="demo-press">${under}</div>` : ''}</li>`;
}

/** The reader's own message: on the other side, as in any chat, which a screen reader is told in a word. @param {{ you: string }} words @param {string} text */
export const mine = (words, text) => `<li class="demo-msg" data-mine><b class="sr-only">${safe(words.you)}</b><div class="demo-said">${rich(text)}</div></li>`;

/** Where a command may go over to the next line: between its words, and behind a slash in one. Not inside a flag, */
const PIECES = /(?<=\w\/)(?=\w)|(?=[ \n])|(?<=[ \n])/;
/** nor inside something short in quotes: a time, a schedule. */
const WHOLE = /("[^"\n]{1,20}")/;

/** @param {string} text */
const piecesOf = (text) => text.split(WHOLE).flatMap((part, i) => (i % 2 ? [part] : part.split(PIECES)));

/**
 * A command or a file with its button. A command breaks where a narrow screen has no room for it whole; a file keeps
 * its lines as they are, and is moved sideways, so the keyboard can stop on it.
 *
 * @param {string} text @param {{ copy: string }} words @param {string} [name] What the block is, where it is a file.
 */
export function codeBlock(text, words, name = '') {
  const button = `<button type="button" class="demo-copy" data-copy>${safe(words.copy)}</button>`;
  const code = name
    ? `<span class="demo-file">${safe(name)}</span><pre tabindex="0"><code data-code>${safe(text)}</code></pre>`
    : `<pre><code data-code>${piecesOf(text).map((piece) => (piece.trim() ? `<span>${safe(piece)}</span>` : piece)).join('')}</code></pre>`;
  return `<div class="demo-code">${button}${code}</div>`;
}
