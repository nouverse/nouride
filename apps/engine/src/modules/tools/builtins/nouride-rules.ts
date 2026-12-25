/**
 * The rules of the `nouride` tool, said with its answers and not on every request.
 *
 * They were three sections of the harness, about five thousand characters that every request of every agent with
 * the tool carried, whatever the message was about: how the CLI is used, what holds for editing config, and who may
 * write to the agents. An agent meets them when it uses the tool, so they come with the tool's answer: once a turn
 * each, with the first answer they apply to. What has to be known before any command runs stays where it was: the
 * tool's own schema says a credential goes in `stdin` and never in `args`, and the harness still says to run `help`
 * before guessing a command, to look a field up before writing it, and to run `config check` after an edit.
 *
 * Each line is as the harness had it, with the reason it was written for: a webhook URL invented before the hook was
 * made, a token pasted where it is recorded for good, a daemon restarted with nobody coming back to check it, and a
 * gateway wired up by an agent that then could not boot. How a setting is changed by its key comes first of those about
 * config, since an agent that does not read it edits the file by hand or says it cannot. The two things to do about config (look a field up before
 * writing it, `config check` after) were the last lines of the harness's section on it, and are here too: an agent
 * that wired up its own gateway while holding `exec` took the daemon down at boot, systemd restarted it every five
 * seconds, and the conversation that could have corrected the config went with the process. So are the two about the
 * other agents, which the harness said beside the tools that act on them.
 */

import type { ToolContext } from "@nouride/shared";

/** How the CLI is used: with the tool's first answer in a turn. */
const HOW_IT_IS_USED = [
  "Not through `exec`, which refuses it: there the bare name resolves through $PATH to whichever install owns it, a credential can only go in the argument list where it is recorded permanently, and nothing tells the daemon which agent and chat is asking. A `nouride` binary you built yourself, in your own directories, is not this and runs normally.",
  "It authenticates by itself. Do not look for a token and do not read `data/.control-token`: a command that names it is refused, at every level, and you do not need it.",
  "Never describe or predict a webhook URL you have not created. Run `webhook add` and quote what it printed: the token is random and the address depends on config you cannot see.",
  "A credential goes in the `stdin` field of this tool, never in `args`. `secret set <name> --stdin`, `provider add <name> --stdin`, `gateway add … --stdin` and `mcp add --stdin` all read it from there. Everything in `args` is kept in the exec grant, the audit log and this daemon's log table, permanently. The inline `--token`/`--key`/`--value` forms exist for a human who has accepted that. If you do not have the credential, ask for it; never invent one.",
  "You can finish a setup you start: `secret set` stores a token, `provider add` creates a model profile, `gateway add` creates a connection. Ask the person for the credential in chat and store it yourself rather than handing back instructions.",
  "Those change what this daemon *is*, not what it is doing: a new connection, a new profile, a stored credential. Do them when you are asked to, say what you are about to create before you create it, and do not decide on somebody's behalf that their install needs one.",
  "`restart` (the whole daemon) and `gateway restart` end this conversation. `restart` waits until nothing is running (this turn included, so your reply goes out first); `--now` does not wait. Both REQUIRE `--then \"<what to do when you are back>\"`, which schedules a one-shot job in this chat before the restart happens, so you come back as a fresh turn and can check the outcome. Tell the person you will. They refuse without it. Use it rather than asking the person to restart for you.",
  "After a `--then` restart, verify rather than assume: the wake-up fires whether the restart worked or not, and reporting success you did not check is the failure it exists to catch.",
];

/** What holds for editing config: with the first answer of a `config` command or of `doctor` in a turn. */
const EDITING_CONFIG = [
  "**A setting is changed with `config set <key> <value>`, an agent's own with `--agent <id>`, and put back with `config reset <key>`.** `config get missions` lists a table's settings with what each does, and `config schema` has every key of the install. The call itself asks a person, every time, with the value now and the new one: run it, and do not ask the same in words first. The orchestrator may ask for any setting; another agent for its own only, and asks the orchestrator for the rest.",
  "Where the answer says a change waits for a restart, say so and offer the restart: the person decides when. A setting that has a command of its own is refused with that command's name, so use that one.",
  // A packaged install has no source to read, so the nesting, the type and the companion setting were all guesses, and
  // the guesses were wrong in ways that only surface at boot, which is the one moment the agent cannot recover from.
  "**Look a field up before writing it into a file yourself: `config explain <path>` for one key, `config schema [section]` for a whole section.** They answer from the running binary, and `explain` names the companion setting a field needs, like an endpoint that does nothing until `allow_private_urls = true`.",
  "A field whose name ends in `_key`, `_token` or `_api_key` holds the **name** of a credential, never the credential. Putting a real key in `config.toml` puts it in a file the person may share; the store is what holds the value.",
  "**Always run `config check` after editing any config, before anything restarts.** It runs the same checks the daemon runs at boot, without starting anything. A config that fails there fails at boot too, but here you are still in the conversation and can fix it.",
  "`doctor` is the other half: it reports the combinations that start fine and then fail at the first call, like an endpoint the SSRF guard blocks or a queue timeout below the turn deadline. Run it after `config check` passes.",
  "Restarting the daemon ends this conversation. Restart only after `config check` passes, and only with `restart --then \"<what to verify>\"` so you come back to check it.",
];

/** Who may write to the agents: with the first answer of a command about connections, access or config in a turn. */
const WHO_MAY_WRITE = [
  "Who may write to the agents here is `[security.access] mode`: `pair` (the default: a stranger gets a code an admin approves) or `allowlist`. There is no `open` for the install. One agent can be opened to everyone, by an admin on its Access page in the dashboard; it then holds a few tools of Nouride's own and none of its pack's, and it is never the orchestrator or an agent on a coding CLI. You cannot open an agent, yourself included.",
  "So when you enable a gateway for an agent, ask the person for their account id on that platform to put in `[security.access] allowlist`, so they are not asked to pair with their own bot.",
];

/**
 * What an agent may do about the other agents: with the first answer of an `agent` command in a turn. It named
 * `agent_enable` to every agent holding any of the tools that act on agents, long after that tool was deleted, and
 * `resume` was the wrong verb even before: it lifts a pause, and an agent turned off in its config.toml stays off
 * however often it is resumed.
 */
const OTHER_AGENTS = [
  "You cannot edit another agent's persona or memory. Those are the operator's; say so and describe what they would need to do.",
  "To turn another agent on, run `agent enable <id>`, which writes it to the agent's config.toml. `agent resume <id>` only lifts a pause. `/start` does neither.",
];

/** Each set of rules, the commands whose answer it comes with, and its heading. */
const RULES: readonly { key: string; heading: string; lines: readonly string[]; with: (verb: string) => boolean }[] = [
  { key: "use", heading: "How this CLI is used", lines: HOW_IT_IS_USED, with: () => true },
  { key: "config", heading: "Before you change a setting", lines: EDITING_CONFIG, with: (verb) => verb === "config" || verb === "doctor" },
  { key: "agents", heading: "The other agents", lines: OTHER_AGENTS, with: (verb) => verb === "agent" || verb === "agents" },
  { key: "access", heading: "Who may write to the agents", lines: WHO_MAY_WRITE, with: (verb) => verb === "config" || verb === "gateway" || verb === "gateways" || verb === "access" },
];

/** The turns a set of rules was said in: the last few hundred, which is far more than run at once. */
const SAID_IN = new Map<string, Set<string>>();
const TURNS_KEPT = 400;

/**
 * The rules that come with this command's answer and were not yet said in its turn, as a block to put after the
 * answer; empty when there is none. Nothing for a call with no turn of its own to count by, and nothing for a coding
 * CLI's call (`ToolContext.lent`): its instructions are its own, and a block of ours on every answer would be what
 * this file exists to stop.
 */
export function rulesWith(argv: readonly string[], ctx: Pick<ToolContext, "turnId" | "lent">): string {
  if (!ctx.turnId || ctx.lent) return "";
  let said = SAID_IN.get(ctx.turnId);
  if (!said) {
    said = new Set();
    SAID_IN.set(ctx.turnId, said);
    if (SAID_IN.size > TURNS_KEPT) SAID_IN.delete(SAID_IN.keys().next().value!);
  }
  const verb = argv[0] ?? "";
  const due = RULES.filter((rules) => rules.with(verb) && !said.has(rules.key));
  for (const rules of due) said.add(rules.key);
  return due.map((rules) => [`[${rules.heading}. Said once a turn, with this tool's answer:`, ...rules.lines.map((line) => `- ${line}`)].join("\n") + "]").join("\n\n");
}
