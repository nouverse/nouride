/**
 * The shape every coding CLI is held to, built in or a person's own (`[[external_clis]]`): one row says how the CLI is
 * started in its ACP mode, pointed at a profile, kept from updating itself, put in each of the three presets, signed in
 * on a box with no browser, how it says it is signed out, and how its account's use is read. Nothing that drives a CLI
 * names one. A built-in CLI is one file in this folder exporting its row, listed in `index.ts`: adding one is that file
 * and that line (`docs/CODING_CLIS.md`). Each fact a row states was observed on the CLI's own release unless its
 * comment says otherwise.
 */

/** The three presets: free in its folder, ask for what is risky, ask for everything. */
export type CliPreset = "folder" | "risky" | "all";

export interface CliRow {
  id: string;
  name: string;
  /** The program the scan looks for, and what starts its ACP mode with `args`. */
  command: string;
  args: readonly string[];
  /** How a person installs it — Nouride ships no CLI. */
  install: string;
  /**
   * Installed by its maker's own script, not a package: the script's address, and where under the installing
   * user's HOME it leaves the CLI (`binary`; `folder`: the CLI is the whole folder that file is in, not the file alone).
   * `nouride agents install <id>` runs it as `nouride tools run` installs, copies the CLI into the install's shared
   * `opt/<id>` and links it into its `bin` as `command`, where every agent's user runs it: the installers put it in
   * their own user's HOME, which no agent's user reads, and the card had no Set it up for it. Absent: a package, or a
   * person's own CLI.
   *
   * `leaves`: what else the maker's installer puts under that HOME, each a path under it, taken off with the CLI by an
   * uninstall: a second name it links the CLI by, the folder its versions are kept in, its own cache. Seen on a real
   * install of each; without them an uninstall left a link to nothing and the maker's folder behind. A folder or a
   * file named here must be the CLI's alone; a link is taken only once it points at nothing, so a name two makers
   * both use (`agent`) may be listed.
   */
  script?: { url: string; binary: string; folder?: true; leaves?: readonly string[] };
  /**
   * The npm package that carries it (0.8.24): its newest version is read from the registry, and an update installs it.
   * Absent: a person's own CLI, updated the way it was installed.
   */
  package?: string;
  /**
   * The versions of `package` this release of Nouride was tried with, lowest and highest (0.8.24): below the lowest it is
   * older than Nouride supports; the highest is what an update installs where the registry cannot be read
   * (`versions.ts`). A version above it is up to date like any other. Each is a version that ran Nouride's turns, named
   * where it ran.
   */
  tested?: { lowest: string; highest: string };
  /**
   * The CLI `package` carries: which of its dependencies is the CLI itself, and the field of that dependency's
   * `package.json` that holds the CLI's version. `package` is the connector, and its version is not the CLI's: the
   * dashboard read claude-agent-acp 0.100.0, said "up to date", and the Claude Code inside it, 2.1.316, knew no model
   * newer ones had (seen on a live box). The one fact about a CLI's parts a row states; the rest is read from the
   * files installed (`parts.ts`). Absent: a person's own CLI, whose command is taken to be the CLI.
   */
  carries?: { name: string; package: string; field: string };
  /** Prints its version. */
  versionArgs: readonly string[];
  /** The variable that points it at a profile folder (its sign-in and settings), made before it starts. Absent: HOME. */
  profileEnv?: string;
  /** Files a new profile starts with — settings that keep it from updating itself, or from a keyring a box lacks. */
  profileFiles?: Readonly<Record<string, string>>;
  /** Set on every start. */
  env?: Readonly<Record<string, string>>;
  /**
   * Each preset as the CLI's session mode (`session/set_mode`). A preset it has no mode for leaves its default. A
   * list is the modes in the order Nouride would rather have them: a session is set to the first of them it offers
   * (`modeIn`). Which modes a CLI's sessions offer is the CLI's to say and differs between installs of one version:
   * Antigravity offered `auto` on one machine and not on another, and a row that named the one mode failed its check
   * and left every agent on it unavailable where the mode was not offered.
   */
  modes?: Partial<Record<CliPreset, string | readonly string[]>>;
  /**
   * The presets on which it runs each command in a sandbox of its own that makes an unprivileged user namespace on
   * Linux (Codex's bubblewrap). A host that refuses one (Ubuntu 24.04's AppArmor, by default) fails every command there,
   * so the scan tries one (`scan.ts`) and the CLI's card and `nouride doctor` say so.
   */
  ownSandbox?: readonly CliPreset[];
  /**
   * What that sandbox needs of the host: by default a user namespace with root mapped in it (bubblewrap), which Ubuntu
   * 24.04's AppArmor refuses; `namespace`, one at all, which an unprivileged container with no nesting refuses, and
   * Nouride's own service unit (`RestrictNamespaces=true`). Each probed as it is (`scan.ts`), or a host that has what
   * the CLI needs is warned for nothing.
   */
  ownSandboxNeeds?: "namespace";
  /**
   * Its own try at that sandbox: what is run after the command to have it run a command that does nothing in it, ending
   * 0 where the sandbox started. Asked where the kernel refused the scan's own try (`scan.ts`): a host may let the
   * CLI's sandbox alone make a namespace (an AppArmor profile for the bubblewrap Codex ships), and it was told that
   * every command fails there while each one ran.
   */
  ownSandboxTry?: readonly string[];
  /**
   * The modes of its own whose commands run in that sandbox (Antigravity's `auto`). Where the host refuses it, a
   * preset's other modes are used (`modesOf`), and the CLI runs its commands as on a host without the sandbox.
   */
  ownSandboxModes?: readonly string[];
  /**
   * What an agent on it is told where its commands run in that sandbox (`sandboxSaid`): what the sandbox withholds, and
   * how one command is given it. Codex read that its command had no network and said the thing could not be reached,
   * having never asked for it, in three asks of five.
   */
  ownSandboxSays?: string;
  /**
   * Nouride relies on its `_session/steering` (0.8.24): a new version whose handshake no longer offers it fails the check
   * an update runs (`handshake.ts`). Absent: a CLI that never offered it is driven without it.
   */
  steering?: boolean;
  /**
   * Takes a message mid-prompt as a second `session/prompt` into the session, from this version on: the running prompt
   * answers at once and the new one goes on with the work, its answer the turn's (Antigravity's, seen on the live box).
   * Not while it waits on a permission: it refuses the prompt then, and the message is the turn's next prompt.
   */
  steerByPrompt?: { since: string };
  /** Its instruction file, in the folder it works in. */
  instructionFile: string;
  /**
   * Its own instruction file in its profile folder, read whatever folder it works in — Codex's `CODEX_HOME/AGENTS.md`,
   * its global instructions. Where a CLI has one, Nouride's block goes there instead of the agent's folder: a mission
   * works in a person's repository, where the block is not written, and Codex reads `AGENTS.md` from that repository's
   * root down only — so in a mission it answered without the agent's persona (0.8.1–0.8.3). Absent: the agent's folder,
   * which Claude Code reads from a mission inside it too.
   */
  profileInstructionFile?: string;
  /** Who makes it, said beside its name where CLIs are listed: "Anthropic: Claude Code". */
  maker?: string;
  /**
   * Its maker's terms for the account it signs in with, a page of the maker's own: linked where the dashboard says that
   * one person's subscription answers everyone who reaches an orchestrator on it. Absent: no link is offered.
   */
  terms?: string;
  /**
   * Where it reads its own skills, whatever folder it works in (`<dir>/<name>/SKILL.md`): in its profile folder, or
   * under its HOME where it has none (`profileEnv`). The agent's Nouride skills are copied there. Not a project's
   * skills folder: the agent's folder is its HOME, and Claude Code reads no project skills where it works in HOME (its
   * own log, on the box: `project=[]`), and a mission works in a folder that is not the agent's. Absent: they do not
   * reach it.
   */
  skillsDir?: string;
  /**
   * Its own tools that read the web, by the names its connector gives their calls, for a call it says otherwise than by
   * the protocol's kind `fetch`: what such a call brought is outside content for the turn, as what Nouride's own
   * `web_fetch` or `web_search` brought is (`external-agents/updates.ts`). Compared whatever the case of the letters.
   * Absent: a call of kind `fetch` is all that says so.
   */
  fetches?: readonly string[];
  /**
   * It fills `${VAR}` in an MCP server's headers from its own environment (Claude Code does — checked on the box, 2.1.309):
   * Nouride's bearer then goes in its environment, which only the agent's own user reads, and not in the headers, which
   * reach its command line — where any user on the box read one agent's token and could call Nouride as it (0.8.1).
   */
  mcpEnvHeaders?: boolean;
  /**
   * It takes an MCP server over HTTP when a session opens, though its handshake does not say so (Antigravity, seen on
   * 1.5.17: it reaches the server with the headers given, lists its tools and calls them). Nouride's tools are then
   * lent on the row's word. Absent: on the handshake's word alone, and a CLI that says nothing works without them.
   */
  mcpHttp?: boolean;
  /**
   * It keeps one connection per MCP server in its process, shared by its sessions, and tells two servers of one name
   * apart by a suffix of its own: `nouride_06d8ce6a`, its tools `mcp_nouride_06d8ce6a_ask_agent` (Antigravity, seen on
   * the box, 1.5.18, and the VM, 1.5.23). Which conversation keeps the bare name is whichever opened first in that
   * process, so a session loaded in another one had its tools renamed, called the names in its history, and was told
   * there was no such tool. Nouride then names its server for each conversation (`LentTools.serverName`).
   */
  mcpSharedServers?: boolean;
  /**
   * It sends every MCP tool's whole schema with each of its requests (Antigravity, measured in the dev sandbox on one
   * short turn: 30,273 input tokens with the 34 tools Nouride lends an agent that holds every one, 13,098 with none
   * lent, so 17,175 for the schemas, more than everything else it sent). Nouride then lends such a CLI the tools a
   * coding CLI calls most by name and every other behind one entry (`LentTools.listed`). Absent: every lent tool by
   * name. Claude Code and Codex list an MCP server's tools and load a schema when it is needed: the same 34 cost them
   * 3,421 and 2,294 tokens a request.
   */
  mcpEverySchema?: boolean;
  /** Run in a terminal on the box to sign in: it prints a link, and a code where the flow has one. Absent: none works. */
  login?: readonly string[];
  /**
   * Its sign-in's files, under its profile folder (or HOME where it has none), where they are known: the only files an
   * account signed in on the Models page hands its agents, and takes back renewed (`account-sign-in.ts`). Absent: what
   * its sign-in wrote, but its databases, logs and conversations. Antigravity's sign-in wrote its conversations'
   * database too, which, handed to every agent on the account and taken back, would have mixed theirs.
   */
  signInFiles?: readonly string[];
  /** Said beside the sign-in, for what the terminal does not cover. */
  loginNote?: string;
  /**
   * A sign-in one account makes once and every agent on it uses (0.8.1): its words, run in a terminal, end by printing
   * a long-lived token — the CLI's own, for machines with no browser — that begins with `tokenPrefix`; the CLI takes it
   * from `env` when it starts. Absent: each agent signs in on its own (its `login`, in its own profile).
   */
  sharedLogin?: { args: readonly string[]; env: string; tokenPrefix: string };
  /**
   * Words that say whether its profile is signed in, exiting 0 when it is. Absent: a session it opens or refuses says —
   * which a CLI that opens one signed out (Claude Code's adapter does) gets wrong.
   */
  status?: readonly string[];
  /** Words in a refusal that mean "not signed in or not set up", beyond the protocol's -32000. */
  signedOut?: readonly string[];
  /**
   * How its connector marks a message refused for a limit of the account, in the refusal's `data`: the field and the
   * value that say so, and where it says one, the dotted path to when the limit ends, in seconds since 1970. Read from
   * the data alone, never from the sentence beside it: an account is marked and the agent moved to its next
   * (`external-agents/rotation.ts`). Absent: its refusals say nothing of the kind, and no account is ever marked.
   */
  limit?: { key: string; value: string; resets?: string };
  /**
   * It says a spent account as its answer: the prompt ends as any other, with the maker's sentence where the reply
   * would be, and nothing is refused. So nothing above ever marks it, and an agent with a second account signed in
   * stayed on the spent one. Where this is set, a turn that ended on an account whose maker then says a window of it
   * is used up is taken for a refused one (`external-agents/runner.ts`). Needs `readUse`: the use is what tells.
   */
  spentAsAnswer?: true;
  /**
   * What its connector says of the account's use in a session update while it works, read into the one shape
   * (`CliUse`): so an agent that asked to (`[external] move_at`) moves to its next account before a message is refused,
   * and the account's card shows it between reads. Null: the update says none. Absent: it says nothing of the kind.
   */
  use?: (update: unknown, now: number) => CliUse | null;
  /**
   * Where its connector says that a tool call is not the agent's own but a helper's that the CLI started itself (a
   * subagent), in the call's `_meta`: the key there, and under it the field that names the call that started the
   * helper. A helper started in the background goes on after that call has ended, and the CLI keeps the prompt open
   * for it: a message for the agent then waits for no command of the agent's, and goes in at once. Absent: every
   * call is the agent's own.
   */
  helper?: { meta: string; parent: string };
  /**
   * How its connector says that the CLI's own turn has ended, whatever the prompt then does: a usage update that
   * carries this field. A connector may keep the prompt unanswered long after it, for helpers the CLI started in the
   * background (Claude Code's does, for a client that has not told it otherwise). Read with `helper`: a chat's turn
   * then ends where the agent's own work ended, and the helpers go on behind it. Absent: only a prompt's answer ends
   * a turn.
   */
  ended?: { usage: string };
  /**
   * Not yet run on a real account: offered with an Experimental label where CLIs are listed and picked, and it names no
   * `tested` versions. Its start, its handshake and its sign-in were seen on a machine with no account; a turn was not.
   */
  experimental?: true;
  /**
   * Built in after its id was free for a person's own `[[external_clis]]` row: an install may hold one, older than this
   * row perhaps, so theirs is kept in this one's place, said at load, rather than refused at the upgrade, which stopped
   * the daemon over what worked. Absent: an own row of its id is refused, read as if it were the one tried here.
   */
  ownKept?: true;
  /**
   * The sign-in methods its handshake offers that it is told to use, in order, when it refuses a session as signed out
   * (`authenticate`, the protocol's own): the first one offered is sent and the session asked for again, once. Some CLIs
   * open no session until told how their sign-in is to be read, even with one kept. Absent: never sent.
   */
  authenticate?: readonly string[];
  /**
   * How its account's use is asked for at any time, not only as it works: an address its maker answers with the
   * account's token, a method of its own over the protocol while it runs, or words of its own that print it. Read into
   * one shape for every CLI (`CliUse`), by the parse beside it. Absent: what it says while it works (`use`) is all
   * there is.
   */
  readUse?: UseReader;
}

/** Whether an update is of a helper the CLI started itself, as its connector marks one (`CliRow.helper`). */
export function helpersUpdate(helper: CliRow["helper"], update: object): boolean {
  const all = (update as { _meta?: unknown })._meta;
  const meta = helper && all && typeof all === "object" ? (all as Record<string, unknown>)[helper.meta] : undefined;
  const startedBy = meta && typeof meta === "object" ? (meta as Record<string, unknown>)[helper!.parent] : undefined;
  return typeof startedBy === "string" && startedBy !== "";
}

/** One window of a limit: the share used in percent, how long the window is in minutes, and when it starts again in ms. */
export interface UseWindow {
  usedPercent: number;
  minutes: number | null;
  resetsAt: number | null;
}

/** A limit of an account: its id and name as the maker says them, the models it counts where it is some models' alone. */
export interface UseLimit {
  id: string;
  label: string;
  models?: readonly string[];
  windows: readonly UseWindow[];
}

/** An account's use, one shape for every CLI: its limits with their windows, and whether credits beyond them are left. */
export interface CliUse {
  limits: readonly UseLimit[];
  creditsLeft?: boolean;
}

/** Where an account's token is read: a variable its shared sign-in sets, or a file in its profile folder at a path. */
export type UseToken = { env: string } | { file: string; path: readonly string[] };

/** A request for an account's use, and the parse of its answer into `CliUse` (null: the answer says none). */
export type UseReader =
  | {
      kind: "http";
      method: "GET" | "POST";
      url: string;
      /** The token, sent as `Authorization: Bearer`, from the first of these that holds one. */
      token: readonly UseToken[];
      headers?: Readonly<Record<string, string>>;
      /** Headers whose values are read from the profile folder's files, as a token is. */
      fileHeaders?: Readonly<Record<string, { file: string; path: readonly string[] }>>;
      body?: string;
      parse: (answer: unknown, now: number) => CliUse | null;
    }
  | {
      kind: "acp";
      /** A method of the CLI's own, asked on a connection that is open. */
      method: string;
      parse: (answer: unknown, now: number) => CliUse | null;
    }
  | {
      kind: "command";
      /**
       * Words of the CLI's own that print the account's use and make no call to a model: run with the account's
       * sign-in, in its own folder, never an agent's turn.
       */
      args: readonly string[];
      /** What it printed, parsed. */
      parse: (printed: string, now: number) => CliUse | null;
    };

/**
 * A preset's modes in the order Nouride would rather have them: the row's one, or its list; none where it names none.
 * `sandboxRefused`: this host refuses the CLI's own sandbox, so its modes that run commands there are left out
 * (`CliRow.ownSandboxModes`), where the preset has another.
 */
export function modesOf(row: Pick<CliRow, "modes" | "ownSandboxModes">, preset: CliPreset, sandboxRefused = false): readonly string[] {
  const wanted = row.modes?.[preset];
  const modes = wanted === undefined ? [] : typeof wanted === "string" ? [wanted] : wanted;
  const outside = sandboxRefused ? modes.filter((mode) => !row.ownSandboxModes?.includes(mode)) : modes;
  return outside.length > 0 ? outside : modes;
}

/**
 * What an agent is told of the sandbox its CLI runs commands in on this preset; empty where it runs them in none, where
 * the row has nothing to say of it, or where this host refuses the sandbox and the preset's mode was moved outside it
 * (`modesOf`). A refusal that moves no mode leaves the commands in the sandbox, and the line with them: the scan asks
 * the kernel as any program would, and a host that lets Codex's own sandbox alone make a namespace was read as refusing
 * it while every command ran in one, so Codex was told nothing there.
 */
export function sandboxSaid(row: Pick<CliRow, "modes" | "ownSandbox" | "ownSandboxModes" | "ownSandboxSays">, preset: CliPreset, sandboxRefused = false): string {
  if (!row.ownSandbox?.includes(preset)) return "";
  const inSandbox = (modes: readonly string[]): boolean => modes.some((mode) => row.ownSandboxModes?.includes(mode));
  const moved = sandboxRefused && inSandbox(modesOf(row, preset)) && !inSandbox(modesOf(row, preset, true));
  return moved ? "" : (row.ownSandboxSays ?? "");
}

/**
 * The mode a session is set to for a preset: the first of the preset's modes it offers. Where it offers none of them,
 * or did not say what it offers, the preset's first, asked for as it always was: the CLI then says what it makes of it.
 */
export function modeIn(wanted: readonly string[], offered: readonly string[] | undefined): string | undefined {
  return wanted.find((mode) => offered?.includes(mode)) ?? wanted[0];
}
