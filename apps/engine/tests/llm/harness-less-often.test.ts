/**
 * A tool sent behind `use_tool` (`modules/tools/fold.ts`), as the harness names it.
 *
 * A line that tells a model to reach for a tool has to name it the way the model can call it. `session` is behind the
 * entry wherever an agent holds two or more of the tools sent there: a line that still said "needs `session`" named a
 * tool the model was not sent, beside an entry that lists it.
 */

import { describe, expect, test } from "bun:test";
import { renderCli } from "@/modules/llm/prompt/harness-cli.ts";
import { renderMemory } from "@/modules/llm/prompt/harness-memory.ts";
import { renderTools } from "@/modules/llm/prompt/harness-tools.ts";
import type { HarnessView } from "@/modules/llm/prompt/types.ts";

const view = (toolNames: string[]): HarnessView =>
  ({
    ctx: { agent: { config: { id: "nouva" } }, harness: { approvalAvailable: true, approvalRequired: [], maxToolIterations: 25, maxTurnDurationMs: 300_000, installDir: "/srv/nouride", commands: [] }, tools: toolNames.map((name) => ({ name })) },
    toolNames,
    gated: [],
    free: toolNames,
  }) as unknown as HarnessView;

describe("a tool behind `use_tool`, in the harness's own lines", () => {
  test("a program that asks is sent to the entry and the tool, where `session` is behind it", () => {
    const text = renderTools(view(["exec", "session", "schedule"])).join("\n");
    expect(text).toContain("needs `use_tool` with tool `session`, not `exec`.");
    expect(text).not.toContain("needs `session`");
  });

  test("and to `session` itself where it is sent as itself: an agent that holds one such tool is sent that tool", () => {
    const text = renderTools(view(["exec", "session"])).join("\n");
    expect(text).toContain("needs `session`, not `exec`.");
    expect(text).not.toContain("use_tool");
  });

  test("the lines about its own configuration and a new agent name them the same way", () => {
    const names = ["nouride", "agent_create", "agent_configure", "person_record"];
    const memory = renderMemory(view(names)).join("\n");
    // The entry lists each behind it with its own first sentence: the harness's index does not name them again.
    expect(memory).not.toContain("`agent_create`: create another agent");
    expect(memory).not.toContain("`use_tool` with tool `agent_configure`:");
    // One of them alone is sent by its own name, and is named.
    expect(renderMemory(view(["nouride", "agent_configure"])).join("\n")).toContain("- `agent_configure`: change your OWN provider or model, persistently");
    const cli = renderCli(view(names)).join("\n");
    expect(cli).toContain("your own provider and model goes to `use_tool` with tool `agent_configure`");
    // A tool that is not behind the entry keeps its name beside them.
    expect(cli).toContain("a person goes to `person_record`");
  });
});
