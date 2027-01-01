/**
 * `nouride secret give` and `take`: a stored secret handed to an agent's commands, and taken back, as an agent's
 * `nouride` tool runs them. What reaches the daemon (the agent, the commands as a list) and what is said back (whose,
 * which commands, the variable a command reads, how to undo it). Never a value: the command has none to say.
 */

import { expect, spyOn, test } from "bun:test";
import type { Client } from "@nouride/cli-kit";
import { secret } from "../../../cli/src/commands/secret.ts";

const plain = (text: string) => text.replace(/\u001b\[[0-9;]*m/g, "");

async function run(args: string[], answer: unknown) {
  const sent: { method: string; path: string; body?: unknown }[] = [];
  const client = {
    post: async <T>(path: string, body: unknown) => (sent.push({ method: "POST", path, body }), answer as T),
    del: async <T>(path: string) => (sent.push({ method: "DELETE", path }), answer as T),
  } as unknown as Client;
  const lines: string[] = [];
  const log = spyOn(console, "log").mockImplementation((line: string) => void lines.push(plain(String(line ?? ""))));
  try {
    await secret(client, args);
  } finally {
    log.mockRestore();
  }
  return { sent, text: lines.join("\n") };
}

test("give: the agent and the commands named reach the daemon as a list; the answer says whose, which, the variable and the undo", async () => {
  const { sent, text } = await run(["give", "nougate_nix", "--to", "nouva", "--only", "curl, gh"], { commands: ["curl", "gh"], variable: "NOUGATE_NIX", reaches: "command", changed: true, others: ["nix"] });
  expect(sent).toEqual([{ method: "POST", path: "/secrets/nougate_nix/give", body: { agent: "nouva", commands: ["curl", "gh"] } }]);
  expect(text).toContain("nouva's commands are handed nougate_nix (curl, gh)");
  expect(text).toContain("Also handed to the commands of: nix");
  expect(text).toContain("A command reads it as $NOUGATE_NIX, from nouva's next command. To take it back: nouride secret take nougate_nix --from nouva");
});

test("give with no commands is every command; said again as it stands, the answer says nothing changed", async () => {
  const { sent, text } = await run(["give", "nougate_nix", "--to", "nouva"], { commands: ["*"], variable: "NOUGATE_NIX", reaches: "turn", changed: false, others: [] });
  expect(sent[0]!.body).toEqual({ agent: "nouva", commands: [] });
  expect(text).toContain("nouva's commands are handed nougate_nix (every command, as before)");
  expect(text).not.toContain("Also handed");
  expect(text).toContain("A command reads it as $NOUGATE_NIX, from nouva's next turn, when its coding CLI starts again with it.");
});

test("take: the agent reaches the daemon by name; one it was not handed is said so", async () => {
  const taken = await run(["take", "nougate_nix", "--from", "nouva"], { taken: true });
  expect(taken.sent).toEqual([{ method: "DELETE", path: "/secrets/nougate_nix/give?agent=nouva" }]);
  expect(taken.text).toContain("nouva's commands are handed nougate_nix no more");
  expect((await run(["take", "nougate_nix", "--from", "nouva"], { taken: false })).text).toContain("nouva's commands were not handed nougate_nix");
});

test("give: an --only that names no program is refused, not sent as every command", async () => {
  const exit = spyOn(process, "exit").mockImplementation((() => {
    throw new Error("exit");
  }) as never);
  const err = spyOn(console, "error").mockImplementation(() => {});
  try {
    await expect(run(["give", "nougate_nix", "--to", "nouva", "--only", " , "], { commands: ["*"] })).rejects.toThrow("exit");
  } finally {
    exit.mockRestore();
    err.mockRestore();
  }
});
