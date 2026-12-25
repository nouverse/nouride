/**
 * `nouride` — the daemon's own CLI, offered as one tool instead of copied into the prompt.
 *
 * ## Why this exists
 *
 * The prompt used to carry a hand-written list of every `nouride` command: ~1,500 tokens, on every
 * request and every tool iteration. The harness now sits in its own cacheable block, so on the
 * Anthropic path a re-add would be billed at a tenth after the first request — but the OpenAI path
 * this install actually uses has only implicit prefix caching, and 1,500 tokens of context window is
 * spent whatever the invoice says.
 * It was a copy of what `nouride help` already prints, so it went stale the moment a verb was added —
 * `people set` and `cron update` existed in the CLI and not in the prompt within a day of shipping.
 *
 * Worse, it told the agent to do something the sandbox refuses. "Run it from <installDir>" cannot be
 * done through `exec`: `resolveCwd` bounds `cwd` to the workspace roots, and the install directory is
 * not one of them. The only way through was `sh -lc "cd … && nouride …"`.
 *
 * One tool fixes all three. It costs a fixed ~60 tokens, it sets the working directory itself, and it
 * grows on its own — a new CLI verb appears in `nouride help` with nothing to edit here.
 *
 * ## Why it is an adapter and not an implementation
 *
 * Everything that makes `exec` safe has to apply unchanged: the argv-array rule, the env allowlist,
 * the timeout and output cap, `blocked` patterns, the ask/grant policy, and the hardline classes —
 * including the one that stops `nouride cron add --command` from ever becoming a standing grant. A
 * second copy of that decision is exactly the drift this whole change exists to remove, so this maps
 * its arguments onto `exec`'s and forwards both `gate` and `execute` to the real tool.
 *
 * The narrowing is the point: `argv[0]` is always `nouride`, so an agent can be given the daemon's
 * control surface **without** being given a general shell. That is what a pack which withholds
 * `exec` needs — before this, such an agent could not schedule a reminder at all.
 *
 * (This used to name `WIZARD_TOOLS` as the example and say it withholds `exec`. Both halves went
 * stale: the wizard now derives its list from the live registry, and `exec` is in it.)
 */

import { adminOnly, approvedByPerson, COMMAND_READ_WHOLE, writtenOnOneLine, type ApprovalRequest, type Tool, type ToolContext } from "@nouride/shared";
import { askedAtEveryLevel } from "@nouride/policy";
import { notAnInstall } from "@/modules/toolchain/installers.ts";
import { dispatchedArgv, helpAsked } from "@nouride/cli-kit";
import { typedLine } from "@nouride/runtime";
import { rulesWith } from "./nouride-rules.ts";
import { takesSecretsOut } from "./copies-out.ts";
import { secretGiveAsked, secretGiven } from "./secret-give-asked.ts";
import { machineGroupAsked, machineGroupWords } from "./machine-group-asked.ts";
import { connectorAsked, type ConnectorUsers } from "./connector-asked.ts";
import { approvalBrought, askedInstead, notSaidYesTo, recordedWords, settingVerdict, type SettingsAsked } from "./setting-asked.ts";
import { auditableArgs } from "@/modules/tools/audited.ts";
import { noteGiven } from "@/modules/tools/given-once.ts";

export interface NourideCliOptions {
  /** The real `exec` tool. Its gate and sandbox are used verbatim. */
  exec: Tool;
  /**
   * Where the CLI is run from, which is how it finds the install *and* its control token.
   *
   * `cli/client.ts` resolves `dataDir/.control-token` relative to the working directory, so this is
   * also the reason the agent never needs to read that file — and must not, since it is a credential
   * path the gate will stop on.
   */
  installDir: string;
  /**
   * The executable, as an absolute path — **not** the bare name.
   *
   * `nouride` is on `PATH` as a symlink (`/usr/local/bin/nouride -> /srv/nouride/nouride`), so a bare
   * name would resolve through whatever install owns that symlink. On a box running two installs
   * that is the wrong daemon, silently: the command succeeds and edits somebody else's config. The
   * caller resolves the binary belonging to *this* install and passes it here, or does not offer the
   * tool at all.
   */
  command: string;
  /**
   * Whether this agent installs and updates the programs every agent runs (`nouride tools run`): the orchestrator,
   * unless its pack says `[security] shared_tools = false` (`toolchain/shared-tools.ts`). Absent: nobody.
   */
  changesSharedTools?: (agentId: string) => boolean;
  /**
   * The coding CLI an agent answers through, where it does: an agent on one is lent this tool where its toolset holds
   * it, and what would stop that CLI under the turn that asked is held to the turn's end. Absent: no agent is on one.
   */
  ownCli?: (agentId: string) => string | undefined;
  /** The agents whose commands are handed a saved secret now: named in what `secret give` asks the person. */
  secretHolders?: (name: string) => readonly string[];
  /**
   * An approval as kept: a person's yes to a give is read from it (`givenByYes`), and whose an answer is (`answersFor`).
   * Absent: no give is noted, and no answer is given from here.
   */
  approval?: (id: string) => Pick<ApprovalRequest, "agentId" | "status" | "tool" | "reason" | "resolvedBy" | "hardlineClass"> | null;
  /** A scheduled job as kept, for `cron rm`: whether it is a proposal still waiting, and whose. */
  cronJob?: (id: string) => { proposal?: { by: string } | undefined } | null;
  /**
   * Why a group of this machine's cannot be given to an agent or taken from it (`setup/machine-groups.ts` `check`),
   * said before an admin is asked about it. Absent: the command says it, after the answer.
   */
  machineGroupRefused?: (agentId: string, group: string, change: "add" | "rm") => string | null;
  /** The agents a connector is on for now: said in the question before one is written over. Absent: each is taken for a new one. */
  connectorUsers?: ConnectorUsers;
  /** The settings by their key (`config get|set|reset`): what an agent may, and what a person is asked. Absent: the tool reads and changes none. */
  settings?: SettingsAsked;
}

/** Why `nouride tools` is not this agent's — said before anything is asked, so nobody approves a call that is refused. Its last sentence takes the gate's full stop. */
const NOT_THE_ORCHESTRATOR =
  "Only the orchestrator installs and updates the programs every agent runs (`nouride tools run`). " +
  "What you install yourself (npm i -g, pip, cargo install) lands in your own HOME, on your PATH. " +
  "To have something installed for every agent, ask the orchestrator";

/**
 * Why an agent does not make, change or turn on a scheduled job or a webhook here (0.8.0): it proposes one with
 * `schedule`, and a person turns it on from its card — read in words, not as a command line to approve.
 */
const PROPOSE_INSTEAD =
  "An agent does not make, change or turn on scheduled jobs and webhooks directly: propose one with `schedule`, and a " +
  "person turns it on from its card. To change a job, propose it again with `replaces` set to its id";

/**
 * Why an agent on a coding CLI does not restart the daemon at once: its CLI is one of the daemon's processes, and
 * ends with it, in the middle of the turn that asked. Without the flag the restart waits for that turn to end, and the
 * follow-up it scheduled starts the CLI again.
 */
const NOT_UNDER_YOUR_TURN =
  "`--now` would stop your own coding CLI in the middle of this turn. Without it the daemon restarts once this turn has ended: " +
  "say with `--then` what to check when it is back, tell the person, and end the turn";

/** Said with the job a CLI's agent started on the CLI it answers through: nothing happens while its turn goes on. */
const OWN_CLI_WAITS = "This is the coding CLI you answer through, so it waits for this turn to end: tell the person and end the turn now. You are told how it went.";

/** Why a command somebody is asked about is refused for its length. Its last sentence takes the gate's full stop. */
const TOO_LONG_TO_READ =
  `A person is asked about this command and reads all of it first, so it is at most ${COMMAND_READ_WHOLE.toLocaleString("en-US")} characters. ` +
  "Say it shorter, put what is long in a file and name the file, or do it in several commands";

/** `exec`'s longest foreground command (`timeout_ms` above): what an install is given when it does not say. */
const INSTALL_TIMEOUT_MS = 240_000;

/**
 * The call's words as the command is run with them: `exec` leaves out an empty one (`normalizeCommand`), so nothing here
 * reads one either. Read as given, `["", "cron", "add", …]` was no command this tool knows: refused nothing, asked of
 * nobody at `balanced`, and run as the `cron add` that is a person's.
 */
function wordsOf(args: Record<string, unknown>): string[] | null {
  return Array.isArray(args.args) ? args.args.map(String).filter((word) => word !== "") : null;
}

/** The call as a person types it, on one line, with what nobody sees in it written out: the line breaks of one word pushed the next out of sight. */
function typed(args: Record<string, unknown>): string | null {
  const words = wordsOf(args);
  return words && writtenOnOneLine(typedLine(["nouride", ...words]));
}

/**
 * The words the CLI will run, as it reads them (`dispatchedArgv`): read as given, a `--json` anywhere before `--` stood
 * where the verb was looked for, and `["--json", "tools", "run", …]` passed every refusal below while the CLI ran it.
 * A command asked for its help is `help` and no more: the CLI prints it and runs nothing, so nothing of it is refused
 * and nobody is asked.
 */
function cliArgv(args: Record<string, unknown>): string[] | null {
  const words = wordsOf(args);
  if (!words) return null;
  const { argv } = dispatchedArgv(words);
  return helpAsked(argv) === null ? argv : ["help"];
}

/** `tools run …`: a program installed for every agent. */
function installs(argv: readonly string[]): boolean {
  return argv[0] === "tools" && argv[1] === "run";
}

/**
 * `agents update <cli>`: up to ten minutes' wait for a turn, then an install, far past a foreground command's 30 seconds.
 * Cut off between its hold and its check, it left the CLI's agents held until a restart (the live box, 2026-11-08), so
 * it runs in the background unless the agent says otherwise, and the agent is told when it ends. `agents install <cli>`
 * the same: its maker's installer downloads the CLI, Cursor's some hundred megabytes. And `agents uninstall <cli>`, which
 * waits for a turn as an update does.
 */
function updatesCli(argv: readonly string[]): boolean {
  return argv[0] === "agents" && (argv[1] === "update" || argv[1] === "install" || argv[1] === "uninstall");
}

/** `agents install <cli>`: a program installed for every agent, as `tools run` installs one. `agents uninstall <cli>` takes one off them all. */
function installsCli(argv: readonly string[]): boolean {
  return argv[0] === "agents" && (argv[1] === "install" || argv[1] === "uninstall");
}

/**
 * `secret import`: a person's, refused to an agent before anyone is asked. An agent names a file in a workspace, and an
 * approval of a path cannot tell a person whose secrets are in it: an agent could move another agent's or a project's
 * credentials into the store, under names any agent bound to `*` is then handed.
 */
const IMPORT_IS_A_PERSONS = "Importing secrets is a person's: the Secrets page, or `nouride secret import` in a terminal.";

function importsSecrets(argv: readonly string[]): boolean {
  return (argv[0] === "secret" || argv[0] === "secrets") && argv[1] === "import";
}

/**
 * Why an agent does not name the folder of a WhatsApp login (`gateway add|set --session-dir`). The daemon writes, sweeps
 * and deletes there with its own rights: in a folder the agent can write, a link it put in it led each of those to where
 * the link pointed, the daemon's own files too.
 */
const LOGIN_FOLDER_IS_A_PERSONS =
  "Where a WhatsApp login is kept is a person's to choose, in a terminal: the daemon writes and deletes in that folder with its own rights. " +
  "Leave out `--session-dir`, and the login gets a folder of its own among the daemon's data";

/** `approvals <allow-once|allow-always|always|deny> [id]`: an answer to a question put to a person. */
const ANSWERS = new Set(["allow-once", "allow-always", "always", "deny"]);

/**
 * Why an agent may not give this answer, before anyone is asked: its own question, one only an admin answers (a folder,
 * a persona, People, a program every agent runs), or one not named or not found. The CLI said the same from the
 * environment, a second line; at `trusted` an answer is never put to a person, so here is where it holds. Read from the
 * code: an agent could answer its own folder question with `approvals allow-once`, and take the folder on its next call.
 */
function answersFor(argv: readonly string[], ctx: ToolContext, approval: NourideCliOptions["approval"]): string | null {
  if (argv[0] !== "approvals" || !ANSWERS.has(argv[1] ?? "")) return null;
  const id = argv[2] && !argv[2].startsWith("--") ? argv[2] : null;
  const request = id && approval ? approval(id) : null;
  if (!request) return "An agent answers only an approval it names, and this one is not there to answer. Answering a question is a person's: in the chat, on the dashboard, or in a terminal";
  if (request.agentId === ctx.agentId) return "That question is your own, and it was put to a person: they answer it in the chat (/approve) or on the dashboard";
  if (adminOnly(request)) return "Only an admin answers that question, in its chat or on the dashboard: never an agent";
  // Asked at every level because a person must see it (what the second look held in work nobody watches): at `trusted`
  // another agent's `allow-once` asked nobody, and answered it for them.
  if (askedAtEveryLevel(request.hardlineClass)) return "That question is put to a person at every level, so a person answers it: in its chat or on the dashboard";
  return null;
}

/** `mission accept|answer|continue|tell`: what a person says to a mission, which the CLI says as the operator. */
const SAID_TO_A_MISSION = new Set(["accept", "answer", "continue", "tell"]);

/**
 * Why an agent says none of it from here. Its own `mission` tool starts a draft, or passes an answer or a note on, only
 * for the person whose message it is answering; through the CLI the same agent started its own draft, took its own
 * result and raised its own limit, with nobody asked and the operator's name on it.
 */
const A_PERSONS_WORD =
  "What is said to a mission is its person's: they accept it, answer it or let it go on with the buttons under its notice, on its page or with /mission. " +
  'What they ask you to pass on goes through your `mission` tool: action "run" for your own draft, "answer" or "tell"';

/** `cron add|update|enable` and `webhook add|rotate` — what would make or widen scheduled work without a card. */
function schedulesDirectly(argv: readonly string[]): boolean {
  const [verb, action] = argv;
  if (verb === "cron") return action === "add" || action === "update" || action === "enable";
  if (verb === "webhook" || verb === "webhooks") return action === "add" || action === "rotate";
  return false;
}

/**
 * `cron rm` of an automation a person turned on, or of another agent's proposal: a person's. Changing one waits for a
 * person's yes, so removing it, which ends it, did not wait for less. An agent's own waiting proposal is its to withdraw.
 */
function removesAutomation(argv: readonly string[], ctx: ToolContext, job: NourideCliOptions["cronJob"]): string | null {
  if (argv[0] !== "cron" || (argv[1] !== "rm" && argv[1] !== "remove") || !argv[2] || !job) return null;
  const kept = job(argv[2]);
  if (!kept || kept.proposal?.by === ctx.agentId) return null;
  return kept.proposal
    ? `That is ${kept.proposal.by}'s proposal: a person discards it from its card`
    : "An agent does not remove an automation a person turned on: say why, and a person removes it from its page. To change it, propose the change with `schedule` and `replaces`, and it keeps running until that is turned on";
}

export function createNourideCliTool(options: NourideCliOptions): Tool {
  const refused = (args: Record<string, unknown>, ctx: ToolContext): string | null => {
    const argv = cliArgv(args);
    if (!argv) return null;
    if (schedulesDirectly(argv)) return PROPOSE_INSTEAD;
    const taken = takesSecretsOut(argv);
    if (taken) return taken;
    if (importsSecrets(argv)) return IMPORT_IS_A_PERSONS;
    if (argv[0] === "gateway" && argv.includes("--session-dir")) return LOGIN_FOLDER_IS_A_PERSONS;
    if (argv[0] === "mission" && SAID_TO_A_MISSION.has(argv[1] ?? "")) return A_PERSONS_WORD;
    const removes = removesAutomation(argv, ctx, options.cronJob);
    if (removes) return removes;
    const answer = answersFor(argv, ctx, options.approval);
    if (answer) return answer;
    const setting = settingVerdict(argv, ctx.agentId, options.settings);
    if (setting?.action === "refuse") return setting.reason;
    const group = machineGroupWords(argv);
    const ungiven = group ? options.machineGroupRefused?.(group.agent, group.group, group.change) : null;
    // The gate puts the full stop.
    if (ungiven) return ungiven.replace(/\.$/, "");
    if (options.ownCli?.(ctx.agentId) !== undefined && (argv[0] === "restart" || argv[0] === "update") && argv.includes("--now")) return NOT_UNDER_YOUR_TURN;
    if (installsCli(argv)) return options.changesSharedTools?.(ctx.agentId) === true ? null : NOT_THE_ORCHESTRATOR;
    if (argv[0] !== "tools") return null;
    if (options.changesSharedTools?.(ctx.agentId) !== true) return NOT_THE_ORCHESTRATOR;
    // What the command would refuse, refused before anyone is asked to approve it.
    const at = argv.indexOf("--");
    return installs(argv) && at >= 0 ? notAnInstall(argv.slice(at + 1)) : null;
  };
  /**
   * The install directory added as a permitted working directory — for this tool only.
   *
   * `resolveCwd` bounds `cwd` to the agent's workspace roots, and the install directory is not one,
   * which is why the prompt's old "run it from <installDir>" was refused. Widening `exec` itself
   * would hand every command a new place to run; widening the context this one tool forwards keeps it
   * to the one directory the CLI needs. `workspaceRoots` is read by nothing else in `exec.ts` — only
   * `resolveCwd` — so this grants a cwd and nothing more.
   *
   * It grants no new *reads* either: workspace roots bound where a command runs, never what the
   * process it spawns may open. An `exec` that wanted this directory's files could already name them
   * by absolute path.
   */
  const withInstallRoot = (ctx: ToolContext): ToolContext => ({
    ...ctx,
    workspaceRoots: [...ctx.workspaceRoots, options.installDir],
    /**
     * And the one thing `exec` cannot work out for itself: this call is the tool, not the model.
     *
     * `exec` refuses this daemon's own CLI and points here — see `reachesOwnCli`. Without this flag
     * the redirect would be a circle, because the argv forwarded below is precisely what that rule
     * is looking for. On the context rather than in the forwarded arguments, so the model cannot
     * write it.
     */
    ownCliTool: true,
  });

  /**
   * Who is calling, for the two commands that schedule their own way back.
   *
   * `nouride update --start --then "…"` and `nouride restart --then "…"` need an agent, a gateway
   * and a chat to aim the follow-up turn at. The CLI has always read them from the environment when
   * the flags are absent, and nothing ever set them — so the agent had to spell all three out, and
   * the run that forgot failed *after* its approval was granted. It then retried with the flags,
   * paying a second interruption for one update.
   *
   * The daemon knows all three without being told: they are on the `ToolContext` this tool is
   * called with. Passed as an object rather than spread into the environment here, so `exec` can
   * filter it to the names it knows — a tool that could set arbitrary environment variables on a
   * child process is a different thing entirely.
   */
  const callerEnv = (ctx: ToolContext): Record<string, string> => ({
    NOURIDE_AGENT_ID: ctx.agentId,
    NOURIDE_GATEWAY_ID: ctx.gatewayId,
    NOURIDE_CHAT_ID: ctx.chatId,
  });

  /**
   * `agents update|install|uninstall` of the CLI the caller answers through. Its job waits until no turn runs in that
   * CLI, and the turn that asked is one: in the foreground it waited on itself for ten minutes and then failed.
   */
  const onOwnCli = (args: Record<string, unknown>, ctx: ToolContext): boolean => {
    const argv = cliArgv(args) ?? [];
    const own = options.ownCli?.(ctx.agentId);
    return own !== undefined && updatesCli(argv) && argv[2] === own;
  };

  /** One place that turns this tool's arguments into `exec`'s, used by both gate and execute. */
  const asExecArgs = (args: Record<string, unknown>, ctx: ToolContext): Record<string, unknown> => ({
    caller_env: { ...callerEnv(ctx), ...approvalBrought(cliArgv(args) ?? [], ctx) },
    command: [options.command, ...(wordsOf(args) ?? [])],
    cwd: options.installDir,
    // An install takes longer than a command's 30 seconds: `npm i -g` of a coding CLI was cut off at them on the live
    // box, reported as failed, and finished all the same (0.8.1). The longest a foreground command may have, unless asked.
    ...(typeof args.timeout_ms === "number" ? { timeout_ms: args.timeout_ms } : installs(cliArgv(args) ?? []) ? { timeout_ms: INSTALL_TIMEOUT_MS } : {}),
    ...(onOwnCli(args, ctx) ? { background: true } : typeof args.background === "boolean" ? { background: args.background } : updatesCli(cliArgv(args) ?? []) ? { background: true } : {}),
    ...(typeof args.on_complete === "string" ? { on_complete: args.on_complete } : {}),
    /**
     * The one field that is not written down anywhere.
     *
     * Two CLI commands read a credential from stdin rather than from a flag — `secret set
     * --stdin` and `mcp add --stdin` — because every argument this tool receives is kept
     * permanently in three places: the exec grant, the audit table and the daemon's log table. Until
     * this existed the prompt told the agent to pipe a value in, which it could not do: the sandbox
     * ran every command with `stdin: "ignore"`, so the advice was unfollowable and the inline flag
     * was the only path that worked.
     */
    ...(typeof args.stdin === "string" ? { stdin: args.stdin } : {}),
  });

  return {
    // Inherited rather than declared, so the two tools cannot disagree about whether running a
    // command needs an approval.
    requiresApproval: options.exec.requiresApproval,

    // A secret typed where its name belongs is refused, and is not kept by the refusal's row either.
    auditArgs: (args) => {
      const words = wordsOf(args);
      return auditableArgs(words ? { ...args, args: recordedWords(words, options.settings) } : args);
    },

    definition: {
      name: "nouride",
      description:
        "Control the Nouride daemon you run inside: agents, gateways, approvals, grants, scheduled " +
        "jobs, webhooks, people, access, memory, skills, providers, secrets, MCP servers, db, update, " +
        "logs, audit, config and more. " +
        'Arguments as an array, no leading `nouride`, no shell syntax: ["cron", "--all"]. ' +
        "Run `help` for the full command list: it comes from the daemon, so it is never stale.",
      parameters: {
        type: "object",
        properties: {
          args: {
            type: "array",
            items: { type: "string" },
            description: 'Arguments after `nouride`, e.g. ["agents"] or ["cron", "--all"]',
          },
          stdin: {
            type: "string",
            description:
              "A value fed to the command's stdin instead of its arguments: the only field here " +
              "that is never recorded. Use it for every credential: `secret set --stdin`, " +
              "`provider add --stdin`, `gateway add --stdin`, `mcp add --stdin`. A `$TMP_SECRET_…` " +
              "handle here is replaced by its value. Never put a credential in `args`: those are kept forever.",
          },
          timeout_ms: {
            type: "integer",
            description: "Milliseconds before a foreground command is killed. Default: the daemon's tool timeout (30000 unless configured); max 240000.",
          },
          /**
           * Forwarded, because `exec` has them and an agent is now told to come here instead: a long `db backup` or
           * `update` should not hold the turn.
           *
           * Not for `logs --follow`, which this used to name as the example. A follower never exits on its own —
           * `exec-timeout.ts` already tells the agent so — and backgrounded it held one of the agent's four job slots
           * for an hour, and held `update --start` behind it. `logs -n` answers what a look at the log needs.
           */
          background: {
            type: "boolean",
            description:
              "Run without waiting, for a command that takes minutes and then ends, like a long `db backup`. You get a job id immediately and are told when it finishes.",
          },
          on_complete: {
            type: "string",
            description:
              "What to do when a backgrounded command finishes. Only set it when there is a clear next action.",
          },
        },
        required: ["args"],
      },
    },

    /**
     * What a person decides on, as a terminal has it. In the call's own shape it is JSON, and a question whose words were
     * the list's ("adds a connector, gives one to an agent …") stood in a chat with no word of which. None for a setting
     * by its key: its question says all of it, and is shown alone (`commons/notify.ts`, the dashboard's `askedAs`).
     */
    preview: (args, ctx) => {
      const command = settingVerdict(cliArgv(args) ?? [], ctx.agentId, options.settings) ? null : typed(args);
      return command === null ? null : { kind: "command", command, clipped: false };
    },

    /**
     * Forwarded, including the hardline flags.
     *
     * `exec`'s gate returns `hardline` and `hardlineClass`, and the executor reads them to decide
     * whether auto-approval may answer. Rebuilding the decision here would drop them — the exact bug
     * `exec.gate` has a forty-line comment about, twice.
     */
    ...(options.exec.gate
      ? {
          gate: (args: Record<string, unknown>, ctx: ToolContext) => {
            const reason = refused(args, ctx);
            if (reason) return { action: "refuse" as const, reason };
            const decision = options.exec.gate!(asExecArgs(args, ctx), withInstallRoot(ctx));
            const argv = cliArgv(args) ?? [];
            const setting = settingVerdict(argv, ctx.agentId, options.settings);
            if (setting) return askedInstead(decision, setting);
            if (decision.action !== "ask") return decision;
            const read = decision.hardlineClass !== undefined && (ctx.asks?.(decision.hardlineClass) ?? true);
            if (read && (typed(args)?.length ?? 0) > COMMAND_READ_WHOLE) return { action: "refuse" as const, reason: TOO_LONG_TO_READ };
            // Giving a saved secret is asked in a sentence of the call's own: whose commands get which, and where. And a
            // group of this machine's: which agent gets or loses it, and what it may do with it. And a connector: for
            // whom, where it is, and which saved secrets go there.
            const said =
              secretGiveAsked(argv, ctx.agentId, { cli: (agent) => options.ownCli?.(agent), holders: (name) => options.secretHolders?.(name) ?? [] }) ??
              machineGroupAsked(argv, ctx.agentId) ??
              connectorAsked(argv, ctx.agentId, options.connectorUsers ?? (() => null));
            return said ? { ...decision, reason: writtenOnOneLine(said) } : decision;
          },
        }
      : {}),

    async execute(args, ctx) {
      if (!wordsOf(args)?.length) {
        // Not silently turned into bare `nouride`, which prints usage and looks like it worked.
        return { content: '`args` must be a non-empty array, e.g. ["help"].', isError: true };
      }
      const reason = refused(args, ctx) ?? notSaidYesTo(settingVerdict(cliArgv(args) ?? [], ctx.agentId, options.settings), ctx, options.settings, options.approval);
      if (reason) return { content: `${reason}.`, isError: true };
      const result = await options.exec.execute(asExecArgs(args, ctx), withInstallRoot(ctx));
      // A person's yes to giving a secret to this agent's own commands covers its first run (`given-once.ts`).
      const gave = result.isError ? null : givenByYes(cliArgv(args) ?? [], ctx, options);
      if (gave) noteGiven(ctx, gave);
      const said = withoutColour(result.content);
      // The tool's own rules, with the first answer of a turn they apply to (`nouride-rules.ts`).
      const rules = rulesWith(cliArgv(args) ?? [], ctx);
      const answer = !result.isError && onOwnCli(args, ctx) ? `${said}\n\n${OWN_CLI_WAITS}` : said;
      return { ...result, content: rules ? `${answer}\n\n${rules}` : answer };
    },
  };
}

/**
 * The CLI colours its output for a terminal whether or not one is there, and the model read `\x1b[32m●\x1b[0m` in
 * every line of `nouride provider` — tokens that say nothing to it (live, 2026-10-20). Taken out here, where the
 * output stops being a terminal's.
 */
function withoutColour(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "");
}

/**
 * The secret a give gave this agent's own commands, where a person's yes to that very question let it run: the approval
 * this call carries, approved for this agent, of the `nouride` tool, with the question as it reads now, answered by a
 * person (never by a level, a time-out or the daemon); and the secret is now handed to the agent's commands. Null
 * otherwise, and then nothing is noted.
 */
function givenByYes(argv: readonly string[], ctx: ToolContext, options: NourideCliOptions): string | null {
  const gave = secretGiven(argv);
  if (!gave || gave.to !== ctx.agentId || !ctx.approved) return null;
  const answered = options.approval?.(ctx.approved.id);
  const asked = secretGiveAsked(argv, ctx.agentId, { cli: (agent) => options.ownCli?.(agent), holders: (name) => (options.secretHolders?.(name) ?? []).filter((agent) => agent !== ctx.agentId) });
  const theirs = answered && approvedByPerson(answered) && answered.agentId === ctx.agentId && answered.tool === "nouride" && answered.reason === asked;
  return theirs && (options.secretHolders?.(gave.name) ?? []).includes(ctx.agentId) ? gave.name : null;
}
