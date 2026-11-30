/**
 * The way from a page to the same thing as plain text, in words, and where that text is.
 *
 * An agent sent to a page gets the page: HTML, a sidebar, tabs. Nothing on it said the manual is also kept as plain
 * Markdown, so only a reader that already knew to ask for `/llms.txt` found it. The line is in the page's own text,
 * where a reader that turns a page into text for a model keeps it, and says what the file is so the model knows why
 * to follow it.
 */

/** The manual's index for a model (`llms.mjs`). */
export const INDEX_PATH = '/llms.txt';

/** A page of the manual as Markdown (`pages/[...slug].md.ts`); nothing for a page that is not one of the manual's. */
export function markdownPath(id) {
  return /^[a-z]{2}\/docs\//.test(id) ? `/${id}.md` : undefined;
}

export const agentCopy = {
  en: {
    view: 'View as agent',
    page: ': this page as plain Markdown, for an AI agent to read.',
    site: ': this site and its manual as plain Markdown, for an AI agent to read.',
    all: 'The whole manual:',
  },
  id: {
    view: 'Lihat sebagai agent',
    page: ': halaman ini sebagai Markdown polos, untuk dibaca agent AI.',
    site: ': situs ini dan panduannya sebagai Markdown polos, untuk dibaca agent AI.',
    all: 'Seluruh panduan:',
  },
};
