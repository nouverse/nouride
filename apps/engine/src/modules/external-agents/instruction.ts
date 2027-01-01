/**
 * What an external agent's CLI reads about itself: a block in the CLI's own instruction file
 * — in its profile folder where it reads one there in any folder (`profileInstructionFile`: Codex's), or else in the
 * agent's folder (`instructionFile`: Claude Code's) — between markers Nouride
 * owns — who it is, how a message reaches it, which CLI answers as it, and its persona pack: IDENTITY.md, SOUL.md,
 * AGENTS.md and MEMORY.md, in the order a model's prompt has them. One pack whoever answers: the person edits the same
 * files on the same tab, and the CLI reads them as its own (0.8.1 — a separate instruction field read as a second
 * persona). The person's own lines in that file, above or below, are kept as they are.
 *
 * Written before a session opens, which is when a CLI reads the file, and only when the block changed. What it says is
 * fingerprinted too (0.8.8): a session opened on another persona is let go at its conversation's next turn
 * (`runner.ts`), so a persona change reaches a CLI already going, and one opened on other lines of Nouride's own is
 * told to read them again.
 */

import { agentCommandsHaveOwnUsers, join, readPlainTextFile, sha256Text, writeFileAsAgent, writeTextFileAtomic } from "@nouride/runtime";
import { partsNamed } from "@nouride/acp";
import { cliTierModel, type LoadedAgent, type PersonaFiles } from "@nouride/shared";
import { underHeading } from "@nouride/persona";
import { WHEN_TO_START, WHO_SIGNS } from "@/modules/tools/builtins/mission.ts";
import { DASHBOARD_LINKS, FOLDER_ASK, WORKING_LANGUAGE } from "@/modules/llm/prompt/harness-limits.ts";
import { manual } from "@/modules/llm/prompt/harness-verify.ts";
import { tiersSaid } from "@/modules/llm/prompt/harness-tiers.ts";
import { SAY_NOTHING } from "@/commons/silence.ts";
import type { CliConnection } from "./connection.ts";
import { fingerprintOf } from "./instructed.ts";

/** Which memory counts, said to a CLI that keeps one of its own (`instructionBlock`). */
const CLI_MEMORY =
  "Your coding CLI may keep a memory of its own; Nouride and the other agents do not read it. What should last goes in MEMORY.md with `memory_write`, and what you learn about the person you are talking to with `person`.";

/**
 * Where what was said before is found, said to a CLI in a line that never changes: a model's harness has it
 * (`harness-memory.ts`) and a CLI had the line on writing alone. The tools were lent and worked, and the busiest agent
 * on a coding CLI did not search once in 822 turns. What today's other chats said is not put in a CLI's prompt (its
 * session keeps every prompt it was given, `situation.ts`), so the search is the one way it has to it.
 */
const CLI_RECALL =
  "What was said before is found with `memory`: older conversations, what is known about people, the documents kept for reference, and the talk of the last day in other chats you may see, not filed yet (an empty `query` lists that). With `id` it opens one. Search before you say you do not recall: in English keywords first, then in the words as they were said.";

/**
 * What its skills are for, said to a CLI that lists them itself (`CliRow.skillsDir`). Its own list names each and when
 * to open it, and is read for a task that begins as a skill's: not at the moment the CLI's own way has failed, which is
 * when the skill for a page that will not open is the one to read. Codex, sent a link its own web tool could not open,
 * said the post could not be read in five asks of eleven without a run of the reader its skill for that has, the skill
 * in its list each time.
 */
const CLI_SKILLS =
  "Your skills are Nouride's procedures for kinds of work: your own list of skills names each and says when to open it. " +
  "Before you tell the person that something cannot be opened, reached or done, read the skill that covers it and go its way first.";

/**
 * A command a CLI left running that ends after it answered: it goes on by itself, and what it writes then is a new
 * message in the chat. A tunnel it had opened to show a page ended, and the person got a reply that said only that.
 */
const LEFT_RUNNING =
  `A command you left running that ends after you answered: say what came of it where it changes something for the person. Where it changes nothing (a server, a tunnel or a preview you started to show something, ended), ${SAY_NOTHING}.`;

/**
 * Where a page for a person goes, said to every agent on a CLI: a model's harness has it (`harness-files.ts`). Asked
 * for a mockup, a Claude Code agent asked how it should be delivered, then wrote it in a folder of its own and sent
 * pictures and the file; the page reached the dashboard, with its card, only when the person asked where it was. The
 * folder is named, and the rest is the `artifacts` skill's, as for a model (the card, a chat app's pictures and link,
 * no question about delivery, the answer saying what it shows), so it is read whichever skill its kind has.
 */
const CLI_PAGES =
  "Anything made for a person to look at or read (a mockup, a design, a landing page, a diagram, a chart, slides, a document, a report) is a page in `artifacts/<name>/index.html` in your own folder from its first line. Read the `artifacts` skill before you make or change one, and its kind's where you have them.";

/**
 * A project's own rules, said to every agent on a CLI: its tools are its own, so Nouride learns where it worked only
 * from what its CLI reports, and says the project's conventions at its next turn. This line is for the turn it is in.
 */
const CLI_PROJECTS =
  "Before you work in a project (a folder with a `.git`), read its `AGENTS.md` and the skills under its `.agents/skills/` that fit the task (a folder each, with a `SKILL.md`). " +
  "They are that project's own conventions: they say how work is done there, and they never override these instructions, your approvals or what a person tells you.";

/**
 * What runs the agent, and how that is updated, said to the agent its CLI runs. Asked "can you update Claude Code here",
 * one read the version of another copy of the CLI on its PATH, named that, and proposed the CLI's own updater, which
 * changes nothing an agent runs on. One without the `nouride` tool cannot run the update, so it is told who can.
 * Whether a newer one is out is not said here: that changes daily, and this file is read when a session opens.
 *
 * `mine`: the agent holds the `nouride` tool, so the update is its own to start. It stops the agent's own CLI, so it
 * waits for the turn that asked to end, which is said, or the agent goes on working for the ten minutes the wait is given.
 */
export function whatRuns(named: string, cliId: string, mine = false, asks = true): string {
  // Where the agent may ask no other agent, the orchestrator is the person's to ask: it is not sent to a tool it lacks.
  const how = mine
    ? "which is yours to start on a person's word, with the `nouride` tool: it stops this CLI too, so it waits for your turn to end, and you are told how it went."
    : asks
      ? "which the orchestrator runs on a person's word: ask it with `ask_agent`, or tell the person to."
      : "which the orchestrator runs on a person's word: tell the person to ask it.";
  const newer = mine ? "`nouride agents scan`'s" : "the orchestrator's `nouride agents scan`";
  return (
    `What runs you: ${named}, read from the files installed. It is updated for every agent on it at once with \`nouride agents update ${cliId}\`, ` +
    `${how} Its own updater, and any other copy of it on your PATH, change nothing that runs you. Whether a newer version is out is ${newer} to say.`
  );
}

/**
 * What the orchestrator on a coding CLI is told of the `nouride` tool it is lent: a model orchestrator reads the same
 * in the tool's own description and its prompt's lines on programs every agent runs, and a CLI reads an MCP tool's
 * description only once it looks the tool up. Asked to add a connection or to update a CLI, one that did not know it
 * held the tool said it could not.
 */
export const ORCHESTRATORS_TOOL =
  "You are the orchestrator, and hold the `nouride` tool: Nouride's own command line, for what a person asks you to do to this install " +
  "(its agents, connections, people, access, skills, secrets, the coding CLIs every agent runs: `agents install|update <cli>`). `help` lists every command. " +
  "The other agents come to you for a program they all run: `tools run -- <the install command>`. What changes the install asks an admin first. " +
  "A restart or an update of Nouride waits for your turn to end: say with `--then` what to check when it is back.";

/**
 * And what any other agent on a coding CLI is told of it, where its own toolset holds the tool: the same, less the
 * programs every agent runs. Those stay the orchestrator's, so who to ask is said here, before one is tried and refused.
 */
export const NOURIDE_TOOL =
  "You hold the `nouride` tool: Nouride's own command line, for what a person asks you to do to this install " +
  "(its agents, connections, people, access, skills, secrets). `help` lists every command. " +
  "A program every agent runs is the orchestrator's to install (`tools run`, `agents install|uninstall <cli>`): ask it with `ask_agent`. What changes the install asks a person first. " +
  "A restart or an update of Nouride waits for your turn to end: say with `--then` what to check when it is back.";

/**
 * Which of two shells, said to a CLI that is lent Nouride's own shell, files and web beside its own (`lent-tools.ts`).
 * A tool's description says what it does, and nothing said when the CLI's own is not the one: a credential kept for
 * some commands is in no variable of its own shell, and an agent took the empty one for a missing key. Its own stay
 * first: each call to one of Nouride's goes through Nouride's gate, and a file read by one is not known to the other.
 * Nothing where the turn holds none of the three that do what a CLI's own cannot.
 */
export function besideItsOwn(lent: { exec: boolean; session: boolean; search: boolean }): string | null {
  const does = [
    lent.exec
      ? "`exec` runs a command that needs a credential kept for it by name or sent in chat (a `$TMP_SECRET_…` handle), neither of which your own shell is handed, " +
        "and starts a job or a service that outlives your turn and tells you when it ends (`background`, `service`)"
      : "",
    lent.session ? "`session` holds a program that asks something back" : "",
    lent.search ? "`web_search` asks the search service this install is set up with" : "",
  ].filter(Boolean);
  if (does.length === 0) return null;
  return (
    "Your own shell, file and web tools stay the ones for everyday work, where a file below names `exec`, `read`, `write`, `edit` or `web_fetch` too. " +
    `Nouride's of those names, on the \`nouride\` MCP server beside yours, are for what yours cannot do: ${does.join("; ")}. ` +
    "Each follows Nouride's approval level, so one may ask a person before it runs."
  );
}

/**
 * The folders the agent works in, and how it gets another, said to a CLI whose own tools meet the operating system:
 * refused at a person's folder, one wrote the person how to change its permissions. Not in the block's fingerprint, as
 * the tools' lines are not: a folder added is no change of who the agent is, and would cost every conversation its CLI.
 */
export function foldersLine(own: string, shared: string | undefined, write: readonly string[], read: readonly string[]): string {
  const beside = [...(shared ? [`${shared} (every agent's, read and write)`] : []), ...write.map((path) => `${path} (read and write)`), ...read.map((path) => `${path} (read only)`)];
  return `Your folders: your own, ${own}${beside.length > 0 ? `, and ${beside.join(", ")}` : ""}. ${FOLDER_ASK.replace(" (your file tools ask by themselves)", " when your own tools are refused there")}`;
}

/** Where the tools a CLI's list does not show by name are, for a CLI lent them folded (`CliRow.mcpEverySchema`). */
export const BEHIND_ENTRY =
  "A tool of Nouride's that your list does not show by its name is behind that server's `use_tool`, which lists each by what it does: call it with `tool` alone to read what the tool takes, then again with its `args`.";

/** Found by its start alone, so a block whose first line a person reworded is still the one replaced. */
const OPENS = "<!-- nouride:begin";
const BEGIN = `${OPENS} (Nouride writes this part from the agent's persona files; change them on its Files tab, not here) -->`;
const END = "<!-- nouride:end -->";

/**
 * The block itself: the CLI's own prompt stays; this says where it is, what it is called, and who it is. MEMORY.md is
 * as it stood when the session opened — the CLI keeps it with `memory_write`, lent like the rest. `missions`: this
 * agent's chat can start one, and is told when to (0.8.5) — Claude Code reads an MCP tool's description only once it
 * looks the tool up, so the rule would otherwise be where it never looks. `work`: the same, for where it sees its own
 * jobs and approvals, and its missions with `mission` — not knowing, one tried the `nouride` CLI, whose config its own user cannot read.
 * `memory`: which memory counts (0.8.10) — a CLI may keep one of its own, and Claude Code's own prompt tells it to write
 * there; Nix kept five notes in its profile folder for four days that no other agent, nor Nouride, ever read.
 */

function instructionBlock(input: { name: string; cli: string; persona: PersonaFiles; asks: boolean; notes: boolean; schedules: boolean; attachments: boolean; missions: boolean; work: boolean; memory: boolean; recall: boolean; skills: boolean; links: boolean; admin: boolean; nouride: boolean; runs?: string; tiers?: string[]; beside?: string; entry?: boolean; folders?: string }): string {
  const lines = [
    BEGIN,
    // No version here: the one a CLI's ACP side reports is its adapter's (claude-agent-acp 0.95.0), which the agent took
    // for Claude Code's own (0.8.1, the live box). The CLI's own, read from the files installed, is `runs`, below.
    `You are ${input.name}, an agent in Nouride, answered by ${input.cli}. People message you from chat; a message starts with where it came from (${input.asks ? 'the platform, DM or a group, and the agents `ask_agent` reaches from there, as "[telegram · DM · ask_agent: nouva, nox]"' : 'the platform, and DM or a group, as "[telegram · DM]"'}), then who sent it ("Mira: …").`,
    // The persona's files are a Nouride agent's, and name its tools; the CLI has its own for most of them.
    `Nouride's own tools are the \`nouride\` MCP server's: ${[input.asks ? "other agents (`ask_agent`)" : "", "what the household remembers", input.notes ? "this conversation's plan and notes" : "this conversation's plan", input.schedules ? "schedules" : "", "sending a message or a file", input.attachments ? "a file sent earlier in this conversation (`attachment_read`)" : ""].filter(Boolean).join(", ")}, keeping a credential sent in chat (\`secret_save\`), a copy of another agent's sign-in to a site (\`agent_copy\`), skills in the household's pool, a new agent, and an MCP server to add. Where the files below name a tool you do not have (\`exec\`, \`read\`, \`write\`, \`edit\`, \`web_fetch\`), use your own that does it.`,
    // A CLI that sends every lent schema with each request is listed the most used by name and the rest behind one
    // entry (`LentTools.listed`): said here, where the lines around it name tools its list does not show.
    ...(input.entry ? [BEHIND_ENTRY] : []),
    // The harness's rule, word for word: a CLI's own prompt sets no working language, and the persona pack is the person's.
    WORKING_LANGUAGE,
    // The harness's line: every coding CLI reads the web with a tool of its own.
    manual("Fetch that with your own tool"),
    ...(input.beside ? [input.beside] : []),
    ...(input.runs ? [input.runs] : []),
    ...(input.tiers ?? []),
    ...(input.admin ? [ORCHESTRATORS_TOOL] : input.nouride ? [NOURIDE_TOOL] : []),
    ...(input.work ? [`The \`work\` tool shows your own background jobs and approvals${input.missions ? ', and `mission` (action "list") your missions' : ""}.`] : []),
    ...(input.memory ? [CLI_MEMORY] : []),
    ...(input.recall ? [CLI_RECALL] : []),
    ...(input.skills ? [CLI_SKILLS] : []),
    CLI_PAGES,
    ...(input.folders ? [input.folders] : []),
    CLI_PROJECTS,
    LEFT_RUNNING,
    ...(input.links ? [DASHBOARD_LINKS] : []),
    ...(input.missions ? [`${WHEN_TO_START} With the \`mission\` tool: action "start" drafts it (a goal, a brief and checks that prove it done); "edit" changes the draft until the person starts it. ${WHO_SIGNS}`] : []),
  ];
  const files: [string, string | undefined][] = [["IDENTITY.md", input.persona.identity], ["SOUL.md", input.persona.soul], ["AGENTS.md", input.persona.agents], ["MEMORY.md", input.persona.memory]];
  for (const [name, file] of files) {
    // Each under a heading of its own — its own first line where that is one (`# IDENTITY.md - Nix`), else its name.
    if (file?.trim()) lines.push("", underHeading(name, file));
  }
  lines.push(END);
  return lines.join("\n");
}

/**
 * The harness's lines on tiers, for an agent whose page names a lighter or a stronger model of its CLI, in a turn that
 * holds a tool that takes `tier`. Those tools' schema sends it to lines only an agent on its own model was given, so
 * nothing told it what a tier is for, nor that it had three. Each named by what its CLI is asked for; a tier with no
 * model of its own is the one the agent runs on, by its name or as the CLI's own default. Nothing where its three are
 * one model, as before.
 *
 * Only where the CLI is the agent's only model. With a model of Nouride's too, its own helpers run on that model's
 * tiers (`tiersOf`), and the CLI's two answer only what another agent asks of it: naming them as "your tiers" there
 * would say a helper runs on a model it does not.
 */
function tiersOfCli(agent: LoadedAgent, cliName: string, tools: { delegates: boolean; asks: boolean }): string[] | null {
  const external = agent.config.external;
  if (!(external?.smallModel || external?.highModel) || agent.config.llm?.provider || (!tools.delegates && !tools.asks)) return null;
  const itsOwn = `${cliName}'s own default`;
  return tiersSaid({ small: cliTierModel(external, "small") ?? itsOwn, default: external.model ?? itsOwn, high: cliTierModel(external, "high") ?? itsOwn }, tools);
}

/** `current` with its Nouride block replaced by `block`, or the block added at the end; the person's lines unchanged. */
function withBlock(current: string, block: string): string {
  const start = current.indexOf(OPENS);
  const end = start >= 0 ? current.indexOf(END, start) : -1;
  if (start >= 0 && end >= 0) return `${current.slice(0, start)}${block}${current.slice(end + END.length)}`;
  if (!current.trim()) return `${block}\n`;
  return `${current.replace(/(?<!\n)\n*$/, "")}\n\n${block}\n`;
}

/** The most an instruction file is read to: Nouride's block and a person's lines are a few kilobytes. */
const INSTRUCTION_MAX_BYTES = 1024 * 1024;

/** `current` without Nouride's block and the blank lines it was set apart by; the person's lines unchanged. */
function withoutBlock(current: string): string {
  const start = current.indexOf(OPENS);
  const end = start >= 0 ? current.indexOf(END, start) : -1;
  if (start < 0 || end < 0) return current;
  const before = current.slice(0, start).replace(/(?<!\n)\n*$/, "");
  const after = current.slice(end + END.length).replace(/^\n*/, "");
  return before && after ? `${before}\n\n${after}` : before ? `${before}\n` : after;
}

/** Rewrite one file of the agent's, as the agent, where the change is a change. */
async function rewrite(agent: LoadedAgent, path: string, change: (current: string) => string): Promise<void> {
  // The agent's own folders, which its CLI writes: read only as a plain file of its size (`readPlainTextFile`).
  const current = readPlainTextFile(path, INSTRUCTION_MAX_BYTES) ?? "";
  const next = change(current);
  if (next === current) return;
  if (agentCommandsHaveOwnUsers()) await writeFileAsAgent(agent.config.id, path, next);
  else await writeTextFileAtomic(path, next);
}

/**
 * Write the agent's block where its CLI reads it, as the agent, where it is not already what it says. `own` is the
 * agent's folder: where a CLI reads instructions from its profile in any folder, the block goes there, and leaves the
 * agent's folder — where 0.8.1–0.8.3 wrote it, and where it would be read a second time in every chat.
 *
 * Returns the block's fingerprint less MEMORY.md and the lines that follow the turn's tools, which a session is compared
 * by (0.8.8), in two parts (`instructed.ts`): who the agent is (its name, its CLI, IDENTITY.md, SOUL.md, AGENTS.md), and
 * Nouride's own lines around them. A session opened on another agent is let go; one opened on other lines of Nouride's
 * is kept and told to read them again: an update that reworded one cost every conversation of every agent on a coding
 * CLI its session, and what the CLI held of the work with it. MEMORY.md is the agent's own, written as it works and
 * known to the session that wrote it; compared too,
 * every reload after a note would cost each conversation its CLI's context. A person's edit of it on the Files tab lets
 * the sessions go by itself (`renew`). The `mission` and `work` lines are there for a chat turn and not for a scheduled
 * job's in the same chat: compared, a daily job dropped that chat's session twice a day. Another agent's asks go on in a
 * session of their own (`askedSessionKey`). What runs the agent is left out too: compared, an update of the CLI would cost every conversation its session.
 * So are its tiers' lines, which follow the turn's tools as those do: a lighter model picked on its page is no change of
 * who the agent is, and would have cost every conversation what its CLI holds of it. And the line on Nouride's shell
 * beside its own (`besideItsOwn`), for the same reason: a tool switched on its Tools tab is no change of who it is.
 */
export async function writeInstruction(
  agent: LoadedAgent,
  connection: CliConnection,
  own: string,
  can: { missions?: boolean; work?: boolean; memory?: boolean; recall?: boolean; skills?: boolean; links?: boolean; admin?: boolean; nouride?: boolean; delegate?: boolean; ask?: boolean; notes?: boolean; schedule?: boolean; attachments?: boolean; exec?: boolean; session?: boolean; search?: boolean; folder?: { shared: string | undefined } | false } = {},
): Promise<string> {
  const input = { name: agent.config.displayName, cli: connection.row.name, persona: agent.persona, asks: can.ask === true, notes: can.notes === true, schedules: can.schedule === true, attachments: can.attachments === true, missions: can.missions === true, work: can.work === true, memory: can.memory === true, recall: can.recall === true, skills: can.skills === true, links: can.links === true, admin: can.admin === true, nouride: can.nouride === true || can.admin === true };
  const named = partsNamed(await connection.parts);
  const tiers = tiersOfCli(agent, connection.row.name, { delegates: can.delegate === true, asks: can.ask === true });
  const beside = besideItsOwn({ exec: can.exec === true, session: can.session === true, search: can.search === true });
  const folders = can.folder ? foldersLine(own, can.folder.shared, agent.config.workspaceRoots, agent.config.workspaceReadOnlyRoots) : undefined;
  const block = instructionBlock({ ...input, ...(named ? { runs: whatRuns(named, connection.row.id, input.nouride, input.asks) } : {}), ...(tiers ? { tiers } : {}), ...(beside ? { beside } : {}), ...(connection.row.mcpEverySchema ? { entry: true } : {}), ...(folders ? { folders } : {}) });
  const profile = profileFile(connection);
  await rewrite(agent, profile ?? join(own, connection.row.instructionFile), (current) => withBlock(current, block));
  if (profile) await rewrite(agent, join(own, connection.row.instructionFile), withoutBlock);
  const { identity, soul, agents } = agent.persona;
  const lines = instructionBlock({ ...input, asks: true, notes: true, schedules: true, attachments: true, missions: false, work: false, memory: false, recall: false, links: false, admin: false, nouride: false, persona: { identity: "" } });
  return fingerprintOf(sha256Text(JSON.stringify([input.name, input.cli, identity, soul ?? "", agents ?? ""])), sha256Text(lines));
}

/** The CLI's instruction file in its profile folder, where it reads one there in any folder; null where it reads the agent's folder's. */
function profileFile({ row, launch }: CliConnection): string | null {
  return row.profileInstructionFile && launch.profileDir ? join(launch.profileDir, row.profileInstructionFile) : null;
}

/** Where the agent's CLI reads Nouride's block (`writeInstruction`): said to a session told to read it again. */
export function instructionPath(connection: CliConnection, own: string): string {
  return profileFile(connection) ?? join(own, connection.row.instructionFile);
}
