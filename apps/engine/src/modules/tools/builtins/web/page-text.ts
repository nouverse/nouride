/**
 * What `web_fetch` got, as text: decoded by the character set it says, and refused where it is no text at all.
 *
 * Read as UTF-8 whatever it said, a page in another set arrived with U+FFFD for its accented, Japanese or Cyrillic
 * letters, and a PDF arrived as a success full of them.
 */

import { looksBinary } from "@/modules/tools/builtins/document-kind.ts";

/** Where a page says its own set, as far as a browser looks for it. */
const META_WITHIN = 1024;
/** How much is looked at for the zero byte a binary file has early. */
const SNIFF_BYTES = 4096;
/** Types that are never a page of text, whatever their first bytes are. */
const NOT_TEXT = /^(?:application\/(?:pdf|zip|gzip)|image\/(?!svg)|audio\/|video\/|font\/)/;

/** The set the answer's first bytes are written in: its mark, else what the server said, else what the page says. */
function charsetOf(bytes: Uint8Array, contentType: string): string {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return "utf-8";
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return "utf-16le";
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return "utf-16be";
  const said = /;\s*charset\s*=\s*["']?([^"';\s]+)/i.exec(contentType)?.[1];
  if (said) return said;
  if (!contentType.includes("html")) return "utf-8";
  const head = new TextDecoder("windows-1252").decode(bytes.subarray(0, META_WITHIN));
  // No `<` inside a tag: a head of many `<meta ` with no end is then read once.
  const meta = /<meta\s[^<>]*?charset\s*=\s*(?:["']\s*)?([^"'<>;\s/]+)/i.exec(head)?.[1];
  // A tag that could be read byte by byte is not in UTF-16, whatever it says.
  return meta && !/^utf-16/i.test(meta) ? meta : "utf-8";
}

function decoderFor(label: string): TextDecoder {
  try {
    return new TextDecoder(label as ConstructorParameters<typeof TextDecoder>[0]);
  } catch {
    return new TextDecoder();
  }
}

/** The text, or why there is none. `more` is that the answer was cut, so a letter cut at its end is left out. */
export function pageText(bytes: Uint8Array, contentType: string, url: string, more: boolean): { text: string } | { refused: string } {
  const type = contentType.split(";")[0]!.trim().toLowerCase();
  const decoder = decoderFor(charsetOf(bytes, contentType));
  const pdf = new TextDecoder().decode(bytes.subarray(0, 5)) === "%PDF-";
  if (pdf || NOT_TEXT.test(type) || (!decoder.encoding.startsWith("utf-16") && looksBinary(bytes.subarray(0, SNIFF_BYTES)))) {
    const what = pdf ? "a PDF" : `a binary file (${type || "of no stated type"})`;
    return {
      refused:
        `${url} is ${what}, not a page of text. To read it, download it with a command (\`curl -L -o "$TMPDIR/file" '<url>'\`) ` +
        "and convert or unpack it there. To put it into the chat as it is, use `send` with `url`.",
    };
  }
  return { text: decoder.decode(bytes, { stream: more }) };
}
