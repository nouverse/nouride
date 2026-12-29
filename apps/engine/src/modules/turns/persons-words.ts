/**
 * What an app's person asked, out of the message the app handed over: what a list names the conversation by.
 *
 * An app may put words of its own before its person's. Most set them apart as blocks between tags
 * (`<instructions>` … `</instructions>`). OpenBot also writes a line after which its person's words start, and one that
 * says whose they are. A conversation named by the first of all that was named as every other one of that app.
 *
 * For a name and a quote alone: the message is kept, and reaches the agent, as it came.
 */

import { isAppChat } from "@nouride/shared";

/** OpenBot's line before its person's words. */
const STARTS = "\n--- current message ---\n";
/** OpenBot's line that says whose they are. */
const WHOSE = /^This message is from member \S{1,200}\.(?:\n|$)/;

/** The words of the person who asked, or all of the message where nothing else is left of it. */
export function personsWords({ gatewayId, prompt }: { gatewayId: string; prompt: string }): string {
  if (!isAppChat({ gatewayId })) return prompt;
  const opens = /\s*<([a-z][\w.:-]{0,80})(?: [^<>\n]{0,200})?>/iy;
  let from = 0;
  // Each block is looked for past the one before it, so all of them together are one pass over the message.
  while (from < prompt.length) {
    opens.lastIndex = from;
    const name = opens.exec(prompt)?.[1];
    const closing = `</${name}>`;
    const end = name === undefined ? -1 : prompt.indexOf(closing, opens.lastIndex);
    // One in the middle of a line belongs to the words, as in "<b>Now</b>, please".
    if (end < 0 || /[^\r\n]/.test(prompt.charAt(end + closing.length))) break;
    from = end + closing.length;
  }
  const starts = prompt.lastIndexOf(STARTS);
  const words = prompt.slice(starts < from ? from : starts + STARTS.length).trim();
  return words.replace(WHOSE, "").trim() || prompt;
}
