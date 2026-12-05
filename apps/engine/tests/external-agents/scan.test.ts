/**
 * Which coding CLIs a box has (0.8.1, `nouride agents scan`): a CLI that runs is installed, with the version it
 * printed; one the box cannot find is not, and says how to install it.
 */

import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CliRow } from "@nouride/acp";
import type { runCommand } from "@nouride/runtime";
import { refusedByUnit, scanCli } from "@/modules/external-agents/scan.ts";
import { systemdUnit } from "@/service/unit.ts";

const row: CliRow = { id: "fake", name: "Fake CLI", command: process.execPath, args: [], install: "npm i -g fake", versionArgs: ["--version"], instructionFile: "AGENTS.md", login: ["login"] };
const ran = (exitCode: number, stdout: string, stderr = "") => (async () => ({ exitCode, stdout, stderr })) as unknown as typeof runCommand;

describe("a scan of the CLIs", () => {
  test("a CLI that runs is installed, at the version it printed", async () => {
    // No package carries it, so the version it printed is its own: it is named by it, where its row said only "installed".
    expect(await scanCli(row, ran(0, "fake-cli 2.1.3 (build 7)\n"))).toEqual({ id: "fake", name: "Fake CLI", command: process.execPath, install: "npm i -g fake", login: true, installed: true, version: "2.1.3", parts: [{ kind: "cli", name: "Fake CLI", version: "2.1.3" }] });
    const silent = await scanCli(row, ran(0, "no version here"));
    expect([silent.version, "parts" in silent]).toEqual([undefined, false]);
    // One a package carries is named by what the files installed say, never by its connector's own number.
    expect("parts" in (await scanCli({ ...row, command: "no-such-acp-on-path-0", package: "@fake/acp" }, ran(0, "fake-acp 0.9.0")))).toBe(false);
  });

  test("one the box cannot find is not installed — by its shell's word, and for real", async () => {
    expect((await scanCli(row, ran(127, "", "sh: fake: command not found"))).installed).toBe(false);
    expect(await scanCli({ ...row, command: "no-such-cli-anywhere-0" })).toMatchObject({ installed: false, install: "npm i -g fake" });
    // A real one, run for real: this test's own runtime.
    expect(await scanCli(row)).toMatchObject({ installed: true, version: process.versions.bun });
  });
});

describe("which installed CLI is Nouride's to take off", () => {
  test("one whose command is in the install's own bin, where Nouride's install leaves it; one found elsewhere is not, nor one Nouride never installs", async () => {
    const root = mkdtempSync(join(tmpdir(), "nr-scan-ours-"));
    try {
      const bin = join(root, "bin");
      mkdirSync(bin);
      writeFileSync(join(root, "real"), "");
      symlinkSync(join(root, "real"), join(bin, "fake-acp"));
      const env = { PATH: "/usr/bin:/bin", NOURIDE_BIN: bin };
      const packaged: CliRow = { ...row, command: "fake-acp", package: "@fake/acp" };
      expect((await scanCli(packaged, ran(0, "fake 1.0.0"), env)).uninstalls).toBe(true);
      // The same CLI answering from somewhere else on the PATH: whoever runs the server put it there.
      expect("uninstalls" in (await scanCli({ ...packaged, command: "elsewhere-acp" }, ran(0, "fake 1.0.0"), env))).toBe(false);
      // In the bin, but with no package or script of its own: a person's CLI, which Nouride neither installs nor removes.
      expect("uninstalls" in (await scanCli({ ...row, command: "fake-acp" }, ran(0, "fake 1.0.0"), env))).toBe(false);
      // Not installed: nothing to take off, whatever is in the bin.
      expect("uninstalls" in (await scanCli(packaged, ran(127, "", "not found"), env))).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("a CLI whose own sandbox needs a user namespace", () => {
  /** Its version from the CLI; `unshare`'s answer from the host, as `said`. */
  const host = (unshare: { exitCode: number; stderr: string }, asked: string[][] = []) =>
    (async (cmd: string[]) => (asked.push(cmd), cmd[0] === "unshare" ? { stdout: "", ...unshare } : { exitCode: 0, stdout: "codex-acp 2.6.0", stderr: "" })) as unknown as typeof runCommand;
  const codexLike: CliRow = { ...row, ownSandbox: ["risky", "all"] };

  test("on a host that refuses one, its scan says so, with the presets it fails on and what the kernel answered", async () => {
    // Ubuntu 24.04 refuses an unprivileged user namespace by default: an agent on Codex set to ask before risky actions
    // failed every command, and nothing said why.
    const asked: string[][] = [];
    const refused = await scanCli(codexLike, host({ exitCode: 1, stderr: "unshare: write failed /proc/self/uid_map: Operation not permitted\n" }, asked), {}, true);
    expect(refused.sandboxRefused).toEqual({ presets: ["risky", "all"], said: "unshare: write failed /proc/self/uid_map: Operation not permitted" });
    expect(asked[1]).toEqual(["unshare", "--user", "--map-root-user", "true"]);
  });

  test("a sandbox that needs a user namespace at all is asked for one at all: the e2e VM makes it, a container with no nesting does not", async () => {
    const antigravityLike: CliRow = { ...row, ownSandbox: ["folder", "risky", "all"], ownSandboxNeeds: "namespace" };
    // Ubuntu 24.04's AppArmor lets one be made with no root in it: what Antigravity's sandbox asks for starts there.
    const asked: string[][] = [];
    expect("sandboxRefused" in (await scanCli(antigravityLike, host({ exitCode: 0, stderr: "" }, asked), {}, true))).toBe(false);
    expect(asked[1]).toEqual(["unshare", "--user", "true"]);
    // The box's container refuses even that, and an asked turn's `find` failed at Antigravity's own start.
    const refused = await scanCli(antigravityLike, host({ exitCode: 1, stderr: "unshare: unshare failed: Operation not permitted\n" }), {}, true);
    expect(refused.sandboxRefused).toEqual({ presets: ["folder", "risky", "all"], said: "unshare: unshare failed: Operation not permitted", needs: "namespace" });
  });

  test("refused by the unit Nouride runs under, it says so: on the box nesting was on, and the unit's own limit refused it", async () => {
    const antigravityLike: CliRow = { ...row, ownSandbox: ["folder"], ownSandboxNeeds: "namespace" };
    const refusing = host({ exitCode: 1, stderr: "unshare: unshare failed: Operation not permitted\n" });
    expect((await scanCli(antigravityLike, refusing, {}, true, async () => true)).sandboxRefused).toEqual({ presets: ["folder"], said: "unshare: unshare failed: Operation not permitted", needs: "namespace", by: "service" });
    expect((await scanCli(antigravityLike, refusing, {}, true, async () => false)).sandboxRefused).not.toHaveProperty("by");
    // Read from the unit as this version writes it: the standard one restricts namespaces, a host the daemon owns does not.
    const params = { execStart: "/srv/nouride/nouride start", workingDir: "/srv/nouride", user: "nouride" };
    const ours = { NOURIDE_SERVICE_KIND: "systemd" };
    expect(await refusedByUnit(ours, async () => systemdUnit(params))).toBe(true);
    expect(await refusedByUnit(ours, async () => systemdUnit({ ...params, user: "root", privileged: true }))).toBe(false);
    // Not under the unit Nouride wrote (a container's own init, a person's shell), or no unit there to read.
    expect(await refusedByUnit({}, async () => systemdUnit(params))).toBe(false);
    expect(await refusedByUnit(ours, async () => null)).toBe(false);
  });

  test("the kernel's no is not the last word: a CLI whose own sandbox ran a command here is not said to be refused", async () => {
    // The dev sandbox's host lets the bubblewrap Codex ships alone make a namespace (an AppArmor profile): `unshare` was
    // refused, the card and doctor said no command could run, and every command ran.
    const trying: CliRow = { ...codexLike, profileEnv: "FAKE_HOME", ownSandboxTry: ["cli", "sandbox", "true"] };
    const no = { exitCode: 1, stdout: "", stderr: "unshare: write failed /proc/self/uid_map: Operation not permitted\n" };
    const tried: { cmd: string[]; home: string | undefined; there: boolean }[] = [];
    const hostWhere = (sandbox: number | Error) =>
      (async (cmd: string[], opts: { env: Record<string, string> }) => {
        if (cmd[0] === "unshare") return no;
        if (cmd[1] !== "cli") return { exitCode: 0, stdout: "codex-acp 2.6.0", stderr: "" };
        tried.push({ cmd, home: opts.env.FAKE_HOME, there: existsSync(opts.env.FAKE_HOME ?? "") });
        if (sandbox instanceof Error) throw sandbox;
        return { exitCode: sandbox, stdout: "", stderr: "" };
      }) as unknown as typeof runCommand;
    const env = { PATH: "/usr/bin:/bin", FAKE_HOME: "/the/agents/own" };
    expect("sandboxRefused" in (await scanCli(trying, hostWhere(0), env, true))).toBe(false);
    // Asked of the CLI itself, in a profile folder made for the try and gone after it: never the one it was given.
    expect(tried[0]!.cmd).toEqual([process.execPath, "cli", "sandbox", "true"]);
    expect([tried[0]!.home === env.FAKE_HOME, tried[0]!.there, existsSync(tried[0]!.home!)]).toEqual([false, true, false]);
    // Its sandbox did not start, it does not know the command, or it could not be run: the kernel's answer stands.
    for (const failed of [1, 2, new Error("spawn failed")]) {
      expect((await scanCli(trying, hostWhere(failed), env, true)).sandboxRefused).toEqual({ presets: ["risky", "all"], said: "unshare: write failed /proc/self/uid_map: Operation not permitted" });
    }
    expect(tried.every((one) => !existsSync(one.home!))).toBe(true);
    // Not tried where the kernel said yes.
    const before = tried.length;
    await scanCli(trying, (async (cmd: string[]) => (cmd[1] === "cli" ? (tried.push({ cmd, home: "", there: false }), no) : { exitCode: 0, stdout: "codex-acp 2.6.0", stderr: "" })) as unknown as typeof runCommand, env, true);
    expect(tried.length).toBe(before);
  });

  test("nothing is said where one is made, where there is no `unshare` to ask, off Linux, or for a CLI with no sandbox of its own", async () => {
    expect("sandboxRefused" in (await scanCli(codexLike, host({ exitCode: 0, stderr: "" }), {}, true))).toBe(false);
    expect("sandboxRefused" in (await scanCli(codexLike, host({ exitCode: 127, stderr: "sh: unshare: not found" }), {}, true))).toBe(false);
    const asked: string[][] = [];
    expect("sandboxRefused" in (await scanCli(codexLike, host({ exitCode: 1, stderr: "refused" }, asked), {}, false))).toBe(false);
    expect("sandboxRefused" in (await scanCli(row, host({ exitCode: 1, stderr: "refused" }, asked), {}, true))).toBe(false);
    expect(asked.filter((cmd) => cmd[0] === "unshare")).toEqual([]);
  });
});
