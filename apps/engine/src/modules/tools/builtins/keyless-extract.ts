/**
 * Turning a keyless source's answer into results, and telling when that answer is not about the
 * question at all.
 */

import { oneLine } from "@nouride/shared";
import { decodeEntities } from "@/commons/entities.ts";
import type { SearchResult } from "@/modules/tools/builtins/search-backends.ts";
import { DEFAULT_SEARCH_INTENT, type KeylessProvider, type SearchIntent } from "@/modules/tools/builtins/keyless-types.ts";

/**
 * Pull results out of a page, or out of a JSON answer for the sources that have one.
 *
 * Deliberately loose: each source finds its result links and what stands behind them, and gives up on
 * anything it does not recognise rather than trying to model the document. A layout change should
 * cost results, never an exception — and so should a JSON source answering HTML (a rate-limit page,
 * a captcha).
 */
export function extractResults(
  body: string,
  provider: KeylessProvider,
  intent: SearchIntent = DEFAULT_SEARCH_INTENT,
): SearchResult[] {
  const results = provider.parse
    ? parseJson(body, (json) => provider.parse!(json, intent))
    : (provider.parseText?.(body, intent) ?? []);
  const kept = provider.keep ? results.filter((r) => provider.keep!(r.url)) : results;
  return kept
    .map((r) => ({ title: oneLine(r.title), url: r.url, snippet: oneLine(r.snippet) }))
    .filter((r) => r.title && /^https?:\/\//.test(r.url))
    .slice(0, provider.maxResults ?? Number.POSITIVE_INFINITY);
}

function parseJson(body: string, parse: (body: unknown) => SearchResult[]): SearchResult[] {
  try {
    return parse(JSON.parse(body));
  } catch {
    return [];
  }
}

/** One element of a page or a feed: its start tag, what stands in it, and where. */
export interface Piece {
  tag: string;
  inner: string;
  at: number;
}

/**
 * Each `<name …>…</name>` of a page or a feed, from the first to the last. In one pass: the first that is not closed ends
 * them, since nothing behind it is closed either, and looking for that again from each cost a second on a broken page.
 */
export function pieces(text: string, name: string): Piece[] {
  const open = new RegExp(`<${name}(?=[\\s/>])[^<>]*>`, "gi");
  const close = new RegExp(`</${name}\\s*>`, "gi");
  const found: Piece[] = [];
  for (let begins = open.exec(text); begins; begins = open.exec(text)) {
    close.lastIndex = open.lastIndex;
    const ends = close.exec(text);
    if (!ends) break;
    found.push({ tag: begins[0], inner: text.slice(open.lastIndex, ends.index), at: begins.index });
    open.lastIndex = close.lastIndex;
  }
  return found;
}

/** An attribute of a start tag as it is meant, however it is quoted; empty where the tag has none of that name. */
export function attribute(tag: string, name: string): string {
  const found = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i").exec(tag);
  return decodeEntities(found?.[1] ?? found?.[2] ?? found?.[3] ?? "");
}

/** A result page's links with what it says of each, which stands behind its own link and before the next. */
export function linkedResults(links: readonly Piece[], said: readonly Piece[]): SearchResult[] {
  let at = 0;
  return links.map((link, index) => {
    while (at < said.length && said[at]!.at < link.at) at += 1;
    const own = said[at];
    const next = links[index + 1]?.at ?? Number.POSITIVE_INFINITY;
    return { title: stripTags(link.inner), url: decodeRedirect(attribute(link.tag, "href")), snippet: own && own.at < next ? stripTags(own.inner) : "" };
  });
}

/**
 * The words of a piece of markup, on one line. Of markup alone, and once: done again to the words, "The <dialog> element"
 * lost the word it was about.
 */
export function stripTags(html: string): string {
  return oneLine(decodeEntities(html.replace(/<!\[CDATA\[|\]\]>/g, "").replace(/<[^<>]*>/g, "")));
}

/**
 * Unwrap the interstitial some engines wrap results in.
 *
 * `//duckduckgo.com/l/?uddg=<encoded>` is a redirect, and handing the model that URL means the next
 * `web_fetch` reads a tracker instead of the page it asked for.
 */
function decodeRedirect(href: string): string {
  const match = /[?&](?:uddg|u|url)=([^&]+)/.exec(href);
  if (match?.[1]) {
    try {
      const decoded = decodeURIComponent(match[1]);
      if (/^https?:/.test(decoded)) return decoded;
    } catch {
      // Fall through to the raw href: a link we cannot decode is better than no link.
    }
  }
  return href.startsWith("//") ? `https:${href}` : href;
}

/**
 * Whether an engine answered with someone else's results: several of them (`minimum`, lower for a
 * source capped below it), and not one mentioning
 * any word of the query (three letters or more) in its title, snippet or URL.
 *
 * Because an engine that has decided we are a bot does not always refuse. Bing, probed on
 * 2026-10-06, answered "AbortController fetch timeout" with Windows forum threads and Zhihu posts —
 * a 200, well-formed, nothing to do with the question, and the same with a browser user agent.
 *
 * Judged on the whole answer, never per result: a query in Indonesian answered by an English page is
 * a good result with no word in common, and dropping those one by one would cost real answers. A
 * poisoned answer has *none*, which a real one practically never does.
 */
export function looksPoisoned(hits: SearchResult[], query: string, minimum = 3): boolean {
  if (hits.length < minimum) return false;
  const words = query
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
  if (words.length === 0) return false;
  return !hits.some((hit) => {
    let haystack = `${hit.title} ${hit.snippet} ${hit.url}`.toLowerCase();
    try {
      haystack += ` ${decodeURIComponent(hit.url).toLowerCase()}`;
    } catch {
      // A URL that does not decode is checked as it is.
    }
    return words.some((w) => haystack.includes(w));
  });
}

/** Words every page has, which would make anything look relevant. */
const STOPWORDS = new Set(["the", "and", "for", "with", "how", "what", "why", "yang", "dan", "untuk", "dengan", "ini", "itu", "apa", "cara"]);
