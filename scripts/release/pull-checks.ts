/**
 * What `gh` is asked about a release's pull request, and how its answers are read: whether this `gh` can be asked at
 * all, how a pull request's checks are printed, when they have ended, and when a read of them is no answer. All pure:
 * `publish.ts` does the asking and the waiting.
 */

/**
 * The oldest `gh` that can be asked everything here: `gh pr checks --json` came with it. An older one answers that
 * question "unknown flag: --json", which reads as checks not listed yet, so the wait for them went on without a word.
 */
const OLDEST_GH = [2, 50, 0] as const;

/** Why the `gh` that answered `gh --version` cannot publish a release, or null where it can. Pure. */
export function ghRefusal(answer: string): string | null {
  const needs = OLDEST_GH.join(".");
  const said = /^gh version (\d+)\.(\d+)\.(\d+)/m.exec(answer);
  if (!said) return `gh did not say its version (\`gh --version\`): the release is published through GitHub's CLI, ${needs} or newer`;
  const has = said.slice(1).map(Number);
  const differs = has.findIndex((part, at) => part !== OLDEST_GH[at]);
  if (differs < 0 || has[differs]! > OLDEST_GH[differs]!) return null;
  return `gh here is ${has.join(".")}, and publishing needs ${needs} or newer: an older one cannot read a pull request's checks (\`gh pr checks --json\`), and the wait for them never ends. Update gh, then run this again`;
}

/**
 * The workflows whose checks are a pull request's own. A pull request just opened lists the checks of its branch's
 * `ci` runs at once, green from the push, and these a few seconds later: read before they are listed, "every check
 * has ended" was true of a pull request nothing had looked at, and 0.8.45's was merged six seconds after it was opened.
 * `publish.test.ts` holds the names to the workflow files.
 */
export const PR_WORKFLOWS = ["pr", "cla"] as const;

/** How `gh pr checks` is asked to print: a line a check, `workflow<TAB>name<TAB>state`. */
export const CHECK_LINES = ["--json", "workflow,name,bucket", "--jq", ".[] | [.workflow, .name, .bucket] | @tsv"];

function checkRows(printed: string): { workflow: string; state: string }[] {
  return printed
    .split("\n")
    .map((line) => line.split("\t"))
    .filter((cells) => cells.length >= 3)
    .map((cells) => ({ workflow: (cells[0] ?? "").trim(), state: (cells[2] ?? "").trim() }));
}

/** The pull request's own workflows with no check listed yet. Pure. */
export function unlistedChecks(printed: string): string[] {
  const listed = new Set(checkRows(printed).map((row) => row.workflow));
  return PR_WORKFLOWS.filter((workflow) => !listed.has(workflow));
}

/**
 * The checks of a pull request as `CHECK_LINES` prints them: red once one failed or was cancelled; green once a check
 * of each of the pull request's own workflows is listed and every check has ended; null while any runs or one of its
 * own is not listed yet. Pure.
 */
export function settledChecks(printed: string): "pass" | "fail" | null {
  const states = checkRows(printed).map((row) => row.state);
  if (states.some((state) => state === "fail" || state === "cancel")) return "fail";
  if (unlistedChecks(printed).length > 0 || states.some((state) => state === "pending")) return null;
  return "pass";
}

/** How many reads of a pull request's checks may fail in a row before the wait is given up. */
export const UNREAD_ENDS = 3;

/**
 * Why a read of a pull request's checks is no answer, in the first line `gh` said, or null where it is one: rows
 * printed, or `gh`'s word that nothing has run on the pull request yet, which is waited for. Anything else was read as
 * checks not listed yet, and asked again for three hours without a word. Pure.
 */
export function checksUnread(read: { ok: boolean; out: string; err?: string }): string | null {
  if (read.ok || read.out.trim() || /^no checks reported\b/.test(read.err ?? "")) return null;
  return (read.err ?? "").trim().split("\n")[0] || "nothing";
}
