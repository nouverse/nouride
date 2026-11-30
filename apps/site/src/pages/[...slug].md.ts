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
  const text = [`# ${page.data.title}`, ...(page.data.description ? [`> ${page.data.description}`] : []), body].join('\n\n');
  // A link to another page is written from the site's root: with the site's address, it leads somewhere from a file.
  return new Response(`${text.replaceAll('](/', `](${SITE_URL}/`)}\n`, { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
};
