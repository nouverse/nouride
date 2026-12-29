/**
 * The window a provider states when it refuses a request as too long, so the next one is planned for it.
 *
 * Only a figure said of the context, the prompt or the model's length: the same sentence can hold how long this
 * request was, how long a reply may be, or how many tokens a minute an account has, and none of those is the window.
 */

/** A figure of four digits or more that is not the first part of a sum: `context limit: 188240 + 21333 > 200000`. */
const NUMBER = String.raw`\(?(\d{4,})(?!\d| *\+)`;
const SAID = String.raw`(?: is| of|:|=)? *`;
const STATED = [
  new RegExp(String.raw`max(?:imum)? (?:context|model|prompt|input)(?: (?:length|window|size|limit|tokens?|token count))*${SAID}${NUMBER}`),
  new RegExp(String.raw`context (?:length|window|limit|size)${SAID}${NUMBER}`),
  new RegExp(String.raw`max_model_len${SAID}${NUMBER}`),
  new RegExp(String.raw`maximum number of (?:input )?tokens allowed${SAID}${NUMBER}`),
  new RegExp(String.raw`input tokens exceed the configured limit${SAID}${NUMBER}`),
  new RegExp(String.raw`(?<!\d)\d+(?: tokens?)? > ${NUMBER}`),
];

/** The window said in `message`, or null when it says none. */
export function statedInOverflow(message: string): number | null {
  const text = message.toLowerCase().replace(/(\d)[,_](?=\d{3}\b)/g, "$1");
  if (/per[ -]minute|\btpm\b/.test(text)) return null;
  for (const pattern of STATED) {
    const tokens = Number(pattern.exec(text)?.[1] ?? 0);
    if (tokens >= 1024) return tokens;
  }
  return null;
}
