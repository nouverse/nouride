// @ts-check
/**
 * Where the manual's demos stand: one to a page, right under the heading of the text it explains.
 *
 * The page itself knows nothing of it. A demo is put in where the page is drawn (`components/DocsContent.astro`), so the
 * page's own text stays what a reader without a script, the search and a model reading its Markdown get, and nothing
 * has to be taken out again for them. What is held instead is that the place is there: a heading reworded in one
 * language stops the build, with the page and the place named.
 *
 * @typedef {'en' | 'id'} Locale
 * @typedef {'install' | 'approvals' | 'missions' | 'automations' | 'agents'} DemoName
 * @typedef {{ demo: DemoName, under: Record<Locale, string> } | { demo: DemoName, before: string }} Place  Under a heading, by its id in each language, or before the first of an element.
 */

/** @type {Readonly<Record<string, Place>>} */
export const PLACES = {
  'docs/start/install': { demo: 'install', before: 'starlight-tabs' },
  'docs/manual/approvals': { demo: 'approvals', under: { en: 'answering', id: 'menjawab' } },
  'docs/manual/missions': { demo: 'missions', under: { en: 'starting-one', id: 'memulai' } },
  'docs/manual/schedule': { demo: 'automations', under: { en: 'creating-one', id: 'membuatnya' } },
  'docs/architecture/agents': { demo: 'agents', under: { en: 'what-each-file-is-for', id: 'untuk-apa-tiap-file' } },
};

/** The place on a page, by the page's id (`en/docs/start/install`). @param {string} id @returns {Place | null} */
export const placeOf = (id) => PLACES[id.replace(/^(en|id)\//, '')] ?? null;

/** A page's address up to its demo, for a link from outside the manual. @param {string} page @param {Locale} locale */
export function toDemo(page, locale) {
  const place = PLACES[page];
  if (!place) throw new Error(`There is no demo on ${page}.`);
  return `/${locale}/${page}/${'under' in place ? `#${place.under[locale]}` : ''}`;
}

/**
 * The manual's sidebar with each page that has something to try marked, in the word that stands on the demo itself.
 *
 * @template {{ slug: string }} Item
 * @param {readonly { items: readonly Item[] }[]} sidebar @param {Record<Locale, { try: string }>} words
 */
export const markDemos = (sidebar, { en, id }) =>
  sidebar.map((group) => ({ ...group, items: group.items.map((item) => (PLACES[item.slug] ? { ...item, badge: { text: { en: en.try, id: id.try }, class: 'has-demo' } } : item)) }));

/**
 * A page's HTML up to the place, and from it on.
 *
 * @param {string} html @param {Place} place @param {Locale} locale @returns {[string, string]}
 */
export function around(html, place, locale) {
  const what = 'before' in place ? `<${place.before}` : `id="${place.under[locale]}"`;
  const [found, ...more] = 'before' in place ? [html.indexOf(what)] : [...html.matchAll(new RegExp(`<h[2-4] ${what}>`, 'g'))].map((heading) => heading.index);
  if (found === undefined || found < 0 || more.length) throw new Error(`The ${place.demo} demo has no place on its page in "${locale}": ${more.length ? 'more than one' : 'no'} ${what} there.`);
  // A heading ends with the link to itself, which is outside it.
  const link = '</a></div>';
  const at = 'before' in place ? found : html.indexOf(link, found) + link.length;
  return [html.slice(0, at), html.slice(at)];
}
