// @ts-check
/**
 * What the demos draw, as text: once at build time, so a page has its demo before any script runs, and again in the
 * browser whenever something in it changes. One way to write it, so the two are the same.
 *
 * Whatever a reader typed goes through `safe`.
 */

/** @type {Readonly<Record<string, string>>} */
const HELD = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** @param {string} text */
export const safe = (text) => text.replace(/[&<>"']/g, (sign) => HELD[sign] ?? sign);

/** Text as a chat app shows it: **bold**, `code`, a fenced block, and its lines. @param {string} text */
export function rich(text) {
  return text
    .split(/```\n?([\s\S]*?)\n?```\n?/)
    .map((part, i) =>
      i % 2
        ? `<pre>${safe(part)}</pre>`
        : safe(part)
            .replace(/`([^`]+)`/g, '<code>$1</code>')
            .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
            .replace(/^\n+|\n+$/g, '')
            .replace(/\n/g, '<br>'),
    )
    .join('');
}

/** Where a command may go over to the next line: between its words, and behind a slash in one. Not inside a flag. */
const PIECES = /(?<=\w\/)(?=\w)|(?=[ \n])|(?<=[ \n])/;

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
    : `<pre><code data-code>${text.split(PIECES).map((piece) => (piece.trim() ? `<span>${safe(piece)}</span>` : piece)).join('')}</code></pre>`;
  return `<div class="demo-code">${button}${code}</div>`;
}
