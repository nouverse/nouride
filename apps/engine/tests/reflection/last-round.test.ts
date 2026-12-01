/**
 * A pass's last round (`synthesis.ts`, `askWithFiles`): it may read a skill's files for four rounds, and the fifth is
 * for its answer.
 *
 * The fifth offered no tools, and that was thought enough. Seen on the live box three weeks running, and reproduced
 * against the gateway: Gemini, sent a conversation that holds read calls and their results and no tools at all,
 * answers with one more read. So the weekly rewrite of the largest skill, the one with the most to read, ended each
 * time with "spent every round reading and never answered", a line that named neither the skill nor the model.
 */

import { describe, expect, test } from "bun:test";
import { holdLines, type LLMProvider, type LogEntry } from "@nouride/shared";
import { reviseSkill, type SynthesisInput } from "@/modules/reflection/synthesis.ts";

const SKILL = "deploy-checklist";
const BODY = "---\nname: deploy-checklist\ndescription: Before a release.\n---\n## Procedure\n1. tag it";
const ANSWER = JSON.stringify({ description: "Before a release.", requires: "", body: "## Procedure\n1. tag it\n2. see references/hosts.md" });
const READ = { text: "", toolCalls: [{ id: "c1", name: "read_skill_file", arguments: { path: "references/hosts.md" } }], stopReason: "tool_calls" as const, usage: { inputTokens: 1, outputTokens: 1 } };
const SAID = { text: ANSWER, toolCalls: [], stopReason: "stop" as const, usage: { inputTokens: 1, outputTokens: 1 } };

interface Sent {
  messages: { role: string; content: string; toolCalls?: unknown[] }[];
  tools?: unknown[];
}

/** The rewrite of the skill, by a model that answers each request as `answers` says. */
async function rewrite(answers: (request: Sent) => typeof READ | typeof SAID) {
  const sent: Sent[] = [];
  // Each request as it was sent: the pass goes on adding to the list it sends.
  const provider = { chat: async (request: Sent) => (sent.push({ ...request, messages: [...request.messages] }), answers(request)) } as unknown as LLMProvider;
  const input: SynthesisInput = {
    provider,
    model: "gemini-test",
    transcript: "It has grown past what an agent reads at once.",
    trigger: { kind: "curation", reason: "the weekly review" } as SynthesisInput["trigger"],
    existing: [{ name: SKILL, description: "Before a release.", owner: "agent", bytes: BODY.length }],
    readSkill: async (name) => (name === SKILL ? BODY : null),
    listSkillFiles: async () => ["references/hosts.md"],
    readSkillFile: async (_name, path) => (path === "references/hosts.md" ? "the old notes about hosts" : null),
  };
  const release = holdLines();
  let lines: LogEntry[];
  let result: Awaited<ReturnType<typeof reviseSkill>>;
  try {
    result = await reviseSkill(input, SKILL, "it reads long");
  } finally {
    lines = release();
  }
  return { result, sent, gaveUp: lines.filter((line) => line.message === "reflection spent every round reading and never answered") };
}

const showsReads = (request: Sent) => request.messages.some((message) => message.role === "tool" || (message.toolCalls?.length ?? 0) > 0);

describe("a pass's last round", () => {
  test("a model that reads again wherever it sees reads, tools offered or not, is sent none to see, and answers", async () => {
    const { result, sent, gaveUp } = await rewrite((request) => (request.tools?.length || showsReads(request) ? READ : SAID));
    expect(result).not.toBeNull();
    expect(gaveUp).toEqual([]);
    // Four rounds of reading, each with the tool and the reads so far as calls; then one with neither.
    expect(sent.map((request) => [Boolean(request.tools?.length), showsReads(request)])).toEqual([[true, false], [true, true], [true, true], [true, true], [false, false]]);
    // The last: the instruction and one message of the person's kind, which holds what was asked, what was read under
    // the name it was read by, each time it was read, and that the reading is over.
    const last = sent.at(-1)!.messages;
    expect(last.map((message) => message.role)).toEqual(["system", "user"]);
    expect(last[0]!.content).toBe(sent[0]!.messages[0]!.content);
    expect(last[1]!.content.startsWith(sent[0]!.messages[1]!.content)).toBe(true);
    expect(last[1]!.content.split("--- references/hosts.md ---\nthe old notes about hosts").length - 1).toBe(4);
    expect(last[1]!.content).toContain("What you read in this pass:");
    expect(last[1]!.content.endsWith("Nothing more can be read in this pass. Answer now, from what is above.")).toBe(true);
  });

  test("a pass that read nothing is asked as it was: its one request is the answer's", async () => {
    const { result, sent } = await rewrite(() => SAID);
    expect(result).not.toBeNull();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.messages[1]!.content).not.toContain("What you read in this pass:");
  });

  test("one that asks for a read even then ends with nothing, said with the skill and the model", async () => {
    const { result, sent, gaveUp } = await rewrite(() => READ);
    expect(result).toBeNull();
    expect(sent).toHaveLength(5);
    expect(gaveUp.map((line) => line.data)).toEqual([{ rounds: 4, model: "gemini-test", skill: SKILL }]);
  });
});
