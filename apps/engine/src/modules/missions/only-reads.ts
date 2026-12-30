/**
 * The commands that only show something, whatever they are used on: `git log`, `find . -name x`, `sed -n 1,40p a.ts`. In a
 * line a mission runs they are nothing a person has to weigh (`similar-calls.ts`), and one yes covers them all.
 *
 * The policy's own list of everyday programs first, then what stands here: each read against its manual for the options
 * that write a file or run another program, and with one of those it is no look any more. A doubt is none either.
 */

import { everydayCommand } from "@nouride/policy";
import { basename } from "@nouride/runtime";
import { setApart } from "./set-apart.ts";

/** Where the system keeps its programs: one from there goes by its name, any other by the path it was run with. */
const OF_THE_SYSTEM = /^(?:\/usr(?:\/local)?)?\/s?bin\/[^/]+$/;
export const programOf = (word: string): string => (OF_THE_SYSTEM.test(word) ? basename(word) : word);

/** None of their options writes a file or runs a program. `sort`, `fd` and `rg` have some, which `setApart` knows. */
const SHOWS = new Set([
  ...["cut", "tr", "nl", "tac", "cmp", "diff", "comm", "column", "fold", "paste", "strings", "od", "hexdump", "sort", "fd", "fdfind", "egrep", "fgrep"],
  ...["cksum", "md5sum", "sha1sum", "sha224sum", "sha256sum", "sha384sum", "sha512sum", "realpath", "readlink", "seq", "id", "uptime", "free", "nproc", "pgrep"],
  ...["sleep", "true", "false", "type"],
]);

const SAYS_ITS_VERSION = new Set(["node", "npm", "npx", "pnpm", "yarn", "bun", "deno", "python", "python3", "ruby", "php", "perl", "cargo", "rustc", "docker", "tsc", "make"]);

/** An address of `sed`, and the one command that only prints what it names. */
const LINES = String.raw`(?:\d+|\$|/(?:[^/\\\n]|\\.)*/)`;
const PRINTS = new RegExp(String.raw`^\s*(?:${LINES}(?:\s*,\s*(?:\+?\d+|${LINES}))?\s*p\s*(?:;\s*|$))+$`);

/** The rest, each by what its words may be. */
const READS: Readonly<Record<string, (args: readonly string[]) => boolean>> = {
  // `-v` looks a variable up, and its name can hold a command to run: `a[$(rm x)]`.
  test: (args) => !args.some((word) => /[[$`]|^-[vR]$/.test(word)),
  exit: (args) => args.length <= 1 && /^\d*$/.test(args[0] ?? ""),
  // `-v` sets a variable of the shell, which can be where it looks for the next program.
  printf: ([form = ""]) => !form.startsWith("-"),
  // A second name is the file it writes to, and `-` is one.
  uniq: (args) => args.every((word) => word !== "--") && args.filter((word) => !/^-./.test(word)).length <= 1,
  // Its programs can read the environment, where a key may be, and can stand in a file.
  jq: (args) => !args.some((word) => /env|import|include|^--from|^-[a-z]*f/i.test(word)),
  find: (args) => !args.some((word) => /^-(?:exec|ok|delete|fprint|fls)/.test(word)),
  sed: ([silent, script = "", ...files]) => silent === "-n" && PRINTS.test(script) && !files.some((word) => word.startsWith("-")),
  awk: (args) => args.every((word) => (word.startsWith("-") ? /^-[Fv]/.test(word) : !/system|getline|ENVIRON|[|>@]/.test(word))),
  // `e` among its letters without a dash shows each process's environment, and so does `-E`.
  ps: (args) => args.every((word, at) => /^(?:-[A-DF-Za-z]+|--\w.*|[a-df-z]+)$/.test(word) || /^-\w*[oputCg]$/.test(args[at - 1] ?? "")),
  // With no word behind it, it prints every variable of the shell, and `-k` makes variables of a command's words.
  set: (args) => args.length > 0 && args.every((word) => /^(?:[-+][eux]*o?|pipefail)$/.test(word)),
  // Whatever shows a change can write it to a file.
  git: ([sub = "", ...args]) => !args.some((word) => word.startsWith("--out")) && (OF_GIT.has(sub) || (OF_A_THING[sub]?.test(args.join(" ")) ?? false)),
};
const OF_GIT = new Set([
  ...["status", "log", "diff", "show", "rev-parse", "rev-list", "ls-files", "ls-tree", "blame", "annotate", "shortlog", "describe", "cat-file", "grep"],
  ...["merge-base", "name-rev", "for-each-ref", "count-objects", "check-ignore", "show-ref", "diff-tree", "diff-index", "whatchanged", "cherry", "range-diff", "--version"],
]);
/** Those that make or change a thing where a name stands behind them, by what they only list it with. */
const OF_A_THING: Readonly<Record<string, RegExp>> = {
  branch: /^(?:(?:-[alrv]+|--(?:all|list|remotes|verbose|show-current))(?: |$))*$/,
  tag: /^(?:$|(?:-l|--list)(?: |$))/,
  stash: /^(?:list|show)(?: |$)/,
  remote: /^(?:$|-v$|--verbose$|get-url )/,
  worktree: /^list(?: |$)/,
  reflog: /^(?:$|show(?: |$)|-)/,
  submodule: /^(?:$|status(?: |$)|summary(?: |$))/,
};

/** What these do is among their words, or a second one is a file they write to: none may be the shell's to fill in. */
const AS_WRITTEN = new Set(["awk", "sed", "jq", "uniq"]);

/** Whether a word the shell fills in can become an option, by a file that is named as one: `*`, and `-d[e]lete` too. */
export const canBeOption = (words: readonly string[], filled: readonly number[]): boolean => filled.some((at) => /^[-*?[]/.test(words[at] ?? ""));

/** Whether this command only shows something. `filled`: its words the shell fills in with the names of files, by their place. */
export function onlyReads(words: readonly string[], filled: readonly number[] = []): boolean {
  const program = programOf(words[0] ?? "");
  const args = words.slice(1);
  const anyOption = canBeOption(words, filled);
  if (program.includes("/") || setApart(program, words) || (filled.length > 0 && AS_WRITTEN.has(program))) return false;
  if (everydayCommand([program, ...args], anyOption) || (args.length === 1 && (args[0] === "--version" || (/^-[vV]$/.test(args[0]!) && SAYS_ITS_VERSION.has(program))))) return true;
  return !anyOption && (SHOWS.has(program) || (Object.hasOwn(READS, program) && READS[program]!(args)));
}
