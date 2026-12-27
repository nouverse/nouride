/**
 * `nouride policy` and `nouride policy check`: what the fixed list asks, with the approval levels each class is asked at.
 * A person reads it to choose a level, so a class that asks at `trusted` too is said to.
 */

import { expect, spyOn, test } from "bun:test";
import { policy } from "../src/commands/policy.ts";

/** The lines the command prints, colours off. */
async function printed(...args: string[]): Promise<string[]> {
  const lines: string[] = [];
  const out = spyOn(console, "log").mockImplementation((line?: unknown) => void lines.push(String(line ?? "").replace(/\x1b\[[0-9;]*m/g, "")));
  try {
    await policy(undefined as never, args);
  } finally {
    out.mockRestore();
  }
  return lines;
}

test("each class is listed with the levels it is asked at, `trusted` where it is", async () => {
  const lines = await printed();
  const levels = Object.fromEntries(lines.flatMap((line) => [...line.matchAll(/^● (\S+) .*\(([^()]*)\)$/g)].map((match) => [match[1], match[2]])));
  for (const cls of ["setting", "admin-setting", "folder", "machine-group", "persona", "people", "agent-copy", "shared-tools"]) expect({ cls, at: levels[cls] }).toEqual({ cls, at: "every level, trusted too" });
  for (const cls of ["config", "access", "stop", "secret"]) expect({ cls, at: levels[cls] }).toEqual({ cls, at: "careful and balanced" });
  for (const cls of ["delete", "force-push", "teardown"]) expect({ cls, at: levels[cls] }).toEqual({ cls, at: "careful" });
  expect(lines[0]).not.toContain("trusted asks none");
});

test("a command is answered with the levels that ask for it", async () => {
  const says = async (command: string) => (await printed("check", ...command.split(" ")))[1];
  expect(await says("nouride config set missions.per_agent 4 --agent nix")).toBe("● admin-setting: asks every time at every level, trusted too, never grantable");
  expect(await says("nouride gateway add telegram main")).toBe("● config: asks every time at careful and balanced, never grantable");
  expect(await says("git push --force origin main")).toBe("● force-push: asks every time at careful, never grantable");
});
