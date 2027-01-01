/**
 * An agent's command behind the helper's client (`process-agents.ts`): which layer runs as the agent, which as the
 * daemon, and where the daemon reads what the command is doing.
 */

import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { commandLine, runCommand } from "../src/process.ts";
import { readTextAsAgent, removeAsAgent, wordsHeldAsAgent, writeFileAsAgent } from "../src/process-agent-files.ts";
import { agentCommandsHaveOwnUsers, agentUserBack, agentUserGone, asItsAgent, commandGroupOf, putAsAgent, runAgentCommandsThrough, trackCommand, untrackCommand } from "../src/process-agents.ts";

const CLIENT = "/usr/local/lib/nouride-run/nouride-run";
const prefix = (agent: string, cwd: string | undefined, pidFile: string) => [CLIENT, "exec", "--agent", agent, "--cwd", cwd ?? "", "--pid-file", pidFile, "--"];
const unused = () => [] as string[];

afterEach(() => {
  runAgentCommandsThrough(null);
  agentUserBack("rex");
});

// On the live box an agent's delete removed its user, and a command still on its way as that agent had the helper make
// the user and its folders again, in the same second.
test("nothing is run or written as an agent whose user was removed with it, until an agent of that id is there again", async () => {
  runAgentCommandsThrough({ prefix, put: (agent, path) => [CLIENT, "put", "--agent", agent, path], putUnder: () => [], getUnder: () => [] });
  expect(asItsAgent(["rm", "-rf", "--", "/w/x"], "rex", "/").cmd[0]).toBe(CLIENT);
  agentUserGone("rex");
  const refused = "the agent rex was deleted, and nothing runs or is written as its user any more";
  expect(() => asItsAgent(["rm", "-rf", "--", "/w/x"], "rex", "/")).toThrow(refused);
  expect(() => putAsAgent("rex", "/w/x")).toThrow(refused);
  // The spawn itself is refused: no client is started for it.
  await expect(runCommand(["true"], { agent: "rex", cwd: "/", env: {}, timeoutMs: 5_000, maxOutputBytes: 1024 })).rejects.toThrow(refused);
  // Every other agent's commands, and the daemon's own, as before.
  expect(asItsAgent(["ls"], "nouva", "/w").cmd[0]).toBe(CLIENT);
  expect(asItsAgent(["git", "status"], undefined, "/w")).toEqual({ cmd: ["git", "status"], cwd: "/w" });
  agentUserBack("rex");
  expect(asItsAgent(["ls"], "rex", "/w").cmd[0]).toBe(CLIENT);
});

test("…and where agents' commands run as the daemon's user there is no user to bring back: nothing is refused", () => {
  agentUserGone("rex");
  expect(asItsAgent(["ls"], "rex", "/w")).toEqual({ cmd: ["ls"], cwd: "/w" });
  expect(putAsAgent("rex", "/w/x")).toBeNull();
});

test("with no helper, or no agent named, a command runs as the daemon's user, as before", () => {
  expect(agentCommandsHaveOwnUsers()).toBe(false);
  expect(asItsAgent(["ls"], "nouva", "/w")).toEqual({ cmd: ["ls"], cwd: "/w" });
  runAgentCommandsThrough({ prefix, put: unused, putUnder: unused, getUnder: unused });
  expect(asItsAgent(["git", "status"], undefined, "/w")).toEqual({ cmd: ["git", "status"], cwd: "/w" });
});

test("the client goes around what runs as the agent: its limits and priority are the command's, not the client's", () => {
  runAgentCommandsThrough({ prefix, put: unused, putUnder: unused, getUnder: unused });
  const line = commandLine(["make", "test"], { agent: "nouva", cwd: "/w", limits: { memoryMb: 64, cpuSeconds: 5 } });
  const at = (part: string) => line.cmd.indexOf(part);
  expect(at(CLIENT)).toBeGreaterThanOrEqual(0);
  expect(line.cmd.slice(at(CLIENT), at(CLIENT) + 5)).toEqual([CLIENT, "exec", "--agent", "nouva", "--cwd"]);
  expect(line.pidFile).toBeDefined();
  expect(line.cmd).toContain(line.pidFile!);
  // Whatever of `prlimit`, `nice` and `choom` this machine has sits between the client and the command.
  const after = line.cmd.slice(at(CLIENT));
  for (const wrapper of ["prlimit", "nice", "choom"]) {
    const index = line.cmd.findIndex((part) => part.endsWith(`/${wrapper}`));
    if (index >= 0) expect(index).toBeGreaterThan(at(CLIENT));
  }
  expect(after.slice(-2)).toEqual(["make", "test"]);
});

test("the pid the daemon holds stands for the command's group once the client has written it, and the file goes after", () => {
  const dir = mkdtempSync(join(tmpdir(), "nouride-agents-"));
  const file = join(dir, "cmd.pid");
  expect(commandGroupOf(4242)).toBe(4242);
  trackCommand(4242, file);
  expect(commandGroupOf(4242)).toBe(4242);
  writeFileSync(file, "5151");
  expect(commandGroupOf(4242)).toBe(5151);
  untrackCommand(4242);
  expect(existsSync(file)).toBe(false);
  expect(commandGroupOf(4242)).toBe(4242);
});

test("a command run through a client gets the client's exit, output and the pid file it named", async () => {
  // A stand-in for the client: writes a pid where it is told, then runs the command as it is.
  runAgentCommandsThrough({ prefix: (_agent, _cwd, pidFile) => ["/bin/sh", "-c", 'echo 777 > "$0"; exec "$@"', pidFile], put: unused, putUnder: unused, getUnder: unused });
  const out = await runCommand(["/bin/sh", "-c", "echo hi; exit 3"], { cwd: tmpdir(), env: { PATH: "/usr/bin:/bin" }, timeoutMs: 10_000, maxOutputBytes: 1024, agent: "nouva" });
  expect({ stdout: out.stdout, exitCode: out.exitCode }).toEqual({ stdout: "hi\n", exitCode: 3 });
});

test("a file written as an agent goes through the helper's put, bytes and all — and a refusal is an error, not a silence", async () => {
  const dir = mkdtempSync(join(tmpdir(), "nouride-put-"));
  // A stand-in for `put` run as the agent: stdin into the file it names, or a refusal like the kernel's.
  runAgentCommandsThrough({ prefix, put: (agent, path) => ["/bin/sh", "-c", agent === "nouva" ? 'cat > "$0"' : 'echo "$0: Permission denied" >&2; exit 1', path], putUnder: () => [], getUnder: () => [] });
  const bytes = new Uint8Array([0, 255, 10, 13]);
  await writeFileAsAgent("nouva", join(dir, "blob.bin"), bytes);
  expect(new Uint8Array(readFileSync(join(dir, "blob.bin")))).toEqual(bytes);
  await writeFileAsAgent("nouva", join(dir, "note.md"), "# hi\n");
  expect(readFileSync(join(dir, "note.md"), "utf-8")).toBe("# hi\n");
  await expect(writeFileAsAgent("nox", join(dir, "theirs.md"), "x")).rejects.toThrow(`${join(dir, "theirs.md")} could not be written as nox`);
});

test("a file its agent keeps to itself is read as the agent, so far and no longer than it takes", async () => {
  const dir = mkdtempSync(join(tmpdir(), "nouride-head-"));
  writeFileSync(join(dir, "own.txt"), "for my eyes, é\n");
  expect(await readTextAsAgent("nouva", join(dir, "own.txt"), 100)).toBeNull();
  // A stand-in for the client: who it runs as is told by what it lets through.
  runAgentCommandsThrough({ prefix: (agent) => ["/bin/sh", "-c", agent === "nouva" ? 'exec "$@"' : 'echo "Permission denied" >&2; exit 1', "as"], put: unused, putUnder: unused, getUnder: unused });
  expect(await readTextAsAgent("nouva", join(dir, "own.txt"), 100)).toBe("for my eyes, é\n");
  expect(await readTextAsAgent("nouva", join(dir, "own.txt"), 6)).toBe("for my");
  expect([await readTextAsAgent("nox", join(dir, "own.txt"), 100), await readTextAsAgent("nouva", join(dir, "gone.txt"), 100), await readTextAsAgent("nouva", dir, 100)]).toEqual([null, null, null]);
  expect(spawnSync("mkfifo", [join(dir, "pipe")]).status).toBe(0);
  await expect(readTextAsAgent("nouva", join(dir, "pipe"), 100, 200)).rejects.toThrow("pipe was not read in time");
});

test("a folder or a file is looked through as its agent: every text in it, no link, no hidden folder; and null where that could not be done", async () => {
  // A hidden folder on the way to it, as every install has one.
  const dir = join(mkdtempSync(join(tmpdir(), "nouride-held-")), ".nouride", "pages");
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  write("deep/er/index.html", "<p>é</p><img src='a-1-boat.png'><img src='a-1-boat.png'>");
  write("with a space/.env", "a-2-");
  write(".git/index", "a-3-");
  write("node_modules/left/index.js", "a-4-");
  write("photo.bin", "\0\0a-5-");
  write("../beside.html", "a-6-");
  symlinkSync(join(dir, "../beside.html"), join(dir, "linked.html"));
  const words = ["a-1-", "a-2-", "a-3-", "a-4-", "a-5-", "a-6-"];
  const held = async (agent = "nouva", where = dir) => (await wordsHeldAsAgent(agent, where, words))?.split("\n").filter(Boolean).sort() ?? null;
  // With no helper the daemon's user is the only one there is, and it was turned away.
  expect(await held()).toBeNull();
  // A stand-in for the client, which begins a command where it was asked, and for one agent alone.
  runAgentCommandsThrough({ prefix: (agent, cwd) => ["/bin/sh", "-c", `cd "$0" && ${agent === "nouva" ? 'exec "$@"' : "exit 1"}`, cwd ?? "/"], put: unused, putUnder: unused, getUnder: unused });
  expect(await held()).toEqual(["a-1-", "a-1-", "a-2-"]);
  expect(await held("nouva", join(dir, "node_modules", "left"))).toEqual(["a-4-"]);
  write("-e 1", "a-5-");
  expect([await held("nouva", join(dir, "deep", "er", "index.html")), await held("nouva", join(dir, "photo.bin")), await held("nouva", join(dir, "-e 1"))]).toEqual([["a-1-", "a-1-"], [], ["a-5-"]]);
  expect(await wordsHeldAsAgent("nouva", dir, ["a-7-"])).toBe("");
  // Never "none of them" from one that did not look.
  expect([await held("nox"), await held("nouva", join(dir, "gone"))]).toEqual([null, null]);
  expect(spawnSync("mkfifo", [join(dir, "pipe")]).status).toBe(0);
  await expect(wordsHeldAsAgent("nouva", join(dir, "pipe"), words, 200)).rejects.toThrow("pipe was not looked through to its end");
  write("../many.txt", "a-1-\n".repeat(900_000));
  await expect(wordsHeldAsAgent("nouva", join(dir, "..", "many.txt"), words)).rejects.toThrow("many.txt was not looked through to its end");
  if (process.getuid?.() === 0) return;
  chmodSync(join(dir, "deep", "er"), 0);
  expect(await held()).toBeNull();
  chmodSync(join(dir, "deep", "er"), 0o700);
});

test("files are deleted as their agent, as many on a command as its line takes, a folder whole and a link as the link", async () => {
  const dir = mkdtempSync(join(tmpdir(), "nouride-gone-"));
  const said = join(mkdtempSync(join(tmpdir(), "nouride-said-")), "said");
  // A stand-in for the client: says who it runs as, and how many paths came on the command.
  runAgentCommandsThrough({ prefix: (agent) => ["/bin/sh", "-c", `echo "$0 $(printf '%s\\n' "$@" | grep -c '^${dir}/')" >> '${said}'; exec "$@"`, agent], put: unused, putUnder: unused, getUnder: unused });
  const paths = Array.from({ length: 450 }, (_, n) => join(dir, `-${n} o'clock.png`));
  for (const path of paths) writeFileSync(path, "");
  mkdirSync(join(dir, "day", "deep"), { recursive: true });
  writeFileSync(join(dir, "kept.png"), "");
  symlinkSync(join(dir, "kept.png"), join(dir, "link.png"));
  await removeAsAgent("nouva", ...paths, join(dir, "day"), join(dir, "link.png"));
  expect(readdirSync(dir)).toEqual(["kept.png"]);
  expect(readFileSync(said, "utf-8")).toBe("nouva 200\nnouva 200\nnouva 52\n");
  await removeAsAgent("nouva");
  expect(readFileSync(said, "utf-8").split("\n")).toHaveLength(4);
});

test("with no helper a file is written by the daemon, keeping the mode it had", async () => {
  const dir = mkdtempSync(join(tmpdir(), "nouride-put-"));
  const script = join(dir, "run.sh");
  writeFileSync(script, "old", { mode: 0o755 });
  await writeFileAsAgent("nouva", script, "new");
  expect({ text: readFileSync(script, "utf-8"), mode: statSync(script).mode & 0o777 }).toEqual({ text: "new", mode: 0o755 });
});
