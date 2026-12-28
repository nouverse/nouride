/**
 * `nouride acp` as an editor starts it: a process of its own, spoken to over its stdin and stdout, with the key of a
 * connected app and the address of a Nouride somewhere, on a machine with no Nouride on it.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { serveHttp } from "@nouride/runtime";
import { eventually, tempDir } from "../helpers.ts";
import { appBench, heldModel } from "../mcp-server/app-bench.ts";
import { type CliOptions, plain, runCli, spawnCli } from "../cli-harness.ts";

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const undo of cleanup.splice(0).reverse()) await undo();
});

interface Line {
  id?: number;
  result?: Record<string, unknown>;
  error?: { message: string };
  method?: string;
  params?: { update: { sessionUpdate: string; content?: { text?: string } } };
}

/** An editor's process, by its lines. No config file is where the CLI would look for one. */
function started(env: Record<string, string>, args: string[] = []) {
  const folder = tempDir("editor");
  const options: CliOptions = { config: join(folder, "no-such-config.toml"), cwd: folder, env };
  const child = spawnCli(["acp", ...args], options);
  cleanup.push(() => child.kill("SIGKILL"));
  const lines: Line[] = [];
  let begun = "";
  let err = "";
  child.stdout.setEncoding("utf8").on("data", (piece: string) => {
    const [rest = "", ...more] = piece.split("\n");
    begun += rest;
    for (const next of more) {
      lines.push(JSON.parse(begun) as Line);
      begun = next;
    }
  });
  child.stderr.on("data", (piece) => (err += piece));
  const ended = new Promise<number | null>((resolve) => child.on("close", (code) => resolve(code)));
  const line = (id: number, method: string, params: object) => `${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`;
  const answered = async (id: number): Promise<Line> => {
    await eventually(() => lines.some((one) => one.id === id), 15_000, `an answer to ${id}`);
    return lines.find((one) => one.id === id)!;
  };
  return { child, lines, ended, line, answered, said: () => plain(err) };
}

describe("nouride acp, the process", () => {
  test("an editor on a machine with no Nouride holds a conversation in one elsewhere; what it writes may come cut anywhere", async () => {
    const b = await appBench({ turns: [{ text: "Sudah dibaca. ✓" }] });
    cleanup.push(() => b.close());
    // With or without `/mcp` at its end: it is copied from the page, or written by hand.
    const { child, lines, ended, line, answered, said } = started({ NOURIDE_TOKEN: b.connect().value, NOURIDE_URL: "http://127.0.0.1:9" }, ["--url", b.url.replace(/\/mcp$/, "/")]);
    child.stdin.write(line(1, "initialize", { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: "zed", version: "0.201.0" } }));
    expect((await answered(1)).result).toMatchObject({ protocolVersion: 1, agentInfo: { name: "nouride" }, agentCapabilities: { loadSession: true, promptCapabilities: { image: true, audio: true, embeddedContext: true } } });
    child.stdin.write(line(2, "session/new", { cwd: "/home/somebody/code", mcpServers: [] }));
    const { sessionId } = (await answered(2)).result as { sessionId: string };

    const words = `${"é ✓ 猫 🦊 ".repeat(1_500)}habis`;
    const bytes = Buffer.from(line(3, "session/prompt", { sessionId, prompt: [{ type: "text", text: words }] }));
    // In pieces of an odd size, most of which end within a letter.
    for (let at = 0; at < bytes.length; at += 777) {
      child.stdin.write(bytes.subarray(at, at + 777));
      await new Promise((soon) => setImmediate(soon));
    }
    expect((await answered(3)).result).toMatchObject({ stopReason: "end_turn" });
    expect(lines.flatMap(({ params }) => (params?.update.sessionUpdate === "agent_message_chunk" ? [params.update.content?.text] : [])).join("")).toBe("Sudah dibaca. ✓");
    expect(b.bench.turns.latestForSession(b.bench.sessions.list({ limit: 1 })[0]!.id)!.prompt).toBe(words);

    child.stdin.end();
    expect(await ended).toBe(0);
    expect(said()).toBe("");
  }, 40_000);

  test("--url says which daemon for a daemon's own token too", async () => {
    const asked: string[] = [];
    const server = serveHttp({ port: 0, hostname: "127.0.0.1", fetch: (request) => (asked.push(`${new URL(request.url).pathname} ${request.headers.get("x-nouride-token")}`), Response.json({ orchestrator: null, agents: [] })) });
    cleanup.push(() => server.stop(true));
    const { child, line, answered } = started({ NOURIDE_TOKEN: "the-token", NOURIDE_URL: "http://127.0.0.1:9" }, ["--url", `http://127.0.0.1:${server.port}`]);
    child.stdin.write(line(1, "initialize", { protocolVersion: 1, clientCapabilities: {} }) + line(2, "session/new", { cwd: "/", mcpServers: [] }));
    expect((await answered(2)).error).toMatchObject({ message: expect.stringContaining("this daemon has no orchestrator") });
    expect(asked).toEqual(["/api/control/status the-token"]);
  }, 40_000);

  test("once the editor is gone so is it, though an agent is still at work; and the work goes on", async () => {
    const { fetch, letGo } = heldModel();
    const b = await appBench({ turns: [{ text: "Done." }], fetch });
    cleanup.push(() => (letGo(), b.close()));
    const { child, ended, line, answered } = started({ NOURIDE_URL: b.url, NOURIDE_TOKEN: b.connect().value });
    child.stdin.write(line(1, "initialize", { protocolVersion: 1, clientCapabilities: {} }) + line(2, "session/new", { cwd: "/", mcpServers: [] }));
    const { sessionId } = (await answered(2)).result as { sessionId: string };
    child.stdin.write(line(3, "session/prompt", { sessionId, prompt: [{ type: "text", text: "Think hard" }] }));
    const at = () => b.bench.turns.latestForSession(b.bench.sessions.list({ limit: 1 })[0]?.id ?? "");
    await eventually(() => at()?.status === "running", 15_000, "the agent at work");
    child.stdin.end();
    expect(await ended).toBe(0);
    letGo();
    await eventually(() => at()?.status === "done");
  }, 40_000);

  test("a line that is not the protocol's is said and passed over", async () => {
    const b = await appBench();
    cleanup.push(() => b.close());
    const { child, ended, line, answered, said } = started({ NOURIDE_URL: b.url, NOURIDE_TOKEN: b.connect().value });
    child.stdin.write(`hello?\n\n${line(1, "initialize", { protocolVersion: 1, clientCapabilities: {} })}`);
    expect((await answered(1)).result).toBeDefined();
    child.stdin.write(line(2, "session/new", { cwd: "/", mcpServers: [] }));
    expect((await answered(2)).result).toBeDefined();
    child.stdin.end();
    expect(await ended).toBe(0);
    expect(said()).toBe("nouride acp: a line that is not ACP was ignored: hello?\n");
  }, 40_000);

  test("a dead key is told of in the editor, not by a process that is gone; every other command says it takes no such key", async () => {
    const b = await appBench();
    cleanup.push(() => b.close());
    const { id, value } = b.connect();
    b.tokens.revoke(id, Date.now());
    const { child, ended, line, answered } = started({ NOURIDE_URL: b.url, NOURIDE_TOKEN: value });
    child.stdin.write(line(1, "initialize", { protocolVersion: 1, clientCapabilities: {} }) + line(2, "session/new", { cwd: "/", mcpServers: [] }));
    expect((await answered(2)).error).toMatchObject({ message: expect.stringContaining("This key opens nothing any more.") });
    child.stdin.end();
    expect(await ended).toBe(0);

    const folder = tempDir("editor");
    const status = await runCli(["status"], { config: join(folder, "no-such-config.toml"), cwd: folder, env: { NOURIDE_URL: b.url, NOURIDE_TOKEN: value } });
    expect(status.code).toBe(1);
    expect(status.err).toContain("$NOURIDE_TOKEN holds the key of a connected app, which opens nothing here.");
    expect(status.err).toContain("Only `nouride acp` takes one.");
    expect(status.err).not.toContain(value);
  }, 40_000);
});
