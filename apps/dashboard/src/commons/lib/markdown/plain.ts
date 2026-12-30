/**
 * What an agent wrote, as the words of one line.
 *
 * A row that has room for a line draws no Markdown, and an agent writes Markdown: a run's result read
 * "**Daily report, 07:00** **Status** `ok`" in the list of an automation's runs. The marks are taken out and the words
 * kept, by the marks themselves and not by a reading of the whole text: a line is all that is shown, and what it is
 * cut from may end in the middle of a mark.
 *
 * Code and a web address are set aside meanwhile, and a sum's or a path's stars are no marks: a question about
 * `src/**\/*.test.ts` was asked about "src//*.test.ts", one about `__init__.py` about "init.py", and answered.
 */
export function plainLine(text: string): string {
  const aside: string[] = [];
  const setAside = (written: string) => `\u0000${aside.push(written) - 1}\u0000`;
  return (
    text
      .slice(0, READ)
      // A fence's own lines; what is between them is words like any other.
      .replace(/^\s{0,3}(`{3,}|~{3,}).*$/gm, " ")
      .replace(/`([^`\n]+)`/g, (_, code: string) => setAside(code))
      // A picture and a link: what they say, not where they lead.
      .replace(/!?\[([^\]]*)\]\((?:[^()\s]|\([^()\s]*\))*(?:\s+"[^"]*")?\)/g, "$1")
      // What opens a heading, a quote and a list's row.
      .replace(/^\s{0,3}(?:#{1,6}\s+|>\s?|[-*+]\s+)/gm, "")
      .replace(/https?:\/\/[^\s*~\u0000]+/gi, (address) => setAside(address))
      // Bold and struck, then italic, each only around words: "2 * 3 * 4" has none, nor has `my_file_name.txt`.
      .replace(BOLD, "$2")
      .replace(/(?<!\w)__(?![\s_])(.+?)(?<=[^\s_])__(?![\w(]|\.\w)/g, "$1")
      .replace(/(?<![\w*])\*(?![\s*]|\.\w)([^*\n]*?)(?<=[^\s*])\*(?![\w*])/g, "$1")
      .replace(/(?<!\w)_(?![\s_])((?:[^_\n]|(?<=\w)_(?=\w))*?)(?<=[^\s_])_(?!\w)/g, "$1")
      // A mark the cut left open has nothing to close it: one that a word begins with.
      .replace(/(^|\s)(?:\*\*|~~)(?=[^\s*~/])/g, "$1")
      .replace(/\u0000(\d+)\u0000/g, (_, at: string) => aside[Number(at)] ?? "")
      .replace(/\s+/g, " ")
      .trim()
  );
}

/** More than any line shows of a text. All of a long message of open marks read this way took seconds. */
const READ = 2_000;

/**
 * Bold and struck through. Two stars open none where they are a power's (`2**10`, `2 ** 10`) or a path's (`**\/*.ts`,
 * `src/**\/*.ts`, `build/**`), and close none in the first and the middle of these: the rules the messages on a chat
 * app are read by (`gateways/src/commons/markdown-inline.ts`).
 */
const NO_START = String.raw`(?<=\d)\*\*\d|(?<=\s)\*\*\s|\*\*/\*|(?<=/)\*\*(?:[/\s.,;:!?)\]]|$)`;
const NO_END = String.raw`(?<=\d)\*\*\d|(?<=\d\s)\*\*\s|(?<=\s)\*\*/\*|(?<=/)\*\*/`;
const BOLD = new RegExp(String.raw`(?!${NO_START})(\*\*|~~)(?=\S)(.+?)(?!${NO_END})\1`, "g");
