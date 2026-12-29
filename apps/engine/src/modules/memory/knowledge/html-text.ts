/**
 * A web page's words, its headings kept as Markdown's so they still cut the sections.
 *
 * In one pass over the page, from tag to tag: a file kept for reference may be 50 MB, and nothing else is done while it
 * is read. Taken out by one pattern after another, a page of 32,000 blanks or of tags nobody closed took over a second.
 */

import { oneLine } from "@nouride/shared";
import { decodeEntities } from "@/commons/entities.ts";

/** What stands in these is no text of the page. Each with where it ends. */
const LEFT_OUT = new Map(["script", "style", "noscript", "template"].map((name) => [name, new RegExp(`</${name}`, "gi")]));
/** A line ends where one of these begins or ends. */
const LINES = new Set(["br", "/p", "/div", "/li", "/tr", "/pre", "/section", "/article", "/blockquote", "/ul", "/ol", "/table", "/dt", "/dd", "/figcaption"]);
/** Longer than any title: the heading was never closed, and what was taken for it is the page. */
const LONGEST_HEADING = 1_000;

export function htmlText(html: string): string {
  let text = "";
  let last = "";
  let heading: { level: number; words: string } | null = null;
  const say = (words: string): void => {
    if (!words) return;
    last = words[words.length - 1] as string;
    if (heading) heading.words += words;
    else text += words;
  };
  const endHeading = (): void => {
    if (!heading) return;
    const { level, words } = heading;
    heading = null;
    if (words.length > LONGEST_HEADING) say(words);
    else if (words.trim()) say(`\n\n${"#".repeat(level)} ${oneLine(words)}\n\n`);
  };

  let at = 0;
  while (at < html.length) {
    const lt = html.indexOf("<", at);
    const tag = lt < 0 ? null : /^<(!--|[!?]|\/?[a-z][a-z0-9]*)/i.exec(html.slice(lt, lt + 24))?.[1]?.toLowerCase();
    // One that begins no tag is a character like any other, as in `i < n`.
    const until = lt < 0 ? html.length : tag ? lt : lt + 1;
    say(decodeEntities(html.slice(at, until)));
    at = until;
    if (!tag) continue;

    const end = tag === "!--" ? html.indexOf("-->", lt) : html.indexOf(">", lt);
    if (end < 0) break;
    at = end + (tag === "!--" ? 3 : 1);
    const ends = LEFT_OUT.get(tag);
    if (ends) {
      ends.lastIndex = at;
      at = ends.exec(html)?.index ?? html.length;
    } else if (/^h[1-6]$/.test(tag)) {
      endHeading();
      heading = { level: Number(tag[1]), words: "" };
    } else if (/^\/h[1-6]$/.test(tag)) endHeading();
    else if (LINES.has(tag)) say("\n");
    else if (tag === "li") say("- ");
    else if ((tag === "/td" || tag === "/th") && /\S/.test(last)) say(" ");
  }
  endHeading();
  return text.replace(/(?<![ \t])[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
