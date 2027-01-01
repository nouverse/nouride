/**
 * One line at the exact error where agents used to start improvising.
 *
 * What an agent actually reacts to is the error in front of it, and each of these errors has one right answer that
 * the error itself does not give: `externally-managed-environment` does not say a venv is already on
 * PATH, `sudo: command not found` does not say there is a door for system packages, `Exec format error`
 * reads like a corrupt download. Without the line, the next call was `--break-system-packages`, a
 * scratchpad venv, or a parser written from memory.
 *
 * Matched on the tail of a command's output — where the error is — by the error's own wording, not by
 * the exit code. Agents capture a status with `; echo "EXIT:$?"`, which makes the command as a whole
 * succeed: on the live box `sudo true 2>&1; echo "EXIT:$?"` exited 0 and the hint, keyed on failure,
 * never showed. Every pattern here is something a tool prints when it fails, and seeing one in a
 * passing command means the failure was swallowed, not that it did not happen. One hint at most, the
 * most specific first: a missing glibc also exits 127, and the useful sentence is about the C library,
 * not about installing something that is already there.
 *
 * A program that is not installed carries the install steps, and only then. They were a line of the harness that
 * every request of every agent with a shell carried, read once at the start of a conversation and needed by the few
 * turns that meet a missing program. Watched twice on the live box, on the same PDF: `pdftotext` was not installed,
 * the first attempt returned `Executable not found in $PATH`, and both times the next move was a `python3 -c` parser
 * written from memory. It worked, which is why it looked fine. What the operator never got was the sentence that
 * would have fixed it for good: poppler is not installed, here is the line. A one-line install is reviewable and
 * reusable and is the operator's decision about their own machine; the parser nobody reads is the part to avoid. The
 * ladder is the one a skill marked UNAVAILABLE gives (`installLadder`), so the two cannot drift, and it has no "if
 * they told you to install, install" escape hatch: it already says to install, and the approval gate is where a
 * person says no. A background job's end has no call to take the steps from, so its hint says to install the program or to
 * name it, without them.
 */

import { anothersFolder, type OwnFolders } from "@nouride/policy";
import { agentCommandsHaveOwnUsers, dirname, readHeadSync, statFile } from "@nouride/runtime";
import { pythonEnvDir } from "@/modules/toolchain/env.ts";
import { describeHost } from "@/modules/toolchain/facts.ts";
import { pythonEnvState } from "@/modules/toolchain/python.ts";

const TAIL_CHARS = 4096;

/** Where installs land: `$NOURIDE_BIN` is the agent's own bin where it is its own user (`ownUserEnv`), and its Python env too. */
const noInstallWall = () =>
  "Global installs need no root here: `npm i -g`, `bun add -g`, `pipx install`, `go install` and `cargo install` land in $NOURIDE_BIN, and `pip install` in " +
  (agentCommandsHaveOwnUsers() ? "your own Python env." : "the shared Python env.");

const RULES: { when: (tail: string, exitCode: number | null) => boolean; say: (installSteps?: () => string) => string }[] = [
  {
    when: (tail) => tail.includes("externally-managed-environment"),
    say: () => {
      const env = pythonEnvState();
      if (env?.state === "ready") {
        const whose = agentCommandsHaveOwnUsers() ? "your own env's, with what is installed for every agent importable too" : "the shared env's";
        return `That is the system's own Python, which refuses pip (PEP 668). The \`python3\` and \`pip\` on your PATH are ${whose}: plain \`pip install <pkg>\` works there, no flags. Never \`--break-system-packages\`.`;
      }
      const dir = process.env.NOURIDE_BIN ? pythonEnvDir(dirname(process.env.NOURIDE_BIN)) : "<the install>/.nouride/opt/python";
      const missing = env?.state === "failed" && env.why.includes("python3-venv") ? "First `nouride pkg install python3-venv` (or ask the operator for it), then " : "";
      return `That is the system's own Python, which refuses pip (PEP 668), and the shared env is not built yet. ${missing}\`python3 -m venv --system-site-packages ${dir}\` builds it (it is already on your PATH), and \`pip install <pkg>\` works from then on. Never \`--break-system-packages\`, never a venv in the scratchpad.`;
    },
  },
  {
    when: (tail) => /GLIBC_\d|required file not found|ld-linux[\w.-]{0,60}: No such file|ld-musl/.test(tail),
    say: () => `Built for another C library, or a newer glibc than this host has. This host is ${describeHost()}: take the static or musl build of the same release.`,
  },
  {
    when: (tail) => /Exec format error|cannot execute binary file/.test(tail),
    say: () => `Built for another architecture. This host is ${describeHost()}: download that build.`,
  },
  {
    when: (tail) => /sudo: (command )?not found|sudo: .{0,200}(no new privileges|password is required|not in the sudoers|effective uid is not 0)|sudo: unable to/.test(tail),
    say: () =>
      `There is no sudo here, by design. ${noInstallWall()} A system package goes through \`nouride pkg install <pkg>\` where this box allows it; otherwise name it for the operator.`,
  },
  {
    when: (tail) => /ERR_PNPM_NO_GLOBAL_BIN_DIR|Unable to find the global bin directory/.test(tail),
    say: () => "pnpm has no global bin directory here: `npm i -g <pkg>` installs the same package into $NOURIDE_BIN.",
  },
  {
    when: (tail) => /linker [`'"]?cc[`'"]? not found|\b(gcc|cc|x86_64-linux-gnu-gcc): (command )?not found|command '(x86_64-linux-gnu-)?gcc' failed|unable to execute '(x86_64-linux-gnu-)?gcc'/.test(tail),
    say: () => "There is no C compiler here. `nouride pkg install build-essential` where this box allows system packages; otherwise use a prebuilt binary or wheel.",
  },
  {
    when: (tail) => /\b(EACCES|EROFS|Permission denied|Read-only file system)\b/.test(tail) && /\s'?\/usr\//.test(tail),
    say: () => `/usr is the system's, and read-only to you. ${noInstallWall()} Never \`sudo\` or \`--prefix /usr/local\`.`,
  },
  {
    // A folder outside the agent's own: as its own user it is kept out of a person's folder, and the way in is the ask,
    // never the person running sudo or changing the folder's rights, which is what agents wrote them instead.
    when: (tail) => /\b(EACCES|EROFS|Permission denied|Read-only file system)\b/.test(tail) && /(^|[\s'"`:(])\/(home|srv|mnt|media|opt|data|var|Users)\//.test(tail),
    say: () =>
      "A folder outside your own is closed to you until a person lets you in: ask for it with `folder` (once, for the folder or its repository), then go on. Never tell a person to run sudo or change its permissions.",
  },
  {
    // SIGTERM, which leaves no words to match. A Nouride user's agent ran `pkill -f '<its daemon>'; sleep 3; echo …`
    // and got "exit code 143" and nothing else, again and again: the pattern was in the command's own line, so `pkill`
    // stopped the shell running it, and the agent concluded every command's output was being cut (0.8.6).
    when: (_tail, exitCode) => exitCode === 143,
    say: () =>
      "Exit 143 is SIGTERM: something stopped this command's shell. A `pkill -f` or `killall` whose pattern is in this " +
      "command's own line stops the shell running it, and nothing after it runs. Match with a pattern the line does not " +
      "contain (`pkill -f '[c]ctv-daemon'`), or find the pid with `pgrep -f` and kill that.",
  },
  {
    // The shell's own report of a missing program — `bash: line 1: rg: command not found` — or exit 127.
    when: (tail, exitCode) =>
      exitCode === 127 || /(^|\n)\S*\b(ba|da|z)?sh: ((line )?\d+: )?[^\s:]+: (command )?not found|Executable not found in \$PATH/.test(tail),
    say: (installSteps) =>
      "Not installed, and not a reason to improvise a replacement: a parser or script written from memory is the part nobody can review. What is in $NOURIDE_BIN is listed under RUNTIME." +
      (installSteps ? ` Install what is missing, in this order: ${installSteps()}` : " Install what is missing, or name the exact program and the package that provides it."),
  },
];

/**
 * At another agent's private folder, where each agent is its own user: nobody is let in there, so the ask the line for any
 * other folder names (`folder`) is refused, and what there is to have is a copy.
 */
const ANOTHERS =
  "That is in another agent's private folder, which no other agent is let into: do not ask for it with `folder`. For a copy of a file there, or of that agent's sign-in to a site, ask with `agent_copy`. What you work on together goes in the shared folder.";

/** A shell's own report of a file it may not run, by its full path: `bash: line 1: /a/deploy.sh: Permission denied`. */
const NOT_RUN = /(?:^|\n)(?:\S*\/)?(?:ba|da)?sh: (?:(?:line )?\d+: )?(\/[^\n:]+): Permission denied/;

/** A script in a folder the agent holds that only lacks its executable bit, which no ask to be let in mends. */
function notExecutable(tail: string, { privateDir, folders }: OwnFolders): string | null {
  const path = NOT_RUN.exec(tail)?.[1];
  if (!path || ![privateDir, ...folders].some((folder) => path.startsWith(`${folder}/`))) return null;
  const file = statFile(path);
  if (!file || file.isDirectory || file.mode & 0o111) return null;
  // A file that is no script is refused the same way where a line only writes to it.
  return path.endsWith(".sh") || String.fromCharCode(...(readHeadSync(path, 2) ?? [])) === "#!" ? path : null;
}

/**
 * The hint for a command's output, or null. `installSteps` says how to install a program that is missing: absent, a shorter
 * line does. `own`: what is the agent's, beside which the others' private folders are.
 */
export function execHint(output: string, exitCode: number | null, installSteps?: () => string, own?: OwnFolders): string | null {
  const tail = output.slice(-TAIL_CHARS);
  const refused = tail.split("\n").filter((line) => /\b(EACCES|Permission denied)\b/.test(line));
  if (own && anothersFolder(refused, undefined, own) !== null) return `[hint] ${ANOTHERS}`;
  const script = own ? notExecutable(tail, own) : null;
  if (script !== null) return `[hint] \`${script}\` is not executable. Run it through its interpreter (\`bash <file>\` for a shell script), or \`chmod +x\` it first.`;
  const rule = RULES.find((candidate) => candidate.when(tail, exitCode));
  return rule ? `[hint] ${rule.say(installSteps)}` : null;
}

/**
 * What an agent is told when the kernel stopped the agents' commands for memory while one ran (0.7.19). The exit cannot
 * say so: a pipeline's code is its last command's, and on the live box `head | tail | wc -c` with `tail` killed came
 * back "exit 0, output 0" — which the agent reported as the command having worked.
 */
export function oomKillNote(kills: number): string {
  const what = kills === 1 ? "a process" : `${kills} processes`;
  return (
    `[while this ran, the kernel stopped ${what} of the agents' commands for memory: together they may use only so ` +
    "much, so the daemon keeps answering (`nouride doctor` says how much). Treat the output as cut short whatever the " +
    "exit code says, and run less at once.]"
  );
}
