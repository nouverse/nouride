/**
 * An agent's own `MEMORY.md`, held under a ceiling.
 *
 * The whole file is in the system prompt of every request, and nothing held it: one agent's grew to about 80,000
 * characters, a fifth of a large window before a word was said. `memory_write` now refuses a write that would take the
 * file past its ceiling, takes any write that leaves the file no larger (so a file already over the line can be brought
 * back under it), and from four fifths of the way says how close the file is.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseAgentConfig, type AgentRegistry } from "@nouride/persona";
import { parseToml } from "@nouride/runtime";
import { MEMORY_MAX_CHARS, memoryMaxCharsFor } from "@nouride/shared";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { FileService } from "@/modules/setup/files.ts";
import { createMemoryWriteTool } from "@/modules/tools/builtins/memory.ts";

let dir: string;
const file = () => join(dir, "MEMORY.md");
const read = () => readFileSync(file(), "utf8");
const ctx = (agentId = "nouva") => ({ agentId, agentDir: dir, gatewayId: "telegram:nouva", senderId: "1", chatId: "1", signal: new AbortController().signal }) as never;
const write = (args: Record<string, unknown>, ceilingOf?: (agentId: string) => number, agentId?: string) => createMemoryWriteTool(undefined, undefined, ceilingOf).execute(args, ctx(agentId));

/** A file of exactly `chars` characters: a title, and a `## Log` section of short English lines. */
function sized(chars: number): string {
  const head = "# MEMORY\n\n## Rules\n\n- Reply in the language spoken to.\n\n## Log\n\n";
  const line = "- The staging box was checked and nothing had changed.\n";
  const body = line.repeat(Math.ceil(chars / line.length));
  return (head + body).slice(0, chars - 1) + "\n";
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "nouride-memory-ceiling-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("a write that would take MEMORY.md past its ceiling", () => {
  test("an append is refused with both numbers and the way to make room, and the file is as it was", async () => {
    const before = sized(MEMORY_MAX_CHARS - 100);
    writeFileSync(file(), before);
    const result = await write({ mode: "append", content: `## Deploys\n\n${"- Always tag after the checks pass. ".repeat(6)}` });
    expect(result.isError).toBe(true);
    expect(result.content).toContain("Not written");
    expect(result.content).toContain(`past its ceiling of ${MEMORY_MAX_CHARS}`);
    expect(result.content).toContain("replace_section");
    expect(result.metadata).toMatchObject({ refused: "ceiling", ceiling: MEMORY_MAX_CHARS, bytes: before.length });
    expect(read()).toBe(before);
  });

  test("the line itself is inside: a write landing exactly on it is taken, one character more is not", async () => {
    const before = sized(6_000);
    const block = "## Deploys\n\n- Always tag after the checks pass.";
    writeFileSync(file(), before);
    expect((await write({ mode: "append", content: block }, () => 1_000_000)).isError).toBe(false);
    const landed = read().length;

    writeFileSync(file(), before);
    expect((await write({ mode: "append", content: block }, () => landed - 1)).isError).toBe(true);
    expect(read()).toBe(before);
    expect((await write({ mode: "append", content: block }, () => landed)).isError).toBe(false);
    expect(read().length).toBe(landed);
  });

  test("a replace_section that makes the file larger is refused the same way", async () => {
    const before = sized(MEMORY_MAX_CHARS - 100);
    writeFileSync(file(), before);
    const result = await write({ mode: "replace_section", section: "Rules", content: `- Reply in the language spoken to.\n${"- Keep answers short in a group. ".repeat(8)}` });
    expect(result.isError).toBe(true);
    expect(result.content).toContain("Not written");
    expect(read()).toBe(before);
  });
});

describe("a file already over its ceiling", () => {
  test("a replace_section that leaves it no larger is taken, and says how far over it still is", async () => {
    const before = sized(MEMORY_MAX_CHARS + 8_000);
    writeFileSync(file(), before);
    const result = await write({ mode: "replace_section", section: "Log", content: "- The staging box is checked each Monday; nothing changed in six weeks." });
    expect(result.isError).toBe(false);
    expect(read()).toContain("each Monday");
    expect(read().length).toBeLessThan(MEMORY_MAX_CHARS);

    // Still over after a replace that only shortened one line: taken all the same, with what is left to go.
    const still = `${sized(MEMORY_MAX_CHARS + 8_000)}\n## Notes\n\n- A long line that will be made shorter by the next write.\n`;
    writeFileSync(file(), still);
    const shorter = await write({ mode: "replace_section", section: "Notes", content: "- A shorter line." });
    expect(shorter.isError).toBe(false);
    expect(read()).toContain("A shorter line.");
    expect(shorter.content).toContain(`still ${read().length - MEMORY_MAX_CHARS} characters over its ceiling of ${MEMORY_MAX_CHARS}`);
  });

  test("an append to it is refused, and says where the file is now", async () => {
    const before = sized(MEMORY_MAX_CHARS + 500);
    writeFileSync(file(), before);
    const result = await write({ mode: "append", content: "- One more line." });
    expect(result.isError).toBe(true);
    expect(result.content).toContain(`it is at ${before.length} now`);
    expect(read()).toBe(before);
  });
});

describe("how close the file is, said in the result of a write", () => {
  test("past four fifths of the ceiling each write says the share; at four fifths and under, it does not", async () => {
    writeFileSync(file(), sized(26_000));
    const near = await write({ mode: "append", content: "- One more line." });
    expect(near.isError).toBe(false);
    expect(near.content).toContain(`MEMORY.md is at 81% of its ceiling of ${MEMORY_MAX_CHARS} characters`);
    expect(near.metadata).toMatchObject({ ceiling: MEMORY_MAX_CHARS });

    writeFileSync(file(), sized(20_000));
    const far = await write({ mode: "append", content: "- One more line." });
    expect(far.isError).toBe(false);
    expect(far.content).not.toContain("ceiling");
    // What it costs on every request is still said from a quarter of the way, as it was.
    expect(far.content).toContain("tokens every time you are called");
    expect(far.metadata).not.toHaveProperty("ceiling");
  });

  test("a small file is told neither", async () => {
    writeFileSync(file(), sized(2_000));
    const result = await write({ mode: "append", content: "- One more line." });
    expect(result.content).not.toContain("ceiling");
    expect(result.content).not.toContain("tokens every time");
  });
});

describe("the ceiling is a setting of the agent's own pack", () => {
  const pack = (toml: string) => parseAgentConfig("nix", parseToml(toml) as never, { defaults: DEFAULT_CONFIG.llm.defaults });

  test("read from [memory] max_chars, a whole number of at least 4,000; absent is the default", () => {
    expect(pack("[memory]\nmax_chars = 48000\n").memoryMaxChars).toBe(48_000);
    expect(pack('[agent]\ndisplay_name = "n"\n').memoryMaxChars).toBeUndefined();
    expect(memoryMaxCharsFor({ config: pack("[memory]\nmax_chars = 48000\n") })).toBe(48_000);
    expect(memoryMaxCharsFor({ config: pack('[agent]\ndisplay_name = "n"\n') })).toBe(32_000);
    expect(memoryMaxCharsFor(undefined)).toBe(32_000);
    for (const bad of ["0", "3999", "4000.5"]) {
      expect(() => pack(`[memory]\nmax_chars = ${bad}\n`)).toThrow("agents/nix/config.toml [memory] max_chars must be a whole number of at least 4000");
    }
  });

  test("one agent's raised ceiling takes what another's refuses", async () => {
    const ceilingOf = (agentId: string) => (agentId === "nix" ? 48_000 : MEMORY_MAX_CHARS);
    const before = sized(MEMORY_MAX_CHARS - 100);
    const block = `## Deploys\n\n${"- Always tag after the checks pass. ".repeat(6)}`;

    writeFileSync(file(), before);
    expect((await write({ mode: "append", content: block }, ceilingOf, "nouva")).isError).toBe(true);
    const raised = await write({ mode: "append", content: block }, ceilingOf, "nix");
    expect(raised.isError).toBe(false);
    expect(read()).toContain("Deploys");
    expect(raised.content).not.toContain("ceiling");
  });
});

describe("the dashboard's list of an agent's files", () => {
  const listed = async (agent: object) => {
    mkdirSync(join(dir, "nix"));
    // Six characters in eight bytes: the count is the text's, as the tool counts it, not the file's size.
    writeFileSync(join(dir, "nix", "MEMORY.md"), "café ñ");
    const registry = { get: (id: string) => (id === "nix" ? agent : undefined) } as unknown as AgentRegistry;
    return (await new FileService({ agentsDir: dir, configPath: join(dir, "config.toml"), registry, config: DEFAULT_CONFIG }).listForAgent("nix")) ?? [];
  };

  test("carries its notes' length in characters, their ceiling and where the warning starts; no other file has one", async () => {
    const files = await listed({ config: {} });
    expect(files.find((file) => file.name === "MEMORY.md")).toMatchObject({ bytes: 8, ceiling: { chars: 6, limit: 32_000, nearAt: 25_600 } });
    expect(files.filter((file) => file.ceiling).map((file) => file.name)).toEqual(["MEMORY.md"]);
  });

  test("the ceiling is the agent's own where its pack sets one", async () => {
    const files = await listed({ config: { memoryMaxChars: 48_000 } });
    expect(files.find((file) => file.name === "MEMORY.md")?.ceiling).toEqual({ chars: 6, limit: 48_000, nearAt: 38_400 });
  });
});
