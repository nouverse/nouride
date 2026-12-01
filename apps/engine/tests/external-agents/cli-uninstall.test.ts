/**
 * A coding CLI taken off a server: `nouride agents uninstall <cli>` and the card's Uninstall. What its maker's script
 * installed is removed by Nouride's own steps (`scriptUninstall`): the copy in the install's `opt/<id>`, the link in
 * its `bin`, and what the maker's installer left under HOME. Nothing else under HOME goes with it: not a neighbour in
 * `~/.local/bin`, not a sign-in, never a file outside HOME, and nothing of another CLI's where two makers link theirs
 * by one name.
 */

import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BUILT_IN_CLIS, type CliRow } from "@nouride/acp";
import type { Client } from "@nouride/cli-kit";
import type { CliJobView } from "@nouride/wire";
import { uninstallCli } from "../../../cli/src/commands/agents-uninstall.ts";
import { scriptInstall, scriptUninstall } from "@/modules/external-agents/script-install.ts";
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
type Scripted = CliRow & { script: NonNullable<CliRow["script"]> };

describe("the uninstall, run for real after a real install", () => {
  let root: string;
  let home: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "nr-cli-uninstall-"));
    home = join(root, "home");
    mkdirSync(home);
    mkdirSync(join(root, "bin"));
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const run = (words: string[]) => {
    const [program, ...args] = words;
    const ran = spawnSync(program!, args, { env: { PATH: process.env.PATH ?? "/usr/bin:/bin", HOME: home, NOURIDE_BIN: join(root, "bin") }, encoding: "utf8" });
    return { status: ran.status, stderr: ran.stderr };
  };
  /** A maker's installer, served from a file: what it writes into HOME is the shell in `body`. */
  function installed(row: Scripted, body: string): Scripted {
    const path = join(root, "install.sh");
    writeFileSync(path, `set -e\n${body}\n`);
    const withUrl = { ...row, script: { ...row.script, url: `file://${path}` } };
    expect(run(scriptInstall(withUrl)).status).toBe(0);
    return withUrl;
  }
  /** There at all, a dangling link included. */
  const there = (path: string) => {
    try {
      lstatSync(path);
      return true;
    } catch {
      return false;
    }
  };
  /** What an uninstall must leave alone: a neighbour in the same folder, and a sign-in. */
  function bystanders() {
    mkdirSync(join(home, ".local", "bin"), { recursive: true });
    mkdirSync(join(home, ".gemini", "antigravity-cli"), { recursive: true });
    writeFileSync(join(home, ".local", "bin", "neighbour"), "another program");
    writeFileSync(join(home, ".gemini", "antigravity-cli", "antigravity-oauth-token"), "a sign-in");
    return [join(home, ".local", "bin", "neighbour"), join(home, ".gemini", "antigravity-cli", "antigravity-oauth-token")];
  }

  test("one file: the copy in opt, the link in bin and the maker's file in HOME go; its neighbour and a sign-in stay", () => {
    const kept = bystanders();
    const row = installed({ ...of("antigravity"), script: { url: "", binary: ".local/bin/agy" } }, `printf '#!/bin/sh\\necho agy 1.5.18\\n' > "$HOME/.local/bin/agy"; chmod 755 "$HOME/.local/bin/agy"`);
    expect(existsSync(join(root, "bin", "agy"))).toBe(true);
    expect(run(scriptUninstall(row)).status).toBe(0);
    expect([join(root, "bin", "agy"), join(root, "opt", "antigravity"), join(home, ".local", "bin", "agy")].filter(there)).toEqual([]);
    expect(kept.filter(existsSync)).toEqual(kept);
  });

  test("a folder: the version's own folder goes with the link that named it, and the folder the link stood in stays", () => {
    const kept = bystanders();
    const body = `d="$HOME/.local/share/cursor-agent/versions/2026.11.30"; mkdir -p "$d"; echo lib > "$d/lib.txt"; printf '#!/bin/sh\\necho cursor\\n' > "$d/cursor-agent"; chmod 755 "$d/cursor-agent"; ln -sfn "$d/cursor-agent" "$HOME/.local/bin/agent"`;
    const row = installed({ ...of("cursor"), script: { url: "", binary: ".local/bin/agent", folder: true } }, body);
    expect(existsSync(join(root, "opt", "cursor", "lib.txt"))).toBe(true);
    expect(run(scriptUninstall(row)).status).toBe(0);
    expect([join(root, "bin", "cursor-agent"), join(root, "opt", "cursor"), join(home, ".local", "bin", "agent"), join(home, ".local", "share", "cursor-agent", "versions", "2026.11.30")].filter(there)).toEqual([]);
    expect(kept.filter(existsSync)).toEqual(kept);
  });

  test("a folder kind whose file stands in ~/.local/bin itself: the file goes, never that folder", () => {
    const kept = bystanders();
    const row = installed({ ...of("cursor"), script: { url: "", binary: ".local/bin/agent", folder: true } }, `printf '#!/bin/sh\\necho cursor\\n' > "$HOME/.local/bin/agent"; chmod 755 "$HOME/.local/bin/agent"`);
    expect(run(scriptUninstall(row)).status).toBe(0);
    expect(there(join(home, ".local", "bin", "agent"))).toBe(false);
    expect(kept.filter(existsSync)).toEqual(kept);
  });

  test("a link in HOME that names a file outside it: the link goes, the file outside is not touched", () => {
    const outside = join(root, "outside-agy");
    const row = installed({ ...of("antigravity"), script: { url: "", binary: ".local/bin/agy" } }, `mkdir -p "$HOME/.local/bin"; printf '#!/bin/sh\\necho agy\\n' > "${outside}"; chmod 755 "${outside}"; ln -sfn "${outside}" "$HOME/.local/bin/agy"`);
    expect(run(scriptUninstall(row)).status).toBe(0);
    expect(there(join(home, ".local", "bin", "agy"))).toBe(false);
    expect(existsSync(outside)).toBe(true);
  });

  test("a file under HOME that is not the one Nouride copied is left where it is: only Nouride's own copy goes", () => {
    const row = installed({ ...of("antigravity"), script: { url: "", binary: ".local/bin/agy" } }, `mkdir -p "$HOME/.local/bin"; printf '#!/bin/sh\\necho agy 1\\n' > "$HOME/.local/bin/agy"; chmod 755 "$HOME/.local/bin/agy"`);
    // Something else wrote that name since: another program, or a copy whoever runs the server put there.
    writeFileSync(join(home, ".local", "bin", "agy"), "#!/bin/sh\necho someone else's\n");
    expect(run(scriptUninstall(row)).status).toBe(0);
    expect([there(join(root, "bin", "agy")), there(join(root, "opt", "antigravity")), existsSync(join(home, ".local", "bin", "agy"))]).toEqual([false, false, true]);
  });

  /** Cursor's and Grok's installers as they were seen on a real install: each links its CLI as `agent` in `~/.local/bin`. */
  const CURSOR = `d="$HOME/.local/share/cursor-agent/versions/2026.11.22"; mkdir -p "$d" "$HOME/.local/bin"; printf '#!/bin/sh\\necho cursor\\n' > "$d/cursor-agent"; chmod 755 "$d/cursor-agent"; ln -sfn "$d/cursor-agent" "$HOME/.local/bin/agent"; ln -sfn "$d/cursor-agent" "$HOME/.local/bin/cursor-agent"`;
  const GROK = `mkdir -p "$HOME/.grok/bin" "$HOME/.grok/docs" "$HOME/.local/bin" "$HOME/.config/fish/completions"; printf '#!/bin/sh\\necho grok\\n' > "$HOME/.grok/bin/grok-linux-x86_64"; chmod 755 "$HOME/.grok/bin/grok-linux-x86_64"; ln -sfn grok-linux-x86_64 "$HOME/.grok/bin/grok"; ln -sfn grok-linux-x86_64 "$HOME/.grok/bin/agent"; echo guide > "$HOME/.grok/docs/guide.md"; echo x > "$HOME/.grok/config.toml"; echo c > "$HOME/.config/fish/completions/grok.fish"; ln -sfn "$HOME/.grok/bin/grok" "$HOME/.local/bin/grok"; ln -sfn "$HOME/.grok/bin/agent" "$HOME/.local/bin/agent"`;
  const cursorRow = () => ({ ...of("cursor"), script: { ...of("cursor").script!, url: "" } });
  const grokRow = () => ({ ...of("grok"), script: { ...of("grok").script!, url: "" } });
  const says = (path: string) => spawnSync(path, [], { encoding: "utf8" }).stdout.trim();

  test("one name, two makers: Cursor taken off after Grok was installed leaves `agent` Grok's, and nothing of Grok's is touched", () => {
    const cursor = installed(cursorRow(), CURSOR);
    installed(grokRow(), GROK);
    // Grok's installer was the last to link `agent`: Cursor's own name there now leads into Grok's folder.
    expect(says(join(home, ".local", "bin", "agent"))).toBe("grok");
    expect(run(scriptUninstall(cursor)).status).toBe(0);
    expect([join(root, "bin", "cursor-agent"), join(root, "opt", "cursor"), join(home, ".local", "bin", "cursor-agent"), join(home, ".local", "share", "cursor-agent")].filter(there)).toEqual([]);
    expect([says(join(home, ".local", "bin", "agent")), says(join(home, ".local", "bin", "grok")), says(join(root, "bin", "grok")), existsSync(join(home, ".grok", "docs", "guide.md"))]).toEqual(["grok", "grok", "grok", true]);
  });

  test("and the other way: Grok taken off after Cursor was installed leaves `agent` Cursor's, and Cursor runs", () => {
    const grok = installed(grokRow(), GROK);
    installed(cursorRow(), CURSOR);
    expect(says(join(home, ".local", "bin", "agent"))).toBe("cursor");
    expect(run(scriptUninstall(grok)).status).toBe(0);
    expect([join(root, "bin", "grok"), join(root, "opt", "grok"), join(home, ".grok"), join(home, ".local", "bin", "grok"), join(home, ".config", "fish", "completions", "grok.fish")].filter(there)).toEqual([]);
    expect([says(join(home, ".local", "bin", "agent")), says(join(home, ".local", "bin", "cursor-agent")), says(join(root, "bin", "cursor-agent"))]).toEqual(["cursor", "cursor", "cursor"]);
  });

  test("Grok alone: its folder, both its links and its completion go", () => {
    const kept = bystanders();
    const grok = installed(grokRow(), GROK);
    expect(run(scriptUninstall(grok)).status).toBe(0);
    expect([join(root, "bin", "grok"), join(root, "opt", "grok"), join(home, ".grok"), join(home, ".local", "bin", "grok"), join(home, ".local", "bin", "agent"), join(home, ".config", "fish", "completions", "grok.fish")].filter(there)).toEqual([]);
    expect(kept.filter(existsSync)).toEqual(kept);
  });

  test("what else the maker's installer leaves goes too: a second name it links the CLI by, the folder its versions are kept in (Cursor, as seen on a real install)", () => {
    const kept = bystanders();
    const body = `d="$HOME/.local/share/cursor-agent/versions/2026.11.22"; mkdir -p "$d"; printf '#!/bin/sh\\necho cursor\\n' > "$d/cursor-agent"; chmod 755 "$d/cursor-agent"; ln -sfn "$d/cursor-agent" "$HOME/.local/bin/agent"; ln -sfn "$d/cursor-agent" "$HOME/.local/bin/cursor-agent"`;
    const row = installed({ ...of("cursor"), script: { ...of("cursor").script!, url: "" } }, body);
    expect(run(scriptUninstall(row)).status).toBe(0);
    // The second link pointed at nothing once the version was gone, and the folder of versions stood empty.
    expect([join(home, ".local", "bin", "agent"), join(home, ".local", "bin", "cursor-agent"), join(home, ".local", "share", "cursor-agent"), join(root, "opt", "cursor"), join(root, "bin", "cursor-agent")].filter(there)).toEqual([]);
    expect(kept.filter(existsSync)).toEqual(kept);
  });

  test("a path that climbs out of HOME, or is not under it, is never taken, whatever a row says", () => {
    const outside = join(root, "outside.txt");
    writeFileSync(outside, "not the installer's");
    mkdirSync(join(home, "kept"));
    writeFileSync(join(home, "kept", "file"), "x");
    const row = { ...of("antigravity"), script: { url: "", binary: ".local/bin/agy", leaves: ["../outside.txt", outside, "kept/../../outside.txt", "..", ""] } };
    expect(run(scriptUninstall(row)).status).toBe(0);
    expect([existsSync(outside), existsSync(join(home, "kept", "file")), existsSync(home)]).toEqual([true, true, true]);
  });

  test("what each built-in row says its installer leaves is a path of its own under HOME, never a folder others share", () => {
    const shared = new Set([".local", ".local/bin", ".local/share", ".local/lib", ".cache", ".config", ".bashrc", ".profile"]);
    const scripted = BUILT_IN_CLIS.filter((row) => row.script);
    expect(scripted.map((row) => [row.id, row.script!.leaves])).toEqual([
      ["antigravity", [".cache/antigravity"]],
      ["grok", [".local/bin/grok", ".local/bin/agent", ".grok", ".config/fish/completions/grok.fish"]],
    ]);
    for (const row of scripted) for (const path of row.script!.leaves ?? []) expect({ row: row.id, path, ok: path !== "" && !path.startsWith("/") && !path.split("/").includes("..") && !shared.has(path) }).toEqual({ row: row.id, path, ok: true });
  });

  test("nothing there to take off: it ends well, having removed nothing", () => {
    const kept = bystanders();
    expect(run(scriptUninstall({ ...of("grok"), script: { url: "", binary: ".grok/bin/grok" } })).status).toBe(0);
    expect(kept.filter(existsSync)).toEqual(kept);
  });

  test("the row's words reach the script as arguments, never as its text, and a shell reads it", () => {
    const words = scriptUninstall({ ...of("antigravity"), script: { url: "https://x/$(id)", binary: ".local/bin/$(id)" } });
    expect(words.slice(0, 2)).toEqual(["bash", "-c"]);
    expect(words[2]).not.toContain("$(id)");
    expect(words.slice(3)).toEqual(["uninstall", ".local/bin/$(id)", "antigravity", "file", "agy"]);
    // And what the row says its installer leaves, after them.
    expect(scriptUninstall(of("cursor") as Scripted).slice(4)).toEqual([".local/bin/agent", "cursor", "folder", "cursor-agent", ".local/bin/cursor-agent", ".local/share/cursor-agent"]);
    const path = join(root, "check.sh");
    writeFileSync(path, words[2]!);
    expect(spawnSync("bash", ["-n", path]).status).toBe(0);
  });
});

describe("`nouride agents uninstall`, following the daemon's job", () => {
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

  const job = (over: Partial<CliJobView>): CliJobView => ({ cli: "codex", action: "uninstall", phase: "waiting", changed: true, output: [], lines: 0, startedAt: 0, ...over });

  function daemon(reads: CliJobView[], agents: string[] = ["Kuro", "Nox"], accounts = true) {
    const posted: string[] = [];
    const account = (name: string, on: string[]) => ({ name, signedIn: true, agents: on.map((agent) => ({ id: agent.toLowerCase(), name: agent, signedIn: true })) });
    const client = {
      get: async (path: string) =>
        path.endsWith("/job")
          ? { job: reads.shift() ?? null }
          : path === "/cli-accounts"
            ? { clis: [{ id: "codex", name: "Codex", installed: true, install: "", shared: false, canLogin: true, accounts: accounts ? [account("team", agents.slice(0, 1)), account("own", agents.slice(1))] : [] }] }
            : { room: { enough: true, bytes: 0, needs: 0 }, clis: [{ id: "codex", name: "Codex", command: "codex-acp", install: "", login: true, installed: true }] },
      post: async (path: string) => (posted.push(path), { job: reads.shift() ?? null }),
    } as unknown as Client;
    return { client, posted };
  }
  const pause = async () => {};

  test("asks the daemon to take it off, prints how it goes, says the accounts are kept and names the agents that cannot answer", async () => {
    const { client, posted } = daemon([job({}), job({ phase: "removing", output: ["removed 12 packages"], lines: 1 }), job({ phase: "checking", output: ["removed 12 packages"], lines: 1 }), job({ phase: "done", output: ["removed 12 packages"], lines: 1 })]);
    await uninstallCli(client, ["codex"], pause);
    expect(posted).toEqual(["/external-clis/codex/uninstall"]);
    expect(lines).toEqual([
      "waiting until no turn runs in Codex; no new one starts in it meanwhile",
      "removing Codex from this server",
      "removed 12 packages",
      "checking that Codex is gone",
      "✓ Codex is uninstalled. Its accounts are kept as they were, sign-ins included, for when it is installed again.",
      "Kuro, Nox cannot answer until then: nouride agents install codex",
    ]);
  });

  test("with no agent on it, no agent is named; with no account either, nothing is said of accounts", async () => {
    const { client } = daemon([job({ phase: "done" })], []);
    await uninstallCli(client, ["codex"], pause);
    expect(lines).toEqual(["✓ Codex is uninstalled. Its accounts are kept as they were, sign-ins included, for when it is installed again."]);
    lines = [];
    await uninstallCli(daemon([job({ phase: "done" })], [], false).client, ["codex"], pause);
    expect(lines).toEqual(["✓ Codex is uninstalled."]);
  });

  test("a failed uninstall exits 1 with the daemon's reason; a CLI it does not know is a usage error, and nothing is asked", async () => {
    const { client, posted } = daemon([job({ phase: "failed", problem: "removing Codex did not finish (exit 1)" })]);
    await expect(uninstallCli(client, ["codex"], pause)).rejects.toThrow("exit 1");
    expect(lines.join("\n")).toContain("removing Codex did not finish (exit 1)");
    await expect(uninstallCli(client, ["vim"], pause)).rejects.toThrow("exit 2");
    expect(posted).toEqual(["/external-clis/codex/uninstall"]);
  });
});
