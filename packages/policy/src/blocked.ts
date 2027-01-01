/**
 * The operator's veto list: `[security.exec] blocked = ["rm -rf", "curl"]`, and an agent's own `[tools] blocked`.
 *
 * Its own file because it is its own question, "does this argv match a pattern somebody refused", asked by the decision
 * (`decide.ts`) and again by whoever runs the command: one list read by two rules is a veto that holds in one place.
 */

import { programName } from "./shell-segments.ts";

/**
 * Match `argv` against the operator's veto list, and say which pattern it was.
 *
 * Two independent tests, and a pattern that trips either one blocks the command:
 *
 * 1. **Structural**: the pattern is read the way a shell reads a command, a program and then flags and operands.
 *    `"rm -rf"` blocks `["/usr/bin/rm", "-r", "-f"]` and `["rm", "-fr", "x"]`, because the program is matched by basename
 *    and short flags are compared as a *set of letters* rather than as the string the caller happened to spell them with.
 *    That family of rewrites (absolute path, split cluster, reordered flags, an extra argument in between) was the
 *    documented hole: every one of them produced a different `argv.join(" ")` and walked straight past a text search.
 *
 * 2. **In the text of the joined argv**, which is the only thing that catches a blocked command smuggled inside another
 *    program's argument (`["bash", "-c", "rm -rf /"]`), where the structure says `bash` and the danger is in a string the
 *    shell will re-parse. A pattern of one word is looked for as a word (`standsIn`): found inside any longer one, `rm`
 *    refused `terraform plan` and `npm run format`, at every approval level.
 */
export function findBlocked(argv: readonly string[], blocked: readonly string[]): string | null {
  if (blocked.length === 0) return null;
  const joined = argv.join(" ");
  const shape = commandShape(argv);
  // Read once, and only where a pattern is one word.
  let names: readonly string[] | undefined;
  const inText = (pattern: string) => {
    const word = pattern.trim();
    return ONE_WORD.test(word) ? (names ??= namesIn(joined)).some((name) => standsIn(name, word)) : joined.includes(pattern);
  };
  return blocked.find((pattern) => inText(pattern) || matchesShape(shape, pattern)) ?? null;
}

/** One word with nothing of an option or a path about it, as a program's name is: `rm`, `apt-get`, `mkfs.ext4`. */
const ONE_WORD = /^[\p{L}\p{N}_][\p{L}\p{N}_.-]*$/u;
/** What is in no name: a blank, a quote, a sign of the shell's, the slash of a path, the `=` before a value. */
const BETWEEN_NAMES = /[^\p{L}\p{N}_.-]+/u;

/** A blank or the end of a line as a text for another program has it, by its letter or its number: `printf 'cd x\nrm y' | sh`. */
const WRITTEN_BLANK = /\\(?:[nrtvf]|x[\da-f]{1,2}|u[\da-f]{1,4}|[0-7]{1,3})/gi;

/**
 * The names of a line: of programs, files, options and values. Docker's `--rm` takes a container away as it ends and
 * runs no `rm`. With such a blank read as the letters it is written in, and as what it stands for: nobody can say which.
 */
const namesIn = (joined: string): string[] => {
  const readings = [joined, joined.replace(WRITTEN_BLANK, " ")];
  return [...new Set(readings.flatMap((text) => text.split(BETWEEN_NAMES)))].filter((name) => name !== "--rm");
};

/**
 * Whether a word is one of those a name is made of: `apt` in `apt-get`, `python` in `python3.12`, `prod` in
 * `compose.prod.yml` and in `--prod`. Not inside a longer one: `rm` is not in `terraform`, nor `dd` in a commit's `dd7e14`.
 */
function standsIn(name: string, word: string): boolean {
  for (let at = name.indexOf(word); at >= 0; at = name.indexOf(word, at + 1)) {
    if (!/[\p{L}\p{N}]$/u.test(name.slice(0, at)) && !/^\p{N}*\p{L}/u.test(name.slice(at + word.length))) return true;
  }
  return false;
}

interface CommandShape {
  /** `argv[0]` and its basename, so `/usr/bin/rm` answers to `rm`. */
  program: string[];
  /** Every short flag letter, clusters expanded: `-fr` contributes `f` and `r`. */
  shortFlags: Set<string>;
  /** Long flag names without their value: `--force=yes` contributes `--force`. */
  longFlags: Set<string>;
  /** Everything after `argv[0]`, verbatim: operands and flags alike. */
  rest: Set<string>;
}

function commandShape(argv: readonly string[]): CommandShape {
  const first = argv[0] ?? "";
  const shape: CommandShape = {
    program: [first, programName(first)],
    shortFlags: new Set(),
    longFlags: new Set(),
    rest: new Set(argv.slice(1)),
  };

  for (const token of argv.slice(1)) {
    if (token.startsWith("--")) {
      shape.longFlags.add(token.split("=")[0] ?? token);
    } else if (/^-[A-Za-z0-9]+$/.test(token)) {
      for (const letter of token.slice(1)) shape.shortFlags.add(letter);
    }
  }
  return shape;
}

function matchesShape(shape: CommandShape, pattern: string): boolean {
  const tokens = pattern.trim().split(/\s+/).filter(Boolean);
  const [head, ...tail] = tokens;
  if (!head) return false;
  if (!shape.program.includes(head)) return false;
  // A bare program name blocks the program outright: `blocked = ["curl"]` means no curl, whatever the arguments are.
  return tail.every((token) => satisfies(shape, token));
}

function satisfies(shape: CommandShape, token: string): boolean {
  if (token.startsWith("--")) {
    // A pattern that names a value (`--force=yes`) means that exact pairing; one that does not
    // (`--force`) means the flag however it was written.
    return token.includes("=") ? shape.rest.has(token) : shape.longFlags.has(token);
  }
  if (/^-[A-Za-z0-9]+$/.test(token)) {
    return [...token.slice(1)].every((letter) => shape.shortFlags.has(letter));
  }
  // An operand: a subcommand (`git push`) or a path. Exact, because the text is read above too, and doing it twice
  // would make `blocked = ["rm /"]` refuse every absolute path anyone ever passes to anything.
  return shape.rest.has(token);
}
