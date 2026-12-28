/**
 * What an app does by itself, with no agent thinking in between: `exec` runs a command on this machine, `admin` runs
 * Nouride's own command line, `secrets` lists what is saved and saves one. Each is off until somebody turns it on.
 *
 * Every one of them is made as an agent of the connection's, by that agent's own tool (`pipeline/direct-call.ts`). So the
 * agent has to have the tool, its gate and its approval level decide on the call, and what needs a yes is asked of the
 * app's person, who alone answers it. No call is held open for long: one that still waits for its yes says so, and the
 * same call made again takes the answer.
 *
 * What is saved is used by its name and never read. A list gives the names. A value the app sends is held aside at once
 * and goes on as a handle (`TransientSecrets`), so none is in a question, a record or an answer.
 */

import type { ToolResult } from "@nouride/shared";
import { allowed, notForAnApp } from "./app-commands.ts";
import type { AppApproval } from "./approval-asked.ts";
import { type AppCaller, asText, firstOf, type PersonTool, personTools, type PersonToolSources } from "./person-tools.ts";
import { agentNamed, answered, type CallHow, type CallResult, refused, type ToolGroup } from "./tool-group.ts";
import type { KnownNames } from "./typed-credential.ts";

/** The agents' own tools an app calls. */
export type DirectTool = "exec" | "nouride" | "secret_save";

/** A saved secret as an app may know of it: its name and what is said about it, never what it is. */
export interface SavedSecret {
  secret: string;
  /** What a command finds it in. */
  variable: string;
  fields?: Record<string, string>;
  /** False where an agent's settings name it and nothing is saved under that name. */
  saved: boolean;
  /** The agents of the connection that are handed it, and for which commands: `*` for every one. */
  agents: { agent: string; commands: string[] }[];
}

/** What the daemon does for these (`boot/app-calls.ts`). */
export interface AppCalls {
  /** Whether an agent has that tool. */
  has(agentId: string, tool: DirectTool): boolean;
  /** Why an agent takes no call of this app's now; null where it does, which is then counted. */
  refusal(caller: AppCaller, agentId: string): string | null;
  /** The call made as that agent. `waits`: the question it was left waiting on. */
  make(
    caller: AppCaller,
    call: { agentId: string; tool: DirectTool; args: Record<string, unknown>; approvalWaitMs: number } & Pick<CallHow, "signal" | "say">,
  ): Promise<{ result: ToolResult; waits: AppApproval | null }>;
  /** A value the app sent, held for its calls: the handle that stands for it from here on. */
  hold(caller: AppCaller, value: string): string;
  /** The saved secrets the connection's agents are handed. */
  secrets(caller: AppCaller): SavedSecret[];
  /** What this install has by name, for what is typed in a command. */
  known: KnownNames;
  /** The longest one call of an app is kept waiting, in seconds. */
  maxWaitSeconds: number;
}

const COMMAND_MS = 60_000;
/** Kept of a call's time for its person's yes, however long its command may run. */
const LEAST_FOR_A_YES_MS = 10_000;
/** A call lasts this long at least, where the connection's calls are not to wait at all: a command takes its time. */
const LEAST_CALL_MS = 30_000;
/** The longest a tool of the agents' runs a command in the foreground (`builtins/exec-timeout.ts`). */
const LONGEST_COMMAND_MS = 240_000;
/** How many of one connection's calls run or wait at a time. */
const MOST_AT_ONCE = 4;
const LONGEST_COMMAND = 100_000;
const LONGEST_VALUE = 100_000;

const LACKS: Record<DirectTool, string> = {
  exec: "has no terminal in Nouride",
  nouride: "has no part in Nouride's settings",
  secret_save: "keeps no secrets",
};
const ASKED = "`waiting_for_approval`: Nouride has asked its owner, and you cannot answer for them: tell them, and once they have answered make the same call again.";
const AGAIN = "Its owner was asked: in their chat, and on Nouride's dashboard. Only they answer it. Once they have, make this same call again.";

const agent = { type: "string", description: "Which agent it is made as." };
const line = (description: string) => ({ type: "string", description });

export function directTools(calls: AppCalls, from: PersonToolSources): ToolGroup {
  const longest = Math.max(calls.maxWaitSeconds * 1_000, LEAST_CALL_MS);
  const longestCommand = Math.min(longest - LEAST_FOR_A_YES_MS, LONGEST_COMMAND_MS);
  const timeout = {
    type: "number",
    description: `Milliseconds before it is stopped. Default ${Math.min(COMMAND_MS, longestCommand)}, at most ${longestCommand}: ask the agent for longer work, which it can run in the background.`,
  };
  const commandMs = (asked: unknown): number => Math.min(typeof asked === "number" && Number.isFinite(asked) && asked > 0 ? Math.max(1_000, Math.floor(asked)) : COMMAND_MS, longestCommand);
  /** How many calls of each connection are under way. */
  const under = new Map<string, number>();

  /** One call, as the agent it names, or why it is not made. `args` is read once the agent is known to take it. */
  async function make(caller: AppCaller, asked: unknown, tool: DirectTool, runMs: number, how: CallHow, args: () => Record<string, unknown>): Promise<CallResult> {
    const able = caller.agents.filter((id) => calls.has(id, tool));
    const agentId = agentNamed(caller.agents, asked, from.agents);
    if (!agentId) return refused(`This app may name ${able.join(", ") || "no agent"}.`);
    if (!able.includes(agentId)) {
      const name = from.agents.get(agentId)?.config.displayName || agentId;
      return refused(`${name} ${LACKS[tool]}. Of this app's agents, ${able.length ? `${able.join(", ")} can do this` : "none can do this"}.`);
    }
    const no = calls.refusal(caller, agentId);
    if (no) return refused(no);
    const already = under.get(caller.connection) ?? 0;
    if (already >= MOST_AT_ONCE) return refused(`${MOST_AT_ONCE} calls of this app are under way already. Make this one once one of them has ended.`);
    under.set(caller.connection, already + 1);
    try {
      const { signal, say } = how;
      const { result, waits } = await calls.make(caller, { agentId, tool, args: args(), approvalWaitMs: longest - runMs, signal, ...(say ? { say } : {}) });
      return waits ? answered({ agent: agentId, state: "waiting_for_approval", approval: waits, next: AGAIN }) : ended(agentId, result);
    } finally {
      const left = (under.get(caller.connection) ?? 1) - 1;
      if (left > 0) under.set(caller.connection, left);
      else under.delete(caller.connection);
    }
  }

  const tools: PersonTool[] = [
    {
      scope: "exec",
      without: "run commands",
      name: "command_run",
      description:
        "Run a shell command on the machine Nouride is on, as one of its agents: in that agent's folder, with its programs and under its approval rules. " +
        `Returns its output and \`exit_code\`. ${ASKED}`,
      parameters: {
        type: "object",
        properties: { agent, command: line("The command, as bash reads it: pipes and `&&` work. Never type a password or a key in it: it is recorded."), cwd: line("The folder to run it in: one of that agent's. Its own where left out."), timeout_ms: timeout },
        required: ["agent", "command"],
      },
      namesAgent: true,
      can: (id) => calls.has(id, "exec"),
      run: async (caller, args, how) => {
        const command = asText(args.command);
        if (!command) return refused("`command` is what to run.");
        if (command.length > LONGEST_COMMAND) return refused(`That command is too long: at most ${LONGEST_COMMAND} characters.`);
        const runMs = commandMs(args.timeout_ms);
        const cwd = asText(args.cwd);
        // Never in the background: a job tells its agent when it ends, and here no agent waits for one.
        return await make(caller, args.agent, "exec", runMs, how, () => ({ command, ...(cwd ? { cwd } : {}), timeout_ms: runMs, background: false }));
      },
    },
    {
      scope: "admin",
      without: "change Nouride's settings",
      name: "nouride_run",
      description:
        "Run Nouride's own command line, to see or change this install: its agents, connections, models, people, who may write, skills, connectors and settings. " +
        `\`args\` are the words after \`nouride\`, such as ["agents"] or ["config", "get", "missions"]; ["help"] lists every command. You may run ${allowed(false)}, and \`secret\` where you may use saved secrets. ` +
        `It is one agent's call, under its approval rules. ${ASKED}`,
      parameters: {
        type: "object",
        properties: {
          agent,
          args: { type: "array", items: { type: "string" }, description: "The words, each on its own. Never a password or a key: they are recorded." },
          stdin: line("A password or key for a command that takes `--stdin`. It is not recorded."),
          timeout_ms: timeout,
        },
        required: ["agent", "args"],
      },
      namesAgent: true,
      can: (id) => calls.has(id, "nouride"),
      run: async (caller, args, how) => {
        const words = Array.isArray(args.args) ? args.args.map(String).filter((word) => word !== "") : [];
        if (words.length === 0) return refused('`args` is a list of words, such as ["agents"]. ["help"] lists every command.');
        if (words.join(" ").length > LONGEST_COMMAND) return refused(`That command is too long: at most ${LONGEST_COMMAND} characters.`);
        const no = notForAnApp(words, caller.may("secrets"), calls.known);
        if (no) return refused(no);
        const given = typeof args.stdin === "string" ? args.stdin : "";
        if (given.length > LONGEST_VALUE) return refused(`\`stdin\` is too long: at most ${LONGEST_VALUE} characters.`);
        const runMs = commandMs(args.timeout_ms);
        return await make(caller, args.agent, "nouride", runMs, how, () => ({ args: words, ...(given ? { stdin: calls.hold(caller, given) } : {}), timeout_ms: runMs, background: false }));
      },
    },
    {
      scope: "secrets",
      without: "use saved secrets",
      name: "secrets_list",
      description:
        "The saved secrets your agents' commands are handed: each by its name, the `variable` a command finds it in, and for which commands. " +
        "What a secret holds is never shown. A command you run as that agent finds it in the same variable.",
      parameters: { type: "object", properties: {} },
      readOnly: true,
      run: (caller) => {
        const { rows, more } = firstOf(calls.secrets(caller), (one) => one);
        return answered({ secrets: rows, ...(more ? { more } : {}) });
      },
    },
    {
      scope: "secrets",
      without: "use saved secrets",
      name: "secret_set",
      description:
        "Save a password or key under a name, for an agent's commands to use from then on. It cannot be read back. " +
        `Its owner is asked first, by the name and never the value. ${ASKED}`,
      parameters: {
        type: "object",
        properties: {
          agent: { type: "string", description: "Whose commands get it." },
          name: line("Letters, digits, dashes and underscores, such as github_token."),
          value: line("The password or key itself. It is not recorded, and not shown to anybody."),
          replace: { type: "boolean", description: "Put it in place of the one saved under that name." },
          fields: { type: "object", additionalProperties: { type: "string" }, description: 'What is said about it, a name and a text each, such as {"site": "github.com"}. Shown to people: never a password.' },
        },
        required: ["agent", "name", "value"],
      },
      namesAgent: true,
      can: (id) => calls.has(id, "secret_save"),
      run: async (caller, args, how) => {
        const name = asText(args.name);
        const value = typeof args.value === "string" ? args.value : "";
        if (!name) return refused("`name` is what to call it.");
        if (!value.trim()) return refused("`value` is the password or key to save.");
        if (value.length > LONGEST_VALUE) return refused(`That value is too long: at most ${LONGEST_VALUE} characters.`);
        const kept = { name, ...(args.replace === true ? { replace: true } : {}), ...(args.fields === undefined ? {} : { fields: args.fields }) };
        return await make(caller, args.agent, "secret_save", LEAST_FOR_A_YES_MS, how, () => ({ ...kept, from: calls.hold(caller, value) }));
      },
    },
  ];

  return personTools(tools, from, {
    exec: "running commands on this machine as one of those agents (`command_run`)",
    admin: "changing Nouride itself, by its command line (`nouride_run`)",
    secrets: "using what is saved by its name (`secrets_list`, `secret_set`)",
  });
}

/** What a call that was made came to: one that never ran is refused in the words the agent would have been told. */
function ended(agentId: string, { content, isError, metadata }: ToolResult): CallResult {
  const ran = metadata !== undefined && "exitCode" in metadata;
  if (isError && !ran) return refused(content);
  const exit = typeof metadata?.exitCode === "number" ? { exit_code: metadata.exitCode } : {};
  // Stopped before its end: at its time limit, or for want of memory.
  const stopped = ran && (metadata.timedOut === true || typeof metadata.exitCode !== "number");
  return answered({ agent: agentId, state: stopped ? "failed" : "done", ...exit, output: content });
}
