import { describe, expect, test } from "bun:test";
import { tmpdir } from "node:os";
import type { ToolContext } from "@nouride/shared";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { normalizeCommand } from "@/modules/tools/builtins/exec.ts";
import { createBuiltinTools } from "@/modules/tools/registry.ts";
import { workOf } from "../wait.ts";

describe("normalizeCommand with a string", () => {
  test("a chain runs under bash rather than being refused", () => {
    expect(normalizeCommand("git add -A && git commit -m 'x'")).toEqual({
      argv: ["bash", "-lc", "git add -A && git commit -m 'x'"],
    });
  });

  test("quotes alone are enough to need a shell", () => {
    expect(normalizeCommand('git commit -m "two words"')).toEqual({
      argv: ["bash", "-lc", 'git commit -m "two words"'],
    });
  });

  test("a plain command runs its program directly", () => {
    expect(normalizeCommand("git status")).toEqual({ argv: ["git", "status"] });
  });

  test("the JSON text of an argv is read as the argv", () => {
    expect(normalizeCommand('["git", "status"]')).toEqual({ argv: ["git", "status"] });
  });

  test("a shell test starting with [ still reaches the shell", () => {
    expect(normalizeCommand("[ -f x ] && cat x")).toEqual({ argv: ["bash", "-lc", "[ -f x ] && cat x"] });
  });

  test("arrays are unchanged", () => {
    expect(normalizeCommand(["ls", "-la"])).toEqual({ argv: ["ls", "-la"] });
  });
});

describe("a command longer than a system takes", () => {
  const tools = createBuiltinTools({ security: DEFAULT_CONFIG.security, web: {} as never, memory: {} as never });
  const dir = tmpdir();
  const ctx = { agentId: "nouva", sessionId: "s", chatId: "c", gateway: "web", gatewayId: "web:dashboard", senderId: "u", chatType: "dm", workspaceDir: dir, agentDir: dir, workspaceRoots: [dir], turnId: "t", signal: new AbortController().signal } as ToolContext;
  const refused = (field: string) => ({ action: "refuse", reason: expect.stringMatching(new RegExp(`^.${field}. is too long: a system takes about 128,000 bytes at once`)) });

  test("is refused before anything reads it, however it is sent, and so is what is typed into a session", () => {
    // Read for its gate for twenty seconds while everything waited, and then no system could run it.
    const long = "~/| ".repeat(125_000);
    const words = long.trim().split(" ");
    const calls: [string, string, Record<string, unknown>][] = [
      ["exec", "command", { command: long }],
      ["exec", "command", { command: words }],
      ["exec", "command", { command: JSON.stringify(words) }],
      ["session", "command", { action: "start", command: long }],
      ["session", "input", { action: "send", id: "s1", input: long }],
    ];
    for (const [name, field, args] of calls) {
      let said: unknown;
      const work = workOf(() => (said = tools.get(name)!.gate!(args, ctx)));
      expect({ name, field, said, slow: work > 1_000 }).toEqual({ name, field, said: refused(field), slow: false });
    }
  });

  test("is told by its bytes, as the system counts, and one of that length runs", async () => {
    expect(normalizeCommand("é".repeat(64_001))).toHaveProperty("error");
    expect(normalizeCommand("é".repeat(64_000))).toHaveProperty("argv");
    const longest = `echo ${"a".repeat(127_987)} | wc -c`;
    expect(longest).toHaveLength(128_000);
    expect((await tools.get("exec")!.execute({ command: longest }, ctx)).content).toContain("127988");
  });
});
