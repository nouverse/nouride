/**
 * A coding CLI its maker installs with a script of its own, installed for every agent: `nouride agents install
 * <cli>`. Antigravity's, Cursor's and Grok Build's cards had no Set it up, because the orchestrator installs only with a
 * package manager, and their installers leave the CLI in the installing user's HOME. The command runs the maker's
 * script as `tools run` runs an install, copies the CLI into the install's `opt/<id>` and links it into `bin`.
 */

import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BUILT_IN_CLIS, type CliRow } from "@nouride/acp";
import type { Client } from "@nouride/cli-kit";
import type { CliJobView } from "@nouride/wire";
import { installCli } from "../../../cli/src/commands/agents-install.ts";
import { scriptInstall } from "@/modules/external-agents/script-install.ts";
import { plain } from "../cli-harness.ts";

/**
 * A CLI installed as a folder: its installer leaves a folder of its version and links one file of it under another
 * name, so the whole folder is the CLI. The shape Cursor CLI's installer left, which was the built-in row that needed
 * it; kept here as a row of the test's own, so that kind of install stays held with no built-in row on it.
 */
const FOLDER_CLI: CliRow = {
  ...BUILT_IN_CLIS.find((row) => row.id === "grok")!,
  id: "cursor",
  name: "Cursor CLI",
  command: "cursor-agent",
  install: "nouride agents install cursor",
  script: { url: "https://cursor.example.test/install", binary: ".local/bin/agent", folder: true, leaves: [".local/bin/cursor-agent", ".local/share/cursor-agent"] },
};
const of = (id: string) => (id === FOLDER_CLI.id ? FOLDER_CLI : BUILT_IN_CLIS.find((row) => row.id === id)!);

describe("which CLIs are installed by their maker's script", () => {
  test("Antigravity and Grok Build, each said as the one command that installs it; the npm ones are not", () => {
    const scripted = BUILT_IN_CLIS.filter((row) => row.script).map((row) => [row.id, row.install]);
    expect(scripted).toEqual([
      ["antigravity", "nouride agents install antigravity"],
      ["grok", "nouride agents install grok"],
    ]);
    for (const row of BUILT_IN_CLIS.filter((one) => !one.script)) expect({ id: row.id, npm: row.install.startsWith("npm ") }).toEqual({ id: row.id, npm: true });
  });
});

describe("the install, run for real against a stand-in installer", () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "nr-cli-install-"));
    mkdirSync(join(root, "home"));
    mkdirSync(join(root, "bin"));
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  /** A maker's installer, served from a file: what it writes into HOME is the shell in `body`. */
  function installer(body: string): string {
    const path = join(root, "install.sh");
    writeFileSync(path, `set -e\n${body}\n`);
    return `file://${path}`;
  }

  function run(row: CliRow) {
    const [program, ...args] = scriptInstall(row as CliRow & { script: NonNullable<CliRow["script"]> });
    const ran = spawnSync(program!, args, { env: { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: join(root, "home"), NOURIDE_BIN: join(root, "bin") }, encoding: "utf8" });
    return { status: ran.status, stderr: ran.stderr };
  }

  const version = (path: string) => spawnSync(path, [], { encoding: "utf8" }).stdout.trim();

  test("one file: copied into opt/<id> and linked into bin by the name it is started by", () => {
    const url = installer(`mkdir -p "$HOME/.local/bin"; printf '#!/bin/sh\\necho agy 1.5.18\\n' > "$HOME/.local/bin/agy"; chmod 755 "$HOME/.local/bin/agy"`);
    expect(run({ ...of("antigravity"), script: { url, binary: ".local/bin/agy" } }).status).toBe(0);
    expect(version(join(root, "bin", "agy"))).toBe("agy 1.5.18");
    expect(existsSync(join(root, "opt", "antigravity", "agy"))).toBe(true);
  });

  test("a link in HOME is followed: Grok's names a file of another name, and that file is what is copied", () => {
    const url = installer(`mkdir -p "$HOME/.grok/bin"; printf '#!/bin/sh\\necho grok 1.0.92\\n' > "$HOME/.grok/bin/grok-linux-x86_64"; chmod 755 "$HOME/.grok/bin/grok-linux-x86_64"; ln -s grok-linux-x86_64 "$HOME/.grok/bin/grok"`);
    expect(run({ ...of("grok"), script: { url, binary: ".grok/bin/grok" } }).status).toBe(0);
    expect(version(join(root, "bin", "grok"))).toBe("grok 1.0.92");
  });

  test("a folder: everything beside the file comes along, and an install again leaves nothing of the one before", () => {
    const body = (v: string, extra: string) =>
      `d="$HOME/.local/share/cursor-agent/versions/${v}"; mkdir -p "$d" "$HOME/.local/bin"; echo ${v} > "$d/${extra}"; printf '#!/bin/sh\\ncat "$(dirname "$(readlink -f "$0")")/${extra}"\\n' > "$d/cursor-agent"; chmod 755 "$d/cursor-agent"; ln -sfn "$d/cursor-agent" "$HOME/.local/bin/agent"`;
    const row = (url: string) => ({ ...of("cursor"), script: { url, binary: ".local/bin/agent", folder: true as const } });
    expect(run(row(installer(body("2026.11.22", "old.txt")))).status).toBe(0);
    expect(version(join(root, "bin", "cursor-agent"))).toBe("2026.11.22");
    expect(run(row(installer(body("2026.11.30", "new.txt")))).status).toBe(0);
    expect(version(join(root, "bin", "cursor-agent"))).toBe("2026.11.30");
    expect(existsSync(join(root, "opt", "cursor", "new.txt"))).toBe(true);
    expect(existsSync(join(root, "opt", "cursor", "old.txt"))).toBe(false);
  });

  test("an installer that leaves nothing where its row says fails, and links nothing", () => {
    const ran = run({ ...of("antigravity"), script: { url: installer("true"), binary: ".local/bin/agy" } });
    expect(ran.status).not.toBe(0);
    expect(ran.stderr).toContain("the installer left nothing at ~/.local/bin/agy");
    expect(existsSync(join(root, "bin", "agy"))).toBe(false);
  });

  test("an installer that fails stops it there", () => {
    expect(run({ ...of("antigravity"), script: { url: installer("exit 3"), binary: ".local/bin/agy" } }).status).not.toBe(0);
    expect(existsSync(join(root, "opt"))).toBe(false);
  });

  test("the row's words reach the script as arguments, never as its text", () => {
    const words = scriptInstall({ ...of("antigravity"), script: { url: "https://x/$(id)", binary: ".local/bin/agy" } });
    expect(words.slice(0, 2)).toEqual(["bash", "-c"]);
    expect(words[2]).not.toContain("https://");
    expect(words.slice(3)).toEqual(["install", "https://x/$(id)", ".local/bin/agy", "antigravity", "file", "agy"]);
  });

  test("its script is a script a shell reads", () => {
    const path = join(root, "check.sh");
    writeFileSync(path, scriptInstall(of("cursor") as CliRow & { script: NonNullable<CliRow["script"]> })[2]!);
    chmodSync(path, 0o644);
    expect(spawnSync("bash", ["-n", path]).status).toBe(0);
    expect(readFileSync(path, "utf8")).toContain('curl -fsSL "$1" | bash');
  });
});

describe("`nouride agents install`, following the daemon's job", () => {
  let lines: string[] = [];
  let spies: ReturnType<typeof spyOn>[] = [];
  class Exit extends Error {
    constructor(readonly code: number) {
      super(`exit ${code}`);
    }
  }
  beforeEach(() => {
    lines = [];
    spies = [
      spyOn(console, "log").mockImplementation((line?: unknown) => void lines.push(plain(String(line ?? "")))),
      spyOn(console, "error").mockImplementation((line?: unknown) => void lines.push(plain(String(line ?? "")))),
      spyOn(process, "exit").mockImplementation(((code: number) => {
        throw new Exit(code);
      }) as never),
    ];
  });
  afterEach(() => {
    for (const spy of spies) spy.mockRestore();
  });

  const job = (over: Partial<CliJobView>): CliJobView => ({ cli: "antigravity", action: "install", phase: "installing", changed: true, output: [], lines: 0, startedAt: 0, ...over });

  function daemon(reads: CliJobView[]) {
    const posted: string[] = [];
    const client = {
      get: async (path: string) => (path.endsWith("/job") ? { job: reads.shift() ?? null } : { room: { enough: true, bytes: 0, needs: 0 }, clis: [{ id: "antigravity", name: "Antigravity", command: "agy", install: "", login: true, installed: false }] }),
      post: async (path: string) => (posted.push(path), { job: reads.shift() ?? null }),
    } as unknown as Client;
    return { client, posted };
  }
  const pause = async () => {};

  test("asks the daemon to install it, prints how it goes, and says it is there for every agent", async () => {
    const { client, posted } = daemon([job({}), job({ phase: "checking", output: ["downloaded"], lines: 1 }), job({ phase: "done", output: ["downloaded"], lines: 1, version: "1.5.18" })]);
    await installCli(client, ["antigravity"], pause);
    expect(posted).toEqual(["/external-clis/antigravity/install"]);
    expect(lines).toEqual(["installing Antigravity", "downloaded", "checking that Antigravity runs where the agents run it", "✓ Antigravity 1.5.18 is installed for every agent. Sign in to it on the Models page."]);
  });

  test("installed already: said so", async () => {
    const { client } = daemon([job({ phase: "done", changed: false, version: "1.5.18" })]);
    await installCli(client, ["antigravity"], pause);
    expect(lines).toEqual(["✓ Antigravity is installed already, at 1.5.18"]);
  });

  test("a failed install exits 1 with the daemon's reason; a CLI it does not know is a usage error", async () => {
    const { client, posted } = daemon([job({ phase: "failed", problem: "Antigravity's installer did not finish (exit 1)" })]);
    await expect(installCli(client, ["antigravity"], pause)).rejects.toThrow("exit 1");
    expect(lines.join("\n")).toContain("Antigravity's installer did not finish (exit 1)");
    await expect(installCli(client, ["vim"], pause)).rejects.toThrow("exit 2");
    expect(posted).toEqual(["/external-clis/antigravity/install"]);
  });
});
