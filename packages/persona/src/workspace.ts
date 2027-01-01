/**
 * The layout of `data/workspace/`, in one place.
 *
 * Three directories, and the distinction between them is the whole point:
 *
 * - `shared/` — every agent can reach it. The default working directory, because handover is the
 *   normal case in a multi-agent install.
 * - `private/<id>/` — one agent can reach it. Drafts, and work nobody else should pick up.
 * - `private/<id>/.scratchpad/` — one agent, and **disposable**. Artefacts that exist for a turn or
 *   two: a screenshot about to be sent, a download on its way to being converted.
 *
 * The scratchpad is not just a naming convention. `@nouride/policy` treats a delete inside a
 * `.scratchpad` as ordinary rather than hardline (see `SCRATCHPAD_DIRNAME`), so it is the one place
 * an agent can clear up after itself without a `destructive` prompt that the `balanced` approval level is not
 * allowed to answer. That only works if the agent actually puts throwaway work there, which is what the harness
 * section of the prompt tells it.
 *
 * Nested *inside* `private/` rather than being a fourth top-level directory: it is already covered by
 * the workspace root the agent has, so `read`, `write` and `send` reach it with no new sandbox
 * entry — and a scratchpad another agent could read would not be scratch, it would be handover.
 *
 * The functions live here rather than on the pipeline because three callers need the same paths — the
 * pipeline creates them, the prompt names them, and the retention sweep walks them — and three
 * derivations of one layout is how a directory ends up created in one place and swept in another.
 */

import { fileOwner, join, linkAt, listDir, namesIn, removePath, runCommand, statFile } from "@nouride/runtime";
import { SCRATCHPAD_DIRNAME } from "@nouride/policy";
import { createLogger } from "@nouride/shared";

const log = createLogger("workspace");

/** Reachable by every agent. Where handover happens, and the default cwd. */
export function sharedWorkspace(workspaceDir: string): string {
  return join(workspaceDir, "shared");
}

/**
 * One agent's own directory.
 *
 * A sibling of `shared/`, not a child: nested, an agent listing the shared directory would see every
 * other agent's private folder sitting inside it.
 */
export function privateWorkspace(workspaceDir: string, agentId: string): string {
  return join(workspaceDir, "private", agentId);
}

/**
 * Why a new agent cannot have an id: its private folder holds files already and no agent has it. A removed agent left
 * them, its coding CLI's sign-ins too, or another one put them there, and the new one would start with them as its own.
 * One that may not be read is taken to hold some. Null where there is nothing but a scratchpad.
 */
export function leftoverPrivateFolder(workspaceDir: string, agentId: string): string | null {
  const names = namesIn(privateWorkspace(workspaceDir, agentId));
  if (names?.every((name) => name === SCRATCHPAD_DIRNAME)) return null;
  const said = `workspace/private/${agentId}/`;
  return names
    ? `${said} holds files already and no agent has it: the new agent would start with them as its own. Move them away or remove them first, or take another id.`
    : `${said} is there already, may not be read, and no agent has it: the new agent would start with what it holds as its own. Move it away or remove it first, or take another id.`;
}

/**
 * Where an agent's commands start: a coding CLI's in its own folder, which its CLI runs from, any other's in the shared
 * one. Asked before a first command, so a folder an agent was closed out of on purpose is not taken for one it fails in.
 */
export function commandsStartIn(workspaceDir: string, agent: { id: string; external: boolean }): string {
  return agent.external ? privateWorkspace(workspaceDir, agent.id) : sharedWorkspace(workspaceDir);
}

/** The disposable corner of an agent's private directory. */
export function scratchpadFor(privateDir: string): string {
  return join(privateDir, SCRATCHPAD_DIRNAME);
}

/**
 * `$1` minutes, then the entries: each removed, but for a folder with something changed in it that recently, or one that
 * could not be looked through. Says which were not read and which `rm` failed on, by their place among them.
 */
const REMOVE_QUIET = `age=$1; shift; at=0
for entry; do
  at=$((at + 1))
  if [ -d "$entry" ] && [ ! -L "$entry" ]; then
    hit=$(find "$entry" -mmin "-$age" -print -quit) || { [ -n "$hit" ] || echo "unread $at"; continue; }
    [ -z "$hit" ] || continue
  fi
  rm -rf -- "$entry" || echo "failed $at"
done`;

/**
 * Delete scratchpad entries older than `days`, across every agent. Returns how many went.
 *
 * A sweep rather than a delete at the end of the turn, and that is the part worth being explicit
 * about: the obvious design is to remove the screenshot once it has been sent, and it is wrong. The
 * next message is often *about* the file — "kirim ulang yang tadi", "crop bagian atasnya" — and an
 * agent that binned it a second after sending has to do the work again, if it still can. Keeping it
 * for a few days costs a few megabytes and answers the follow-up.
 *
 * Per entry by mtime, not per directory as the tool-output spill does: a scratchpad's files are
 * unrelated to each other, so a fresh one is no reason to keep a stale one. A folder stays while anything
 * in it changed within the days: its own time moves only when something is added straight in it, and a
 * checkout worked in an hour ago went whole. `0` disables the sweep rather than deleting everything — the
 * same off position every other retention knob uses.
 *
 * Removed as the agent whose scratchpad it is (`SandboxOptions.agent`): where each agent runs as its own user (0.8.0)
 * the scratchpad and everything in it are that user's, and the daemon may not remove them — the sweep failed on every
 * entry, live, and a scratchpad kept growing. Elsewhere that runs as the daemon, as it always did.
 *
 * What the agent could not remove, the daemon tries only where the private folder is its own: every agent's where they
 * share its user, and that of an agent deleted, which it took over. A scratchpad that is a link is not looked into at
 * all. An agent can put a link there, and the daemon may delete what the agent may not: its settings, its database,
 * another agent's work.
 *
 * Failures are logged and skipped. This runs on a boot-and-daily timer, and a file that cannot be
 * removed — a permission, a mount that went away — must not take the rest of the sweep with it.
 */
export async function sweepScratchpads(workspaceDir: string, days: number, now: number = Date.now()): Promise<number> {
  if (days <= 0) return 0;
  const cutoff = now - days * 24 * 60 * 60_000;
  let removed = 0;

  for (const agent of listDir(join(workspaceDir, "private"))) {
    if (!agent.isDirectory) continue;
    const own = privateWorkspace(workspaceDir, agent.name);
    const scratchpad = scratchpadFor(own);
    const leads = linkAt(scratchpad);
    if (typeof leads === "string") log.warn("a scratchpad that is a link is not swept", { agent: agent.name, path: scratchpad, to: leads });
    if (leads !== null) continue;
    const stale = listDir(scratchpad)
      .map((entry) => join(scratchpad, entry.name))
      .filter((path) => {
        const stat = statFile(path);
        return stat !== null && stat.mtimeMs < cutoff;
      });
    if (stale.length === 0) continue;
    // `find -mmin` counts from the real clock, whatever `now` says the cutoff is.
    const minutes = Math.ceil((Date.now() - cutoff) / 60_000);
    const run = await runCommand(["sh", "-c", REMOVE_QUIET, "sh", String(minutes), ...stale], {
      cwd: scratchpad,
      env: { PATH: "/usr/bin:/bin" },
      timeoutMs: 120_000,
      maxOutputBytes: 8192,
      agent: agent.name,
    }).catch(() => null);
    const said = new Set(run?.stdout.split("\n"));
    // Asked of the folder above, which the agent cannot put another in the place of.
    const ours = fileOwner(own) === process.getuid?.();
    const [unread, left]: [string[], string[]] = [[], []];
    for (const [index, path] of stale.entries()) {
      const stat = statFile(path);
      if (stat === null) {
        removed += 1;
        continue;
      }
      // A folder goes from here only when it was found quiet and `rm` failed on it.
      if (stat.isDirectory && !said.has(`failed ${index + 1}`)) {
        if (!run || run.exitCode !== 0 || said.has(`unread ${index + 1}`)) unread.push(path);
        continue;
      }
      if (!ours) {
        left.push(path);
        continue;
      }
      try {
        removePath(path);
        removed += 1;
      } catch (err) {
        log.warn("could not remove a stale scratchpad entry", { path, error: String(err) });
      }
    }
    if (unread.length > 0) log.warn("a scratchpad folder could not be looked through, so it stays", { agent: agent.name, paths: unread });
    if (left.length > 0) log.warn("the agent could not remove these from its scratchpad, so they stay", { agent: agent.name, paths: left });
  }

  return removed;
}
