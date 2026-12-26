/**
 * Every setting of a pack's `config.toml`: what kind of value it takes, its bounds, what it does, and what holds while
 * the pack leaves it out.
 *
 * The daemon's own settings are described from its defaults (`config/schema.ts` in the engine). A pack has no such
 * object: a key left out mostly means "as the install has it", which is not a value. So its keys are written down once,
 * here. The loader knows a key by this list (`pack-keys.ts`) and warns about any other on every load, so a key the
 * parser gains and this list does not is noticed the first time a pack writes it.
 *
 * The parser (`config.ts` and the files beside it) has the last word on a value. The bounds here are the ones it holds,
 * from the same constants where there are any, so a value can be refused by its name and its bounds before a file is
 * touched.
 *
 * The first sentence of each description is what a person reads when an agent asks to change it: whole on its own, in
 * everyday words.
 */

import {
  AGENT_ACCESS,
  AGENT_APPROVAL_LEVELS,
  EXTERNAL_PERMISSIONS,
  JOB_QUIET_MINUTES_MAX,
  LLM_EFFORTS,
  LOOK_PARTS,
  MAX_BACKGROUND_HELPERS,
  MEMORY_MAX_CHARS,
  MEMORY_MAX_CHARS_FLOOR,
  MOST_MISSIONS_PER_AGENT,
  TOOL_ITERATIONS_MAX,
  TOOL_ITERATIONS_MIN,
  TURN_SECONDS_MAX,
  TURN_SECONDS_MIN,
} from "@nouride/shared";
import { DEFAULT_APPROVAL_REQUIRED, DEFAULT_TOOLS } from "./config.ts";

/** What a pack's setting holds. `table[]` is a list of tables, `table` one whose keys are the operator's. */
export type PackFieldType = "string" | "number" | "boolean" | "string[]" | "table[]" | "table";

export interface PackField {
  /** The key as the file has it: `missions.per_agent` is `per_agent` under `[missions]`. */
  path: string;
  type: PackFieldType;
  enum?: readonly string[];
  minimum?: number;
  maximum?: number;
  integer?: boolean;
  /** The install's setting that holds while the pack leaves this one out. */
  follows?: string;
  /** What holds while the pack leaves it out, where that is a value of its own. */
  default?: unknown;
  description: string;
  /** The value is the name of a credential, never the credential. */
  secretRef?: boolean;
}

const EFFORT_WORDS = `${LLM_EFFORTS.join(", ")}, or for an agent on a coding CLI one word the CLI names a level by`;

/** A part of the agent's cat, `[look]`. Left out, it is worked out from the agent's id. */
function lookField(part: keyof typeof LOOK_PARTS, words: string): PackField {
  const { key, values } = LOOK_PARTS[part];
  return { path: `look.${key}`, type: "string", enum: values, description: `${words} Left out, it is worked out from the agent's id.` };
}

export const PACK_FIELDS: readonly PackField[] = [
  { path: "agent.display_name", type: "string", description: "The agent's name, as people see it. Left out, it is the agent's id written as a name." },
  { path: "agent.emoji", type: "string", description: "The emoji shown beside the agent's name." },
  { path: "agent.enabled", type: "boolean", default: true, description: "Whether the agent runs at all. Off, it answers nobody until it is turned on again." },
  {
    path: "agent.approvals", type: "string", enum: AGENT_APPROVAL_LEVELS, follows: "security.approvals",
    description: "How much this agent asks a person before it acts, for everyone who talks to it. `per-person`, and leaving it out, go by each person's own level, then the install's.",
  },
  {
    path: "agent.access", type: "string", enum: AGENT_ACCESS, default: "follow",
    description: "Who may write to this agent. `follow` goes by the install's own setting (`security.access.mode`); `open` lets anyone in, and is turned on by an admin on the agent's Access page.",
  },

  { path: "llm.provider", type: "string", follows: "llm.defaults.provider", description: "Which provider profile the agent's model is asked through." },
  { path: "llm.model", type: "string", follows: "llm.defaults.model", description: "The model the agent answers with, by its provider's own name for it." },
  {
    path: "llm.small_model", type: "string", follows: "llm.defaults.small_model",
    description: "The agent's cheaper model, for work it hands off as small. Left out, it is the install's while the agent is on the install's provider, else the agent's own model.",
  },
  {
    path: "llm.high_model", type: "string", follows: "llm.defaults.high_model",
    description: "The agent's strongest model, for work it hands off as high and for its missions. Left out, it is the install's while the agent is on the install's provider, else the agent's own model.",
  },
  { path: "llm.small_effort", type: "string", follows: "llm.defaults.small_effort", description: `How long the agent's small model thinks before it answers. One of ${EFFORT_WORDS}.` },
  { path: "llm.high_effort", type: "string", follows: "llm.defaults.high_effort", description: `How long the agent's high model thinks before it answers. One of ${EFFORT_WORDS}.` },
  { path: "llm.max_tokens", type: "number", minimum: 0, integer: true, follows: "llm.defaults.max_tokens", description: "The most one reply of the agent may hold, in tokens. 0 leaves it to the model." },
  { path: "llm.temperature", type: "number", minimum: 0, maximum: 2, integer: false, follows: "llm.defaults.temperature", description: "How varied the agent's wording is. 0 is the steadiest; a model that takes no temperature is sent none." },
  { path: "llm.effort", type: "string", follows: "llm.defaults.effort", description: `How long the agent's model thinks before it answers. One of ${EFFORT_WORDS}.` },
  { path: "llm.context_window", type: "number", minimum: 1024, integer: true, description: "How many tokens the agent's model can hold, where Nouride does not know the model. Left out, it is what the model is known to hold." },
  {
    path: "llm.fallbacks", type: "table[]", follows: "llm.defaults.fallbacks",
    description: "Who answers when the agent's own model cannot, in order. Each is a provider and a model: `[{ provider = \"…\", model = \"…\" }]`.",
  },
  { path: "llm.compact_at_tokens", type: "number", minimum: 16_000, integer: true, follows: "llm.context.compact_at_tokens", description: "How long the agent's conversation may grow, in tokens, before its older part is summarised. It counts the whole request, prompt and tools included." },
  {
    path: "llm.max_tool_iterations", type: "number", minimum: TOOL_ITERATIONS_MIN, maximum: TOOL_ITERATIONS_MAX, integer: true, follows: "llm.limits.max_tool_iterations",
    description: "How many rounds of tool use one reply of the agent may take before it is asked to sum up and stop.",
  },
  {
    path: "llm.max_turn_seconds", type: "number", minimum: TURN_SECONDS_MIN, maximum: TURN_SECONDS_MAX, integer: true, follows: "llm.limits.max_turn_duration_ms",
    description: "How long the agent may go without a step while it answers, in seconds, the wait for a person's answer included. A reply that is still taking steps is not stopped, however long it takes.",
  },

  { path: "channels", type: "table", description: "The chats this agent answers in without being named, by connection. Each connection is given its list of chat ids." },

  { path: "tools.enabled", type: "string[]", default: DEFAULT_TOOLS, description: "The tools the agent holds. `[\"*\"]` is every one Nouride has; left out, it is a small set for a new agent." },
  { path: "tools.approval_required", type: "string[]", default: DEFAULT_APPROVAL_REQUIRED, description: "The tools that ask a person before they run. Left out, it is Nouride's own list: commands, files written, agents made or changed." },
  { path: "tools.blocked", type: "string[]", default: [], description: "Commands this agent may never run, whatever else lets them." },

  { path: "security.sender_allowlist", type: "string[]", default: [], description: "The only people this agent answers, among those the install lets in. Empty is everyone let in." },
  { path: "security.exec_secrets", type: "table", description: "The saved secrets this agent's commands are handed, by name, each with the commands that get it." },
  { path: "security.ssh_agent", type: "boolean", default: false, description: "Whether this agent's commands may use the SSH keys the server's ssh-agent holds, to reach other machines." },
  { path: "security.credentials", type: "boolean", default: true, description: "Whether this agent's commands may use the files in the install's credentials folder." },
  { path: "security.machine_groups", type: "string[]", default: [], description: "The groups of this machine the agent's user is in, such as docker: its commands may do what each may." },
  { path: "security.shared_tools", type: "boolean", default: true, description: "Whether this agent, while it is the orchestrator, may install programs for every agent." },
  { path: "security.model_guard", type: "string", follows: "security.model_guard", description: "The model that takes a second look at what this agent is about to do, and has a person asked where it doubts." },

  { path: "workspace.roots", type: "string[]", default: [], description: "The folders this agent may read and write beside its own." },
  { path: "workspace.read_only_roots", type: "string[]", default: [], description: "The folders this agent may read, and never write, beside its own." },
  { path: "workspace.skill_roots", type: "string[]", default: [], description: "The folders whose own skills this agent takes as its instructions." },

  { path: "external.cli", type: "string", description: "The coding CLI that answers in this agent's place, such as claude-code or codex." },
  { path: "external.profile", type: "string[]", description: "The account the coding CLI is signed in to, or several in the order to move through them." },
  { path: "external.model", type: "string", description: "The model the coding CLI answers with, by the CLI's own name for it. Left out, it is the CLI's own choice." },
  { path: "external.small_model", type: "string", description: "The coding CLI's model for work handed off as small. Left out, it is the CLI's own model." },
  { path: "external.high_model", type: "string", description: "The coding CLI's model for work handed off as high, and for missions. Left out, it is the CLI's own model." },
  { path: "external.permissions", type: "string", enum: EXTERNAL_PERMISSIONS, description: "How much the coding CLI asks before it acts: `folder`, `risky` or `all`." },
  { path: "external.move_at", type: "number", minimum: 1, maximum: 99, integer: true, description: "The percent of an account's limit used at which the agent moves to its next account." },

  { path: "open.max_daily_tokens", type: "number", minimum: 1, integer: true, description: "The most tokens this agent may use in a day while it is open to everyone." },
  { path: "open.max_daily_messages_per_person", type: "number", minimum: 1, integer: true, description: "The most messages one person may send this agent in a day while it is open to everyone." },
  { path: "open.closed_reply", type: "string", description: "What a person is told once the day's tokens are used, while the agent is open to everyone. Left out, it is a sentence of Nouride's own." },

  lookField("fur", "The colour of the agent's cat."),
  lookField("pattern", "The pattern of the agent's cat's fur."),
  lookField("outfit", "What the agent's cat wears."),
  lookField("outfitColor", "The colour of what the agent's cat wears."),
  lookField("hat", "The hat of the agent's cat."),
  lookField("accessory", "The glasses or scarf of the agent's cat."),
  lookField("eyes", "The eyes of the agent's cat."),

  {
    path: "jobs.quiet_after_minutes", type: "number", minimum: 0, maximum: JOB_QUIET_MINUTES_MAX, integer: true, follows: "jobs.quiet_after_minutes",
    description: "How many minutes a background job of this agent may print nothing before the agent says it is still running. 0 turns that off.",
  },
  { path: "delegate.max_background", type: "number", minimum: 0, maximum: MAX_BACKGROUND_HELPERS, integer: true, follows: "delegate.max_background", description: "How many helpers this agent may have working in the background at once. 0 is none." },
  { path: "missions.per_agent", type: "number", minimum: 1, maximum: MOST_MISSIONS_PER_AGENT, integer: true, follows: "missions.per_agent", description: "How many missions this agent may have running at once." },
  { path: "memory.max_chars", type: "number", minimum: MEMORY_MAX_CHARS_FLOOR, integer: true, default: MEMORY_MAX_CHARS, description: "How long the agent's own notes file, MEMORY.md, may grow by its own writes, in characters." },
];
