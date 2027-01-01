/**
 * A coding CLI's permission request, asked as a Nouride approval (0.8.1).
 *
 * The CLI asks for its own tools — its shell, its edits — through ACP; the person answers it where they answer every
 * approval, the same buttons on Telegram and Discord, the same audit, parked in a mission. The answer goes back as the
 * option the CLI offered for it. Nouride writes no grant: *Always* is offered only where the CLI has an always of its
 * own, and the CLI keeps that rule itself.
 *
 * On *Free in its folder* the preset answers instead, yes for this call: a CLI with no mode that asks nothing (Antigravity's
 * least asking still asks before what it cannot undo, and a person's own CLI may have none) asked the person for each
 * file it wrote in its own folder, on an agent set to work without asking.
 *
 * A call to one of Nouride's own tools, lent for the turn, is answered yes as well: it meets Nouride's own gate when it
 * arrives, as a model's call does, so the CLI's question about it is a second one about the same call. Under *Ask when
 * risky* a read of the agents' list waited five minutes for a person, then failed as denied. Not under *Ask for
 * everything*, where the person asked for every question.
 *
 * The tool's name and arguments are the CLI's, stable from one ask to the next, so an answer that arrives after a
 * parked question — nobody waiting — is kept, and the CLI's repeat of that call is allowed once (`approvals-kept.ts`):
 * while the scripts its command runs are what they were (`scriptsOf`).
 */

import type { PermissionOption, PermissionOutcome, RequestPermissionParams, ToolCall } from "@nouride/acp";
import { anothersFolder, anothersFolderSaid, type OwnFolders } from "@nouride/policy";
import { folderReach, lookedUpWithin, privacyAsks, resolve, statFile } from "@nouride/runtime";
import { buildApprovalPreview, commandOf, contentOf, fileOf, type ApprovalPreview, type GatewayName } from "@nouride/shared";
import { countFileLines } from "@/modules/llm/executor/workspace-view.ts";
import { filesOfCliLine, type LookedIn } from "@/modules/tools/exec-binding.ts";
import type { ApprovalGate, ApprovalOutcome } from "@/modules/tools/approval.ts";
import { insideDelete, type DeleteScope } from "./inside-delete.ts";

export interface AskedIn {
  agentId: string;
  chatId: string;
  gateway: GatewayName;
  gatewayId: string;
  senderId: string;
  turnId?: string;
  signal?: AbortSignal;
  /** How long to wait for the person; 0 parks the question (a mission's turn) and `answerableMs` keeps it open. */
  waitMs?: number;
  answerableMs?: number;
}

/**
 * The tool of Nouride's that a CLI's own name for a call means, where the call is to the server Nouride lent it:
 * `mcp__nouride__notes` (Claude Code), `mcp_nouride_notes` or with its server's suffix `mcp_nouride_06d8ce6a_notes`
 * (Antigravity, `CliRow.mcpSharedServers`), `mcp.nouride.notes` (Codex), `nouride__notes` (Grok Build, in its title,
 * with no name). Null for any other. Read as none, Grok Build's call to a
 * lent tool asked the person, whom no other CLI's asks.
 */
export function lentToolNamed(name: string | null | undefined): string | null {
  return /^(?:mcp(?:__|_|\.)nouride(?:_[0-9a-f]{8})?(?:__|_|\.)|nouride__)([a-z][\w-]*)$/i.exec(name?.trim() ?? "")?.[1] ?? null;
}

/** What Antigravity calls its one tool for every MCP server's, with the server and the tool in that call's input. */
const CALLS_ANY = "call_mcp_tool";

/** Every key of a call to an MCP server as a CLI that gives it no name writes one: Codex, Grok Build, and Antigravity's own. */
const ENVELOPES = [["server", "tool", "arguments"], ["variant", "tool_name", "tool_input"], ["ServerName", "ToolName", "Arguments"]];

/**
 * The tool of Nouride's a call is to, null for any other: a person is not asked about one, so this holds for the call
 * itself, never for words in it. By the CLI's own name for it (`lentToolNamed`). Where the CLI gives none, or one for
 * all MCP tools, by the server and tool its input names: Codex's `{ server: "nouride", tool: "memory", arguments }`,
 * Antigravity's `{ ServerName: "nouride_2441f750", ToolName: "memory" }`, Grok Build's `{ tool_name: "nouride__memory" }`.
 * Where the input names none either, by a title that is that name and nothing else.
 *
 * Never a call that runs a command: its title is the command, and one that had such a name among its words ran with
 * nobody asked. Nor one by another tool's name, whose title and input may be what a page told the agent to write. Nor,
 * without a name, one whose input holds more than such an envelope does, or whose title stands beside another tool's
 * input: there the words are that tool's arguments. An input that is no record, a list or a line, is a command's.
 */
export function lentToolOf(call: Pick<ToolCall, "name" | "title" | "kind" | "rawInput">): string | null {
  const name = call.name?.trim();
  const byName = lentToolNamed(name);
  if (byName !== null || (name && name !== CALLS_ANY)) return byName;
  if (call.rawInput != null && (typeof call.rawInput !== "object" || Array.isArray(call.rawInput))) return null;
  const input = (call.rawInput ?? {}) as Record<string, unknown>;
  const keys = Object.keys(input);
  if (commandOf(input) !== undefined || (!name && (input.server ?? input.ServerName ?? input.tool_name) !== undefined && !ENVELOPES.some((envelope) => keys.every((key) => envelope.includes(key))))) return null;
  const [server, tool] = [input.server ?? input.ServerName, input.tool ?? input.ToolName];
  if (typeof server === "string" && typeof tool === "string") return /^nouride(?:_[0-9a-z]{8})?$/i.test(server) ? tool : null;
  if (typeof input.tool_name === "string") return lentToolNamed(input.tool_name);
  if (keys.length > 0 && (call.kind ?? "other") !== "other") return null;
  const title = call.title?.trim() ?? "";
  return lentToolNamed(title.replace(/^Run /, "")) ?? /^nouride:\s*([a-z][\w-]*)$/i.exec(title)?.[1] ?? null;
}

/** The tool's name as the gate keeps it: the CLI's, prefixed, so it never matches a Nouride tool's rules or grants. */
function permissionTool(cli: string, request: RequestPermissionParams): string {
  return `${cli}:${request.toolCall.name?.trim() || request.toolCall.kind || "tool"}`;
}

export async function askPermission(input: {
  cli: string;
  cliName: string;
  request: RequestPermissionParams;
  asked: AskedIn;
  approvals: ApprovalGate;
  /** The `waiting` step, once the gate has a request to name. */
  waiting: (approvalId: string, tool: string) => void | Promise<void>;
  /** The agent is on Free in its folder, as its own user: what the CLI asks is allowed once, nobody asked. */
  free?: boolean;
  /** The call is to a tool of Nouride's own, lent this turn, on a preset that does not ask for everything: allowed once. */
  lent?: boolean;
  /**
   * The agent is the orchestrator, which anyone in a room reaches: what its CLI asks is an admin's alone to answer, in
   * a one-to-one chat too, and put in front of each admin (`approval-prompts.ts`). Nouride writes no always for it
   * either way; the CLI's own always stays the CLI's to offer.
   */
  admin?: boolean;
  /**
   * Where the agents share one user: what is this agent's, and the folder its CLI works in. A call that names another
   * agent's private folder is then an admin's question on every preset, *Free in its folder* too, with no always, since
   * the CLI's own would hold for more than this call. A CLI that asks nothing on that preset asks about these where it
   * can be told to (`CliRow.asksAbout`), and what another runs unasked never comes here.
   */
  own?: OwnFolders;
  folder?: string;
  /** The agent's other folders, where a script its command runs may lie, and the home folder its CLI has. */
  folders?: readonly string[];
  home?: string | undefined;
  /** A mission's turn: its own folder, where a delete is allowed without a person (`inside-delete.ts`). */
  deleteScope?: DeleteScope;
  /** Told of a delete allowed that way — what ran without a person is said where the turn's steps are. */
  allowedAlone?: (tool: string, command: string, targets: readonly string[]) => void;
}): Promise<PermissionOutcome> {
  const { request, asked } = input;
  const tool = permissionTool(input.cli, request);
  const whose = input.own ? anothersFolder(reachedBy(request.toolCall), input.folder, input.own) : null;
  if ((input.free && whose === null) || input.lent) {
    const allow = request.options.find((option) => option.kind === "allow_once") ?? request.options.find((option) => option.kind === "allow_always");
    if (allow) return { outcome: "selected", optionId: allow.optionId };
  }
  if (input.deleteScope) {
    const verdict = insideDelete({ kind: request.toolCall.kind ?? null, rawInput: request.toolCall.rawInput }, input.deleteScope);
    const once = request.options.find((option) => option.kind === "allow_once");
    if (verdict.inside && once) {
      input.allowedAlone?.(tool, verdict.command, verdict.targets);
      return { outcome: "selected", optionId: once.optionId };
    }
  }
  const title = request.toolCall.title?.trim() || tool;
  const raw = request.toolCall.rawInput;
  const params = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : { title };
  const offersAlways = whose === null && request.options.some((option) => option.kind === "allow_always");
  const reason = reasonFor(input.cliName, title, params, request.toolCall.kind, lentToolOf(request.toolCall));
  const [preview, runs] = [await shownAs(tool, params, input.folder), await scriptsOf(params, input.folder, { roots: input.folders ?? [], home: input.home })];
  const outcome = await input.approvals.request({
    agentId: asked.agentId,
    chatId: asked.chatId,
    gateway: asked.gateway,
    gatewayId: asked.gatewayId,
    senderId: asked.senderId,
    ...(asked.turnId ? { turnId: asked.turnId } : {}),
    tool,
    params,
    ...(input.folder ? { folder: input.folder } : {}),
    grantable: offersAlways,
    // A CLI's question is its preset's to ask: no approval level answers it for the person.
    autoCoverable: false,
    ...(whose !== null ? { hardlineClass: "agent-copy" as const } : input.admin ? { hardlineClass: "orchestrator-cli" as const } : {}),
    reason: whose === null ? reason : `${reason}: it ${anothersFolderSaid(whose)}`,
    ...(preview ? { preview } : {}),
    ...(runs ? { runs } : {}),
    ...(asked.signal ? { signal: asked.signal } : {}),
    ...(asked.waitMs !== undefined ? { waitMs: asked.waitMs } : {}),
    ...(asked.answerableMs !== undefined ? { answerableMs: asked.answerableMs } : {}),
    asking: (approvalId) => input.waiting(approvalId, tool),
  });
  // A question its turn was stopped under is `cancelled`, as ACP asks of a cancelled prompt — not a person's no.
  if (asked.signal?.aborted) return { outcome: "cancelled" };
  return chosen(outcome, request.options);
}

/** How long the file a call writes is looked for: the question waits on it, and a drive may not answer. */
const FILE_LOOK_MS = 1_000;
/** So many places a command names are looked up for it. */
const MOST_PLACES = 50;

/**
 * What the scripts a call's command runs are as it is asked about (`ApprovalAsk.runs`). Null where it runs none, and
 * where a place it names does not answer: such a call is known by its words alone.
 */
async function scriptsOf(params: Record<string, unknown>, folder: string | undefined, within: LookedIn): Promise<string | null> {
  const line = commandOf(params);
  if (!line || !folder) return null;
  const places = [folder, ...within.roots, ...(line.match(/(?<![^\s"'=<>|&;(])\/[^\s"'<>|&;()]+/g) ?? [])].slice(0, MOST_PLACES);
  const answer = await Promise.all(places.map((place) => lookedUpWithin(place, FILE_LOOK_MS)));
  return answer.every(Boolean) ? await filesOfCliLine(line, folder, within) : null;
}

/**
 * What is asked, as a question about one of Nouride's own tools shows it: the command, the change to a file, the file
 * that is read. A person was shown the call's JSON instead, cut off at a phone's edge.
 *
 * None where the daemon cannot see the file a call writes, or would be asked for it itself (`privacyAsks`) or held up
 * (`lookedUpWithin`): called a new file, it could be one that is lost.
 */
async function shownAs(tool: string, params: Record<string, unknown>, folder: string | undefined): Promise<ApprovalPreview | undefined> {
  const file = fileOf(params);
  const written = file !== undefined && contentOf(params) !== undefined ? resolve(folder ?? "", file) : null;
  if (written !== null && (privacyAsks(written) || !(await lookedUpWithin(written, FILE_LOOK_MS)))) return undefined;
  const there = written === null ? null : statFile(written);
  if (written !== null && !there && folderReach(written) !== "missing") return undefined;
  const preview = buildApprovalPreview(tool, params, { statFile: () => (there && !there.isDirectory ? { lines: countFileLines(written!, there.size), bytes: there.size } : null) });
  // A shape it does not know is shown whole, as the call has it: that summary is its first lines alone.
  return preview.kind === "params" ? undefined : preview;
}

/**
 * What a CLI's call says it reaches: its title, its command, its paths and the places it names. Not what it writes or
 * says of itself, since a note that speaks of a folder opens none.
 */
function reachedBy(call: ToolCall): string[] {
  const input = call.rawInput && typeof call.rawInput === "object" ? Object.entries(call.rawInput) : [];
  const said = input.filter(([key]) => !/content|string|text|description|prompt|instruction|explanation|patch|diff/i.test(key)).flatMap(([, value]) => value);
  return [call.title, ...said, ...(call.locations ?? []).map((one) => one.path)].filter((one): one is string => typeof one === "string");
}

/** The option the CLI offered for the person's answer; a refusal it offers none for is `cancelled`. */
export function chosen(outcome: ApprovalOutcome, options: readonly PermissionOption[]): PermissionOutcome {
  const pick = (...kinds: PermissionOption["kind"][]): PermissionOutcome => {
    for (const kind of kinds) {
      const option = options.find((candidate) => candidate.kind === kind);
      if (option) return { outcome: "selected", optionId: option.optionId };
    }
    return { outcome: "cancelled" };
  };
  if (outcome.status === "approved") return outcome.decision === "allow-always" ? pick("allow_always", "allow_once") : pick("allow_once", "allow_always");
  // Denied, parked, expired, or nobody to ask: not this time. Never `reject_always` — a person's no is for this call.
  return pick("reject_once");
}

/** What a CLI's call of each kind does to the file it names, as the reason says it. */
const FILE_VERBS: Readonly<Record<string, string>> = { read: "read", edit: "edit", delete: "delete", move: "move" };

/** A command without its shell's quoting: a title has it bare, `printf '%s\n' a`, and the input as a shell is handed it, `bash -lc "printf '%s\\n' a"`. */
const unquoted = (command: string): string => command.replace(/["'\\\s]+/g, "");

/**
 * Why the question is asked, in the prompt's "Why I am asking" line. A CLI's title is often its command itself, which
 * the prompt already shows in a code block: said twice, the command read as two different things (0.8.7). Then the
 * line says only who asks, and not where the block is: a chat shows it above the line, the dashboard under it. A call on a file is said by what it does and the path it names: Antigravity titles a read
 * `File ../../../../../../../etc/hostname`, a path from its own folder, and the line read "asks to File …".
 */
export function reasonFor(cliName: string, title: string, params: Record<string, unknown>, kind?: string | null, lent?: string | null): string {
  // One of Nouride's own tools, said alike whatever the CLI calls it: `Run mcp_nouride_2441f750_ask_agent`,
  // `nouride__ask_agent`, `mcp.nouride.ask_agent`, `nouride: ask_agent`.
  if (lent) return `${cliName} asks to use Nouride's ${lent}`;
  const line = commandOf(params)?.trim();
  const said = title.replace(/^`+|(?<!`)`+$/g, "").trim();
  if (line && (unquoted(line).includes(unquoted(said)) || unquoted(said).includes(unquoted(line)))) return `${cliName} asks to run this command`;
  const verb = kind ? FILE_VERBS[kind] : undefined;
  const path = fileOf(params);
  if (verb && path) return `${cliName} asks to ${verb} ${path.trim()}`;
  return `${cliName} asks to ${title}`;
}
