/**
 * A check written as a sentence: an agent drafted a mission whose checks were prose, "The
 * mission result contains exactly three short Indonesian lines …", which ran at `done` as a program named "The" and
 * failed three times until the mission stuck. Refused at the draft now, at its start and at an edit of its checks, and
 * never a check that is a command.
 */

import { describe, expect, test } from "bun:test";
import { proseCheck } from "@/modules/missions/checks.ts";
import type { StartRequest } from "@/modules/missions/start.ts";
import { missionsHarness } from "./harness.ts";

/** What this machine's PATH has, as the agent's own commands would find it. */
const ON_PATH = new Set(["bun", "grep", "make", "git", "sh", "bash", "python3", "Rscript"]);
const onPath = (word: string) => ON_PATH.has(word);

describe("a check that is a sentence", () => {
  test("is said to be one, with a command to write instead and `review` for what a person judges", () => {
    for (const sentence of [
      "The mission result contains exactly three short Indonesian lines about the picture",
      "the report has three lines about the picture",
      "Note file exists in the mission folder",
    ]) {
      const said = proseCheck(sentence, onPath);
      expect(said).toContain("is a sentence, not a command");
      expect(said).toContain("`test -s notes.md`");
      expect(said).toContain("`review`");
    }
  });

  test("a command is never taken for one", () => {
    for (const command of [
      "bun test",
      "bun test ./apps/engine/tests/missions/",
      "./scripts/check.sh",
      "scripts/check.sh --all",
      "cd worktree && make test",
      "test -s notes.md",
      "[ -s notes.md ]",
      "grep -q done report.md",
      "make test",
      // Plain words, four and more, but a program first: what the PATH alone tells from a sentence.
      "make test lint build",
      "bun run lint typecheck",
      "FOO=1 bun test",
      "sh -c 'test -s a && test -s b'",
      "mytool --check the result now",
      "Rscript check.R and more words",
      "true",
      // A word of the shell's own, whatever follows it.
      "echo the work is done",
      "git merge-base --is-ancestor main HEAD",
      "python3 -m pytest -q tests",
    ]) {
      expect({ command, said: proseCheck(command, onPath) }).toEqual({ command, said: null });
    }
  });

  test("refused at a mission's start and at a draft's edit, before anything runs", async () => {
    // Through the missions themselves, with the daemon's own port: the start was once handed one judge of a check and not this one.
    const h = await missionsHarness({ ports: { checkProse: (_request, command) => proseCheck(command, onPath) } });
    const request: StartRequest = { agentId: "nova", title: "A note", goal: "A three-line note about the picture is in notes.md", startedBy: "Sam", gatewayId: "telegram", chatId: "1", byAgent: "nova", proposed: true, checks: ["test -s notes.md", "The note has three short Indonesian lines"] };
    for (const proposed of [true, false]) {
      expect(h.missions.start({ ...request, proposed })).toEqual({ refused: expect.stringContaining("The check `The note has three short Indonesian lines` is a sentence, not a command") });
    }
    expect(h.store.recent(10)).toEqual([]);
    const drafted = h.missions.start({ ...request, checks: ["test -s notes.md"] });
    if (!("mission" in drafted)) throw new Error(drafted.refused);
    expect(await h.missions.edit(drafted.mission.id, { checks: ["The note has three lines"] }, { byAgent: "nova" })).toEqual({ refused: expect.stringContaining("is a sentence, not a command") });
    expect(h.store.get(drafted.mission.id)!.checks).toEqual(["test -s notes.md"]);
  });
});
