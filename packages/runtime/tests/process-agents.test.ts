/**
 * An agent's command behind the helper's client (`process-agents.ts`): which layer runs as the agent, which as the
 * daemon, and where the daemon reads what the command is doing.
 */

import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { commandLine, runCommand } from "../src/process.ts";
import { readTextAsAgent, removeAsAgent, wordsHeldAsAgent, writeFileAsAgent } from "../src/process-agent-files.ts";
import { agentCommandsHaveOwnUsers, agentUserBack, agentUserGone, asItsAgent, commandGroupOf, putAsAgent, refuseAgentCommands, runAgentCommandsThrough, trackCommand, untrackCommand } from "../src/process-agents.ts";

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

/** A stand-in for the helper's client, which begins a command where it was asked; `how` is what it does there. */
const lookingAs = (how = 'exec "$@"') =>
  runAgentCommandsThrough({ prefix: (_agent, cwd) => ["/bin/sh", "-c", `cd "$0" && ${how}`, cwd ?? "/"], put: unused, putUnder: unused, getUnder: unused });

test("a folder or a file is looked through as its agent: every text in it, no link, no hidden folder", async () => {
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
  const held = async (...paths: string[]) => (await wordsHeldAsAgent("nouva", dir, paths.map((path) => join(dir, path)), words)).split("\n").filter(Boolean).sort();
  // With no helper the daemon's user is the only one there is, and it was turned away.
  expect(await held("")).toEqual([]);
  lookingAs();
  expect(await held("")).toEqual(["a-1-", "a-1-", "a-2-"]);
  for (const [name, text] of [["-", "a-5-"], ["-e 1", "a-6-"]] as const) write(name, text);
  const alone = ["deep/er/index.html", "photo.bin", "-", "-e 1", "node_modules/left", "gone"];
  expect(await Promise.all(alone.map((path) => held(path)))).toEqual([["a-1-", "a-1-"], [], ["a-5-"], ["a-6-"], ["a-4-"], []]);
  expect(await held(...alone)).toEqual(["a-1-", "a-1-", "a-4-", "a-5-", "a-6-"]);
});

test("as many are looked through on a command as its line takes", async () => {
  const dir = mkdtempSync(join(tmpdir(), "nouride-held-"));
  let commands = 0;
  runAgentCommandsThrough({ prefix: () => (commands++, ["/bin/sh", "-c", 'exec "$@"', "as"]), put: unused, putUnder: unused, getUnder: unused });
  const paths = Array.from({ length: 201 }, (_, n) => join(dir, `${n}.html`));
  for (const [n, path] of paths.entries()) writeFileSync(path, `a-${n}-`);
  expect([(await wordsHeldAsAgent("nouva", dir, paths, ["a-0-", "a-199-", "a-200-"])).split("\n"), commands]).toEqual([["a-0-", "a-199-", "a-200-", ""], 2]);
});

test("a search that did not get to its end throws, and what its agent may not open either is passed over", async () => {
  const dir = mkdtempSync(join(tmpdir(), "nouride-held-"));
  writeFileSync(join(dir, "index.html"), "a-1-");
  // And one that it may open after it: what went wrong is not made good by the next.
  const look = (path = dir, { own = dir, timeoutMs }: { own?: string; timeoutMs?: number } = {}) => wordsHeldAsAgent("nouva", own, [path, join(dir, "index.html")], ["a-1-"], timeoutMs);
  const cutShort = "was not looked through to its end";
  // The client's own no, 125: nothing has run.
  lookingAs("exit 125");
  await expect(look()).rejects.toThrow(cutShort);
  // No helper since the start, where each agent has a user of its own: taken for an install with none, it found nothing.
  refuseAgentCommands("the helper did not answer");
  await expect(look()).rejects.toThrow("no agent's command runs: the helper did not answer");
  const bin = mkdtempSync(join(tmpdir(), "nouride-grep-"));
  const greps = [
    // Ends with 2, as for a file it may not open, and had found some by then.
    'echo a-1-; echo "grep: memory exhausted" >&2; exit 2',
    // With so many files it may not open before that, that what is kept of its complaints ends with one of theirs.
    'echo a-1-; yes "grep: abcdef: Permission denied" | head -n 131072 >&2; echo "grep: memory exhausted" >&2; exit 2',
    // Killed, when the last it found ended as a whole search does: a file's place, from before each had a name of its own.
    'echo 2026/08/ended; kill -9 $$',
    // Killed, without a word.
    "kill -9 $$",
  ];
  for (const how of greps) {
    writeFileSync(join(bin, "grep"), `#!/bin/sh\n${how}\n`, { mode: 0o755 });
    lookingAs(`PATH="${bin}:$PATH" exec "$@"`);
    await expect(look()).rejects.toThrow(cutShort);
  }
  // Nothing stands between the words and `grep`, which could lose some of them unseen.
  rmSync(join(bin, "grep"));
  for (const name of ["cat", "printf"]) writeFileSync(join(bin, name), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  expect(await look()).toBe("a-1-\na-1-\n");
  lookingAs();
  expect(spawnSync("mkfifo", [join(dir, "pipe")]).status).toBe(0);
  await expect(look(join(dir, "pipe"), { timeoutMs: 200 })).rejects.toThrow(cutShort);
  writeFileSync(join(dir, "many.txt"), "a-1-\n".repeat(900_000));
  await expect(look(join(dir, "many.txt"))).rejects.toThrow(cutShort);
  rmSync(join(dir, "many.txt"));
  // The folder it is in cannot be gone into, and not because of whose it is.
  symlinkSync("loop", join(dir, "loop"));
  await expect(look(join(dir, "loop/index.html"))).rejects.toThrow(cutShort);
  if (process.getuid?.() === 0) return;
  for (const shut of ["folder/index.html", "page.html", "two\nlines.html"]) {
    mkdirSync(dirname(join(dir, shut)), { recursive: true });
    writeFileSync(join(dir, shut), "a-1-");
  }
  for (const shut of ["folder", "page.html", "two\nlines.html"]) chmodSync(join(dir, shut), 0);
  expect([await look(), ...(await Promise.all(["folder", "page.html", "folder/index.html", "folder/grep", "two\nlines.html"].map((shut) => look(join(dir, shut)))))]).toEqual(["a-1-\na-1-\n", ...Array<string>(5).fill("a-1-\n")]);
  // One after the other on one command: each says for itself that it was turned away.
  expect(await wordsHeldAsAgent("nouva", dir, ["page.html", "folder/index.html", "index.html"].map((path) => join(dir, path)), ["a-1-"])).toBe("a-1-\n");
  // Turned away from its own folder, it is not one that may not open the page: it was never asked.
  await expect(look(join(dir, "folder/index.html"), { own: join(dir, "folder") })).rejects.toThrow(cutShort);
  // No helper, and nothing refused: an agent whose folder is another's has a user of its own all the same.
  runAgentCommandsThrough(null);
  expect(await look(join(dir, "page.html"))).toBe("");
  await expect(look(join(dir, "page.html"), { own: "/" })).rejects.toThrow("cannot be asked now");
  chmodSync(join(dir, "folder"), 0o700);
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
