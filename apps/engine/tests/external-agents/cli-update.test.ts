/**
 * A coding CLI updated, and the way back (0.8.24, v0.8.24 item 3): `nouride agents update <cli>` holds the CLI, waits
 * until no turn runs in it, installs through the shared tools folder, then has the daemon start it again and check the
 * new version's handshake — in that order. A failed check leaves only that CLI's agents unavailable, naming the version
 * before, which is offered back; a version is held to the same handshake whenever it first starts, with no prompt spent.
 */

import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { BUILT_IN_CLIS, handshakeProblem, modeIn, modesOf } from "@nouride/acp";
import type { LoadedAgent } from "@nouride/shared";
import type { Client } from "@nouride/cli-kit";
import type { CliJobView } from "@nouride/wire";
import { updateCli } from "../../../cli/src/commands/agents-update.ts";
import { CliUpdates, type UpdateHost } from "@/modules/external-agents/cli-update.ts";
import type { CliConnection } from "@/modules/external-agents/connection.ts";
import { plain } from "../cli-harness.ts";

const CLAUDE = BUILT_IN_CLIS.find((row) => row.id === "claude-code")!;
const STEERS = { _meta: { steering: { supported: true } } };
const MODES = ["default", "acceptEdits", "bypassPermissions", "plan"];

describe("a new version's handshake, read for what Nouride uses", () => {
  test("steering and the presets' modes there: nothing lacking", () => {
    expect(handshakeProblem(CLAUDE, STEERS, MODES)).toBeNull();
  });

  test("steering gone, or a preset's mode gone: said by what is gone", () => {
    expect(handshakeProblem(CLAUDE, {}, MODES)).toBe("it no longer offers steering, which a message sent while it works goes through");
    expect(handshakeProblem(CLAUDE, STEERS, ["default", "plan"])).toBe("its sessions no longer offer the modes Nouride's presets set (bypassPermissions, acceptEdits)");
  });

  test("a preset that names several modes is held where a session offers one of them, and set to the first it offers", () => {
    // Issue #48: Antigravity's sessions offer `auto` on one install and not on another, of the same versions. The row
    // named the one mode, and where it was not offered the check failed and every agent on it was unavailable.
    const AGY = BUILT_IN_CLIS.find((row) => row.id === "antigravity")!;
    const here = ["default", "accept-edits", "auto"];
    const there = ["default", "accept-edits", "plan"];
    expect(handshakeProblem(AGY, {}, here)).toBeNull();
    expect(handshakeProblem(AGY, {}, there)).toBeNull();
    expect(modeIn(modesOf(AGY, "folder"), here)).toBe("auto");
    expect(modeIn(modesOf(AGY, "folder"), there)).toBe("accept-edits");
    expect(modeIn(modesOf(AGY, "risky"), there)).toBe("accept-edits");
    expect(modeIn(modesOf(AGY, "all"), there)).toBe("default");
    // None of a preset's modes offered: still said, by every one it could have been.
    expect(handshakeProblem(AGY, {}, ["default", "plan"])).toBe("its sessions no longer offer the modes Nouride's presets set (auto or accept-edits, accept-edits)");
    // A session that did not say what it offers, or offers none of them, is asked for the first, as it always was.
    expect(modeIn(modesOf(AGY, "folder"), undefined)).toBe("auto");
    expect(modeIn(modesOf(AGY, "folder"), ["plan"])).toBe("auto");
    expect(modeIn(modesOf({}, "folder"), here)).toBeUndefined();
  });

  test("where the host refuses its own sandbox, Free in its folder is accept-edits, not auto, whose commands run in it", () => {
    // Read in real runs on the box's unit: in `auto` a command failed at agy's own start and ran again outside the
    // sandbox; in `accept-edits` and `default` its tool has no `BypassSandbox` and the command ran at once.
    const AGY = BUILT_IN_CLIS.find((row) => row.id === "antigravity")!;
    const here = ["default", "accept-edits", "auto", "plan"];
    expect(AGY.ownSandboxModes).toEqual(["auto"]);
    expect(modeIn(modesOf(AGY, "folder", true), here)).toBe("accept-edits");
    expect(modeIn(modesOf(AGY, "risky", true), here)).toBe("accept-edits");
    expect(modeIn(modesOf(AGY, "all", true), here)).toBe("default");
    expect(modeIn(modesOf(AGY, "folder", false), here)).toBe("auto");
    // A preset with no mode outside the sandbox keeps its own: the CLI then says what it makes of it.
    expect(modesOf({ modes: { folder: "auto" }, ownSandboxModes: ["auto"] }, "folder", true)).toEqual(["auto"]);
  });

  test("signed out its modes are no verdict, and a person's own CLI is held only to what its row says", () => {
    expect(handshakeProblem(CLAUDE, STEERS, null)).toBeNull();
    expect(handshakeProblem({}, {}, [])).toBeNull();
  });

  test("the built-in CLIs whose handshake offers steering rely on it, and their own updaters stay off", () => {
    // Antigravity, tried, offers none (its handshake on the live box, 1.5.18); an experimental one is driven without it
    // until a run shows it offers it.
    expect(BUILT_IN_CLIS.filter((one) => one.steering).map((row) => row.id)).toEqual(["claude-code", "codex"]);
    expect(CLAUDE.env?.DISABLE_AUTOUPDATER).toBe("1");
    expect(BUILT_IN_CLIS.find((row) => row.id === "codex")!.profileFiles?.["config.toml"]).toContain("check_for_update_on_startup = false");
  });

  test("the ones their makers' scripts install keep their own updaters off too, for every command they are started with", () => {
    const of = (id: string) => BUILT_IN_CLIS.find((row) => row.id === id)!;
    expect(of("antigravity").env?.AGY_CLI_DISABLE_AUTO_UPDATE).toBe("true");
    const grok = of("grok");
    expect({ acp: grok.args[0], version: grok.versionArgs[0], login: grok.login?.[0] }).toEqual({ acp: "--no-auto-update", version: "--no-auto-update", login: "--no-auto-update" });
    // Every built-in row says how it keeps its updater off: none is left to update itself under an agent.
    expect(BUILT_IN_CLIS.map((row) => row.id).sort()).toEqual(["antigravity", "claude-code", "codex", "grok"]);
  });
});

/** A CLI running for an agent, as the update sees it. */
const running = (cli: string, busy = false) => ({ row: { id: cli }, busy, held: false }) as unknown as CliConnection;
const agent = (id: string, cli: string) => ({ config: { id, external: { cli } } }) as unknown as LoadedAgent;

function host(entries: [string, CliConnection][], connect: (agent: LoadedAgent) => Promise<CliConnection>) {
  const stopped: string[] = [];
  const reasons = new Map<string, string>();
  const live = new Map(entries);
  const h: UpdateHost = {
    forgetScan: () => void stopped.push("scan forgotten"),
    runningEntries: () => [...live],
    startingOf: () => 0,
    occupied: (cli) => cli.busy,
    stopAgent: async (id) => void (stopped.push(id), live.delete(id)),
    connection: connect,
    setUnavailable: (id, reason) => void (reason ? reasons.set(id, reason) : reasons.delete(id)),
    versions: { load: () => ({ "claude-code": "0.95.0" }), save: () => {} },
  };
  return { h, stopped, reasons, live };
}

describe("the update, held, installed, checked", () => {
  test("held while a turn runs: no new turn starts in it, and nothing is stopped until none runs", async () => {
    const busy = running("claude-code", true);
    const box = host([["nix", busy], ["kuro", running("codex")]], async () => busy);
    const updates = new CliUpdates(box.h);
    expect(await updates.hold("claude-code")).toBe(1);
    expect(updates.heldFor(CLAUDE)).toBe("Claude Code is being updated: its agents answer again once that is done, in a minute or two");
    expect(updates.heldFor(BUILT_IN_CLIS.find((row) => row.id === "codex")!)).toBeNull();
    expect(box.stopped).toEqual([]);
    (busy as { busy: boolean }).busy = false;
    expect(await updates.hold("claude-code")).toBe(0);
    // Only that CLI's: Codex's agent goes on.
    expect(box.stopped).toEqual(["nix"]);
    updates.release("claude-code");
    expect(updates.heldFor(CLAUDE)).toBeNull();
  });

  test("held for an uninstall, a turn refused meanwhile is not told its agents answer again", async () => {
    const box = host([["nix", running("claude-code")]], async () => running("claude-code"));
    const updates = new CliUpdates(box.h);
    expect(await updates.hold("claude-code", true)).toBe(0);
    expect(updates.heldFor(CLAUDE)).toBe("Claude Code is being uninstalled from this server: its agents cannot answer until it is installed again");
    expect(box.stopped).toEqual(["nix"]);
    updates.release("claude-code");
    expect(updates.heldFor(CLAUDE)).toBeNull();
  });

  test("a hold whose command never came back expires: its agents answer again, and a live one does not (live box, 2026-11-08)", async () => {
    let now = 0;
    const box = host([], async () => running("claude-code"));
    const updates = new CliUpdates(box.h, () => now);
    await updates.hold("claude-code");
    // Asked again every two seconds while a turn runs: the first hold's time counts.
    now = 20 * 60_000;
    await updates.hold("claude-code");
    expect(updates.heldFor(CLAUDE)).not.toBeNull();
    now = 30 * 60_000 + 1;
    expect(updates.heldFor(CLAUDE)).toBeNull();
    // And it stays let go.
    now = 0;
    expect(updates.heldFor(CLAUDE)).toBeNull();
  });

  test("checked: released, started again for its first agent, and a reason the version before left goes", async () => {
    const started: string[] = [];
    const box = host([], async (one) => (started.push(one.config.id), { info: { agentInfo: { version: "0.100.0" } } }) as unknown as CliConnection);
    box.reasons.set("nix", "an old reason");
    const updates = new CliUpdates(box.h);
    await updates.hold("claude-code");
    const checked = await updates.check("claude-code", [agent("nix", "claude-code"), agent("nox", "claude-code"), agent("kuro", "codex")]);
    expect(checked).toEqual({ cli: "claude-code", passed: true, version: "0.100.0", before: "0.95.0" });
    expect(started).toEqual(["nix"]);
    // The scan kept for a minute said the version before: the Models page read it after an update.
    expect(box.stopped).toEqual(["scan forgotten"]);
    expect(updates.heldFor(CLAUDE)).toBeNull();
    expect([...box.reasons]).toEqual([]);
  });

  test("a failed check leaves that CLI's agents unavailable, and only those", async () => {
    const box = host([], async () => {
      throw new Error("Claude Code 0.101.0 did not pass Nouride's check: it no longer offers steering");
    });
    box.reasons.set("kuro", "Codex is not signed in");
    const checked = await new CliUpdates(box.h).check("claude-code", [agent("nix", "claude-code"), agent("nox", "claude-code"), agent("kuro", "codex")]);
    expect(checked).toMatchObject({ cli: "claude-code", passed: false, before: "0.95.0" });
    expect([...box.reasons.keys()].sort()).toEqual(["kuro", "nix", "nox"]);
    expect(box.reasons.get("nix")).toContain("did not pass Nouride's check");
    expect(box.reasons.get("kuro")).toBe("Codex is not signed in");
  });

  test("a version that fails its handshake when it first starts names the version to go back to, and offers it", async () => {
    const box = host([], async () => running("claude-code"));
    const updates = new CliUpdates(box.h);
    const connection = {
      info: { agentInfo: { version: "0.101.0" }, _meta: {} },
      launch: { cwd: "/srv/agents/nix" },
      probe: async () => ({ sessionId: "s1", modes: { currentModeId: "default", availableModes: MODES.map((id) => ({ id, name: id })) } }),
    } as unknown as CliConnection;
    expect(await updates.checkVersion(CLAUDE, connection)).toBe(
      "Claude Code 0.101.0 did not pass Nouride's check: it no longer offers steering, which a message sent while it works goes through. Go back to 0.95.0 (`nouride agents update claude-code 0.95.0`), or update Nouride",
    );
    expect(updates.wayBack("claude-code")).toBe("0.95.0");
    expect(updates.wayBack("codex")).toBeNull();
  });

  test("a version that passes for the first time hands on the session it was checked with, once", async () => {
    // What agents were offered on the version before is not this one's: the lists named Fable 5.1 on a CLI with 5.2.
    const seen: unknown[] = [];
    const saved: Record<string, string>[] = [];
    let recorded: Record<string, string> = { "claude-code": "0.95.0" };
    const box = host([], async () => running("claude-code"));
    const updates = new CliUpdates({ ...box.h, versions: { load: () => recorded, save: (next) => void (saved.push(next), (recorded = next)) }, newVersion: (cli, agentId, opened) => void seen.push([cli, agentId, opened.sessionId]) });
    const opened = { sessionId: "s-new", modes: { currentModeId: "default", availableModes: MODES.map((id) => ({ id, name: id })) } };
    const connection = { agentId: "nix", info: { agentInfo: { version: "0.107.0" }, _meta: { steering: { supported: true } } }, launch: { cwd: "/srv/agents/nix" }, probe: async () => opened } as unknown as CliConnection;
    expect(await updates.checkVersion(CLAUDE, connection)).toBeNull();
    expect(saved).toEqual([{ "claude-code": "0.107.0" }]);
    expect(seen).toEqual([["claude-code", "nix", "s-new"]]);
    // The same version starting again, for another agent: checked already, nothing probed and nothing handed on.
    expect(await updates.checkVersion(CLAUDE, { ...connection, agentId: "nox", probe: async () => { throw new Error("not probed twice"); } } as unknown as CliConnection)).toBeNull();
    expect(seen).toHaveLength(1);
  });

  test("a version that fails its check hands nothing on: the lists of the version before stay", async () => {
    const seen: unknown[] = [];
    const box = host([], async () => running("claude-code"));
    const updates = new CliUpdates({ ...box.h, newVersion: () => void seen.push("handed on") });
    const connection = { agentId: "nix", info: { agentInfo: { version: "0.101.0" }, _meta: {} }, launch: { cwd: "/srv/agents/nix" }, probe: async () => ({ sessionId: "s1", modes: { currentModeId: "default", availableModes: MODES.map((id) => ({ id, name: id })) } }) } as unknown as CliConnection;
    expect(await updates.checkVersion(CLAUDE, connection)).toContain("did not pass Nouride's check");
    expect(seen).toEqual([]);
  });
});

describe("`nouride agents update`, following the daemon's job", () => {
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

  const SCANNED = { id: "claude-code", name: "Claude Code", command: "claude-agent-acp", install: "", login: true, installed: true, version: "0.95.0", package: "@agentclientprotocol/claude-agent-acp" };
  const job = (over: Partial<CliJobView>): CliJobView => ({ cli: "claude-code", action: "update", phase: "waiting", to: "0.100.0", from: "0.95.0", changed: true, output: [], lines: 0, startedAt: 0, ...over });

  /** A daemon whose job reads as `reads` say, one per poll; every request written down in order. */
  function daemon(reads: CliJobView[], after: Record<string, unknown> = {}) {
    const order: string[] = [];
    const client = {
      get: async (path: string) => {
        order.push(`get ${path}`);
        if (path.endsWith("/job")) return { job: reads.shift() ?? null };
        return { room: { enough: true, bytes: 0, needs: 0 }, clis: [order.some((step) => step.startsWith("post")) && reads.length === 0 ? { ...SCANNED, ...after } : SCANNED] };
      },
      post: async (path: string, body?: unknown) => (order.push(`post ${path} ${JSON.stringify(body ?? null)}`), { job: reads.shift() ?? null }),
    } as unknown as Client;
    return { client, order };
  }
  const pause = async () => {};

  test("starts the daemon's update and prints its steps and the installer's lines once each, as they come", async () => {
    const { client, order } = daemon([
      job({ phase: "waiting" }),
      job({ phase: "waiting" }),
      job({ phase: "installing", output: ["added 3 packages"], lines: 1 }),
      job({ phase: "installing", output: ["added 3 packages", "in 2s"], lines: 2 }),
      job({ phase: "done", output: ["added 3 packages", "in 2s"], lines: 2, version: "0.100.0" }),
    ], { version: "0.100.0" });
    await updateCli(client, ["claude-code"], pause);
    expect(order).toEqual([
      "get /external-clis?fresh=1",
      'post /external-clis/claude-code/update {}',
      "get /external-clis/claude-code/job",
      "get /external-clis/claude-code/job",
      "get /external-clis/claude-code/job",
      "get /external-clis/claude-code/job",
      "get /external-clis?fresh=1",
    ]);
    expect(lines).toEqual([
      "waiting until no turn runs in Claude Code; no new one starts in it meanwhile",
      "installing Claude Code 0.100.0",
      "added 3 packages",
      "in 2s",
      "✓ Claude Code is updated to @agentclientprotocol/claude-agent-acp 0.100.0, from 0.95.0. Its handshake has what Nouride uses",
    ]);
  });

  test("its last line names the CLI's own version and its connector's, before and after", async () => {
    // "Claude Code is at 0.107.0" was the connector's number under the CLI's name (seen on a live box).
    const parts = (own: string, connector: string) => [
      { kind: "cli", name: "Claude Code", package: "@anthropic-ai/claude-agent-sdk", version: own },
      { kind: "connector", name: "@agentclientprotocol/claude-agent-acp", package: "@agentclientprotocol/claude-agent-acp", version: connector },
    ];
    const { client } = daemon([job({ phase: "done" })], { version: "0.100.0", parts: parts("2.1.323", "0.100.0") });
    Object.assign(SCANNED, { parts: parts("2.1.316", "0.95.0") });
    try {
      await updateCli(client, ["claude-code"], pause);
    } finally {
      delete (SCANNED as { parts?: unknown }).parts;
    }
    expect(lines.join("\n")).toContain("Claude Code is updated to Claude Code 2.1.323, in claude-agent-acp 0.100.0, from Claude Code 2.1.316, in claude-agent-acp 0.95.0. Its handshake has what Nouride uses");
  });

  test("the version named is sent; at that version already, it says so and prints no steps", async () => {
    const { client, order } = daemon([job({ phase: "done", changed: false, to: "0.95.1" })]);
    await updateCli(client, ["claude-code", "0.95.1"], pause);
    expect(order).toEqual(["get /external-clis?fresh=1", 'post /external-clis/claude-code/update {"version":"0.95.1"}']);
    expect(lines).toEqual(["✓ Claude Code is at 0.95.1 already"]);
  });

  test("a failed check exits 1 and names the version to go back to", async () => {
    const { client } = daemon([job({ phase: "failed", problem: "Claude Code 0.100.0 did not pass Nouride's check: it no longer offers steering", wayBack: "0.95.0" })]);
    await expect(updateCli(client, ["claude-code"], pause)).rejects.toThrow("exit 1");
    expect(lines).toContain("  Go back: nouride agents update claude-code 0.95.0");
  });

  test("a daemon that forgot the job (it restarted) fails, rather than waiting for ever", async () => {
    const { client } = daemon([job({ phase: "installing" })]);
    await expect(updateCli(client, ["claude-code"], pause)).rejects.toThrow("exit 1");
    expect(lines.join("\n")).toContain("the daemon no longer knows this Claude Code job");
  });

  test("a CLI it does not know, or none named: a usage error, nothing started", async () => {
    const { client, order } = daemon([]);
    await expect(updateCli(client, ["vim"], pause)).rejects.toThrow("exit 2");
    await expect(updateCli(client, [], pause)).rejects.toThrow("exit 2");
    expect(order.some((step) => step.startsWith("post"))).toBe(false);
  });
});
