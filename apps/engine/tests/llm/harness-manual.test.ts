/**
 * The manual on the site, named to an agent that can read the web.
 *
 * The daemon's own help has its commands and not the guide around them. Asked how a chat app is connected or what a
 * mission is, an agent wrote the guide from memory, of whatever release it remembered. The site keeps an index
 * written for a model (`/llms.txt`), of the latest release, which is why the line says the daemon may be older.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CliConnection } from "@/modules/external-agents/connection.ts";
import { writeInstruction } from "@/modules/external-agents/instruction.ts";
import { renderVerify } from "@/modules/llm/prompt/harness-verify.ts";
import type { HarnessView } from "@/modules/llm/prompt/types.ts";
import { fakeAgent } from "../helpers.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const verify = (toolNames: string[]) =>
  renderVerify({ ctx: { harness: {} }, toolNames, gated: [], free: toolNames } as unknown as HarnessView).join("\n");

describe("the manual's index", () => {
  test("is named to an agent that can fetch a page, with what to do about an older daemon", () => {
    const out = verify(["nouride", "web_fetch"]);
    expect(out).toContain("the manual is indexed at https://nouride.com/llms.txt");
    expect(out).toContain("`web_fetch` that, then the page it names");
    expect(out).toContain("this daemon may be older, so a command or a setting from it is confirmed on this daemon first");
  });

  test("is said to an agent whose only tool is the fetch", () => {
    expect(verify(["web_fetch"])).toContain("https://nouride.com/llms.txt");
  });

  test("is not said to an agent that cannot read the web", () => {
    expect(verify(["nouride", "exec", "read"])).not.toContain("llms.txt");
  });

  test("is in what an agent on a coding CLI is told, which reads the web with a tool of its own", async () => {
    const folder = mkdtempSync(join(tmpdir(), "manual-line-"));
    dirs.push(folder);
    const connection = { row: { id: "claude-code", name: "Claude Code", instructionFile: "CLAUDE.md" }, launch: {}, parts: Promise.resolve([]) } as unknown as CliConnection;
    await writeInstruction(fakeAgent(), connection, folder);
    const text = readFileSync(join(folder, "CLAUDE.md"), "utf8");
    expect(text).toContain("the manual is indexed at https://nouride.com/llms.txt. Fetch that with your own tool, then the page it names.");
    expect(text).toContain("this daemon may be older");
  });
});
