/**
 * What a command is on the fixed list for, which approval level asks about that, and what a line with several of them is
 * asked as.
 */

import { adminOnly, type HardlineClass } from "@nouride/shared";

export interface HardlineVerdict {
  /** Stable identifier, recorded in the audit log so classifier changes are traceable. */
  class: HardlineClass;
  /** Shown to the operator in the approval prompt. Written for a human deciding in a chat. */
  reason: string;
  /** A recursive delete outside the workspace on this machine, not over ssh: `shared-delete` where agents share a user. */
  recursive?: true;
  /** The other entries the same line is on the list for: it is asked as the strictest (`strictest`). */
  also?: readonly HardlineClass[];
}

/**
 * The entries `balanced` asks about, the default level.
 *
 * Four from the start — a `config.toml` changed, someone given access, the daemon stopped, a stored secret replaced or
 * deleted — and two more that are older than it and stay: a credential leaving (the secret guard, "off only under
 * `trusted`"), and the daemon's own state on an install where nothing else stands in front of it. Since then: what
 * every level asks, `trusted` too (`unwatched`, `shared-tools`, `persona`, `folder`, `machine-group`, `agent-copy`,
 * `people`, `setting`, `admin-setting`), and this machine's packages changed as root (`system-packages`).
 * Everything else on the list is `careful`'s alone.
 *
 * A class added here is a line in every text that names what `balanced` asks: the prompt's, `/approvals`, the
 * dashboard's and the docs' — `tests/llm/harness-levels.test.ts` fails until the prompt's names it.
 */
export const BALANCED_ASKS: ReadonlySet<HardlineClass> = new Set([
  "config",
  "access",
  "stop",
  "secret",
  "credential-out",
  "own-state",
  "shared-delete",
  "unwatched",
  "shared-tools",
  "system-packages",
  "persona",
  "folder",
  "machine-group",
  "agent-copy",
  "people",
  "setting",
  "admin-setting",
]);

/** Whether `balanced` answers a question of this class by itself — a question with no class it always does. */
export function autoApprovable(hardlineClass: HardlineClass | undefined): boolean {
  return hardlineClass === undefined || !BALANCED_ASKS.has(hardlineClass);
}

/** Asked at every level, `trusted` too. */
const NEVER_SKIPPED: ReadonlySet<HardlineClass | undefined> = new Set<HardlineClass>(["unwatched", "shared-tools", "persona", "folder", "machine-group", "agent-copy", "people", "setting", "admin-setting", "orchestrator-cli"]);

/** Whether a question of this class is asked at every level, `trusted` too: one no agent answers in a person's place. */
export function askedAtEveryLevel(hardlineClass: HardlineClass | undefined): boolean {
  return NEVER_SKIPPED.has(hardlineClass);
}

/** How much an entry asks for: whether every level asks it, then whether an admin alone answers, then whether `balanced` asks. */
function weight({ class: hardlineClass }: HardlineVerdict): number {
  return (askedAtEveryLevel(hardlineClass) ? 4 : 0) + (adminOnly({ hardlineClass }) ? 2 : 0) + (autoApprovable(hardlineClass) ? 0 : 1);
}

/**
 * What a line with several entries of the list on it is asked as: the one that asks most, and of equals the first. The
 * question says each one's reason, in the order of the line.
 *
 * Asked as the first one found, a line was answered by the level that answers that one: at `balanced` a force-push
 * needs nobody, and neither did the `config.toml` written after it.
 */
export function strictest(verdicts: readonly (HardlineVerdict | null)[]): HardlineVerdict | null {
  const found = verdicts.filter((one) => one !== null);
  if (found.length < 2) return found[0] ?? null;
  const most = found.reduce((asked, one) => (weight(one) > weight(asked) ? one : asked));
  const classes = new Set<HardlineClass>();
  const reasons: string[] = [];
  for (const one of found) {
    const before = classes.size;
    for (const each of [one.class, ...(one.also ?? [])]) classes.add(each);
    if (classes.size > before) reasons.push(one.reason);
  }
  classes.delete(most.class);
  return {
    class: most.class,
    reason: reasons.join("; "),
    ...(found.some((one) => one.recursive) ? { recursive: true as const } : {}),
    ...(classes.size > 0 ? { also: [...classes] } : {}),
  };
}
