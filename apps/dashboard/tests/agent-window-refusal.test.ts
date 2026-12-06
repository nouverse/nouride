/**
 * An agent refused on its model: its instructions and tools leave the model's window no room for a
 * conversation, so its turns are refused before they start. The person who wrote to it is told in the chat; whoever
 * chose the model reads it on the agent's Model tab, beside the window the model reads.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { windowRefusal } from "@/commons/lib/agents";

const FIT = { model: "qwen-small", usable: 25_600, prompt: 10_182, tools: 12_012, reply: 8_192, room: -4_786 };

describe("what the Model tab says of an agent refused on its model", () => {
  test("the numbers its last turn measured, and what to change", () => {
    expect(windowRefusal({ ...FIT, refused: true })).toBe(
      "Too small for this agent: its instructions and tools take about 22,194 of the 25,600 tokens it may use on qwen-small, before a reply. Its messages are refused until it has a model that reads more, or fewer tools.",
    );
  });

  test("nothing where its turns run, or where no turn has measured it yet", () => {
    expect(windowRefusal({ ...FIT, room: 60_000, refused: false })).toBeNull();
    // A window nobody stated is a guess, and nothing is refused over a guess: the page's own line says to state it.
    expect(windowRefusal({ ...FIT, refused: false })).toBeNull();
    expect(windowRefusal(undefined)).toBeNull();
  });

  test("the tab shows it under the window the model reads", () => {
    const source = (path: string) => readFileSync(join(import.meta.dir, "../src/modules/agents", path), "utf8");
    expect(source("model.page.tsx")).toContain("<AgentWindow agent={agent} />");
    const shown = source("components/AgentWindow.tsx");
    expect(shown).toContain("const refusal = windowRefusal(agent?.windowFit);");
    expect(shown).toContain('{refusal ? <p className="text-error text-xs">{refusal}</p> : null}');
    expect(shown.indexOf("{refusal ?")).toBeGreaterThan(shown.indexOf("Reads up to"));
  });
});
