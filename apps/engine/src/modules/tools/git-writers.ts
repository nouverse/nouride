/**
 * What a program leaves as it is or writes over, as far as the words of a command say it, for the reading of a line's
 * lists of what git ignores (`git-ignoring.ts`).
 */

import { basename } from "@nouride/runtime";
import { holdsInOrder } from "@/commons/in-order.ts";

export const LIST = ".gitignore";
/** Programs that leave every `.gitignore` as it is, but for a stream they are sent to, which is read by itself. */
export const KEEPS = new Set("echo printf cat tee cd pushd ls pwd mkdir touch grep egrep fgrep head tail wc sort uniq cut test [ [[ true false : sleep date set export unset shopt".split(" "));
/** The same of git's commands. */
const GIT_KEEPS = new Set("add stage status diff log show commit init config rev-parse ls-files check-ignore branch remote fetch push tag".split(" "));
/** Whether a git command leaves the files alone: these take from the index, unless they are told otherwise. */
export const gitKeeps = ({ command, args }: { command: string; args: readonly string[] }): boolean =>
  (GIT_KEEPS.has(command) && !valuesOf(args, GIT_OUTPUT).some((to) => basename(to) === LIST)) || (command === "rm" && args.includes("--cached")) || (command === "reset" && !args.some((arg) => /^--(?:h|m|k)/.test(arg) && arg !== "--mixed"));
/** The option that names the file to write, of `sort` (also in a cluster, `-uo x`), of `iconv` and of git's `diff` and `log`: what stands behind it in the word, if anything, is the file. */
const SORT_OUTPUT = /^(?:-[bcCdfghiMmnRrsuVz]*o|--o(?:u(?:t(?:p(?:ut?)?)?)?)?(?:=|$))/;
const ICONV_OUTPUT = /^(?:-o|--o(?:u(?:t(?:p(?:ut?)?)?)?)?(?:=|$))/;
const GIT_OUTPUT = /^--output(?:=|$)/;
const valuesOf = (args: readonly string[], option: RegExp): string[] =>
  args.flatMap((arg, at) => {
    const found = option.exec(arg)?.[0];
    return found === undefined ? [] : [arg.slice(found.length) || (args[at + 1] ?? "")];
  });
/** The words that are neither an option nor the value of one that takes the next word. A dash alone is what it is fed. */
const operands = (args: readonly string[], valued: RegExp): string[] => args.filter((arg, at) => (arg === "-" || !arg.startsWith("-")) && !valued.test(args[at - 1] ?? ""));

/** The files that one of `KEEPS`, or `iconv`, writes over by what it is told: a redirect by another name. `sort -o x x` keeps every line of `x`. */
export function writtenOver([first = "", ...args]: readonly string[]): string[] {
  const program = basename(first);
  if (program === "uniq") return operands(args, /^(?:-[fsw]|--(?:skip-fields|skip-chars|check-chars))$/).slice(1, 2);
  if (program === "iconv") return valuesOf(args, ICONV_OUTPUT);
  if (program !== "sort") return [];
  const read = operands(args, /^(?:-[a-zA-Z]*[kotST]|--(?:key|output|field-separator|buffer-size|temporary-directory))$/);
  return valuesOf(args, SORT_OUTPUT).filter((to) => read.length === 0 || read.some((from) => from !== to));
}
/** Programs that make no file of a name they are told, beside those of `KEEPS`: they look at it, or it goes. */
const MAKES_NONE = new Set("git rm unlink shred stat file diff cmp find rg sed awk jq source . chmod chown".split(" "));
const SENT_TO = />\|?\s*["']?([^\s"'`;&|<>()]+)/g;
/** The names of the files that a line may write: what a stream goes to, and what a program is told of that does more than look at it or take it away. */
export function namesWritten(line: string, runs: readonly (readonly string[])[]): ReadonlySet<string> {
  const told = runs.flatMap((run) => {
    const program = basename(run[0] ?? "");
    if (program !== "tee" && program !== "touch" && (KEEPS.has(program) || MAKES_NONE.has(program))) return writtenOver(run);
    // In a word of a script too, behind its option, and behind the machine it is fetched from: `of=x`, `-Ox`, `open('x', 'w')`, `box:x`.
    return run.slice(1).flatMap((word) => word.replace(/^-\w*[oO](?=\W)/, "").split(/[\s'"`(),;=:]+/));
  });
  return new Set([...[...line.matchAll(SENT_TO)].map(([, to]) => to!), ...told].map((path) => basename(path)));
}
/** What empties a file, takes it away or puts another in its place, by the way it is named. */
const WRITES = /(?<!>)>(?!>)|\b(?:tee|rm|mv|cp|ln|install|unlink|shred|truncate|dd|curl|wget)\b/;
const NAMES_LIST = /\.gitignore(?![\w./-])/;
/** Whether such a text may rewrite one: a command in it names one behind what writes, or has `find` take away what it finds. */
export const mayRewrite = (text: string): boolean =>
  text.split(/[\n;&]|(?<!>)\|/).some((command) => holdsInOrder(command, WRITES, NAMES_LIST) || holdsInOrder(command, /\bsort\b/, /\s(?:-[bcCdfghiMmnRrsuVz]*o|--output)/, NAMES_LIST) || (holdsInOrder(command, /\bfind\b/, NAMES_LIST) && holdsInOrder(command, /\bfind\b/, /(?:-delete|\brm)\b/)));
/** The files a command takes away or puts another in the place of, as its words name them. */
export function takenAway(run: readonly string[], git: { command: string; args: readonly string[] } | null): readonly string[] {
  const [program, given] = git ? [`git ${git.command}`, git.args] : [basename(run[0] ?? ""), run.slice(1)];
  const words = given.filter((word) => !word.startsWith("-"));
  if (/^(?:rm|unlink|shred|truncate)$/.test(program) || (program === "git rm" && !given.includes("--cached"))) return words;
  if (/^(?:(?:git )?mv|cp|ln|install)$/.test(program)) {
    const [from, to] = [words.slice(0, -1), words.at(-1) ?? ""];
    return [...(program.endsWith("mv") ? from : []), to, ...from.map((one) => `${to}/${basename(one)}`)];
  }
  // In whatever folder it finds one.
  if (program === "find" && words.includes(LIST) && given.some((word) => word === "-delete" || word === "rm")) return [...(given.includes("-mindepth") ? [] : [LIST]), `$/${LIST}`];
  if (git) return valuesOf(given, GIT_OUTPUT);
  // One that a program is told to write: `dd of=x`, `curl -o x`, `wget -Ox`.
  return /^(?:dd|curl|wget)$/.test(program) ? given.filter((word) => !word.includes("://")).map((word) => word.replace(/^(?:of=|-\w*[oO]|--output(?:-document)?=)(?=.)/, "")) : [];
}
