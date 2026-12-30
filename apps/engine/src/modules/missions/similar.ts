/**
 * *Approve similar from this mission* (0.8.7): a person's yes to one command that also covers the commands like it, for
 * that mission only, until it ends. A mission running `bun test` twenty times asked twenty times; the person answered
 * twenty buttons for one decision.
 *
 * "Like it" is the tool and the command's first words — `git push`, `bun test`, `rm` — read as literal words
 * (`inside-delete.ts` `literalWords`): a command with a chain, a variable or a subshell has no kind, is never offered the
 * button, and is never covered by one. Kept in memory: a restart forgets it, and the next such command is asked again —
 * the safe way to lose it. No table, no migration.
 */

import { basename } from "@nouride/runtime";
import { literalWords } from "@/modules/external-agents/inside-delete.ts";

/** Programs whose second word names what they do — `git push` is not `git status`. */
const WITH_SUBCOMMAND = new Set(["git", "bun", "npm", "pnpm", "yarn", "npx", "bunx", "cargo", "go", "docker", "podman", "kubectl", "make", "uv", "pip", "gh", "systemctl"]);
/** Of those, the ones whose second word is a thing and the third what is done to it: `gh pr view` is not `gh pr merge`. */
const OF_A_THING = new Set([
  ...["container", "image", "volume", "network", "system", "context", "builder", "buildx", "secret", "service", "stack"].flatMap((thing) => [`docker ${thing}`, `podman ${thing}`]),
  ...["git stash", "git remote", "git worktree", "git reflog", "uv pip", "kubectl rollout", "kubectl config", "npm config", "npm cache"],
]);
/** Runners of a project's tasks: the task is of the kind too, `npm run test` is not `npm run deploy`. */
const RUNS_TASK = new Set(["npm run", "npm run-script", "npm rum", "npm urn", "pnpm run", "pnpm run-script", "deno task"]);
/**
 * Runners of a task or, where none has the name, of a program of the machine: `bun run git push`, `yarn sudo x`. The
 * kind is the one those words have alone, so none where they have none.
 */
const RUNS_PROGRAM = new Set(["bun run", "yarn run", "yarn", "pnpm", "npx", "bunx", "pnpx"]);
/** Programs that run the code they are given: their second word is the script, and `-c`/`-e` code has no kind. */
const RUNS_CODE = new Set([
  ...["sh", "bash", "zsh", "dash", "ash", "ksh", "mksh", "fish", "csh", "tcsh", "pwsh", "python", "pypy", "node", "nodejs", "tsx", "ts-node", "deno"],
  ...["perl", "ruby", "php", "lua", "luajit", "tclsh", "expect", "osascript", "Rscript", "julia"],
]);
/** Programs that run another one they are handed, all by themselves or by one of their commands: named as a kind, a yes to one would cover whatever it is handed next. */
const RUNS_ANOTHER = new Set([
  ...["sudo", "doas", "su", "env", "timeout", "nice", "ionice", "nohup", "xargs", "time", "stdbuf", "setsid", "chrt", "taskset", "watch", "flock"],
  ...["find", "ssh", "parallel", "strace", "chroot", "unshare", "nsenter", "busybox", "command", "builtin", "exec", "eval", "source", "."],
  ...["systemd-run", "runuser", "pkexec", "script", "awk", "gawk", "docker-compose", "uvx", "pipx", "deno run", "deno eval", "git bisect", "git submodule"],
  ...["podman run", "podman exec", "podman compose", "uv tool", "uv run", "npm exec", "npm x", "pnpm exec", "pnpm dlx", "yarn exec", "yarn dlx", "bun x", "bun exec", "go run", "docker run", "docker exec", "docker compose", "kubectl run", "kubectl exec"],
  ...["docker container run", "docker container exec", "podman container run", "podman container exec", "npm create", "npm init", "npm innit", "bun create", "bun c", "yarn create", "pnpm create", "yarn workspace", "yarn workspaces", "gh api", "gh extension"],
  ...["npm explore", "pnpm recursive", "pnpm multi", "git filter-branch", "git difftool"],
]);
/** `git rebase -x "<command>"`, which runs it after each commit: a rebase with one is no rebase like another. */
const REBASE_RUNS = /^(?:-[a-zA-Z]*x|--ex)/;

/**
 * The kind of a call — `<tool> <program> [<subcommand or script> [<what that runs>]]` — or null where it has none. A
 * program that takes a subcommand or runs a script has a kind only when one follows its name: a flag first (`git -C …
 * push`, `bash -c …`, `node -e …`) decides what it does by more than its name, and `bash ./test.sh` approved as similar
 * must not cover `bash -c "<anything>"`.
 */
export function similarKind(tool: string, params: Record<string, unknown>): string | null {
  const command = params.command;
  const words = typeof command === "string" ? literalWords(command.trim()) : Array.isArray(command) && command.every((part) => typeof part === "string") ? (command as string[]) : null;
  if (!words || words.length === 0) return null;
  const kind = kindOf(words, basename(words[0]!));
  return kind && `${tool} ${kind}`;
}

/** The kind of these words alone, the first of them said as `named`: a program by its name, and by its path where a runner was given one. */
function kindOf(words: readonly string[], named: string): string | null {
  const program = basename(words[0] ?? "");
  const [, sub, third] = words;
  const both = `${program} ${sub}`;
  if (!program || program.startsWith("-") || program.includes("=")) return null;
  if ([program, both, `${both} ${third}`].some((said) => RUNS_ANOTHER.has(said))) return null;
  if (both === "git rebase" && words.some((word) => REBASE_RUNS.test(word))) return null;
  const runner = RUNS_TASK.has(both) ? undefined : [both, program].find((said) => RUNS_PROGRAM.has(said));
  if (runner) {
    const rest = words.slice(runner === both ? 2 : 1);
    const run = kindOf(rest, rest[0] ?? "");
    return run && `${runner} ${run}`;
  }
  // `python3.11` is python. The run of digits is begun where it begins, or a long name of them is looked through again from each.
  if (!WITH_SUBCOMMAND.has(program) && !RUNS_CODE.has(program.replace(/(?<![\d.])[\d.]+$/, ""))) return named;
  if (!sub || sub.startsWith("-")) return null;
  if (program !== "gh" && !RUNS_TASK.has(both) && !OF_A_THING.has(both)) return `${named} ${sub}`;
  return third && !third.startsWith("-") ? `${named} ${sub} ${third}` : null;
}

/** The kind as a person reads it on the prompt: the command's part, without the tool. */
export function similarLabel(kind: string): string {
  return kind.slice(kind.indexOf(" ") + 1);
}

export class SimilarAllowed {
  private readonly kinds = new Map<string, Set<string>>();

  allow(missionId: string, kind: string): void {
    const kinds = this.kinds.get(missionId) ?? new Set<string>();
    kinds.add(kind);
    this.kinds.set(missionId, kinds);
  }

  allows(missionId: string, tool: string, params: Record<string, unknown>): boolean {
    const kind = similarKind(tool, params);
    return kind !== null && this.kinds.get(missionId)?.has(kind) === true;
  }

  /** The mission ended: what was allowed for it goes with it. */
  forget(missionId: string): void {
    this.kinds.delete(missionId);
  }

  get size(): number {
    return this.kinds.size;
  }
}
