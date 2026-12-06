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
    lines: 570,
    why: "a security classifier: what an agent may never do without a human, the list as the host has it, and credential paths read word by word, asked of a path too. It grows by a rule; a second way: own file",
  },
  "apps/engine/src/modules/config/schema.docs.ts": {
    lines: 495,
    why: "one annotation per setting, the list `config explain` and the dashboard read; it grows by an entry (the weekly tidy's two, now), and splitting it would hide the list it is",
  },
  "apps/engine/src/modules/web/control/routes/chat.ts": {
    lines: 446,
    why: "the dashboard chat's routes together: upload, send with its page and model, live, transcripts with the asked agents' answers, files, delete, each answer held to the wire's type and to whose it is",
  },
  "apps/engine/src/modules/external-agents/index.ts": {
    lines: 704,
    why: "the service the agents' CLIs run under: connections, sessions (a chat's, a helper's by key), sign-ins, models, lent tools and their key, versions, installs, use, what a CLI's words are masked of",
  },
  "apps/engine/src/modules/external-agents/runner.ts": {
    lines: 512,
    why: "one turn of a CLI from its session to its answer: its key, its mode, each prompt, what a session is told first (its sandbox, skills, credentials), steering, usage, calls, its words masked before kept",
  },
  "apps/engine/src/modules/cron/cron.store.ts": {
    lines: 498,
    why: "the job table, whose a job is, the daemon turning one off with why, where `next_run_at` moves and a lasting job's end is written, a job checked and not written (+3); rules are `validate.ts`",
  },
  "apps/engine/src/modules/cron/scheduler.ts": {
    lines: 409,
    why: "the ticker: claim, catch up, run now, each kind's dispatch (+4: a mission drafted, its notice waited for), a step run's hands. Step runs are `step-runs.ts`, a job's end `ending.ts`, quiet `quiet.ts`",
  },
  "packages/persona/src/config.ts": {
    lines: 470,
    why: "a pack's `config.toml` mapped field by field, so each refusal names its file and field: one list, the pack's schema (a line: a CLI's pack needs no provider). Its MCP readers are the seam past a field",
  },
  "apps/engine/src/modules/jobs/jobs.store.ts": {
    lines: 563,
    why: "the background job table: command, helper and ask rows, every write to `jobs.status` in one class (a job the last daemon left settled by its exit file too), its log sweep, services, who started it",
  },

  "apps/engine/src/boot/missions.ts": {
    lines: 414,
    why: "the missions' wiring: every port of the service bound to the daemon's parts, in the one place to read what a mission reaches: learning, a coding CLI's leftovers, its report and brief sent as files",
  },
  "apps/engine/src/modules/tools/registry.ts": {
    lines: 463,
    why: "the built-in tools and one agent's toolset made of them: what it is offered, how each is gated and masked, what its prompt is told; and the names the daemon hands out itself, no pack's mistake",
  },
  "apps/engine/src/modules/tools/builtins/exec.ts": {
    lines: 436,
    why: "the exec tool's gate and run: each check a command passes before it starts, in order and rechecked in `execute`; a coding CLI's call waits what its minute has left after a person's answer, or is a job",
  },
  "apps/engine/src/modules/tools/builtins/files.ts": {
    lines: 429,
    why: "the file tools (`read`, `write`, `edit`, `multi_edit`) with what each declares to the executor, and the one `resolve` every path goes through, so the path guards are read in one place; one import",
  },
  "apps/engine/src/modules/tools/approvals.store.ts": {
    lines: 523,
    why: "the approval gate: one table and the requests in flight, asked, queued per chat, answered once and kept across a restart, over one set of maps every step reads and writes",
  },
  "apps/engine/src/modules/turns/turns.store.ts": {
    lines: 515,
    why: "the turn record and the question it asked, its causes, the clause leaving a delegate's turns out of a conversation, the queries using it, asks and answers handed on (chat, asked agent, memory), marks",
  },
  "apps/engine/src/modules/missions/missions.ts": {
    lines: 606,
    why: "the missions' one service (start, dispatcher, a turn's shape and its end, ask, stop, pause, continue, going on after tries, slots, its jobs, what commands left); +4: a start's brief kept, then sent",
  },
  "packages/gateways/src/channels/telegram/gateway.ts": {
    lines: 408,
    why: "one Telegram connection: the bot it starts and what it waits on, its poll and what a failed one becomes, sends in parts at Telegram's pace, files, edits, buttons, the menu; words in files beside",
  },
  "packages/gateways/src/commons/resilience.ts": {
    lines: 457,
    why: "what every gateway inherits: the connect loop and its teardown, backoff, a budget handed back, slow tries once spent, one connect more outside it, health checks, the send buffer and what drops it",
  },
  "packages/gateways/src/channels/discord/gateway.ts": {
    lines: 438,
    why: "one Discord connection: its client's events, sends in parts at Discord's pace, edits, the one-message limit and a written id, files as a set, buttons, presence, reconnect, a login's timeout with why",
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
    lines: 503,
    why: "the SQL lint: one reader of the code's SQL and three judges of it (text rules, plans, floors), and its lists of what is let through, one entry a line, which is how it grows; the plan half is the seam",
  },
  "packages/gateways/src/channels/whatsapp/gateway.ts": {
    lines: 483,
    why: "the WhatsApp adapter's one state machine (bridge up, number linked, sends held) every handler reads and writes, a logout waited for, one logout signal checked, a number linked again",
  },
};

/** Test files over `MAX_TEST_CODE_LINES`; new cases go in a file of their own. */
export const TEST_BUDGET: Record<string, Budget> = {
  "apps/engine/tests/external-agents/runner.test.ts": {
    lines: 1_277,
    why: "a CLI's turns against the fake CLI, each on the one `setup` that starts it: accounts, limits, sign-in, presets, modes, efforts, earlier talk, lent tools, questions, its words before a step by itself",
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
    lines: 1_495,
    why: "every dashboard page mounted, and the cases that click through one; the harness is `mount-harness.ts`, so a page's new cases go in a file of their own",
  },
  "apps/engine/tests/llm/prompt.test.ts": {
    lines: 1_001,
    why: "prompt assembly: every section and its order, and the words that carry each rule; new cases go in a file of their own",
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
