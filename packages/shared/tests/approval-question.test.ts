/**
 * Which approvals say what they ask in words of their own, and what the others are about (`approval-question.ts`). A
 * chat, a connected app and an editor each put a question to a person by these, so one read as a plain call would have
 * them allow a file and give a folder.
 */

import { describe, expect, test } from "bun:test";
import { askedAbout, asksInWords, saysItself } from "../src/approval-question.ts";
import type { ApprovalPreview } from "../src/approval-preview.ts";
import type { ApprovalRequest, HardlineClass } from "../src/types/tool.ts";

type Asked = Pick<ApprovalRequest, "tool" | "hardlineClass" | "preview">;
const command: ApprovalPreview = { kind: "command", command: "nouride agent folder add nova /srv", clipped: false };
const files: ApprovalPreview = { kind: "files", paths: ["/home/peb/photos/a.jpg"], clipped: false };
const params: ApprovalPreview = { kind: "params", json: "{}", clipped: false };
const asked = (tool: string, hardlineClass: HardlineClass, preview: ApprovalRequest["preview"] = params): Asked => ({ tool, hardlineClass, preview });

describe("a question in words of its own", () => {
  test("a setting by its key, a copy of what is another's and a folder asked for by name say all of it", () => {
    for (const one of [asked("nouride", "setting"), asked("nouride", "admin-setting"), { tool: "nouride", hardlineClass: "setting" } as Asked, asked("agent_copy", "agent-copy"), asked("folder", "folder")]) {
      expect([saysItself(one), asksInWords(one)]).toEqual([true, true]);
    }
  });

  test("a folder is asked for in words, and the call it is asked for stands beside them", () => {
    for (const one of [asked("read", "folder", files), asked("write", "folder")]) expect([saysItself(one), asksInWords(one)]).toEqual([false, true]);
  });

  test("a command is answered by reading it, whatever it is asked under", () => {
    for (const one of [asked("nouride", "folder", command), asked("nouride", "setting", command), asked("exec", "agent-copy", command), asked("exec", "admin-setting", command), asked("exec", "system-packages", command), { tool: "exec" } as Asked]) {
      expect([saysItself(one), asksInWords(one)]).toEqual([false, false]);
    }
  });
});

test("what a call is about: its command whole, its file, what it was given, and nothing where its name says it all", () => {
  const long = `echo ${"a word ".repeat(80)}and rm -rf build`;
  expect(askedAbout({ params: { command: long }, preview: { kind: "command", command: long.slice(0, 300), clipped: true } })).toBe(long);
  expect(askedAbout({ params: { args: ["agent", "folder", "add"] }, preview: command })).toBe("nouride agent folder add nova /srv");
  expect(askedAbout({ params: { path: "/home/peb/photos/a.jpg" }, preview: files })).toBe("/home/peb/photos/a.jpg");
  expect(askedAbout({ params: { to: "x" }, preview: { kind: "params", json: '{"to":"x"}', clipped: false } })).toBe('{"to":"x"}');
  expect([askedAbout({ params: {}, preview: params }), askedAbout({ params: {} })]).toEqual(["", ""]);
});
