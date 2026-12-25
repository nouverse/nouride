/**
 * The settings command (`config get`, `set`, `reset`), read once for the CLI and for the question asked before an
 * agent's runs: one key and one value, and anything that could be read two ways is no command.
 */

import { describe, expect, test } from "bun:test";
import { dispatchedArgv } from "../src/args.ts";
import { settingCommand } from "../src/setting-command.ts";

/** Read as it is dispatched: `--flag=value` split, `--json` taken off. */
const read = (...words: string[]) => settingCommand(dispatchedArgv(["config", ...words]).argv);
const refused = (...words: string[]): string => {
  const command = read(...words);
  return command && "refused" in command ? command.refused : `read as ${JSON.stringify(command)}`;
};

describe("config get|set|reset, read once", () => {
  test("a key, its value, and whose, wherever the agent is named", () => {
    expect(read("get", "missions.per_agent")).toEqual({ action: "get", key: "missions.per_agent" });
    expect(read("set", "missions.per_agent", "4", "--agent", "nix")).toEqual({ action: "set", key: "missions.per_agent", value: "4", agent: "nix" });
    expect(read("set", "--agent=nix", "--json", "missions.per_agent", "4")).toEqual({ action: "set", key: "missions.per_agent", value: "4", agent: "nix" });
    expect(read("reset", "missions.per_agent", "--agent", "nix")).toEqual({ action: "reset", key: "missions.per_agent", agent: "nix" });
  });

  test("an empty value is a value, a number may be negative, and after -- a value may start with a dash", () => {
    expect(read("set", "cron.quiet_hours", "")).toMatchObject({ value: "" });
    expect(read("set", "llm.temperature", "-1")).toMatchObject({ value: "-1" });
    expect(read("set", "open.closed_reply", "--", "--closed--")).toEqual({ action: "set", key: "open.closed_reply", value: "--closed--" });
    expect(read("set", "--agent", "nix", "--", "agent.display_name", "--agent")).toEqual({ action: "set", key: "agent.display_name", value: "--agent", agent: "nix" });
  });

  test("two settings, a value too many, an agent named twice or not at all: no command, and why", () => {
    expect(refused("set", "missions.per_agent", "4", "missions.max_running", "8")).toContain('"missions.max_running" "8" is left over');
    expect(refused("set", "missions.per_agent", "4", "--", "8")).toContain('"8" is left over');
    expect(refused("reset", "missions.per_agent", "missions.max_running")).toContain("one setting at a time");
    expect(refused("get", "a", "b")).toContain("one setting at a time");
    expect(refused("set", "missions.per_agent", "4", "--agent", "nix", "--agent", "nouva")).toContain("--agent is given twice");
    expect(refused("set", "missions.per_agent", "4", "--agent")).toBe("--agent names no agent");
    expect(refused("set", "missions.per_agent", "4", "--agent=")).toBe("--agent names no agent");
    expect(refused("set", "missions.per_agent", "4", "--yes")).toBe("`config set` does not take --yes");
    expect(refused("set", "missions.per_agent")).toBe("no value for missions.per_agent");
    expect(refused("set")).toBe("no setting is named");
  });

  test("every other command, and a word before the action, is not read as one of these", () => {
    for (const argv of [["config"], ["config", "explain", "a.b"], ["config", "SET", "a.b", "1"], ["config", "--agent", "nix", "set", "a.b", "1"], ["memory", "set", "pass", "true"], []]) expect(settingCommand(argv)).toBeNull();
  });
});
