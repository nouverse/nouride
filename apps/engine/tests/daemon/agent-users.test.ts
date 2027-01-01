/**
 * Boot's half of each agent running as its own user (`boot/agent-users.ts`): the helper found and put in front of
 * every agent's command, then each agent made ready — its user, its credentials grant, its own `~/.ssh` — and what no
 * agent may read closed. The helper is a stand-in that records what it was asked and runs the command as given.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { agentUserBack, asItsAgent, runAgentCommandsThrough, runCommand, whichBinary } from "@nouride/runtime";
import { addLogSink, holdLines, type LoadedAgent } from "@nouride/shared";
import { PROTOCOL_LEVEL } from "@nouride/isolation";
import { canHaveOwnUser, groupsFor, refreshHelper, settleAgentUsers } from "@/boot/agent-users.ts";
import { helperBehindSaid, noteHelperBehind } from "@/service/helper-drift.ts";
import { bringRootSet, rootSetAfterUpdate, rootSetAskedBy, rootSetSaid } from "@/service/root-set.ts";
import { PENDING_FILE } from "@/service/update-guard.ts";
import { keptFolders } from "@/boot/kept-folders.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { fakeAgent } from "../helpers.ts";

const dirs: string[] = [];
const home = process.env.HOME;
afterEach(() => {
  runAgentCommandsThrough(null);
  // What boot found of root's parts is the process's, as the daemon's is: none of it is the next test's.
  rootSetAskedBy(null);
  noteHelperBehind(null);
  process.env.HOME = home;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function world() {
  const root = mkdtempSync(join(tmpdir(), "nouride-agent-users-"));
  dirs.push(root);
  chmodSync(root, 0o750);
  const config = structuredClone(DEFAULT_CONFIG);
  config.daemon.dataDir = join(root, "data");
  config.daemon.agentsDir = join(root, "agents");
  config.daemon.workspaceDir = join(root, "workspace");
  config.memory.dir = join(root, "memory");
  // Each agent's own folder and job folder, which the real helper makes at its first command.
  const made = ["nouva", "nox"].flatMap((id) => [join(root, "workspace/private", id), join(root, "jobs", id)]);
  for (const dir of [config.memory.dir, join(config.daemon.agentsDir, ".git"), join(root, "home/.ssh"), ...made]) mkdirSync(dir, { recursive: true });
  chmodSync(config.memory.dir, 0o755);
  // The daemon's own ssh config: the hosts, then what it added for its own HOME.
  writeFileSync(join(root, "home/.ssh/config"), "Host proxmox\n    User root\n\nHost *\n    ControlPath ${HOME}/.ssh/cm-%C\n\n# Added by Nouride (0.7.17): what ssh read before\nMatch all\n    Include /home/nouride/.ssh/config\n");
  process.env.HOME = join(root, "home");
  // The helper's stand-in: what it was asked, then the command after `--` as it is.
  const log = join(root, "helper.log");
  const helper = join(root, "nouride-run");
  writeFileSync(helper, `#!/bin/sh\n[ "$1" = root ] && echo "state none" && exit 0\necho "$*" >> "${log}"\n[ "$1" = groups ] && exit 0\n[ "$1" = made ] && echo made && exit 0\nwhile [ "$1" != "--" ]; do shift; done\nshift\nexec "$@"\n`, { mode: 0o755 });
  const users = { through: "socket" as const, binary: helper, socket: "/run/x.sock", folders: { workspace: config.daemon.workspaceDir, reads: [], credentials: "" } };
  return { root, config, log, users };
}

test("an agent on a coding CLI is readied in its own folder, where its CLI runs, not the shared one", async () => {
  // An agent closed out of the shared folder on purpose was said at every start to have every command refused, while
  // its CLI ran its commands in its own folder.
  const { root, config, log, users } = world();
  const nouva = fakeAgent({ config: { ...fakeAgent().config, id: "nouva" } });
  const agp = fakeAgent({ config: { ...fakeAgent().config, id: "agp", external: { cli: "claude-code" } } as LoadedAgent["config"] });
  const boot = await settleAgentUsers({ config, kept: keptFolders(config), agent: () => undefined, find: async () => ({ users, reason: "found" }) });
  await boot.ready([nouva, agp]);
  const asked = readFileSync(log, "utf-8");
  expect(asked).toContain(`--agent agp --cwd ${join(root, "workspace/private/agp")} --landlock off -- true`);
  expect(asked).not.toContain(`--agent agp --cwd ${join(root, "workspace/shared")}`);
  expect(asked).toContain(`--agent nouva --cwd ${join(root, "workspace/shared")} --landlock off -- true`);
});

test("found, every agent's command goes through the helper; each agent is made ready with its grant and its own ssh", async () => {
  const { root, config, log, users } = world();
  const nouva = fakeAgent({ config: { ...fakeAgent().config, id: "nouva" } });
  const nox = fakeAgent({ config: { ...fakeAgent().config, id: "nox", credentials: false } });
  const boot = await settleAgentUsers({ config, kept: keptFolders(config), agent: () => undefined, find: async () => ({ users, reason: "found" }) });
  expect(asItsAgent(["ls"], "nouva", "/w").cmd.slice(0, 2)).toEqual([users.binary, "exec"]);
  await boot.ready([nouva, nox]);
  const asked = readFileSync(log, "utf-8");
  // Readied where its commands start, so a folder on the way it cannot pass is said at boot, not at its first message.
  expect(asked).toContain(`--agent nouva --cwd ${join(root, "workspace/shared")} --landlock off -- true`);
  // `.nouride`, passed through by every agent's own user, and listed by none.
  expect(statSync(root).mode & 0o007).toBe(0o001);
  // Each agent loaded is said to be made, before its first command: what a removal of its id left refusing it is let go.
  const lines = asked.split("\n");
  for (const id of ["nouva", "nox"]) {
    const made = lines.findIndex((line) => line === `made --socket /run/x.sock --agent ${id}`);
    const first = lines.findIndex((line) => line.startsWith("exec --socket /run/x.sock --agent " + id));
    expect({ id, made: made >= 0, before: made < first }).toEqual({ id, made: true, before: true });
  }
  expect(asked).toContain("groups --socket /run/x.sock --agent nouva --group nr-creds");
  expect(asked).toMatch(/groups --socket \/run\/x\.sock --agent nox\n/);
  const config0 = join(root, "workspace/private/nouva/.ssh/config");
  // ssh's connection socket under the agent's own HOME ran past what a Unix socket may be: a short one, its own.
  expect(readFileSync(config0, "utf-8")).toBe("Host proxmox\n    User root\n\nHost *\n    ControlPath /tmp/cm-%i-%C\n");
  expect(statSync(config0).mode & 0o777).toBe(0o600);
  // Its own Python env, light: the shared env's packages importable through a `.pth`, and a pip that is its own env's.
  if (existsSync("/usr/bin/python3")) {
    const env = join(root, "workspace/private/nouva/.local/opt/python");
    const version = readdirSync(join(env, "lib")).find((name) => name.startsWith("python3."))!;
    expect(readFileSync(join(env, "lib", version, "site-packages/nouride-shared.pth"), "utf-8")).toMatch(new RegExp(`^${join(root, "opt/python")}/lib/python3\\.\\d+/site-packages\\n$`));
    expect(readFileSync(join(env, "bin/pip"), "utf-8")).toBe(`#!${env}/bin/python3\nimport sys\nfrom pip._internal.cli.main import main\nsys.exit(main())\n`);
  }
  // One seeded with the long path before is brought to the short one, and nothing else in it changes.
  writeFileSync(config0, "Host mine\n    ControlPath ${HOME}/.ssh/cm-%C\n");
  await boot.ready([nouva]);
  expect(readFileSync(config0, "utf-8")).toBe("Host mine\n    ControlPath /tmp/cm-%i-%C\n");
  // A second boot leaves what the agent has made of it alone.
  writeFileSync(config0, "Host mine\n");
  await boot.ready([nouva]);
  expect(readFileSync(config0, "utf-8")).toBe("Host mine\n");
  // The vault and the packs' history: nobody's but the daemon's.
  expect(statSync(config.memory.dir).mode & 0o007).toBe(0);
});

test("the machine's groups a pack lists are asked of the helper beside the credentials', and no other group is named", async () => {
  // What the helper is not asked for it leaves alone: a group given by hand is in no list the daemon sends.
  const { config, log, users } = world();
  const nouva = fakeAgent({ config: { ...fakeAgent().config, id: "nouva", machineGroups: ["docker", "dialout"] } });
  const nox = fakeAgent({ config: { ...fakeAgent().config, id: "nox", credentials: false, machineGroups: ["docker"] } });
  const boot = await settleAgentUsers({ config, kept: keptFolders(config), agent: () => undefined, find: async () => ({ users, reason: "found" }) });
  await boot.ready([nouva, nox]);
  // Asked for both at once, so in either order.
  const asked = readFileSync(log, "utf-8").split("\n").filter((line) => line.startsWith("groups ")).sort();
  expect(asked).toEqual(["groups --socket /run/x.sock --agent nouva --group nr-creds --group docker --group dialout", "groups --socket /run/x.sock --agent nox --group docker"]);
  expect(groupsFor(fakeAgent())).toEqual(["nr-creds"]);
});

test("an id that cannot be a user's name is said, and nothing is asked of the helper for it", async () => {
  const { config, log, users } = world();
  const boot = await settleAgentUsers({ config, kept: keptFolders(config), agent: () => undefined, find: async () => ({ users, reason: "found" }) });
  await boot.ready([fakeAgent({ config: { ...fakeAgent().config, id: "Nouva_2" } })]);
  expect(existsSync(log)).toBe(false);
});

test("a grant that could not be set is said as what happens: the agent's commands still run as its own user", async () => {
  // It said they were refused until fixed, where nothing refuses them — and the agent went unseeded for it.
  const { root, config, users } = world();
  writeFileSync(users.binary, `#!/bin/sh\n[ "$1" = groups ] && { echo "usermod: cannot lock /etc/group" >&2; exit 1; }\nwhile [ "$1" != "--" ]; do shift; done\nshift\nexec "$@"\n`, { mode: 0o755 });
  const boot = await settleAgentUsers({ config, kept: keptFolders(config), agent: () => undefined, find: async () => ({ users, reason: "found" }) });
  const release = holdLines();
  await boot.ready([fakeAgent({ config: { ...fakeAgent().config, id: "nouva", credentials: false } })]);
  const said = release().map((line) => `${line.message} ${JSON.stringify(line.data ?? {})}`);
  expect(said.filter((line) => line.includes("refused until"))).toEqual([]);
  expect(said.filter((line) => line.startsWith("an agent's groups could not all be set: its commands run as its own user"))).toHaveLength(1);
  expect(said.join("\n")).toContain("usermod: cannot lock /etc/group");
  // Ready all the same: its own ssh config, as any agent ready as its own user gets.
  expect(existsSync(join(root, "workspace/private/nouva/.ssh/config"))).toBe(true);
});

/** A helper whose `root` answers behind until it is asked to install, and records which it was asked; else as `world`'s. */
function rootHelper(root: string, binary: string): string {
  const asked = join(root, "root.log");
  const behind = "release carried=0.9.1 installed=0.9.0\\nstate behind\\nbehind /usr/local/lib/nouride-run/nouride-run\\n";
  const installed = "release carried=0.9.1 installed=0.9.0\\ninstalled /usr/local/lib/nouride-run/nouride-run\\nreloaded\\nstate current\\n";
  const script = [
    "#!/bin/sh",
    'if [ "$1" = root ]; then',
    "  for mode; do :; done",
    `  echo "$mode" >> "${asked}"`,
    `  if [ "$mode" = install ]; then : > "${root}/brought"; printf '${installed}'; exit 0; fi`,
    `  if [ -e "${root}/brought" ]; then printf 'release carried=0.9.1 installed=0.9.1\\nstate current\\n'; else printf '${behind}'; fi`,
    "  exit 0",
    "fi",
    '[ "$1" = groups ] && exit 0',
    '[ "$1" = made ] && echo made && exit 0',
    'while [ "$1" != "--" ]; do shift; done',
    "shift",
    'exec "$@"',
  ];
  writeFileSync(binary, `${script.join("\n")}\n`, { mode: 0o755 });
  return asked;
}

describe("what root installed, at boot", () => {
  test("behind: the helper is asked to bring it up before any agent is made ready, and what it serves is read again", async () => {
    const { root, config, users } = world();
    const asked = rootHelper(root, users.binary);
    let finds = 0;
    const boot = await settleAgentUsers({ config, kept: keptFolders(config), agent: () => undefined, find: async () => ({ users, level: ++finds === 1 ? PROTOCOL_LEVEL - 1 : PROTOCOL_LEVEL, reason: "found" }) });
    expect(readFileSync(asked, "utf-8")).toBe("check\ninstall\n");
    expect(finds).toBe(2);
    expect(boot.finding.level).toBe(PROTOCOL_LEVEL);
    expect(rootSetSaid()).toBeNull();
    expect(helperBehindSaid()).toBeNull();
  });

  test("behind while an update is still to confirm itself: nothing is installed at boot, and it is said", async () => {
    const { root, config, users } = world();
    const asked = rootHelper(root, users.binary);
    config.daemon.dataDir = join(root, "install/.nouride/data");
    mkdirSync(config.daemon.dataDir, { recursive: true });
    writeFileSync(join(root, "install", PENDING_FILE), "{}\n");
    await settleAgentUsers({ config, kept: keptFolders(config), agent: () => undefined, find: async () => ({ users, level: PROTOCOL_LEVEL, reason: "found" }) });
    expect(readFileSync(asked, "utf-8")).toBe("check\n");
    expect(rootSetSaid()!.message).toContain("once the update has confirmed itself");
    // The confirmation asks again, and then it is brought up.
    rmSync(join(root, "install", PENDING_FILE));
    expect((await bringRootSet()).how).toBe("current");
    expect(readFileSync(asked, "utf-8")).toBe("check\ncheck\ninstall\n");
  });

  test("a daemon that is root asks nobody: it refreshes its own helper and unit", async () => {
    const { root, config, users } = world();
    const asked = rootHelper(root, users.binary);
    await settleAgentUsers({ config, kept: keptFolders(config), agent: () => undefined, find: async () => ({ users: { through: "local", binary: users.binary, folders: users.folders }, reason: "found" }) });
    expect(existsSync(asked)).toBe(false);
    expect(rootSetAfterUpdate()).toBeNull();
  });
});

const saidReady: string[][] = [];
addLogSink((entry) => void (entry.message === "agents ready as their own users" && saidReady.push(entry.data?.agents as string[])));

test("each agent is said ready once; a reload readies it again without saying so (0.8.8, the live box)", async () => {
  // Approving a skill reloads every pack, and each reload readied its agent and said so: three drafts approved were
  // twenty-one lines in the log, all saying what boot had said.
  const { config, log, users } = world();
  const [nouva, nox] = ["nouva", "nox"].map((id) => fakeAgent({ config: { ...fakeAgent().config, id } }));
  const boot = await settleAgentUsers({ config, kept: keptFolders(config), agent: () => undefined, find: async () => ({ users, reason: "found" }) });
  saidReady.length = 0;
  await boot.ready([nouva!, nox!]);
  const asked = readFileSync(log, "utf-8").length;
  await boot.ready([nouva!]);
  await boot.ready([nox!]);
  expect(saidReady).toEqual([["nouva", "nox"]]);
  expect(readFileSync(log, "utf-8").length).toBeGreaterThan(asked);
});

test("a command for an agent whose folder is not made yet starts: the helper makes it and goes there, not the daemon", async () => {
  // A coding CLI messaged the moment its agent was made started in the agent's own folder, before the helper had made
  // it: the spawn failed, and the agent was said not to have its CLI installed.
  const { root, log } = world();
  const notYet = join(root, "workspace/private/fresh");
  const helper = join(root, "make-then-go");
  writeFileSync(helper, `#!/bin/sh\necho "client in $(pwd)" >> "${log}"\nwhile [ "$1" != "--cwd" ]; do shift; done\nmkdir -p "$2" && cd "$2" || exit 1\nwhile [ "$1" != "--" ]; do shift; done\nshift\nexec "$@"\n`, { mode: 0o755 });
  runAgentCommandsThrough({ prefix: (agent, cwd) => [helper, "exec", "--agent", agent, "--cwd", cwd ?? "/", "--"], put: () => [], putUnder: () => [], getUnder: () => [] });
  const ran = await runCommand(["pwd"], { cwd: notYet, agent: "fresh", env: { PATH: "/usr/bin:/bin" }, timeoutMs: 10_000, maxOutputBytes: 4096 });
  expect({ exit: ran.exitCode, at: ran.stdout.trim() }).toEqual({ exit: 0, at: notYet });
  expect(readFileSync(log, "utf-8")).toContain("client in /\n");
});

test("not found, commands run as the daemon's user and nothing is closed", async () => {
  const { config } = world();
  await settleAgentUsers({ config, kept: keptFolders(config), agent: () => undefined, find: async () => ({ users: null, reason: "not Linux" }), unitHasAgentUsers: async () => false });
  expect(asItsAgent(["ls"], "nouva", "/w")).toEqual({ cmd: ["ls"], cwd: "/w" });
  expect(statSync(config.memory.dir).mode & 0o007).toBe(0o005);
});

test("a daemon that is root brings its helper up to the release's — from a copy that is root's, and only when it differs", async () => {
  const { root } = world();
  const install = join(root, "srv");
  mkdirSync(join(install, "run"), { recursive: true });
  writeFileSync(join(install, "run/nouride-run"), "v2");
  const binary = join(root, "lib/nouride-run/nouride-run");
  // A copy another account could have written is never put where root runs it.
  expect(await refreshHelper(install, { binary, ownerOf: () => 1000 })).toBe(false);
  expect(existsSync(binary)).toBe(false);
  expect(await refreshHelper(install, { binary, ownerOf: () => 0 })).toBe(true);
  expect({ text: readFileSync(binary, "utf-8"), mode: statSync(binary).mode & 0o777 }).toEqual({ text: "v2", mode: 0o755 });
  expect(await refreshHelper(install, { binary, ownerOf: () => 0 })).toBe(false);
});

test("each agent gets its own copy of the shared HOME's logins once — not its caches, its programs or the sessions' history", async () => {
  const { root, config, users } = world();
  const shared = join(root, "home");
  const put = (path: string, text: string, mode = 0o644) => {
    mkdirSync(join(shared, path, ".."), { recursive: true });
    writeFileSync(join(shared, path), text, { mode });
  };
  put(".gitconfig", "[user]\n\tname = Nouva\n");
  put(".config/gh/hosts.yml", "github.com: {}\n", 0o600);
  put(".claude/settings.json", "{}");
  put(".claude/projects/p/history.jsonl", "{}");
  put(".cache/big", "x");
  put(".local/bin/claude", "#!/bin/sh\n", 0o755);
  const boot = await settleAgentUsers({ config, kept: keptFolders(config), agent: () => undefined, find: async () => ({ users, reason: "found" }) });
  const nouva = fakeAgent({ config: { ...fakeAgent().config, id: "nouva" } });
  await boot.ready([nouva]);
  const own = join(root, "workspace/private/nouva");
  expect(readFileSync(join(own, ".config/gh/hosts.yml"), "utf-8")).toBe("github.com: {}\n");
  expect(readFileSync(join(own, ".claude/settings.json"), "utf-8")).toBe("{}");
  expect(existsSync(join(own, ".claude/projects"))).toBe(false);
  expect(existsSync(join(own, ".cache"))).toBe(false);
  expect(existsSync(join(own, ".local/bin/claude"))).toBe(false);
  // Its .gitconfig, and a repository another agent made in shared/ is one it may carry on.
  const gitconfig = readFileSync(join(own, ".gitconfig"), "utf-8");
  expect(gitconfig).toContain("name = Nouva");
  if (existsSync("/usr/bin/git")) expect(gitconfig).toContain("directory = *");
  // Nothing left in the job folder it came through.
  expect(existsSync(join(root, "jobs/nouva/.home-seed.tar"))).toBe(false);
  // Once: what the agent made of its copy is its own.
  writeFileSync(join(own, ".config/gh/hosts.yml"), "mine\n");
  await boot.ready([nouva]);
  expect(readFileSync(join(own, ".config/gh/hosts.yml"), "utf-8")).toBe("mine\n");
  // The shared HOME: passed through to its programs, and its logins closed to the agents' users.
  expect(statSync(shared).mode & 0o007).toBe(0o001);
  expect(statSync(join(shared, ".gitconfig")).mode & 0o007).toBe(0);
});

test("one agent made ready twice at once — boot's and a reload's — has its HOME seeded once", async () => {
  // Both at once packed one tarball, each cutting the other's, and the seeded mark could be lost to it.
  const { root, config, log, users } = world();
  writeFileSync(join(root, "home/.gitconfig"), "[user]\n\tname = Nouva\n");
  const boot = await settleAgentUsers({ config, kept: keptFolders(config), agent: () => undefined, find: async () => ({ users, reason: "found" }) });
  const nouva = fakeAgent({ config: { ...fakeAgent().config, id: "nouva" } });
  await Promise.all([boot.ready([nouva]), boot.ready([nouva])]);
  expect(readFileSync(log, "utf-8").split("\n").filter((line) => line.includes("tar -xf"))).toHaveLength(1);
  expect(existsSync(join(root, "workspace/private/nouva/.nouride-seeded"))).toBe(true);
});

test("on a machine without git, an agent's HOME is seeded and marked so, with nothing said", async () => {
  // A fresh Debian box has no git: the seed ended before its mark, with an empty warning at every start.
  const { root, config, users } = world();
  writeFileSync(join(root, "home/.gitconfig"), "[user]\n\tname = Nouva\n");
  // Only what the seed needs besides git, which this machine has not got.
  const bare = join(root, "no-git-bin");
  mkdirSync(bare);
  for (const program of ["sh", "tar", "grep"]) symlinkSync(whichBinary(program)!, join(bare, program));
  // The seed run where git is not; every other command of making it ready as usual.
  writeFileSync(users.binary, `#!/bin/sh\n[ "$1" = groups ] && exit 0\ncase "$*" in *nouride-seeded*) PATH="${bare}";; esac\nwhile [ "$1" != "--" ]; do shift; done\nshift\nexec "$@"\n`, { mode: 0o755 });
  const warned: string[] = [];
  let listening = true;
  addLogSink((entry) => void (listening && entry.level === "warn" && warned.push(entry.message)));
  try {
    const boot = await settleAgentUsers({ config, kept: keptFolders(config), agent: () => undefined, find: async () => ({ users, reason: "found" }) });
    await boot.ready([fakeAgent({ config: { ...fakeAgent().config, id: "nouva" } })]);
  } finally {
    listening = false;
  }
  expect(existsSync(join(root, "workspace/private/nouva/.nouride-seeded"))).toBe(true);
  expect(readFileSync(join(root, "workspace/private/nouva/.gitconfig"), "utf-8")).toContain("Nouva");
  expect(warned.filter((message) => message.includes("shared one's logins"))).toEqual([]);
});

// The live box, the first delete of an agent there: its user removed, and made again in the same second by a
// command still on its way as that agent (the helper makes a user for whatever id a command names).
test("an agent's user removed with it: nothing is run as it after, and an agent made again under its id runs as before", async () => {
  const { config, log, users } = world();
  // The stand-in answers `remove` as the helper does, and runs anything else as given.
  writeFileSync(users.binary, `#!/bin/sh\necho "$*" >> "${log}"\n[ "$1" = groups ] && exit 0\n[ "$1" = remove ] && { echo "removed left=0"; exit 0; }\nwhile [ "$1" != "--" ]; do shift; done\nshift\nexec "$@"\n`, { mode: 0o755 });
  const nox = fakeAgent({ config: { ...fakeAgent().config, id: "nox", credentials: false } });
  const boot = await settleAgentUsers({ config, kept: keptFolders(config), agent: () => undefined, find: async () => ({ users, reason: "found" }) });
  try {
    await boot.ready([nox]);
    const asked = () => readFileSync(log, "utf8").trim().split("\n");
    const before = asked().length;
    expect((await boot.remove("nox")).how).toBe("removed");
    expect(asked().slice(before).filter((line) => line.startsWith("remove "))).toHaveLength(1);
    const after = asked().length;
    // Its stopped mission's folder being tidied, its folders being emptied once more: each refused, the helper not asked.
    await expect(runCommand(["true"], { agent: "nox", cwd: "/", env: {}, timeoutMs: 5_000, maxOutputBytes: 1024 })).rejects.toThrow("the agent nox was deleted");
    expect(asked().length).toBe(after);
    // Another agent's commands as before.
    expect((await runCommand(["true"], { agent: "nouva", cwd: "/", env: {}, timeoutMs: 5_000, maxOutputBytes: 1024 })).exitCode).toBe(0);
    // Made again under the same id, it is readied as any agent is, and runs.
    await boot.ready([nox]);
    expect((await runCommand(["true"], { agent: "nox", cwd: "/", env: {}, timeoutMs: 5_000, maxOutputBytes: 1024 })).exitCode).toBe(0);
  } finally {
    agentUserBack("nox");
  }
});

describe("an agent's id as a user's name", () => {
  test("refused as the root helper refuses it: its own words first, never the helper's at the first command", () => {
    // `nr-agents` and `nr-creds` are groups' names; `nr-gone-<n>` a removed agent's kept account.
    for (const id of ["agents", "creds", "gone-940", "root", "shared", "skills"]) expect(canHaveOwnUser(id)).toBe(false);
    for (const id of ["nouva", "goner", "creds2", "gone-fishing"]) expect(canHaveOwnUser(id)).toBe(true);
  });
});
