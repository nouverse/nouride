/**
 * What Nouride keeps does not leave by an agent's own doing. An agent's `nouride` tool runs the CLI as the
 * daemon's user, which reads every agent's chats, and the saved secrets where the store's key is not root's: what takes
 * the secrets out is refused before anybody is asked, in every form the CLI takes it, and the rest is an admin's to
 * answer at every approval level.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { usageFor } from "@nouride/cli-kit";
import { skipsApproval } from "@nouride/policy";
import { adminOnly, adminOnlyNotice, type GateDecision, type Tool, type ToolContext } from "@nouride/shared";
import { createExecTool } from "@/modules/tools/builtins/exec.ts";
import { createNourideCliTool } from "@/modules/tools/builtins/nouride-cli.ts";

const REPO = join(import.meta.dir, "../../../..");

let install = "";
let tool: Tool;
/** The words the stand-in CLI was started with, or null: it was not. */
const ran = () => (existsSync(join(install, "ran")) ? readFileSync(join(install, "ran"), "utf8").trim() : null);

beforeEach(() => {
  install = mkdtempSync(join(tmpdir(), "copies-out-"));
  const binary = join(install, "nouride");
  writeFileSync(binary, `#!/bin/sh\necho "$*" > "${install}/ran"\n`);
  chmodSync(binary, 0o755);
  tool = createNourideCliTool({ exec: createExecTool({ timeoutMs: 15_000, maxOutputBytes: 200_000, blocked: [], policy: { blocked: [] } }), installDir: install, command: binary });
});
afterEach(() => rmSync(install, { recursive: true, force: true }));

const ctx = () => ({ agentId: "nouva", sessionId: "s", chatId: "555", gateway: "telegram", gatewayId: "telegram:nouva", senderId: "555", workspaceDir: install, workspaceRoots: [install], signal: new AbortController().signal }) as unknown as ToolContext;

describe("the saved secrets are a person's to take out", () => {
  const IN_THE_CLEAR = (action: string) => `Writing the saved secrets to a file in the clear is a person's: \`nouride secret ${action}\` in a terminal on this machine`;
  const IN_AN_EXPORT =
    "An export with the saved secrets in it is a person's: Settings, Export and import on the dashboard, or `nouride export` in a terminal on this machine. With `--no-secrets` it holds none of them, and an admin is asked first";

  test("an agent is refused each form of it before anybody is asked, told where a person does it, and nothing runs", async () => {
    for (const [args, reason] of [
      [["secret", "decrypt", "--out", "/tmp/plain"], IN_THE_CLEAR("decrypt")],
      [["secrets", "decrypt", "--out=/tmp/plain"], IN_THE_CLEAR("decrypt")],
      [["--json", "secret", "decrypt", "--out", "/tmp/plain"], IN_THE_CLEAR("decrypt")],
      [["secret", "--json", "decrypt", "--out=/tmp/plain"], IN_THE_CLEAR("decrypt")],
      [["secret", "unseal", "/tmp/secrets.sealed", "--stdin", "--out", "/tmp/plain"], IN_THE_CLEAR("unseal")],
      [["--json", "secrets", "unseal", "/tmp/secrets.sealed", "--stdin", "--out=/tmp/plain"], IN_THE_CLEAR("unseal")],
      [["export", "--out", "/tmp/all.tar.gz", "--stdin"], IN_AN_EXPORT],
      [["export", "--stdin", "--out=/tmp/all.tar.gz", "--folders"], IN_AN_EXPORT],
      [["--json", "export", "--out", "/tmp/all.tar.gz"], IN_AN_EXPORT],
      [["export", "--json", "--stdin", "--out", "/tmp/all.tar.gz"], IN_AN_EXPORT],
      // The CLI reads no flag after `--`, so this one asks for a passphrase.
      [["export", "--stdin", "--out", "/tmp/all.tar.gz", "--", "--no-secrets"], IN_AN_EXPORT],
    ] as const) {
      expect({ args, gate: tool.gate!({ args: [...args], stdin: "a passphrase of the agent's" }, ctx()) }).toEqual({ args, gate: { action: "refuse", reason } });
      const run = await tool.execute({ args: [...args], stdin: "a passphrase of the agent's" }, ctx());
      expect({ args, said: run.content, isError: run.isError, ran: ran() }).toEqual({ args, said: `${reason}.`, isError: true, ran: null });
    }
  });

  // Traded for a session, it answers what is asked of an admin alone: the agent's own questions too.
  test("nor is an agent handed a sign-in as an admin: that is a person's to make, in a terminal", async () => {
    const reason = "A sign-in for an app is a person's to make, since whoever holds it is signed in here as an admin: `nouride auth device` in a terminal on this machine";
    for (const args of [["auth", "device", "--name", "Nouride Home"], ["--json", "auth", "device", "--name=x"], ["auth", "--json", "device", "--name", "x"], ["auth", "device"]]) {
      expect({ args, gate: tool.gate!({ args }, ctx()) }).toEqual({ args, gate: { action: "refuse", reason } });
      const run = await tool.execute({ args }, ctx());
      expect({ args, said: run.content, isError: run.isError, ran: ran() }).toEqual({ args, said: `${reason}.`, isError: true, ran: null });
    }
    expect(usageFor("auth")!.replace(/\s+/g, " ")).toContain("revoked on the Users page. Refused to an agent");
  });

  // What is typed there is taken as the operator's: it answers a question, and the daemon opens any file it names.
  test("nor does an agent speak as the person at the terminal: it asks another agent as itself", async () => {
    for (const args of [["chat"], ["chat", "nix"], ["--json", "chat", "nix"], ["acp"], ["acp", "--agent", "nix"], ["--json", "acp"]]) {
      const reason = `\`nouride ${args.find((word) => word !== "--json")}\` speaks as the person at this machine's terminal, so it is theirs to run: another agent is asked with \`ask_agent\``;
      expect({ args, gate: tool.gate!({ args, stdin: "/attach /srv/elsewhere/file read it" }, ctx()) }).toEqual({ args, gate: { action: "refuse", reason } });
      const run = await tool.execute({ args, stdin: "/attach /srv/elsewhere/file read it" }, ctx());
      expect({ args, said: run.content, isError: run.isError, ran: ran() }).toEqual({ args, said: `${reason}.`, isError: true, ran: null });
    }
  });

  test("the command's own help says so, where an agent looks first", () => {
    const said = (verb: string) => usageFor(verb)!.replace(/\s+/g, " ");
    expect(said("secret")).toMatch(/nouride secret decrypt --out <path> [^<]*This and unseal are a person's: refused to an agent/);
    expect(said("export")).toContain("From an agent, with --no-secrets alone, and it asks an admin first");
    expect(said("doctor")).toContain("with --snapshot also writes a private file of the whole heap (from an agent it asks an admin first)");
  });
});

describe("every agent's chats and memory in a file are an admin's to answer", () => {
  const asked = (args: string[]) => tool.gate!({ args }, ctx()) as Extract<GateDecision, { action: "ask" }>;

  test("an export without the secrets, and the daemon's memory, are asked at every level, and kept for no other call", () => {
    for (const [args, holds] of [
      [["export", "--no-secrets", "--out", "/tmp/all.tar.gz"], "copies every agent's chats, memory and files to one file, without the saved secrets"],
      [["--json", "export", "--out=/tmp/all.tar.gz", "--folders", "--no-secrets"], "copies every agent's chats, memory and files to one file, without the saved secrets"],
      [["doctor", "--heap", "--snapshot"], "writes all that is in this daemon's memory to a file, conversations and saved secrets among it"],
      [["--json", "doctor", "--snapshot", "--heap"], "writes all that is in this daemon's memory to a file, conversations and saved secrets among it"],
    ] as const) {
      const question = asked([...args]);
      expect({ args, question }).toMatchObject({ args, question: { action: "ask", grantable: false, hardline: true, hardlineClass: "agent-copy", reason: `${holds}, which an admin alone answers` } });
      expect({ args, skipped: (["careful", "balanced", "trusted"] as const).filter((level) => skipsApproval(level, question.hardlineClass)), admin: adminOnly(question) }).toEqual({ args, skipped: [], admin: true });
    }
    expect(adminOnlyNotice({ hardlineClass: "agent-copy" })).toContain("a copy of all that Nouride keeps");
  });

  test("and on a yes it runs as it was typed", async () => {
    expect((await tool.execute({ args: ["export", "--no-secrets", "--out", "/tmp/all.tar.gz"] }, ctx())).isError).toBe(false);
    expect(ran()).toBe("export --no-secrets --out /tmp/all.tar.gz");
  });

  test("what the daemon's memory is made of, in counts, and a snapshot it keeps for itself are asked as any new command is", () => {
    for (const args of [["doctor"], ["doctor", "--heap"], ["db", "backup"], ["secret", "list"]]) expect({ args, cls: asked(args).hardlineClass }).toEqual({ args, cls: undefined });
  });
});

test("the manual says which of these an admin answers and which an agent is refused, in both languages", () => {
  for (const language of ["en", "id"]) {
    const rows = readFileSync(join(REPO, `apps/site/src/content/docs/${language}/docs/manual/approvals.md`), "utf8").split("\n");
    const row = rows.filter((line) => line.startsWith("| `agent-copy`"));
    expect(row).toHaveLength(1);
    for (const command of ["`nouride export --no-secrets`", "`nouride doctor --heap --snapshot`", "`secret decrypt`", "`secret unseal`", "`nouride auth device`", "`nouride chat`", "`nouride acp`"]) expect({ language, command, said: row[0]!.includes(command) }).toEqual({ language, command, said: true });
  }
});
