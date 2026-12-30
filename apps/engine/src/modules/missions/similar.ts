/**
 * *Approve similar from this mission* (0.8.7): a person's yes to one command that also covers the commands like it, for
 * that mission only, until it ends. A mission running `bun test` twenty times asked twenty times; the person answered
 * twenty buttons for one decision.
 *
 * "Like it" is the tool, the command's first words — `git push`, `bun test`, `rm` — its options, and the folder it is told
 * to run in: a yes to `rm x` is none to `rm -r x`, nor one to `make test` here to another folder's. Of a program whose
 * words are not known here, and of a script or a task, every word counts: the yes is to that line again. The words are read as
 * literal ones (`inside-delete.ts` `literalWords`): a command with a chain, a variable or a subshell has no kind, is never
 * offered the button, and is never covered by one. Nor is one that is handed a command of its own to run (`set-apart.ts`).
 * Kept in memory: a restart forgets it, and the next such command is asked again — the safe way to lose it. No table, no
 * migration.
 */

import { basename, sha256Text } from "@nouride/runtime";
import { literalWords } from "@/modules/external-agents/inside-delete.ts";
import { setApart } from "./set-apart.ts";

/** Programs whose second word names what they do — `git push` is not `git status`. */
const WITH_SUBCOMMAND = new Set([
  ...["nerdctl", "apt", "apt-get", "dnf", "yum", "apk", "snap", "flatpak", "flutter", "openssl"],
  ...["git", "bun", "npm", "pnpm", "yarn", "npx", "bunx", "cargo", "go", "docker", "podman", "kubectl", "uv", "pip", "gh", "systemctl", "ruff", "biome", "playwright"],
  ...["terraform", "tofu", "terragrunt", "pulumi", "helm", "poetry", "pdm", "pipenv", "hatch", "rye", "pixi", "conda", "mamba", "bundle", "gem", "mise", "asdf", "nix", "composer", "brew"],
]);
/**
 * Programs whose every word names what is done, however many there are: `make test deploy` is not `make test`, nor `aws
 * s3 rm` `aws s3 ls`. One that stands on no list here is read so too: nobody can say which of its words is a look.
 */
const EVERY_WORD = new Set([
  ...["make", "gmake", "just", "task", "rake", "ant", "gradle", "gradlew", "mvn", "mvnw", "aws", "gcloud", "az", "service"],
  ...["ip", "zfs", "zpool", "pm2", "fly", "flyctl", "vercel", "netlify", "heroku", "wrangler", "firebase", "supabase", "doctl", "rclone", "gsutil", "virsh", "nmcli", "ufw", "launchctl", "kubectl", "dotnet"],
]);
/** Of those, what only looks: which one it looks at is free. */
const LOOKS = new Set(["kubectl get", "kubectl logs", "kubectl describe", "kubectl top", "kubectl explain"]);
/** What `kubectl get` prints the values of. */
const SECRET_KEPT = /(?:^|[,/])secrets?(?:[,/.]|$)/i;
/** Programs whose words are only what they are used on: what they do to it is in their name and their options. */
const USED_ON = new Set([
  ...["ls", "cat", "tac", "nl", "head", "tail", "less", "more", "bat", "wc", "tree", "stat", "file", "du", "df", "cksum", "md5sum", "sha1sum", "sha256sum", "sha512sum", "shasum"],
  ...["sort", "uniq", "cut", "paste", "comm", "diff", "diff3", "cmp", "column", "fold", "fmt", "split", "grep", "egrep", "fgrep", "rg", "ag", "ack", "fd", "fdfind", "jq", "strings", "xxd", "hexdump", "od", "base64"],
  ...["echo", "printf", "basename", "dirname", "realpath", "readlink", "sleep", "seq", "id", "which", "man", "mkdir", "rmdir", "touch", "rm", "cp", "mv", "ln", "zip", "rsync", "scp", "sftp", "curl", "wget"],
  ...["ping", "dig", "host", "nslookup", "whois", "traceroute", "ps", "pgrep", "free", "lsof", "ss", "journalctl", "ffprobe", "identify", "pdftotext", "pdfinfo"],
  ...["pytest", "mypy", "pyright", "black", "isort", "flake8", "pylint", "eslint", "prettier", "tsc", "jest", "mocha", "vitest", "stylelint", "oxlint", "shellcheck", "shfmt", "gofmt", "rustfmt", "clang-format", "clang-tidy"],
  ...["hadolint", "yamllint", "markdownlint", "actionlint"],
]);
/** The programs of `WITH_SUBCOMMAND` whose second word can be a thing, by those things: the third is what is done to it, `git stash list` is not `git stash drop`. */
const THINGS: readonly (readonly [programs: string, things: string])[] = [
  ["docker podman nerdctl", "container image volume network system context builder buildx secret service stack plugin node config swarm manifest pod trust"],
  ["terraform tofu terragrunt", "state workspace providers"],
  ["pulumi", "stack config state plugin org policy"],
  ["helm", "repo plugin dependency registry"],
  ["git", "stash remote worktree reflog notes lfs bundle sparse-checkout maintenance"],
  ["npm", "config cache pkg token owner dist-tag access team org hook profile"],
  ["bun", "pm"],
  ["go", "mod work"],
  ["cargo", "owner"],
  ["uv", "pip cache python self tool"],
  ["pip", "cache config"],
  ["poetry", "env source self cache config"],
  ["pdm", "venv config cache self plugin python"],
  ["hatch", "env config dep self python"],
  ["rye", "config toolchain self tools"],
  ["pixi", "global project workspace config auth"],
  ["conda mamba", "env config"],
  ["bundle", "config plugin"],
  ["gem", "sources owner cert"],
  ["mise", "settings config plugins cache alias tasks sync registry"],
  ["asdf", "plugin"],
  ["nix", "profile flake store registry config derivation key"],
  ["composer", "config global"],
  ["brew", "services bundle"],
  ["dnf yum", "history module group groups copr"],
  ["flutter", "pub config channel emulators"],
];
const pairsOf = (list: typeof THINGS): Set<string> => new Set(list.flatMap(([programs, words]) => programs.split(" ").flatMap((program) => words.split(" ").map((word) => `${program} ${word}`))));
const OF_A_THING = pairsOf(THINGS);
/** Of the programs of `WITH_SUBCOMMAND`, what has commands or tasks of its own behind it, or takes a branch and a file alike: `git checkout a.ts` puts a file back. */
const EVERY_WORD_OF = pairsOf([
  ["cargo", "sqlx xtask make rustc rustdoc run r watch"],
  ["docker podman nerdctl", "model checkpoint sandbox desktop namespace kube artifact"],
  ["git", "checkout subtree svn flow"],
  ["npm", "audit start stop restart"],
  ["pulumi", "env"],
  ["pixi", "task"],
]).add("gh repo deploy-key").add("gh repo autolink");
/** Runners of a project's tasks: what stands behind a task says what that does, `npm run deploy staging` is not `… production`. */
const RUNS_TASK = new Set(["npm run", "npm run-script", "npm rum", "npm urn", "pnpm run", "pnpm run-script", "deno task", "composer run", "composer run-script", "go tool"]);
/**
 * Runners of a task or, where none has the name, of a program of the machine: `bun run git push`, `yarn sudo x`. The
 * kind is the one those words have alone, so none where they have none.
 */
const RUNS_PROGRAM = new Set(["bun run", "yarn run", "yarn", "pnpm", "npx", "bunx", "pnpx"]);
/** Tasks that look over what stands behind them: `bun run test a` and `bun run test b` are one. */
const CHECKS = /^(?:tests?|lint|type-?check|check|format|fmt)(?::[\w.:-]+)?$/;
/** What `pnpm` and `yarn` do themselves, to the packages or the tests that stand behind it. */
const THEIR_OWN = new Set(["install", "i", "add", "remove", "rm", "uninstall", "update", "up", "upgrade", "test", "t", "outdated", "list", "ls", "why", "audit", "info", "view", "link", "unlink", "dedupe", "prune"]);
/** What `bun` does itself beside those. Any other word is a script or a task: `bun db.ts status` is not `bun db.ts drop`. */
const OF_BUN = new Set(["a", "build", "init", "patch", "pm", "publish", "repl"]);
/** Programs that run the code they are given: their second word is the script, what stands behind it says what that does, and `-c`/`-e` code has no kind. */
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
  ...["npm explore", "pnpm recursive", "pnpm multi", "git filter-branch", "git difftool", "git mergetool", "git merge-index", "git instaweb", "nerdctl run", "nerdctl exec", "nerdctl compose", "nerdctl create"],
  ...["poetry run", "pdm run", "pipenv run", "hatch run", "rye run", "pixi run", "conda run", "mamba run", "bundle exec", "mise exec", "mise x", "mise run", "asdf exec", "nix run", "nix shell", "nix develop", "composer exec"],
  ...["docker create", "docker container create", "docker service create", "docker service update", "podman create", "podman container create", "podman unshare", "podman machine", "kubectl debug", "gh codespace", "gh cs"],
  // What is set there names a command that a later one runs: a pager, an editor, a hook, an alias.
  ...["git config", "npm config set", "npm config edit", "npm set", "pnpm config set", "pnpm set", "yarn config set", "gh alias", "gh config"],
  // What they are given to do can be a command of the shell: `.shell rm x`, `1e rm x`, `:!rm x`.
  ...["psql", "mysql", "mariadb", "sqlite3", "sed", "vim", "vi", "nvim", "ex", "ed", "emacs", "gdb", "crontab", "at", "batch"],
  ...["tmux", "screen", "nc", "ncat", "netcat", "socat", "sshpass", "autossh", "mosh", "ansible", "adb", "vagrant", "multipass", "lxc", "incus", "pct", "qm", "machinectl", "nix-shell"],
  ...["fakeroot", "xvfb-run", "unbuffer", "rlwrap", "prlimit", "cpulimit", "numactl", "torsocks", "proxychains", "proxychains4", "ltrace", "valgrind", "perf", "hyperfine", "watchexec", "entr", "direnv", "op", "doppler"],
  ...["nodemon", "concurrently", "cross-env", "cross-env-shell", "dotenv", "dotenvx", "npm-run-all", "run-s", "run-p", "start-server-and-test"],
]);
/** Where the system keeps its programs: one from there goes by its name, any other by the path it was run with. */
const OF_THE_SYSTEM = /^(?:\/usr(?:\/local)?)?\/s?bin\/[^/]+$/;

/**
 * The kind of a call — `<tool> <program> [<subcommand or script> [<what that runs>]]`, with its options — or null where it
 * has none. A program that takes a subcommand or runs a script has a kind only when one follows its name: a flag first (`git -C …
 * push`, `bash -c …`, `node -e …`) decides what it does by more than its name, and `bash ./test.sh` approved as similar
 * must not cover `bash -c "<anything>"`.
 */
export function similarKind(tool: string, params: Record<string, unknown>): string | null {
  const command = params.command;
  const words = typeof command === "string" ? literalWords(command.trim()) : Array.isArray(command) && command.every((part) => typeof part === "string") ? (command as string[]) : null;
  if (!words || words.length === 0) return null;
  const kind = kindOf(words, OF_THE_SYSTEM.test(words[0]!) ? basename(words[0]!) : words[0]!);
  const folder = typeof params.cwd === "string" ? params.cwd.trim() : "";
  return kind && kind.length <= LONGEST_KIND ? `${tool} ${kind}${folder && `\n${folder}`}` : null;
}

/** A longer one says nothing to who reads it on the prompt. */
const LONGEST_KIND = 200;
/** An option's name, and what is written on to it. A cluster of short ones is a name. */
const OPTION = /^(--?[A-Za-z][^=\s]*=|--[\w-]*$|-[A-Za-z]{1,5}$|-[A-Za-z])([\s\S]*)$/;
/** Options that say how long, how much is shown or how many at once: with another number behind it, it is no other command. */
const HOW_MUCH = /^(?:--(?:(?:[\w-]*-)?timeout|tail|lines|limit|max-count|depth|context|unified|jobs|(?:max-)?workers|maxWorkers|parallel|retries|width|bail|max-warnings)=|-[nCABUjw])$/;
const DIGEST = /~[0-9a-f]{12}(?= |$)/g;

/**
 * An option as a kind holds it: by its name, and by what is written on to it, `--pre=x`. That is held by its digest,
 * since the kind is read on the prompt and it can be a password. A number is none where the option only says how much
 * (`HOW_MUCH`), of a program this knows: `--timeout=60000` is no other command than `--timeout=30000`, `--replicas=0` is.
 */
function optionSaid(word: string, known: boolean): string {
  const [, name = word, value = ""] = OPTION.exec(word) ?? [];
  return !value || (known && /^\d+$/.test(value) && HOW_MUCH.test(name)) ? name : `${name}~${sha256Text(value).slice(0, 12)}`;
}

/** A word with a blank in it is one word: `x "a b"` is not `x a b`. */
const asOne = (word: string): string => (/[\s"]|^$/.test(word) ? JSON.stringify(word) : word);

/** The options among these words, each once and in one order. */
const optionsOf = (words: readonly string[]): string[] => [...new Set(words.filter((word) => /^-./.test(word)).map((word) => optionSaid(word, true)))].sort();

/** The kind of these words alone, the first of them said as `named`: a program by its name, and by its path where a runner was given one. */
function kindOf(words: readonly string[], named: string): string | null {
  const program = basename(words[0] ?? "");
  const [, sub, third] = words;
  const both = `${program} ${sub}`;
  if (!program || program.startsWith("-") || program.includes("=")) return null;
  if ([program, both, `${both} ${third}`].some((said) => RUNS_ANOTHER.has(said))) return null;
  if (setApart(program, words)) return null;
  const runner = RUNS_TASK.has(both) ? undefined : [both, program].find((said) => RUNS_PROGRAM.has(said));
  if (runner) {
    const rest = words.slice(runner === both ? 2 : 1);
    const theirs = /^(?:pnpm|yarn)$/.test(runner) && THEIR_OWN.has(rest[0] ?? "");
    if (theirs || (/^(?:bun|yarn|pnpm)\b/.test(runner) && CHECKS.test(rest[0] ?? ""))) return [runner, rest[0], ...optionsOf(rest.slice(1))].join(" ");
    const run = kindOf(rest, rest[0] ?? "");
    return run && `${runner} ${run}`;
  }
  const given = words.slice(1);
  const begins = sub !== undefined && !sub.startsWith("-");
  // All of it in its order: with two options changed about, each has the other's value behind it.
  const whole = (known: boolean) => [named, ...given.map((word) => asOne(/^-./.test(word) ? optionSaid(word, known) : word))].join(" ");
  const looks = LOOKS.has(both) && !given.some((word) => SECRET_KEPT.test(word));
  if ((EVERY_WORD.has(program) && !looks) || EVERY_WORD_OF.has(both) || EVERY_WORD_OF.has(`${both} ${third}`)) return begins ? whole(true) : null;
  if (program === "bun" && begins && !THEIR_OWN.has(sub) && !OF_BUN.has(sub) && !CHECKS.test(sub)) return whole(false);
  // `python3.11` is python. The run of digits is begun where it begins, or a long name of them is looked through again from each.
  const plain = program.replace(/(?<![\d.])[\d.]+$/, "");
  if (RUNS_CODE.has(plain) && !RUNS_TASK.has(both)) return begins ? whole(false) : null;
  // `gcc @opts` reads more of its options from that file.
  if (USED_ON.has(program)) return [named, ...given.filter((word) => word.startsWith("@")), ...optionsOf(given)].join(" ");
  if (!WITH_SUBCOMMAND.has(plain) && !RUNS_TASK.has(both)) return whole(false);
  // A workflow is a task of the repository, with its name behind `run`.
  const deep = both === "gh workflow" ? 3 : program === "gh" || RUNS_TASK.has(both) || OF_A_THING.has(both) ? 2 : 1;
  const said = words.slice(1, 1 + deep);
  if (said.length < deep || said.some((word) => word.startsWith("-"))) return null;
  const task = both === "gh workflow" || (RUNS_TASK.has(both) && !CHECKS.test(third ?? ""));
  return task ? whole(false) : [named, ...said, ...optionsOf(words.slice(1 + deep))].join(" ");
}

/** The kind as a person reads it on the prompt: the command's part, without the tool, and the folder by its name. */
export function similarLabel(kind: string): string {
  const [said = "", folder] = kind.slice(kind.indexOf(" ") + 1).split("\n");
  return `${said.replace(DIGEST, "…")}${folder ? ` in ${basename(folder)}` : ""}`;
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
