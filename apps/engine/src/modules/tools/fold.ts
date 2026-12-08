/**
 * Tools an agent rarely calls, sent to a model as one entry each group.
 *
 * Every tool an agent holds is sent whole with every request of every step. Two groups of them are sent as one entry
 * instead, which names what each tool does in a line; called with the tool's name alone it answers with that tool's
 * own description and arguments, and called again with them it is that tool's call.
 *
 * - `skill`: the six that manage an agent's skills. They weigh about a seventh of all the built-in schemas together,
 *   and on a month of a live install (13,823 tool calls) they were called once.
 * - `use_tool`: the ones an agent needs least (`LESS_OFTEN`), by what a month of a live install called.
 *
 * Only what the model is sent changes. The tools keep their names everywhere a name is read: a pack's `[tools]`, a
 * standing grant, an approval, the audit log, a turn's steps. The call is given its tool's name back before anything
 * runs (`unfoldCall`), and one made by the old name still runs. The list a provider is sent is the same on every
 * request of an agent, whatever was opened, so the prefix a provider caches is not moved by reading a tool.
 *
 * On a window too small for all of that (`compact`, decided when a turn is planned: `llm/executor/profile.ts`), only
 * the tools an agent works with at every step are sent whole (`CORE`), and every other one it holds is behind
 * `use_tool`.
 */

import type { ToolCall, ToolDefinition, ToolResult } from "@nouride/shared";

/**
 * The tools sent behind `use_tool`, in the order the entry lists them.
 *
 * Chosen by what was called, not by guess: of 20,820 finished tool calls over a month of a live install, the coding
 * CLIs' own among them, `schedule` was 15, `secret_save` 5, `memory_analyze` 3, `update` and `mcp_search` 1 each,
 * and `agent_create`, `agent_configure` and `persona` none. Together they were about a quarter of the schemas every
 * request carried. Opening one costs a round trip the first time it is needed in a conversation, which is the
 * price: none of these is called in one conversation in a hundred.
 *
 * Not here, though as rare: `delegate`, which was called zero times in 2,225 runs until the harness named it, and a
 * round trip more would send it back there; `attachment_read`, `ask_choice`, `person_record`, `person_notes` and
 * `session_status`, which a person's own message leads to at once (a file sent earlier, a choice to offer, a name
 * given) and which are small. And not `mission` or `work`: a mission's own turn calls `mission` every time. Nor
 * `session`, 10 calls of that month: a model that does not reach for it runs the program with `exec`, which can
 * only wait out its timeout at the prompt, and no task of the prompt bench measures it behind the entry.
 */
const LESS_OFTEN = ["schedule", "agent_create", "agent_configure", "memory_analyze", "persona", "secret_save", "mcp_search", "update"] as const;

/**
 * The tools sent whole on a small window: what an agent reads, writes, finds and runs with, and where it looks things
 * up. About 12,000 characters of schema together, where every built-in tool is about 37,000 as sent. A tool that is
 * not here still works there: it is opened once through `use_tool`, a round trip, and called.
 */
const CORE: readonly string[] = ["read", "write", "edit", "multi_edit", "glob", "grep", "exec", "web_search", "web_fetch", "memory_search"];

/**
 * The tools lent by name to a coding CLI that sends every lent schema with each of its requests (`"lent"`). By what a
 * month of a live install's CLI agents called of Nouride's: these ten were 986 of 1,048 lent calls. Every other lent
 * tool is behind `use_tool` there, Nouride's own shell, files and web among them, which a CLI has of its own and
 * reaches for a credential or a job that outlives its turn.
 */
const LENT_CORE: readonly string[] = ["memory_write", "plan", "nouride", "mission", "notes", "work", "memory_search", "send_file", "ask_agent", "memory_read"];

/**
 * How a toolset is sent: as it is to any agent (`false`), on a small window (`true`, the compact profile), or as a
 * coding CLI that sends every schema each request is lent it (`"lent"`).
 */
export type Folded = boolean | "lent";

/** One group of tools sent as one entry. */
interface Entry {
  /** The entry's name, as the model is sent it. */
  name: string;
  /** The argument that says which tool. */
  key: string;
  /** That argument in a sentence, with its article: "an `action`", "a `tool`". */
  article: string;
  /** The entry's own first line. */
  intro: string;
  /** What `args` is, in the entry's schema. */
  args: string;
  /** Each value of `key` and the tool it is, in the order the entry lists them. */
  members: readonly (readonly [string, string])[];
}

const SKILL: Entry = {
  name: "skill",
  key: "action",
  article: "an",
  intro: "Your skills, in one tool. Call it with `action` alone to read what that action takes, then again with its `args`.",
  args: "That action's arguments. Leave it out the first time: the answer says what they are.",
  // In the order a person meets them.
  members: [
    ["create", "skill_create"],
    ["improve", "skill_improve"],
    ["toggle", "skill_toggle"],
    ["search", "skill_search"],
    ["install", "skill_install"],
    ["root", "skill_root"],
  ],
};

const USE_TOOL: Entry = {
  name: "use_tool",
  // Not `name`: several of these tools take a `name` of their own, and a model that writes the arguments beside the
  // key instead of under `args` would have one stand for both.
  key: "tool",
  article: "a",
  intro: "The tools you need less often, in one. Call it with `tool` alone to read what that tool takes, then again with its `args`.",
  args: "That tool's arguments. Leave it out the first time: the answer says what they are.",
  members: LESS_OFTEN.map((name) => [name, name] as const),
};

const ENTRIES: readonly Entry[] = [SKILL, USE_TOOL];

/**
 * The entries these tools are sent behind. On a small window, and lent to a coding CLI that sends every schema,
 * `use_tool` holds every tool that is not one of that case's core ones or a skill tool: the ones it always holds
 * first, in their order, then the rest as the agent holds them.
 */
function entriesFor(names: readonly string[], compact: Folded): readonly Entry[] {
  if (!compact) return ENTRIES;
  const apart = new Set([...(compact === "lent" ? LENT_CORE : CORE), ...SKILL.members.map(([, tool]) => tool), SKILL.name, USE_TOOL.name]);
  const rest = names.filter((name) => !apart.has(name));
  const less: readonly string[] = LESS_OFTEN;
  const ordered = [...less.filter((name) => rest.includes(name)), ...rest.filter((name) => !less.includes(name))];
  return [SKILL, { ...USE_TOOL, members: ordered.map((name) => [name, name] as const) }];
}

/** One tool behind an entry costs a round trip and saves little: from two up. */
const FOLD_FROM = 2;

const heldOf = (entry: Entry, names: readonly string[]) => entry.members.filter(([, tool]) => names.includes(tool));

/** Whether these tools are sent as this entry. Never onto the name of a tool the agent holds. */
function folds(entry: Entry, names: readonly string[]): boolean {
  return heldOf(entry, names).length >= FOLD_FROM && !names.includes(entry.name);
}

/** The entry a tool is sent behind in this toolset, with the value that names it there. */
function entryOf(tool: string, names: readonly string[], compact: Folded = false): { entry: Entry; value: string } | undefined {
  if (!names.includes(tool)) return undefined;
  for (const entry of entriesFor(names, compact)) {
    const value = entry.members.find(([, name]) => name === tool)?.[0];
    if (value !== undefined && folds(entry, names)) return { entry, value };
  }
  return undefined;
}

/**
 * How a tool is called as the model is sent it: its own name, or the entry and the value that names it where it is one
 * of the folded ones. For every sentence that tells a model which tool to reach for.
 */
export function asCalled(name: string, names: readonly string[], compact: Folded = false): string {
  const folded = entryOf(name, names, compact);
  return folded ? `${folded.entry.name}\` with ${folded.entry.key} \`${folded.value}` : name;
}

/**
 * A folded tool's own words with the other folded tools named as the model can call them. A skill tool is named
 * wherever its name stands; one of the rest only between backticks, since `session` and `update` are also words.
 */
function inWords(text: string, names: readonly string[], compact: Folded = false): string {
  const skills = text.replace(/\bskill_(create|improve|toggle|search|install|root)\b/g, (whole, action: string) => (entryOf(whole, names, compact) ? `\`${SKILL.name}\` (action \`${action}\`)` : whole));
  return skills.replace(/`([a-z_]+)`/g, (whole, name: string) => {
    const folded = entryOf(name, names, compact);
    return folded && folded.entry.name === USE_TOOL.name ? `\`${USE_TOOL.name}\` (${USE_TOOL.key} \`${name}\`)` : whole;
  });
}

const firstSentence = (text: string): string => text.split(/(?<=\.)\s/)[0] ?? text;

/**
 * What one of the folded tools answered, with the other folded tools named as the model can call them: "write one with
 * skill_create" names a tool it was not sent. Only those tools' own answers: a file an agent reads keeps its words.
 */
export function inFoldedWords(tool: string, text: string, names: readonly string[], compact: Folded = false): string {
  return entryOf(tool, names, compact) ? inWords(text, names, compact) : text;
}

/** What a provider is sent for these tools: the same list, each group of folded tools as its one entry. */
export function foldDefinitions(definitions: ToolDefinition[], compact: Folded = false): ToolDefinition[] {
  const names = definitions.map((definition) => definition.name);
  const folding = entriesFor(names, compact).filter((entry) => folds(entry, names));
  if (folding.length === 0) return definitions;
  const of = (tool: string) => definitions.find((definition) => definition.name === tool)!;
  const entries = folding.map((entry): ToolDefinition => {
    const held = heldOf(entry, names);
    return {
      name: entry.name,
      description: [entry.intro, ...held.map(([value, tool]) => `- ${value}: ${inWords(firstSentence(of(tool).description), names, compact)}`)].join("\n"),
      parameters: {
        type: "object",
        properties: {
          [entry.key]: { type: "string", enum: held.map(([value]) => value) },
          args: { type: "object", description: entry.args },
        },
        required: [entry.key],
      },
    };
  });
  const behind = new Set(folding.flatMap((entry) => heldOf(entry, names).map(([, tool]) => tool)));
  return [...definitions.filter((definition) => !behind.has(definition.name)), ...entries].sort((a, b) => a.name.localeCompare(b.name));
}

/** The entry this call names, where these tools are sent as it. */
function entryCalled(call: ToolCall, names: readonly string[], compact: Folded = false): Entry | undefined {
  return entriesFor(names, compact).find((entry) => entry.name === call.name && folds(entry, names));
}

/**
 * The entry's call as the call of the tool it names, where it carries that tool's arguments: under `args`, or beside
 * the key as a model that skipped the nesting writes them. Any other call is handed back as it is.
 */
export function unfoldCall(call: ToolCall, names: readonly string[], compact: Folded = false): ToolCall {
  const entry = entryCalled(call, names, compact);
  if (!entry) return call;
  const { [entry.key]: which, args, ...beside } = call.arguments;
  const tool = heldOf(entry, names).find(([value]) => value === which)?.[1];
  if (!tool) return call;
  const nested = args !== null && typeof args === "object" && !Array.isArray(args) ? (args as Record<string, unknown>) : undefined;
  if (!nested && Object.keys(beside).length === 0) return call;
  return { ...call, name: tool, arguments: nested ?? beside };
}

/**
 * The entry called with the tool's name alone: that tool's description and arguments, as it states them. Null for any
 * other call, which is some tool's to answer.
 */
export function openFolded(call: ToolCall, definitions: ToolDefinition[], compact: Folded = false): ToolResult | null {
  const names = definitions.map((definition) => definition.name);
  const entry = entryCalled(call, names, compact);
  if (!entry) return null;
  const held = heldOf(entry, names);
  const values = held.map(([value]) => value).join(", ");
  // Arguments that were not one JSON object: said as that, where "takes an action" would send the same call back.
  if (call.argumentsError) {
    return { content: `The arguments of \`${entry.name}\` were not one JSON object (${call.argumentsError.reason}). Send \`${entry.key}\`, one of ${values}, and \`args\` as an object.`, isError: true };
  }
  const tool = held.find(([value]) => value === call.arguments[entry.key])?.[1];
  if (!tool) {
    return { content: `\`${entry.name}\` takes ${entry.article} \`${entry.key}\`, one of: ${values}. Call it with the ${entry.key} alone to read what it takes.`, isError: true };
  }
  const definition = definitions.find((one) => one.name === tool)!;
  return {
    content: [
      `\`${entry.name}\` with ${entry.key} \`${String(call.arguments[entry.key])}\`. Nothing was done yet: call it again with \`args\`.`,
      "",
      inWords(definition.description, names, compact),
      "",
      "`args`:",
      inWords(JSON.stringify(definition.parameters), names, compact),
    ].join("\n"),
    isError: false,
  };
}
