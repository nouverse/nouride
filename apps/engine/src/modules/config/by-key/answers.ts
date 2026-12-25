/**
 * Who answers an agent's change to a setting: an admin alone, or whoever may answer in the chat it is asked in.
 *
 * An admin wherever the setting decides who may write, what an agent may do or reach, or what is asked first, and
 * wherever the dashboard keeps it to an admin. So the everyday ones are the list here, each by its whole key, and any
 * other is an admin's: a setting nobody has put on it, the one added tomorrow included, is asked of the stricter side.
 *
 * Not on it, and near ones that are: what memory keeps to itself in a group, whether a fact or a skill waits for a
 * person, and how long a conversation is kept. Each is what is asked first, what is told where, or a record that goes.
 */

import type { SettingScope } from "./fields.ts";

const EVERYDAY: Readonly<Record<SettingScope, ReadonlySet<string>>> = {
  install: new Set([
    "missions.per_agent",
    "missions.max_running",
    "missions.limit_hours",
    "missions.limit_turns",
    "missions.limit_tokens",
    "memory.pass",
    "memory.pass_at",
    "memory.pass_per_night",
    "memory.pass_max_tokens",
    "memory.max_attempts",
    "memory.prompt_recent",
    "memory.tidy_tags",
    "skills.learning.model",
    "skills.learning.notify_chat",
  ]),
  agent: new Set([
    "agent.emoji",
    "llm.provider",
    "llm.model",
    "llm.small_model",
    "llm.high_model",
    "llm.effort",
    "llm.small_effort",
    "llm.high_effort",
    "llm.max_tokens",
    "llm.temperature",
    "llm.context_window",
    "llm.fallbacks",
    "llm.compact_at_tokens",
    "llm.max_tool_iterations",
    "llm.max_turn_seconds",
    "jobs.quiet_after_minutes",
    "delegate.max_background",
    "missions.per_agent",
    "memory.max_chars",
    "look.fur",
    "look.pattern",
    "look.outfit",
    "look.outfit_color",
    "look.hat",
    "look.accessory",
    "look.eyes",
  ]),
};

/** Whether only an admin says yes to a change of this setting. */
export function adminAlone(key: string, scope: SettingScope): boolean {
  return !EVERYDAY[scope].has(key);
}
