// @ts-check
/**
 * The pages an address that leads nowhere may have meant.
 *
 * A link with a typo, a page that moved to another part of the manual, a word somebody typed after the name of the
 * site: each still has most of its words right. So the address is taken as words, and a page is as near as those words
 * are to its own.
 *
 * @typedef {{ href: string, label: string }} Page
 */

/** A word that is no nearer to another than this is a different word. */
const LEAST = 0.62;
/** What every address has, and says nothing about which page. */
const EVERYWHERE = new Set(['docs', 'html', 'index', 'www', 'page', 'nouride']);

/** The words that say something: a short one ("a", "to") is in half of all titles. @param {string} text */
const wordsOf = (text) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 2 && !EVERYWHERE.has(word));

/** How many letters are changed, added or left out between two words. @param {string} a @param {string} b */
function changes(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next.push(Math.min((row[j] ?? 0) + 1, (next[j - 1] ?? 0) + 1, (row[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1)));
    }
    row = next;
  }
  return row[b.length] ?? 0;
}

/** How alike two words are, from 0 to 1. One that begins the other is close, the more so the more of it there is. @param {string} a @param {string} b */
function alike(a, b) {
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  // With one of three letters changed it is another word: "api" is no "app".
  if (long.length < 4) return a === b ? 1 : 0;
  if (short.length >= 4 && long.startsWith(short)) return 0.6 + (0.4 * short.length) / long.length;
  const likeness = 1 - changes(a, b) / long.length;
  return likeness >= LEAST ? likeness : 0;
}

/** @param {string} path @returns {string} */
function readable(path) {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

/** The same address in another language of the site, which its first part says where it says one. @param {string} path @param {string} locale @param {readonly string[]} locales */
export function inLanguage(path, locale, locales) {
  const [first = '', ...rest] = path.slice(1).split('/');
  return `/${[locale, ...(locales.includes(first) ? rest : [first, ...rest])].join('/')}`;
}

/**
 * @param {string} path   The address asked for, without the site's name.
 * @param {readonly Page[]} pages
 * @param {number} [most]
 * @returns {Page[]}      The nearest first, and none where no word of it is any page's.
 */
export function nearest(path, pages, most = 3) {
  const asked = wordsOf(readable(path));
  /** @param {Page} page */
  const nearness = ({ href, label }) => {
    const slug = wordsOf(href);
    const name = wordsOf(label);
    // The last word of an address says the page, the ones before it where it stands: an address cut short there means
    // all that stands in it, before a page elsewhere that has the word in its name.
    return asked.reduce((sum, word, i) => {
      const best = Math.max(0, ...slug.map((own, at) => alike(word, own) * (at === slug.length - 1 ? 1 : 0.8)), ...name.map((own) => alike(word, own) * 0.75));
      return sum + best * (i === asked.length - 1 ? 1 : 0.4);
    }, 0);
  };
  return pages
    .map((page) => ({ page, near: nearness(page) }))
    .filter(({ near }) => near >= 0.5)
    .sort((a, b) => b.near - a.near)
    .slice(0, most)
    .map(({ page }) => page);
}
