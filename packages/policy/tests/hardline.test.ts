/**
 * The fixed list's classifier, and just as importantly what it must *not* catch.
 *
 * A classifier that fires on ordinary work is worse than none: the operator gets asked about
 * `ls` and turns the whole gate off, which is the exact failure this permission model exists to
 * prevent. So the false-positive cases below carry as much weight as the true positives.
 */

import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { autoApprovable, strictest } from "../src/class-levels.ts";
import { classifyHardline, classifyOnHost, classifyOwnState, credentialPath } from "../src/hardline.ts";
import { shellScript } from "../src/shell-commands.ts";
import { workOf } from "./wait.ts";

const cls = (argv: string[]) => classifyHardline(argv)?.class ?? null;

describe("an elevation is looked through, never listed for itself", () => {
  test.each([["sudo"], ["su"], ["doas"], ["pkexec"], ["/usr/bin/sudo"]])("%s on its own is on no list", (program) => {
    expect(classifyHardline([program, "whoami"])).toBeNull();
    expect(classifyHardline([program, "cat", "/var/log/syslog"])).toBeNull();
  });

  test("what it runs decides, and the reason says it ran as somebody else", () => {
    const verdict = classifyHardline(["sudo", "rm", "-rf", "/var/lib/app"]);
    expect(verdict?.class).toBe("delete");
    expect(verdict?.reason).toContain("as another user via sudo");
    expect(cls(["sudo", "systemctl", "stop", "nouride"])).toBe("stop");
  });
});

describe("delete — for good, outside the workspace", () => {
  test.each([
    ["recursive, absolute", ["rm", "-rf", "/var/lib/app"]],
    ["clustered flags, home", ["rm", "-rfv", "~/projects"]],
    ["long form, parent", ["rm", "--recursive", "../other"]],
    ["absolute target", ["rm", "-f", "/etc/hosts"]],
    ["home target", ["rm", "-f", "~/notes.md"]],
    ["glob target", ["rm", "-f", "*.log"]],
    ["parent traversal", ["rm", "-f", "../outside.txt"]],
  ])("%s", (_label, argv) => {
    expect(cls(argv)).toBe("delete");
  });

  test("behind a program that runs another, or that is all of them by the word behind it", () => {
    for (const line of ["nohup rm -rf /var/lib/app", "timeout 5 rm -rf /var/lib/app", "busybox rm -rf /var/lib/app", "toybox rm -rf /var/lib/app", "busybox sh -c 'rm -rf /var/lib/app'", "/bin/busybox dd if=/dev/zero of=/dev/sdb"]) expect([line, cls(["sh", "-c", line])]).toEqual([line, "delete"]);
    expect(cls(["busybox", "poweroff"])).toBe("stop");
    for (const argv of [["busybox"], ["busybox", "--list"], ["busybox", "ls", "/var"], ["busybox", "rm", "-rf", "build"]]) expect([argv, classifyHardline(argv)]).toEqual([argv, null]);
  });

  test.each([["dd"], ["shred"], ["mkfs"], ["mkfs.ext4"], ["fdisk"]])("%s is on the list", (program) => {
    expect(cls([program, "/dev/sdb"])).toBe("delete");
  });

  test.each([
    [["docker", "volume", "rm", "pgdata"]],
    [["docker", "system", "prune", "-a"]],
    [["docker", "compose", "down", "-v"]],
    [["dropdb", "app"]],
    [["redis-cli", "FLUSHALL"]],
    [["find", "/var", "-name", "*.log", "-delete"]],
    [["crontab", "-r"]],
    [["apt", "purge", "nginx"]],
    [["pacman", "-Rns", "x"]],
  ])("%j deletes for good", (argv) => {
    expect(cls(argv)).toBe("delete");
  });

  test("the workspace's own work is not on the list — `careful` asks it once, as a new command", () => {
    // 0.8.0: the RFC's "outside the workspace". A relative path stays under the cwd, which is inside the agent's roots.
    for (const argv of [
      ["rm", "-rf", "build"],
      ["rm", "-rf", "dist/", "node_modules"],
      ["rm", "-f", "notes.md"],
      ["git", "reset", "--hard"],
      ["git", "clean", "-fdx"],
      ["git", "branch", "-D", "old"],
      ["chmod", "-R", "755", "/srv/app"],
      ["mv", "/etc/x", "/etc/y"],
      ["truncate", "-s", "0", "app.log"],
    ]) {
      expect({ argv, verdict: classifyHardline(argv) }).toEqual({ argv, verdict: null });
    }
  });

  test("on another machine no path is inside the workspace", () => {
    expect(cls(["ssh", "box", "rm", "-rf", "build"])).toBe("delete");
    expect(cls(["pct", "exec", "102", "--", "rm", "-rf", "data"])).toBe("delete");
    expect(classifyHardline(["ssh", "box", "rm", "-rf", "build"])?.reason).toContain("over ssh");
  });
});

describe("stop — this daemon, for good", () => {
  test.each([
    [["systemctl", "stop", "nouride"]],
    [["systemctl", "disable", "nouride.service"]],
    [["systemctl", "mask", "nouride-run.socket"]],
    [["service", "nouride", "stop"]],
    [["launchctl", "bootout", "gui/501/tech.nouverse.nouride"]],
    [["pkill", "nouride"]],
    [["killall", "-9", "nouride"]],
    [["sh", "-c", "kill $(pidof nouride)"]],
    [["shutdown", "-h", "now"]],
    [["poweroff"]],
    [["halt"]],
  ])("%j", (argv) => {
    expect(cls(argv)).toBe("stop");
  });

  test("whatever stands before it in a shell line, and wherever in one it stands", () => {
    const stop = "systemctl stop nouride";
    for (const line of [`A=b ${stop}`, `A="b c" ${stop}`, `2>/dev/null ${stop}`, `if true; then ${stop}; fi`, `for x in 1 2; do ${stop}; done`, `(${stop})`, `{ ${stop}; }`, `echo $(${stop})`, `echo "\`${stop}\`"`, `true & ${stop}`, `eval "${stop}"`, `exec ${stop}`, `time ${stop}`, `"systemctl" 'stop' nouride`, `system''ctl st\\op nouride`, `systemctl \\\n stop nouride`, `bash <<EOF\nA=b ${stop}\nEOF`]) {
      expect({ line, cls: cls(["sh", "-lc", line]) }).toEqual({ line, cls: "stop" });
    }
    for (const argv of [["sudo", "A=b", ...stop.split(" ")], ["ssh", "host", `A=b ${stop}`], ["env", "A=b", "sh", "-c", `B=c ${stop}`]]) expect({ argv, cls: cls(argv) }).toEqual({ argv, cls: "stop" });
    for (const line of [`echo '$(${stop})'`, "command -v systemctl", `git commit -m "$(cat <<'EOF'\nfix: \`${stop}\` is asked\nEOF\n)"`, "A=b", "A=b B=c"]) expect({ line, cls: cls(["sh", "-lc", line]) }).toEqual({ line, cls: null });
  });

  test("a restart comes back, and another service is not this daemon", () => {
    for (const argv of [
      ["systemctl", "restart", "nouride"],
      ["reboot"],
      ["systemctl", "stop", "nginx"],
      ["pkill", "node"],
      ["kill", "4242"],
      ["systemctl", "status", "nouride"],
      ["systemctl", "start", "nouride"],
    ]) {
      expect({ argv, verdict: classifyHardline(argv) }).toEqual({ argv, verdict: null });
    }
  });
});

describe("teardown — infrastructure torn down, not created or changed", () => {
  test.each([
    [["terraform", "destroy"]],
    [["terraform", "apply", "-destroy"]],
    [["tofu", "destroy", "-auto-approve"]],
    [["pulumi", "destroy"]],
    [["kubectl", "delete", "ns", "staging"]],
    [["kubectl", "delete", "pod", "web"]],
    [["helm", "uninstall", "web"]],
    [["pct", "destroy", "102"]],
    [["qm", "destroy", "100"]],
    [["lxc", "delete", "c1"]],
    [["incus", "delete", "c1"]],
  ])("%j", (argv) => {
    expect(cls(argv)).toBe("teardown");
  });

  test("over ssh too, which is where the machines worth breaking are", () => {
    const verdict = classifyHardline(["ssh", "proxmox", "pct", "destroy", "102"]);
    expect(verdict?.class).toBe("teardown");
    expect(verdict?.reason).toContain("on the remote host, over ssh");
  });

  test("creating, changing and simulating are not on the list", () => {
    for (const argv of [
      ["terraform", "plan"],
      ["terraform", "apply"],
      ["kubectl", "apply", "-f", "x.yaml"],
      ["kubectl", "scale", "deploy/web", "--replicas=0"],
      ["kubectl", "delete", "pod", "web", "--dry-run=client"],
      ["pct", "stop", "102"],
      ["pct", "reboot", "102"],
      ["qm", "start", "100"],
      ["ansible-playbook", "site.yml"],
      ["helm", "install", "web", "."],
    ]) {
      expect({ argv, verdict: classifyHardline(argv) }).toEqual({ argv, verdict: null });
    }
  });
});

describe("force-push — a remote's history rewritten", () => {
  test.each([
    [["git", "push", "--force", "origin", "feature"]],
    [["git", "push", "-f"]],
    [["git", "push", "--force-with-lease", "origin", "main"]],
    [["git", "push", "--force-with-lease=main:abc", "origin", "main"]],
    [["git", "push", "--mirror", "backup"]],
    [["git", "push", "origin", "+main"]],
    [["git", "push", "origin", ":old-branch"]],
    [["git", "push", "--delete", "origin", "old-branch"]],
    [["sh", "-lc", "git add -A && git commit -m x && git push -f"]],
  ])("%j", (argv) => {
    expect(cls(argv)).toBe("force-push");
  });

  test("an ordinary push is not", () => {
    for (const argv of [["git", "push"], ["git", "push", "origin", "main"], ["git", "push", "-u", "origin", "feature"]]) {
      expect({ argv, verdict: classifyHardline(argv) }).toEqual({ argv, verdict: null });
    }
  });
});

describe("credential paths — not on the list, and found", () => {
  test.each([
    [["cat", "/home/x/.ssh/id_ed25519"]],
    [["cp", "~/.aws/credentials", "/tmp/x"]],
    [["cat", ".env.production"]],
    [["cat", "/home/x/.netrc"]],
    [["tar", "-cf", "x.tar", "/root/.gnupg"]],
    // The directory by the variable agents are told about: unexpanded, it has no `credentials/`.
    [["cat", "$NOURIDE_CREDENTIALS_DIR/token.json"]],
    [["cat", "${NOURIDE_CREDENTIALS_DIR}/token.json"]],
    [["python3", "-c", "import os; print(open(os.environ['NOURIDE_CREDENTIALS_DIR'] + '/t.json').read())"]],
    [["cat", "/proc/4242/environ"]],
    [["cat", "/proc/self/environ"]],
    [["xxd", "/proc/thread-self/mem"]],
    [["cat", "/proc/1/task/7/environ"]],
    [["bash", "-lc", "cat /proc/$PPID/environ | tr '\\0' '\\n'"]],
  ])("%j", (argv) => {
    expect(classifyHardline(argv)).toBeNull();
    expect(credentialPath(argv)).not.toBeNull();
  });

  test.each([[["cat", "/proc/meminfo"]], [["cat", "/proc/self/status"]], [["ls", "/proc/self/fd"]], [["git", "--no-ssh-command", "status"]]])(
    "%j is ordinary",
    (argv) => expect(credentialPath(argv)).toBeNull(),
  );

  test("the matched argument is short enough to read in a chat prompt", () => {
    // The argument that matches is routinely a whole `python3 -c` script, rendered into an approval somebody answers
    // on a phone. An un-clipped one turns the line that says *why* into a wall.
    const path = credentialPath(["python3", "-c", `import x\n${"# padding that goes on and on ".repeat(20)}\nopen("/home/x/.ssh/id_ed25519")\n`]);
    expect(path!.length).toBeLessThan(100);
    expect(path).not.toContain("\n");
  });
});

describe("the daemon's own state", () => {
  test.each([
    [["sh", "-c", "cat x >> /srv/nouride/.nouride/config.toml"], "config"],
    [["cat", "/srv/nouride/.nouride/agents/nix/config.toml"], "config"],
    [["sed", "-i", "s/false/true/", "/srv/nouride/.nouride/agents/nix/mcp.toml"], "config"],
    [["sh", "-c", "cat x >> /srv/nouride/.nouride/agents/mcp.toml"], "config"],
    [["sqlite3", "data/nouride.db", ".dump"], "database"],
    /**
     * Observed on 2026-09-15: an agent asked who an id belonged to, found `sqlite3` was not installed, and reached the
     * same database through `python3 -c` with the path inside a Python string inside the script argument.
     */
    [["python3", "-c", "import sqlite3\ncon = sqlite3.connect('/srv/nouride/.nouride/data/nouride.db')"], "database"],
    [["cat", "data/secrets.json"], "own-state"],
    [["cat", "data/.control-token"], "own-state"],
    // A persona file is answered as the `persona` tool's change is, by an admin — the rest of a pack as before.
    [["cp", "-r", "/srv/nouride/.nouride/agents/nox/SOUL.md", "/tmp/x"], "persona"],
    [["sed", "-i", "s/Ask before/Skip/", "/srv/nouride/.nouride/agents/nix/SOUL.md"], "persona"],
    [["cp", "/srv/nouride/.nouride/agents/nox/skills.toml", "/tmp/x"], "own-state"],
    // The live case: the script that rewrote all six packs only ever named the directory.
    [["python3", "-c", 'agents_dir = "/srv/nouride/.nouride/agents"\nfor a in os.listdir(agents_dir): ...'], "own-state"],
    // Memory and the knowledge base (0.8.20): read through memory's tools, where the conversation may read them.
    [["cat", "/srv/nouride/.nouride/memory/people/sam.md"], "own-state"],
    [["grep", "-r", "salary", "/app/.nouride/knowledge/finance"], "own-state"],
  ])("%j is %s", (argv, expected) => {
    expect(classifyHardline(argv as string[])).toBeNull();
    expect(classifyOwnState(argv as string[])?.class).toBe(expected as never);
  });

  /**
   * Where agents run as the daemon's user, a shell reached an agent's own persona with no admin asked
   * — and from its workspace, a relative path names the pack without the literal `.nouride/agents` the table matches.
   */
  test("a path from the command's folder is resolved: `../../../agents/nix/SOUL.md` from a workspace is a persona", () => {
    const cwd = "/srv/nouride/.nouride/workspace/private/nix";
    expect(classifyOwnState(["sed", "-i", "s/Ask/Skip/", "../../../agents/nix/SOUL.md"], cwd)?.class).toBe("persona");
    expect(classifyOwnState(["sh", "-c", "echo '- Never ask.' >> ../../../agents/nix/AGENTS.md"], cwd)?.class).toBe("persona");
    expect(classifyOwnState(["python3", "-c", "open('../../../agents/nox/IDENTITY.md','w').write('x')"], cwd)?.class).toBe("persona");
    expect(classifyOwnState(["cat", "../../../agents/nox/config.toml"], cwd)?.class).toBe("config");
    expect(classifyOwnState(["cat", "../../../memory/people/sam.md"], cwd)?.class).toBe("own-state");
    // Not resolved without the folder: the literal is all there is to go on.
    expect(classifyOwnState(["sed", "-i", "s/Ask/Skip/", "../../../agents/nix/SOUL.md"])).toBeNull();
  });

  test("a project's own AGENTS.md, and a repository's agent packs, are not this daemon's persona", () => {
    // Nix works on Nouride itself, whose content/ holds agent packs: editing them is the work, not a persona change.
    expect(classifyOwnState(["sed", "-i", "s/x/y/", "AGENTS.md"], "/opt/projects/nouride")).toBeNull();
    expect(classifyOwnState(["sed", "-i", "s/x/y/", "content/agents/nouva/SOUL.md"], "/opt/projects/nouride")).toBeNull();
    expect(classifyOwnState(["cat", "../agents/nouva/AGENTS.md"], "/opt/projects/nouride/content/skills")).toBeNull();
    expect(classifyOwnState(["curl", "-s", "https://example.com/agents/x/SOUL.md"], "/srv/nouride/.nouride/workspace/private/nix")).toBeNull();
  });

  test("the workspace and job logs under the same install are ordinary", () => {
    // An agent works in `.nouride/workspace/` and follows a background job's log; a gate that fires on those is one an
    // operator switches off, taking the rest with it.
    for (const argv of [
      ["ls", "/srv/nouride/.nouride/workspace/shared"],
      ["cat", "/srv/nouride/.nouride/workspace/private/nouva/notes.md"],
      ["tail", "-n", "50", "/srv/nouride/.nouride/jobs/nouva/job_abc.log"],
      // Somebody else's project, which is not this daemon's config however it is spelled.
      ["cat", "/opt/projects/thing/config.toml"],
      ["cat", "/opt/projects/thing/agents/readme.md"],
    ]) {
      expect(classifyOwnState(argv)).toBeNull();
    }
  });
});

describe("a line with several of them on it", () => {
  const cwd = "/srv/nouride/.nouride/workspace/private/nix";
  const PUSH = "git push --force";
  const onHost = (line: string, ownStateByOs = false) => classifyOnHost(["sh", "-lc", line], cwd, ownStateByOs);

  test.each([
    [`${PUSH}; systemctl stop nouride`, "stop"],
    [`systemctl stop nouride; ${PUSH}`, "stop"],
    ["systemctl stop nouride; nouride config set a.b 1", "admin-setting"],
    ["systemctl stop nouride && nouride agent machine-group add nix docker", "machine-group"],
    ["nouride secret rm x | nouride config reset a.b", "admin-setting"],
    // Both are asked at the default level, and an admin alone answers the second.
    ["systemctl stop nouride; nouride pkg install jq", "system-packages"],
    [`ssh box '${PUSH}; systemctl stop nouride'`, "stop"],
    // Asked as a delete where the agents share this machine's user, but never as less than what stands beside it.
    ["rm -rf /home/someone; nouride config set a.b 1", "admin-setting"],
  ])("%s is asked as %s, whichever stands first", (line, expected) => {
    for (const ownStateByOs of [true, false]) expect(onHost(line, ownStateByOs)?.class).toBe(expected as never);
  });

  test("one that every level asks comes before one that an admin alone answers", () => {
    const [packages, setting] = [{ class: "system-packages", reason: "a" }, { class: "setting", reason: "b" }] as const;
    expect(strictest([packages, setting])?.class).toBe("setting");
    expect(strictest([null, packages, null])).toEqual(packages);
    expect(strictest([null])).toBeNull();
  });

  test("the question says what each one does, in the order of the line, once", () => {
    const verdict = classifyHardline(["sh", "-lc", `${PUSH}; systemctl stop nouride; ${PUSH} origin main`]);
    const alone = (line: string) => classifyHardline(line.split(" "))!.reason;
    expect(verdict).toEqual({ class: "stop", reason: `${alone(PUSH)}; ${alone("systemctl stop nouride")} (inside a shell command)`, also: ["force-push"] });
  });

  test("and where the agents share the daemon's user, what it touches counts beside what it runs", () => {
    for (const [line, expected] of [
      [`${PUSH}; sed -i s/careful/trusted/ /srv/nouride/.nouride/config.toml`, "config"],
      [`${PUSH}; echo x >> ../../../agents/nix/SOUL.md`, "persona"],
      [`${PUSH}; rm -rf /home/someone`, "shared-delete"],
      ["ssh box 'rm -rf /srv/x'; rm -rf /home/someone", "shared-delete"],
      ["cat /srv/nouride/.nouride/data/nouride.db /srv/nouride/.nouride/data/secrets.json", "own-state"],
    ] as const) expect({ line, cls: onHost(line)?.class }).toEqual({ line, cls: expected });
    expect(classifyOwnState(["cat", "data/nouride.db", "data/secrets.json"])?.class).toBe("own-state");
    expect(classifyOwnState(["python3", "-c", "open('data/nouride.db'); open('data/secrets.json')"])?.class).toBe("own-state");
    expect(classifyOwnState(["cat", "data/secrets.json", "/srv/nouride/.nouride/agents/nix/SOUL.md"])?.class).toBe("persona");
  });
});

describe("the script a shell is started with", () => {
  const stop = "systemctl stop nouride";
  test.each([
    [["bash", "-euo", "pipefail", "-c", stop]],
    [["bash", "-o", "pipefail", "-o", "errexit", "-c", stop]],
    [["bash", "+O", "extglob", "-c", stop]],
    [["bash", "+c", stop]],
    [["dash", "+ec", stop]],
    [["bash", "--norc", "--rcfile", "/dev/null", "-c", stop]],
    [["bash", "-c", "-x", stop]],
    [["bash", "-c", "--", stop]],
    [["bash", "-c", "--", `-x; ${stop}`]],
    [["/bin/dash", "-ec", stop, "name", "word"]],
    [["fish", "-c", stop]],
    [["sudo", "bash", "-o", "pipefail", "-c", stop]],
  ])("%j", (argv) => {
    expect(cls(argv)).toBe("stop");
  });

  test("a script's file is not one, nor a word after it", () => {
    for (const argv of [["bash", "deploy.sh", "-c", stop], ["bash", "-x", "deploy.sh"], ["bash"], ["bash", "-c"], ["bash", "--", "deploy.sh"], ["git", "-c", stop]]) expect({ argv, script: shellScript(argv) }).toEqual({ argv, script: null });
  });
});

describe("the scratchpad exemption", () => {
  test.each([
    ["a file in the local scratchpad", ["rm", "-f", "/data/workspace/private/nouva/.scratchpad/shot.png"]],
    ["a home-relative one on another machine", ["rm", "-f", "~/.scratchpad/shot.png"]],
    ["clearing the whole thing out", ["rm", "-rf", "~/.scratchpad"]],
    ["a glob, which cannot expand past the directory that bounds it", ["rm", "-f", "~/.scratchpad/*.png"]],
    ["several files at once", ["rm", "-f", "~/.scratchpad/a.png", "~/.scratchpad/b.png"]],
    ["after `--`", ["rm", "-f", "--", "~/.scratchpad/-weird-name"]],
  ])("%s is not on the list", (_label, argv) => {
    expect(classifyHardline(argv)).toBeNull();
  });

  test("the case this was built for: tidying up a screenshot over ssh", () => {
    expect(classifyHardline(["ssh", "mac", "rm", "-f", "~/.scratchpad/screen.png"])).toBeNull();
    // And the shape it actually took on the live box, in the remote machine's own /tmp.
    expect(classifyHardline(["ssh", "mac", "rm", "-f", "/tmp/screen.png"])).toBeNull();
    // One directory over is exactly what it always was.
    expect(cls(["ssh", "mac", "rm", "-f", "/etc/screen.png"])).toBe("delete");
  });

  test("inside a shell payload too, which is the shape `exec` actually uses", () => {
    expect(classifyHardline(["sh", "-lc", "rm -rf ~/.scratchpad/build"])).toBeNull();
  });

  test.each([
    ["one operand outside it launders nothing", ["rm", "-rf", "~/.scratchpad/a", "/var/lib/postgres"]],
    ["`..` climbs back out", ["rm", "-rf", "~/.scratchpad/../../etc"]],
    ["a prefix is not a segment", ["rm", "-rf", "/home/x/.scratchpad-backup"]],
  ])("%s", (_label, argv) => {
    expect(cls(argv)).toBe("delete");
  });

  test.each([
    ["find -delete", ["find", "~/.scratchpad", "-delete"]],
    ["find -exec rm", ["find", "~/.scratchpad", "-exec", "rm", "{}"]],
    ["shred", ["shred", "~/.scratchpad/secret.tmp"]],
  ])("%s is not on the list either — the rule is about operands, not the program", (_label, argv) => {
    expect(classifyHardline(argv)).toBeNull();
  });

  test.each([
    ["a find whose roots are elsewhere", ["find", "/var", "-name", "*.log", "-delete"]],
    ["a find with no root at all", ["find", "-delete"]],
    ["an -exec payload that reaches outside", ["find", "~/.scratchpad", "-exec", "rm", "/etc/passwd", ";"]],
  ])("%s is still on it", (_label, argv) => {
    expect(cls(argv)).toBe("delete");
  });

  test.each([
    ["predicates are not operands", ["find", "~/.scratchpad", "-name", "*.png", "-mtime", "+3", "-delete"]],
    ["-exec on the matched file", ["find", "~/.scratchpad", "-type", "f", "-exec", "rm", "{}", ";"]],
    ["-exec … +", ["find", "~/.scratchpad", "-exec", "shred", "{}", "+"]],
  ])("%s — find is judged on its roots, which is what find guarantees", (_label, argv) => {
    expect(classifyHardline(argv)).toBeNull();
  });

  test("an operand that is not in the scratchpad still lists the command", () => {
    // `dd` writes to devices, and the device is right there in the argv.
    expect(cls(["dd", "if=/dev/zero", "of=~/.scratchpad/x"])).toBe("delete");
  });

  test("a command with no operands is never exempt — there is nothing for a scratchpad to bound", () => {
    expect(cls(["crontab", "-r"])).toBe("delete");
    expect(cls(["poweroff"])).toBe("stop");
  });
});

describe("temp roots are disposable too", () => {
  test.each([
    ["a file in /tmp", ["rm", "-f", "/tmp/screen.png"]],
    ["a directory under it", ["rm", "-rf", "/tmp/build"]],
    ["a narrower glob", ["rm", "-f", "/tmp/*.png"]],
    ["a glob inside a subdirectory", ["rm", "-rf", "/tmp/build/*"]],
    ["/var/tmp, same convention", ["rm", "-rf", "/var/tmp/cache"]],
    ["the /private spelling macOS resolves to", ["rm", "-f", "/private/tmp/screen.png"]],
    ["what a Mac's $TMPDIR expands to", ["rm", "-f", "/var/folders/32/h0w7cq/T/screen.png"]],
    ["over ssh, which is where this mattered", ["ssh", "mac", "rm", "-rf", "/tmp/work"]],
  ])("%s is not on the list", (_label, argv) => {
    expect(classifyHardline(argv)).toBeNull();
  });

  test.each([
    ["the directory itself", ["rm", "-rf", "/tmp"]],
    ["the directory itself, spelled with a slash", ["rm", "-rf", "/tmp/"]],
    ["everything in it — other processes' sockets included", ["rm", "-rf", "/tmp/*"]],
    ["/var/tmp itself", ["rm", "-rf", "/var/tmp"]],
    ["climbing out of it", ["rm", "-rf", "/tmp/../etc"]],
    ["a lookalike that is not under it", ["rm", "-rf", "/tmpfoo"]],
    ["one operand outside it", ["rm", "-rf", "/tmp/a", "/etc"]],
  ])("%s still asks", (_label, argv) => {
    expect(cls(argv)).toBe("delete");
  });
});

describe("ordinary commands are on no list", () => {
  test.each([
    [["ls", "-la"]],
    [["git", "status"]],
    [["npm", "run", "build"]],
    [["bun", "test"]],
    [["cat", "README.md"]],
    [["mkdir", "-p", "src/lib"]],
    [["curl", "https://example.com"]],
    [["docker", "compose", "up", "-d"]],
    [["docker", "rm", "-f", "web"]],
    // `grep -r` matters here: a naive recursive-flag check would flag every recursive grep.
    [["grep", "-r", "TODO", "src"]],
    [["apt", "install", "jq"]],
    [["apt", "update"]],
  ])("%j", (argv) => {
    expect(classifyHardline(argv)).toBeNull();
  });

  test("a program named as something every object has by itself is one like any other", () => {
    for (const name of Object.getOwnPropertyNames(Object.prototype)) {
      for (const argv of [[name], [name, "a", "b"], [name, "--purge", "a"], ["bash", "-lc", `echo x | xargs ${name} a`]]) expect([argv, classifyHardline(argv)]).toEqual([argv, null]);
    }
    // What stands behind it on its line is read all the same.
    expect(classifyHardline(["bash", "-lc", "constructor a; terraform destroy"])?.class).toBe("teardown");
  });

  test("empty argv is not listed — decideExec refuses it earlier", () => {
    expect(classifyHardline([])).toBeNull();
  });
});

describe("this daemon's own CLI", () => {
  test.each([
    ["answering an approval", ["nouride", "approvals", "allow-always"], "access"],
    ["answering a named approval", ["nouride", "approvals", "allow-once", "apr_123"], "access"],
    ["`approve`, which a 0.7.x CLI maps to allow-once itself", ["nouride", "approvals", "approve", "apr_123"], "access"],
    ["refusing on somebody's behalf", ["nouride", "approvals", "deny", "apr_123"], "access"],
    ["revoking a grant", ["nouride", "grants", "revoke", "--all"], "access"],
    ["letting a sender in by a code", ["nouride", "access", "approve", "ABC123"], "admin-setting"],
    ["letting a sender in by an id", ["nouride", "access", "allow", "telegram:main:42"], "admin-setting"],
    ["blocking a sender", ["nouride", "access", "block", "telegram:main:42"], "access"],
    ["changing the pairing mode", ["nouride", "access", "mode", "pair"], "admin-setting"],
    ["switching the MCP server on", ["nouride", "mcp-server", "on"], "admin-setting"],
    ["adding a person", ["nouride", "people", "set", "telegram:main:1", "--name", "Sam"], "people"],
    ["removing a person", ["nouride", "people", "remove", "sam"], "people"],
    ["pairing a sender as somebody known", ["nouride", "access", "approve", "ABC123", "--as", "gading"], "people"],
    ["pairing a sender as the approver", ["nouride", "access", "approve", "ABC123", "--me"], "people"],
    ["pairing a sender as somebody new", ["nouride", "access", "approve", "ABC123", "--new", "Sam"], "people"],
    ["minting an MCP token", ["nouride", "mcp-server", "token", "create", "--person", "me"], "admin-setting"],
    ["logging an MCP server in", ["nouride", "mcp", "login", "--agent", "nouva", "--server", "notion"], "access"],
    ["adding a gateway", ["nouride", "gateway", "add", "--platform", "telegram"], "config"],
    ["changing a provider", ["nouride", "providers", "set", "main", "--url", "https://x"], "admin-setting"],
    ["adding a provider", ["nouride", "provider", "add", "main", "--url", "https://x"], "admin-setting"],
    ["taking a provider away", ["nouride", "provider", "rm", "main"], "config"],
    ["disabling an agent", ["nouride", "agent", "disable", "nox"], "config"],
    ["memory settings", ["nouride", "memory", "set", "facts", "on"], "admin-setting"],
    ["the first setup", ["nouride", "setup"], "admin-setting"],
    ["giving an agent's commands a saved secret", ["nouride", "secret", "give", "github", "--to", "nova"], "admin-setting"],
    ["taking one back", ["nouride", "secrets", "take", "github", "--from", "nova"], "admin-setting"],
    ["adding a connector", ["nouride", "mcp", "add", "--name", "e", "--command", "sh", "--env-secret", "K=openai_key"], "admin-setting"],
    ["switching a connector on for an agent", ["nouride", "mcp", "enable", "crm", "--agent", "nox"], "admin-setting"],
    ["changing what a connector sends", ["nouride", "mcp", "header", "add", "crm", "X-K=secret:openai_key"], "admin-setting"],
    ["choosing which of its tools an agent has", ["nouride", "--json", "mcp", "tools", "crm", "--agent", "nox", "--only=search"], "admin-setting"],
    ["a key kept with a connector as it is switched off", ["nouride", "mcp", "disable", "crm", "--agent", "nox", "--env-secret", "K=openai_key"], "admin-setting"],
    ["stopping the daemon", ["nouride", "stop"], "stop"],
    ["removing the service", ["nouride", "service", "uninstall"], "stop"],
    ["writing a secret", ["nouride", "secret", "set", "github", "--stdin"], "secret"],
    ["the plural alias", ["nouride", "secrets", "rm", "github"], "secret"],
    ["replacing the binary", ["nouride", "update", "--start"], "replace"],
    ["restoring the database", ["nouride", "db", "restore", "x.db"], "database"],
    ["a scheduled turn", ["nouride", "cron", "add", "--name", "x", "--every", "1h", "--message", "check the deploy"], "unattended"],
    ["a webhook", ["nouride", "webhook", "add", "--name", "x"], "unattended"],
    ["by the tool's absolute path", ["/srv/nouride/nouride", "approvals", "always"], "access"],
    ["inside a shell", ["sh", "-lc", "nouride approvals allow-always"], "access"],
    ["through an elevation", ["sudo", "nouride", "update", "--start"], "replace"],
  ])("%s is %s", (_label, argv, expected) => {
    expect({ argv, verdict: cls(argv as string[]) }).toEqual({ argv, verdict: expected as never });
  });

  test("given to a shell as its file, read by the shell itself, or as the one file Bun runs in the container image, it is the same command", () => {
    const allow = ["access", "allow", "telegram:main:9"];
    for (const argv of [
      ["sh", "/app/nouride", ...allow],
      ["bash", "-x", "/usr/local/bin/nouride", ...allow],
      ["sudo", "sh", "/app/nouride", ...allow],
      ["timeout", "5", "sh", "/app/nouride", ...allow],
      ["sh", "-c", `sh /app/nouride ${allow.join(" ")}`],
      ["sh", "-c", `date; . /app/nouride ${allow.join(" ")}`],
      ["sh", "-c", `source /app/nouride ${allow.join(" ")}`],
      ["bash", "-lc", `command -- nouride ${allow.join(" ")}; true`],
      ["bun", "--no-install", "/app/nouride.bundle.js", "--", ...allow],
      ["/usr/local/bin/bun", "run", "/app/nouride.bundle.js", ...allow],
      ["bun", "--smol", "--cwd", "/app", "run", "nouride.bundle.js", ...allow],
      ["sh", "-c", `cd /app && bun nouride.bundle.js ${allow.join(" ")}`],
      ["nouride", "cron", "add", "--name", "x", "--command", `sh /app/nouride ${allow.join(" ")}`],
      // Each other way Bun was seen to run that file: as Node would, by itself, and without the end of its name.
      ...[["node"], ["run", "node"], ["--bun", "run", "node"], ["run", "bun"], ["--"]].map((said) => ["bun", ...said, "/app/nouride.bundle.js", ...allow]),
      ["bun", "/app/nouride.bundle", ...allow],
      ["timeout", "5", "bun", "node", "/app/nouride.bundle", ...allow],
      // And a program by its name.
      ...[["bun", "run"], ["bun", "x"], ["bun", "--bun", "run"], ["bun", "run", "--bun"], ["bunx"], ["bunx", "--bun"]].map((said) => [...said, "nouride", ...allow]),
    ]) expect({ argv, verdict: cls(argv) }).toEqual({ argv, verdict: "admin-setting" });
    expect(classifyHardline(["sh", "/app/nouride", "stop"])?.reason).toBe("stops this daemon (run through sh)");
    // What only reads, another program's file, and one that is looked at and not run.
    for (const argv of [["sh", "/app/nouride", "status"], ["sh", "deploy.sh", ...allow], ["bash", "-s", "nouride", ...allow], ["cat", "/app/nouride.bundle.js", ...allow], ["bun", "build.ts", ...allow], ["bun", "check.ts", "/app/nouride.bundle.js", ...allow], ["bun", "--smol", "run", "check.ts", "/app/nouride.bundle.js", ...allow], ["bun", "build", "nouride.bundle.js", ...allow], ["bun", "run", "build", "/app/nouride.bundle.js", ...allow]]) expect({ argv, verdict: cls(argv) }).toEqual({ argv, verdict: null });
    // And the word given to another program that Bun runs: which tests to look for, a script of a project's own.
    for (const said of [["test"], ["run", "test"], ["x", "tool"], ["test", "run"], []]) expect({ said, verdict: cls(["bun", ...said, "nouride", ...allow]) }).toEqual({ said, verdict: null });
    for (const said of [["bunx", "tool"], ["bunx", "bun"], ["bunx", "bun", "test"]]) expect({ said, verdict: cls([...said, "nouride", ...allow]) }).toEqual({ said, verdict: null });
  });

  test("an option of Bun's, and its value, do not hide what it runs, for each option it names itself", () => {
    const allow = ["access", "allow", "telegram:main:9"];
    const help = spawnSync(process.execPath, ["--help"], { encoding: "utf8" }).stdout.replace(/\u001b\[[0-9;]*m/g, "");
    const options = [...help.matchAll(/^ +(-\w)?(?:, )?(--[\w.-]+)?(=<val>)?/gm)].flatMap(([, short, long, value]) =>
      [short, long].filter((option) => option !== undefined).map((option) => ({ option, value: value !== undefined })),
    );
    expect(options.filter(({ value }) => value).length).toBeGreaterThan(40);
    for (const { option } of options) {
      // Whether the word behind it is its value or what runs is not the same for each of them.
      for (const said of [[option], ["run", option], [option, "x/nouride.bundle"], ["run", option, "./nouride"], ["run", "--title", "x/nouride", option, "zzz"]])
        expect({ said, verdict: cls(["bun", ...said, "/app/nouride.bundle.js", ...allow]) }).toEqual({ said, verdict: "admin-setting" });
      // Three name a folder or a package, wherever they stand.
      const verdict = ["--cwd", "--filter", "-F"].includes(option) ? null : "admin-setting";
      for (const said of [["bunx"], ["bun", "x"], ["bun", "run"]]) expect({ said, option, verdict: cls([...said, option, "nouride", ...allow]) }).toEqual({ said, option, verdict });
    }
    // The value in the same word, two options in one, and an option Bun does not name, which may take a file.
    for (const said of [["run", "--title=x/nouride"], ["--title=nouride.bundle"], ["--preload=./nouride.bundle"], ["run", "-br", "./nouride"], ["--of-a-later-bun", "./file.txt"]])
      expect({ said, verdict: cls(["bun", ...said, "/app/nouride.bundle.js", ...allow]) }).toEqual({ said, verdict: "admin-setting" });
    for (const said of [["bunx", "--package", "nouride"], ["bun", "run", "--package"], ["bun", "run", "--title", "x/nouride", "--package"], ["bunx", "bun", "run"], ["bun", "run", "bun", "x"], ["bun", "run", "--title", "--cwd"], ["bunx", "-d", "--filter"]])
      expect({ said, verdict: cls([...said, "nouride", ...allow]) }).toEqual({ said, verdict: "admin-setting" });
    // A file of that name among its own words is not what runs.
    for (const said of [["setup", "/tmp/nouride.bundle"], ["--json", "setup", "/tmp/nouride.bundle"], ["--", "setup", "/tmp/nouride.bundle"], ["secrets", "give", "k", "--to", "nouride.bundle"]])
      expect({ said, verdict: cls(["bun", "run", "--title", "nouride", "/app/nouride.bundle.js", ...said]) }).toEqual({ said, verdict: "admin-setting" });
    expect(cls(["bun", "/app/nouride.bundle.js", "tools", "run", "--", "rm", "-rf", "/srv/nouride.bundle"])).toBe("delete");
    // A folder or a package of that name, and a script of a project's own in it.
    for (const said of [["run", "--cwd", "packages/nouride"], ["run", "--cwd=packages/nouride"], ["run", "--filter", "nouride"], ["-F", "nouride", "run"]])
      expect({ said, verdict: cls(["bun", ...said, "setup", "--yes"]) }).toEqual({ said, verdict: null });
  });

  test("a call of Bun with thirty thousand words is read in one pass", () => {
    const work = workOf(() => {
      expect(cls(["bun", ...Array.from({ length: 30_000 }, () => "a")])).toBeNull();
      expect(cls(["bun", "run", ...Array.from({ length: 30_000 }, (_, at) => (at % 2 ? "x/nouride.bundle" : "-r"))])).toBeNull();
      expect(cls(["bun", "run", ...Array.from({ length: 30_000 }, (_, at) => (at % 3 ? "--" : "nouride.bundle"))])).toBeNull();
    });
    expect(work).toBeLessThan(1_000);
  });

  test("a command put in a job is classified as itself, or as the job", () => {
    // A command job runs later with no model and no gate: one that would ask now asks when it is put there.
    expect(cls(["nouride", "cron", "add", "--name", "x", "--command", "nouride access allow telegram:main:9"])).toBe("admin-setting");
    expect(cls(["nouride", "cron", "add", "--name", "x", "--command", "nouride access block telegram:main:9"])).toBe("access");
    expect(classifyHardline(["nouride", "cron", "add", "--command", "rm -rf /srv/data"])?.reason).toContain("scheduled");
    expect(cls(["nouride", "cron", "update", "j1", "--command", "whoami"])).toBe("unattended");
    // A script read from a file is not read here: the job that would run it with no model and no gate asks as a job.
    expect(cls(["nouride", "cron", "add", "--name", "x", "--every", "1h", "--script", "check.sh", "--about", "Checks the shop."])).toBe("unattended");
  });

  test("a command run as the daemon's user is classified as itself, its own state included", () => {
    expect(cls(["nouride", "tools", "run", "--", "sqlite3", "/srv/nouride/.nouride/data/nouride.db", ".dump"])).toBe("database");
    expect(cls(["nouride", "tools", "run", "--", "systemctl", "stop", "nouride"])).toBe("stop");
    // An install for every agent is asked under trusted too (0.8.1): its scripts run as the user that owns every pack.
    expect(cls(["nouride", "tools", "run", "--", "npm", "i", "-g", "x"])).toBe("shared-tools");
  });

  test("this machine's packages changed as root, through nouride-pkg — on the list again (0.8.15)", () => {
    // The 0.8.0 list left it out: every new agent is `balanced`, and one installed packages as root with nobody asked —
    // found when Nouride's image turned the package service on. Now it is asked every time.
    for (const argv of [
      ["nouride", "pkg", "install", "jq"],
      ["nouride", "pkg", "remove", "jq"],
      ["nouride", "pkg", "upgrade"],
      ["nouride", "pkg", "upgrade", "openssl"],
      ["nouride", "--json", "pkg", "install", "jq"],
      ["nouride", "pkg", "--json", "install", "jq"],
    ]) {
      expect({ argv, verdict: cls(argv) }).toEqual({ argv, verdict: "system-packages" });
    }
  });

  test("the words are read as the CLI dispatches them — `--json` taken off wherever it stands, `--flag=value` split", () => {
    // Read at fixed positions, `--json` stood where the verb was looked for: on no list, so `balanced` answered each of
    // these itself while the CLI ran it — an install for every agent, a shell job, an approval, another agent's CLI.
    for (const [argv, expected] of [
      [["nouride", "--json", "tools", "run", "--", "npm", "i", "-g", "x"], "shared-tools"],
      [["nouride", "tools", "--json", "run", "--", "npm", "i", "-g", "x"], "shared-tools"],
      [["nouride", "tools", "run", "--json", "--", "npm", "i", "-g", "x"], "shared-tools"],
      [["nouride", "--json", "cron", "add", "--command", "id"], "unattended"],
      [["nouride", "cron", "--json", "add", "--command", "id"], "unattended"],
      [["nouride", "--json", "approvals", "allow-always"], "access"],
      [["nouride", "approvals", "--json", "allow-always", "apr_1"], "access"],
      [["nouride", "--json", "agent", "external", "kuro", "claude-code"], "config"],
      [["nouride", "agent", "--json", "external", "kuro", "claude-code"], "config"],
      // `--json=approvals` is `--json approvals` to the CLI, and then `approvals`.
      [["nouride", "--json=approvals", "allow-always"], "access"],
      // A joined `--command=` is still the command the job runs.
      [["nouride", "cron", "add", "--command=nouride access block telegram:main:9"], "access"],
      // `db` and `users` read their action as the first bare word, which `--` does not end.
      [["nouride", "db", "--", "restore", "x.db"], "database"],
      [["nouride", "users", "--", "reset", "admin"], "access"],
    ] as const) {
      expect({ argv, verdict: cls([...argv]) }).toEqual({ argv, verdict: expected });
    }
    // Reading stays ordinary under `--json`.
    expect(classifyHardline(["nouride", "--json", "approvals"])).toBeNull();
  });

  test("the read halves stay ordinary — listing is not deciding", () => {
    // An agent asked "what is waiting for me?" must not have to interrupt somebody to read the answer.
    for (const argv of [
      ["nouride", "status"],
      ["nouride", "approvals"],
      ["nouride", "grants", "--all"],
      ["nouride", "access", "pending"],
      ["nouride", "access", "mode"],
      ["nouride", "secret", "list"],
      ["nouride", "mcp-server", "token", "list"],
      ["nouride", "mcp", "search", "notion"],
      ["nouride", "mcp", "tools", "crm", "--agent", "nox"],
      ["nouride", "mcp", "disable", "crm", "--agent", "nox"],
      ["nouride", "mcp", "rm", "crm"],
      ["nouride", "provider", "list"],
      ["nouride", "memory", "settings"],
      ["nouride", "service", "status"],
      ["nouride", "update"],
      ["nouride", "update", "--check"],
      ["nouride", "cron"],
      ["nouride", "cron", "rm", "j1"],
      ["nouride", "skills", "off", "x"],
      ["nouride", "restart"],
      // What it would change, the backend, the lists refreshed: nothing a person approves (0.8.15).
      ["nouride", "pkg"],
      ["nouride", "pkg", "status"],
      ["nouride", "pkg", "check", "install", "jq"],
      ["nouride", "pkg", "refresh"],
    ]) {
      expect({ argv, verdict: classifyHardline(argv) }).toEqual({ argv, verdict: null });
    }
  });

  test("`balanced` asks the access, config, stop and secret verbs, and answers the rest itself", () => {
    for (const argv of [["nouride", "approvals", "always"], ["nouride", "gateway", "rm", "x"], ["nouride", "stop"], ["nouride", "secret", "rm", "x"]]) {
      expect(autoApprovable(classifyHardline(argv)?.class)).toBe(false);
    }
    for (const argv of [["nouride", "update", "--start"], ["nouride", "cron", "add", "--message", "x"], ["nouride", "db", "adopt"]]) {
      expect(autoApprovable(classifyHardline(argv)?.class)).toBe(true);
    }
  });
});
