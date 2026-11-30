/**
 * Every page of the manual as plain Markdown, at its own address with `.md` in place of the last `/`.
 *
 * A page is HTML around its text: a sidebar, a search box, and tabs whose panels are hidden until pressed. What reads
 * it for a model strips some of that and not always the right part: a reader that drops hidden elements gave the
 * install page with its Linux tab alone. This is the page with nothing to strip, written at build time, in both
 * languages: `/llms.txt` lists the pages by these addresses.
 *
 * The text is made by the function `starlight-llms-txt` makes `/llms-full.txt` with, so a page reads the same here
 * as there: tabs as a list under their names, code with its language, asides kept. The package exports its plugin
 * alone, so the function is imported by its file, which is why the package's version is pinned exactly: a new
 * version that moves the file stops the build here, by name.
 */

import type { APIRoute, GetStaticPaths, InferGetStaticPropsType } from 'astro';
import { getCollection } from 'astro:content';
import { entryToSimpleMarkdown } from '../../node_modules/starlight-llms-txt/entryToSimpleMarkdown';
import { SITE_URL } from '../consts.mjs';

export const prerender = true;

export const getStaticPaths = (async () => {
  const pages = await getCollection('docs', (page) => !page.data.draft);
  return pages.map((page) => ({ params: { slug: page.id }, props: { page } }));
}) satisfies GetStaticPaths;

type Props = InferGetStaticPropsType<typeof getStaticPaths>;

export const GET: APIRoute<Props> = async (context) => {
  const { page } = context.props;
  const body = await entryToSimpleMarkdown(page, context, false);
  const text = [`# ${page.data.title}`, ...(page.data.description ? [`> ${page.data.description}`] : []), body, INDEX].join('\n\n');
  return new Response(`${linked(text)}\n`, { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
};

/** Each file's last line: a reader handed one page finds the rest from it. */
const INDEX = `---\n\nEvery page of this manual, by name: ${SITE_URL}/llms.txt`;

/** A link to another page of the manual, with the part of the page it names: `…/docs/start/install/#docker`. */
const TO_A_PAGE = new RegExp(`\\]\\((${SITE_URL}/[a-z]{2}/docs/[^)#\\s]+?)/(#[^)\\s]*)?\\)`, 'g');

/**
 * The page's links, made to lead somewhere from a file. One written from the site's root gets the site's address,
 * and one to another page of the manual goes to that page's Markdown: a reader that came for text stays in text,
 * where following a link to the page itself brought back the sidebar and the tabs this file is here to spare it.
 */
function linked(text: string): string {
  return text.replaceAll('](/', `](${SITE_URL}/`).replace(TO_A_PAGE, (_link, page: string, part = '') => `](${page}.md${part})`);
}
