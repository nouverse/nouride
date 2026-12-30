/**
 * What sets a command apart from the others of its kind (`similar.ts`): an option that hands the program a command of its
 * own to run, `git push --receive-pack="rm -rf x"`, or one that makes a change of what is a look without it, `git branch -D`.
 * A yes to `git push` or to `git branch` covers neither, so a command with one has no kind and is asked about each time.
 *
 * By program, or by program and subcommand. A doubt sets apart: the price is one more question.
 */

interface Apart {
  /** Long options, shortened too, as these programs read them: `--rece=…` is `--receive-pack=…`. */
  long?: readonly string[];
  /** Short ones, alone or among others: the `I` of `tar -cIf`. */
  short?: string;
  /** Any other word that does. */
  word?: RegExp;
}

const TO_PACK: Apart = { long: ["upload-pack", "exec"] };
const WRITES_A_FILE: Apart = { long: ["output"] };
const SCRIPT_SHELL: Apart = { long: ["script-shell"] };
/** What `scp` and `sftp` hand to `ssh`: a program, a config file that names one, or a setting that does. */
const FOR_SSH: Apart = { short: "SFDb", word: /command|provider/i };

const APART = new Map<string, Apart>([
  // Handed a command.
  ["git push", { long: ["receive-pack", "exec"] }],
  ["git send-pack", { long: ["receive-pack", "exec"] }],
  ["git fetch", TO_PACK],
  ["git pull", TO_PACK],
  ["git ls-remote", TO_PACK],
  ["git fetch-pack", TO_PACK],
  ["git archive", TO_PACK],
  ["git clone", { long: ["upload-pack", "config", "template"], short: "uc" }],
  ["git grep", { long: ["open-files-in-pager"], short: "O" }],
  ["git rebase", { long: ["exec"], short: "x" }],
  ["git send-email", { long: ["sendmail-cmd", "smtp-server", "to-cmd", "cc-cmd", "header-cmd"] }],
  ["tar", { long: ["to-command", "use-compress-program", "checkpoint-action", "rsh-command", "rmt-command", "info-script", "new-volume-script"], short: "IF" }],
  ["rsync", { long: ["rsh", "rsync-path"], short: "e" }],
  ["scp", FOR_SSH],
  ["sftp", FOR_SSH],
  ["go", { word: /^--?(?:exec|toolexec|vettool)(?:=|$)/ }],
  ["sort", { long: ["compress-program", "output"], short: "o" }],
  ["split", { long: ["filter"] }],
  ["zip", { long: ["unzip-command"], word: /^-\w*TT/ }],
  ["man", { long: ["pager", "html"], short: "PH" }],
  ["wget", { long: ["use-askpass"] }],
  ["make", { long: ["eval", "file", "makefile", "directory"], short: "EfC" }],
  ["npm", SCRIPT_SHELL],
  ["pnpm", SCRIPT_SHELL],
  // Another toolchain is named before the subcommand, which is then the word after it.
  ["cargo", { long: ["config"], word: /^\+/ }],
  ["kubectl", { word: /^--$/ }],
  ["gh repo", { word: /^--$/ }],
  // A look, and a change with one of these.
  ["git branch", { long: ["delete", "move", "force"], short: "dDmMfC" }],
  ["git tag", { long: ["delete", "force"], short: "df" }],
  ["git clean", { long: ["force"], short: "f" }],
  ["git reset", { long: ["hard"] }],
  ["git diff", WRITES_A_FILE],
  ["git log", WRITES_A_FILE],
  ["git show", WRITES_A_FILE],
  ["go env", { word: /^--?[wu](?:=|$)/ }],
]);

/** Whether one of these words sets the command apart. `program`: its name alone, whatever path it was given by. */
export function setApart(program: string, words: readonly string[]): boolean {
  // `tar xIf` too: its first word is a cluster with no dash.
  const args = program === "tar" ? words.slice(1).map((word, at) => (at === 0 && !word.startsWith("-") ? `-${word}` : word)) : words.slice(1);
  return [program, `${program} ${words[1]}`].some((name) => {
    const apart = APART.get(name);
    return apart !== undefined && args.some((word) => holds(apart, word));
  });
}

function holds({ long = [], short = "", word: other }: Apart, word: string): boolean {
  const name = /^--([^=]+)/.exec(word)?.[1];
  if (name !== undefined && long.some((one) => one.startsWith(name))) return true;
  if (/^-[^-]/.test(word) && [...short].some((letter) => word.includes(letter))) return true;
  return other?.test(word) === true;
}
