/**
 * The size check's tables (`check-size.ts`): the files over a cap, each with the size it may reach and why it stays
 * whole, and the `any` the test suite still holds. Apart from the check because the tables are what changes most.
 */

/**
 * A file's budget: the size it may reach, and why it stays whole.
 *
 * The number and its reason are one entry, so they change together. The reason is today's, in at most `MAX_WHY`
 * characters: when each raise added a clause, the reasons became a changelog nobody read, and a raise went in with
 * nothing to weigh it against. What the file was is in git.
 *
 * The ratchet turns both ways. A file may not grow past its budget; a budget more than `HEADROOM` above its file is
 * slack that would let the file grow back unseen, and is reported until it is lowered; a file back under the cap
 * loses its entry. Raising a budget is allowed, with `why` rewritten to say what the lines are and why they belong in
 * this file. Contorting code to fit a number is not the point of the number.
 */
export interface Budget {
  lines: number;
  why: string;
}

/** Source files over `MAX_CODE_LINES`. */
export const BUDGET: Record<string, Budget> = {
  "packages/policy/src/hardline.ts": {
    lines: 584,
    why: "a security classifier: what an agent may never do without a human, the list as the host has it, and credential paths read word by word, asked of a path too. It grows by a rule (+6: agent-copy)",
  },
  "apps/engine/src/modules/config/schema.docs.ts": {
    lines: 508,
    why: "one annotation per setting, the list `config explain` and the dashboard read; it grows by an entry (the dashboard's trusted proxies, now), and splitting it would hide the list it is",
  },
  "apps/engine/src/modules/web/control/routes/chat.ts": {
    lines: 449,
    why: "the chat's routes together: upload, send with its page and model, live with a running call's line, transcripts with asked agents' answers and gone pages, files, delete, each held to its type and owner",
  },
  "apps/engine/src/modules/external-agents/index.ts": {
    lines: 781,
    why: "the service the agents' CLIs run under: which process a turn goes to and what it waits for, sessions (a chat's, a helper's, a restart's), sign-ins, models, lent tools, versions, installs, use",
  },
  "apps/engine/src/modules/external-agents/connection.ts": {
    lines: 430,
    why: "one CLI's process over ACP, whole: its start, sign-in, sessions opened, reopened, copied, left open for another process, set and let go, a prompt run, held or steered, use and refusals said, its stop",
  },
  "apps/engine/src/modules/external-agents/runner.ts": {
    lines: 529,
    why: "one turn of a CLI from its session to its answer: its key, mode and model, each prompt (when it runs, or a stop keeps it, what it leaves), what it is told first, steering, usage, a call's words",
  },
  "apps/engine/src/modules/cron/cron.store.ts": {
    lines: 502,
    why: "the job table, whose a job is, the daemon turning one off with why, `next_run_at` and a lasting job's end, a job checked unwritten, a removed job's waiting change unlinked; rules: `validate.ts`",
  },
  "apps/engine/src/modules/cron/scheduler.ts": {
    lines: 412,
    why: "the ticker: claim, catch up, run now, each kind's dispatch (+4: a mission drafted; +3: a run told its words are kept), a step run's hands. Step runs `step-runs.ts`, ends `ending.ts`, quiet `quiet.ts`",
  },
  "packages/persona/src/config.ts": {
    lines: 461,
    why: "a pack's `config.toml` mapped field by field, so each refusal names its file and field: one list, the pack's schema (a line: a CLI's pack needs no provider). Its MCP readers are the seam past a field",
  },
  "apps/engine/src/modules/jobs/jobs.store.ts": {
    lines: 547,
    why: "the background job table: command, helper and ask rows, every write to `jobs.status` in one class (one the last daemon left settled by its exit file too), its log sweep, services, who answered",
  },

  "apps/engine/src/boot/missions.ts": {
    lines: 409,
    why: "the missions' wiring: every port of the service bound to the daemon's parts, where to read what a mission reaches: learning, a CLI's leftovers, its model and effort, report, brief sent, its tool off",
  },
  "apps/engine/src/modules/tools/registry.ts": {
    lines: 418,
    why: "the built-in tools and one agent's toolset made of them: what it is offered, how each is gated and masked and what its gate needs first, what its prompt is told; what the daemon hands out itself",
  },
  "apps/engine/src/modules/tools/builtins/exec.ts": {
    lines: 436,
    why: "the exec tool's gate and run: each check a command passes before it starts, in order and rechecked in `execute`; a coding CLI's call waits what its minute has left after a person's answer, or is a job",
  },
  "apps/engine/src/modules/tools/builtins/files.ts": {
    lines: 410,
    why: "the file tools (`read`, `write`, `edit`), the one `resolve` every path goes through and each read via what it opened, so the guards and a window's answers are in one place",
  },
  "apps/engine/src/modules/tools/approvals.store.ts": {
    lines: 535,
    why: "the approval gate: one table and the requests in flight, asked, queued per chat, answered once, kept across a restart, and what a chat said no to, so a folder is not asked for again",
  },
  "apps/engine/src/modules/turns/turns.store.ts": {
    lines: 522,
    why: "the turn record, its question, causes, files, a sent file's artifact page, the clause leaving a delegate's turns out of a chat, queries, an agent's last end, asks handed on, marks, a call's words",
  },
  "apps/engine/src/modules/missions/missions.ts": {
    lines: 636,
    why: "the missions' one service (start, dispatcher and who it follows, a turn's shape and tier, its end, its model and effort (+6, read in `choice.ts`), ask, stop, pause, retry, slots, jobs, a brief, files)",
  },
  "packages/gateways/src/channels/telegram/gateway.ts": {
    lines: 416,
    why: "one Telegram connection: the bot it starts and waits on, its poll and a failed one, sends in parts at Telegram's pace, files, edits, buttons and links a refusal keeps, the menu; words beside",
  },
  "packages/gateways/src/commons/resilience.ts": {
    lines: 457,
    why: "what every gateway inherits: the connect loop and its teardown, backoff, a budget handed back, slow tries once spent, one connect more outside it, health checks, the send buffer and what drops it",
  },
  "packages/gateways/src/channels/discord/gateway.ts": {
    lines: 450,
    why: "one Discord connection: its client's events, sends in parts at Discord's pace, edits, the one-message limit, files as a set, buttons and links a refusal keeps, presence, reconnect, a login's timeout",
  },
  "apps/engine/src/modules/pipeline/inbound.ts": {
    lines: 405,
    why: "whether a message gets a turn and whose, every decision that costs nothing and their order: who could answer in the room, the door, the claim, commands and a command's reply, kept and archived",
  },
  "apps/engine/src/modules/reflection/index.ts": {
    lines: 403,
    why: "the learning loop in its order: a turn or mission observed, triage, the writing call, the draft raised and told, and the queue a person decides from; its buttons' wiring (cards, posted) is the growth",
  },
  "apps/engine/src/modules/pipeline/attachments.ts": {
    lines: 421,
    why: "the one place a message's files become what the agent gets (stored, shown, described, heard, transcribed, or put in a CLI's folder) and the note that says which, so note and parts agree",
  },
  "scripts/build/core.ts": {
    lines: 435,
    why: "the release build in the order a tarball is made: compile, check what is embedded, stage what goes beside the binary, pack, say what was built; staging is the seam; a Mac's own SQLite staged as lib/",
  },
  "scripts/check-sql.ts": {
    lines: 506,
    why: "the SQL lint: one reader of the code's SQL and three judges of it (text rules, plans, floors), and its lists of what is let through, one entry a line, which is how it grows; the plan half is the seam",
  },
  "packages/gateways/src/channels/whatsapp/gateway.ts": {
    lines: 487,
    why: "the WhatsApp adapter's one state machine (bridge up, number linked, sends held) every handler reads and writes, a logout waited for and checked, a number linked again, a group's people said on",
  },
};

/** Test files over `MAX_TEST_CODE_LINES`; new cases go in a file of their own. */
export const TEST_BUDGET: Record<string, Budget> = {
  "apps/engine/tests/tools/agent-copy.test.ts": {
    lines: 1_031,
    why: "the ten agreed cases of a copied sign-in and what two audits found, each on the one registry, database, folders and stand-in browsers set up here; names alone are in copy-places.test.ts",
  },
  "apps/engine/tests/external-agents/runner.test.ts": {
    lines: 1_272,
    why: "a CLI's turns against the fake CLI, each on the one `setup` that starts it: accounts, limits, sign-in, presets, modes, efforts and the one its usage keeps, earlier talk, lent tools, its last words",
  },
  "apps/engine/tests/pipeline/pipeline.test.ts": {
    lines: 3_853,
    why: "the pipeline's first suite, from before it was split, on the one `harness` it builds, whose stand-in notifier now answers an alert that asks; new cases go beside their module",
  },
  "apps/engine/tests/persona/reflection.test.ts": {
    lines: 2_079,
    why: "reflection end to end, written before `modules/reflection` was split, on its `enginePointedAt` harness; new cases go to tests/reflection/. Grew by its fixture's lines for new dials and an import",
  },
  "apps/dashboard/tests/mount.test.ts": {
    lines: 1_483,
    why: "every dashboard page mounted, and the cases that click through one; the harness is `mount-harness.ts`, so a page's new cases go in a file of their own",
  },
};

/**
 * `any` still present in the test suite, per file, at the count when this rule landed.
 *
 * The rule is not exempt for tests and should not be — a fake typed `any` cannot disagree with the
 * thing it stands in for, which is how a test starts agreeing with the bug. That is not theoretical
 * here: `PendingApproval` was narrowed to `{ id: string }`, its fixtures matched, and the CLI printed
 * `undefined` for four fields nobody's test could see.
 *
 * Ratcheted rather than fixed in the same commit as the rule, because 49 sites in seven files is a
 * separate piece of work and a rule that waits for it is a rule that does not land. Each of these may
 * go down and none may go up.
 */
export const ANY_BUDGET: Record<string, number> = {
  "apps/engine/tests/pipeline/pipeline.test.ts": 16,
  "apps/engine/tests/config/config-edit.test.ts": 14,
  "packages/runtime/tests/toml.test.ts": 6,
  "apps/engine/tests/daemon/setup.test.ts": 4,
  "apps/engine/tests/config/config-schema.test.ts": 3,
  "apps/engine/tests/tools/search-backends.test.ts": 2,
  "apps/engine/tests/helpers.ts": 2,
};
