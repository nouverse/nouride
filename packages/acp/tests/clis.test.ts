/**
 * The built-in coding CLIs, held to one pattern: each one file of `src/clis/` named by its id and exporting its row,
 * every file listed, and every row of the shape a CLI needs to be started, signed in on a box with no browser, and
 * either tried (a package and the versions it ran) or said to be experimental. A new CLI that skips a step fails here,
 * not on a person's box.
 */

import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { BUILT_IN_CLIS, cliStanding, sandboxSaid, sessionMeta } from "../src/index.ts";

const FOLDER = new URL("../src/clis/", import.meta.url).pathname;
/** The shape, the list, and what the rows' parses share: every other file is one CLI's. */
const SHAPE_FILES = new Set(["row.ts", "index.ts", "read.ts"]);

describe("the built-in coding CLIs", () => {
  test("are one file each, named by the row's id, and every file of the folder is listed", async () => {
    const files = readdirSync(FOLDER).filter((name) => name.endsWith(".ts") && !SHAPE_FILES.has(name));
    expect(files.map((name) => name.slice(0, -3)).sort()).toEqual(BUILT_IN_CLIS.map((row) => row.id).sort());
    for (const file of files) {
      // One row each, beside the parses of its answers.
      const rows = Object.values((await import(`${FOLDER}${file}`)) as Record<string, unknown>).filter((value) => typeof value === "object" && value !== null && "command" in value);
      expect(rows).toHaveLength(1);
      expect(BUILT_IN_CLIS).toContain(rows[0] as (typeof BUILT_IN_CLIS)[number]);
    }
  });

  test("each says how it is started, installed, versioned, instructed and signed in on a box with no browser", () => {
    expect(new Set(BUILT_IN_CLIS.map((row) => row.id)).size).toBe(BUILT_IN_CLIS.length);
    for (const row of BUILT_IN_CLIS) {
      expect(row.id).toMatch(/^[a-z][a-z0-9-]*$/);
      expect([row.id, row.name.length > 0, (row.maker ?? "").length > 0]).toEqual([row.id, true, true]);
      expect(row.command.length).toBeGreaterThan(0);
      expect(Array.isArray(row.args)).toBe(true);
      expect(row.install.length).toBeGreaterThan(0);
      expect(row.versionArgs.length).toBeGreaterThan(0);
      expect(row.instructionFile.length).toBeGreaterThan(0);
      expect({ id: row.id, signsIn: Boolean(row.sharedLogin ?? row.login?.length) }).toEqual({ id: row.id, signsIn: true });
      for (const mode of Object.values(row.modes ?? {})) expect(mode.length).toBeGreaterThan(0);
    }
  });

  test("the one whose handshake names no MCP transport takes Nouride's server on its row's word", () => {
    // Antigravity's `initialize` answer has no `mcpCapabilities`, and it reaches a server given over HTTP all the same.
    expect(BUILT_IN_CLIS.filter((row) => row.mcpHttp).map((row) => row.id)).toEqual(["antigravity"]);
  });

  test("one that names its own web tools names each tool once, by its bare name; the others are read by the protocol's kind alone", () => {
    // A name here marks a turn as having read outside content: one nobody saw the CLI use is not written down.
    expect(Object.fromEntries(BUILT_IN_CLIS.filter((row) => row.fetches).map((row) => [row.id, row.fetches]))).toEqual({ antigravity: ["search_web"], "claude-code": ["WebFetch", "WebSearch"], codex: ["search"] });
    for (const row of BUILT_IN_CLIS) {
      const names = (row.fetches ?? []).map((name) => name.toLowerCase());
      expect([row.id, new Set(names).size]).toEqual([row.id, names.length]);
      for (const name of row.fetches ?? []) expect(name).toMatch(/^[A-Za-z][\w.-]*$/);
    }
  });

  /**
   * Seen on real runs in the dev sandbox: Claude Code in `bypassPermissions`, which asks nothing by itself, asked for a
   * command under one of these rules and ran every other.
   */
  test("Claude Code is told to ask about the other agents' folders, by its own rules, beside what its connector is asked for", () => {
    const claude = BUILT_IN_CLIS.find((row) => row.id === "claude-code")!;
    const meta = sessionMeta(claude, { all: "/w/.nouride/workspace/private", names: ["fina", "nova"] });
    const about = (name: string) => [`Bash(*workspace/private/${name}*)`, `Bash(*../${name}*)`, `Read(//w/.nouride/workspace/private/${name}/**)`, `Edit(//w/.nouride/workspace/private/${name}/**)`];
    const all = ["Bash(*workspace/private)", "Bash(*workspace/private/)", "Bash(*workspace/private *)", "Bash(*workspace/private/ *)"];
    expect(meta).toEqual({ claudeCode: { ...(claude.background!.meta.claudeCode as object), options: { settings: { permissions: { ask: [...about("fina"), ...about("nova"), ...all] } } } } });
    // Told of none, it is asked for what it was; a CLI with no such rule is told of none.
    expect(sessionMeta(claude)).toEqual(claude.background!.meta);
    expect(sessionMeta({}, { all: "/w/private", names: ["fina"] })).toBeUndefined();
  });

  test("Claude Code's connector is asked for one message of its CLI's own, and it is read: every helper at work in a session's background, a command left there not one", () => {
    const claude = BUILT_IN_CLIS.find((row) => row.id === "claude-code")!;
    expect(claude.background!.meta).toEqual({ claudeCode: { emitRawSDKMessages: [{ type: "system", subtype: "background_tasks_changed" }] } });
    const read = claude.background!.read;
    const said = (tasks: unknown) => ({ sessionId: "8b88351c", message: { type: "system", subtype: "background_tasks_changed", tasks } });
    // As claude-agent-acp sent it on a real run: a helper started with the Agent tool, left in the background.
    expect(read("_claude/sdkMessage", said([{ task_id: "a5b323d499550cfa9", run_id: "0mxxldk1f-ae7e50f7", task_type: "local_agent", subagent_type: "general-purpose", description: "Third count" }]))).toEqual({
      sessionId: "8b88351c",
      helpers: [{ id: "a5b323d499550cfa9", title: "Third count" }],
    });
    // A command left there is a process under the CLI, seen as one: no helper. A helper started with no description has a row all the same.
    expect(read("_claude/sdkMessage", said([{ task_id: "b1", task_type: "local_bash", description: "sleep 40", parent_task_id: "a5b323d499550cfa9" }, { task_id: "a2", task_type: "local_agent" }]))).toEqual({ sessionId: "8b88351c", helpers: [{ id: "a2", title: "A helper" }] });
    // Every one of them ended.
    expect(read("_claude/sdkMessage", said([]))).toEqual({ sessionId: "8b88351c", helpers: [] });
    // Another message of the CLI's, another method, a set that is no list: nothing is said of them, and what is kept stays.
    expect(read("_claude/sdkMessage", { sessionId: "8b88351c", message: { type: "system", subtype: "task_started", task_id: "a5b323d499550cfa9" } })).toBeNull();
    expect(read("_other/note", said([]))).toBeNull();
    expect(read("_claude/sdkMessage", said("none"))).toBeNull();
    expect(BUILT_IN_CLIS.filter((row) => row.background).map((row) => row.id)).toEqual(["claude-code"]);
  });

  test("one the orchestrator may be on, a CLI with a mode that asks, names its maker's terms: a page of the maker's own, over HTTPS", () => {
    // Linked where the dashboard says one person's subscription answers everyone who reaches the orchestrator.
    const asks = BUILT_IN_CLIS.filter((row) => row.modes?.risky);
    expect(asks.map((row) => row.id).sort()).toEqual(["antigravity", "claude-code", "codex"]);
    expect(Object.fromEntries(asks.map((row) => [row.id, row.terms]))).toEqual({
      antigravity: "https://antigravity.google/terms",
      "claude-code": "https://www.anthropic.com/legal/consumer-terms",
      codex: "https://openai.com/policies/terms-of-use/",
    });
  });

  test("a tried one names its package and the versions it ran; an experimental one, or one its maker's script installs, names none", () => {
    for (const row of BUILT_IN_CLIS) {
      // A script installs its maker's newest, so there is no version to offer an update to: updated by running it again.
      if (row.experimental || row.script) {
        expect({ id: row.id, tested: row.tested, package: row.package }).toEqual({ id: row.id, tested: undefined, package: undefined });
        continue;
      }
      expect(row.package).toBeDefined();
      expect(row.install).toContain(row.package!);
      expect(["update", "current"]).toContain(cliStanding(row.tested!.lowest, row.tested!)!.standing);
    }
  });

  test("one that says something of its own sandbox says it on the levels it runs commands in one, and Codex's says to ask before giving up", () => {
    for (const row of BUILT_IN_CLIS.filter((one) => one.ownSandboxSays)) {
      expect(row.ownSandbox?.length ?? 0, row.id).toBeGreaterThan(0);
      for (const preset of ["folder", "risky", "all"] as const) {
        expect(sandboxSaid(row, preset), `${row.id} on ${preset}`).toBe(row.ownSandbox!.includes(preset) ? row.ownSandboxSays! : "");
      }
    }
    // A host read as refusing the sandbox: said still where the mode stays in it, as Codex's does. The dev sandbox's
    // host lets Codex's own sandbox alone make a namespace, was read as refusing it, and Codex was told nothing.
    const sandboxed = { ownSandbox: ["risky"], ownSandboxSays: "no network here", ownSandboxModes: ["boxed"] } as const;
    expect(sandboxSaid({ ...sandboxed, modes: { risky: ["boxed", "open"] } }, "risky")).toBe("no network here");
    // Moved to the mode outside it (`modesOf`): nothing is withheld there, and nothing is said.
    expect(sandboxSaid({ ...sandboxed, modes: { risky: ["boxed", "open"] } }, "risky", true)).toBe("");
    // No mode outside it to move to: its commands stay in the sandbox.
    expect(sandboxSaid({ ...sandboxed, modes: { risky: "boxed" } }, "risky", true)).toBe("no network here");
    const codex = BUILT_IN_CLIS.find((row) => row.id === "codex")!;
    // The words that carry the rule: what is withheld, how one command is given it, and that asking comes first.
    const said = sandboxSaid(codex, "risky");
    expect(said).toContain("it has no network");
    // Told of the network alone, it gave up a file asked for in the shared folder without asking to write it.
    expect(said).toContain("a command writes at most in the folder you work in and in /tmp, not in your other folders or the one every agent shares.");
    expect(said).toContain("When a command needs the network or writes elsewhere, or failed for want of either, run it again");
    expect(said).toContain("run it again asking for escalated permissions for that one command, with a line saying why");
    expect(said).toContain("the person is asked, and it runs on their yes. Do that before you say something could not be reached or done.");
    expect(sandboxSaid(codex, "all")).toBe(said);
    expect(sandboxSaid(codex, "folder")).toBe("");
    // Its modes are the same on a host read as refusing its sandbox, so its commands are still run in one.
    expect([sandboxSaid(codex, "risky", true), sandboxSaid(codex, "all", true), sandboxSaid(codex, "folder", true)]).toEqual([said, said, ""]);
    // A row with a sandbox and nothing to say of it: nothing is made up for it.
    expect(sandboxSaid({ ownSandbox: ["folder"] }, "folder")).toBe("");
  });

  test("Codex asks the person on both levels that ask, never a reviewer of its own", () => {
    // Who answers what each of its modes asks, as `codex-acp` declares it (2.3.0 to 2.17.0, `AgentMode.ts`). On its
    // "Auto review" a command that deleted a folder outside the agent's own ran in the dev sandbox with nobody asked.
    const answers: Record<string, string> = { "read-only": "user", "workspace-write": "user", agent: "auto_review", "agent-full-access": "never asked" };
    const { modes } = BUILT_IN_CLIS.find((row) => row.id === "codex")!;
    expect({ risky: answers[String(modes!.risky)], all: answers[String(modes!.all)], folder: answers[String(modes!.folder)] }).toEqual({ risky: "user", all: "user", folder: "never asked" });
    // And each asks less than the one after it: every write on the last, on the other only one outside the agent's folder.
    expect([modes!.risky, modes!.all]).toEqual(["workspace-write", "read-only"]);
  });

  test("a use reader asks over HTTPS, by a method of the CLI's own, or by words of its own, and parses what it is answered", () => {
    for (const row of BUILT_IN_CLIS) {
      const reader = row.readUse;
      if (!reader) continue;
      expect(typeof reader.parse).toBe("function");
      if (reader.kind === "http") {
        expect(reader.url).toStartWith("https://");
        expect(reader.token.length).toBeGreaterThan(0);
      } else if (reader.kind === "acp") expect(reader.method.length).toBeGreaterThan(0);
      else expect(reader.args.length).toBeGreaterThan(0);
      // Nothing it understands is no use, not a failure.
      if (reader.kind === "command") expect([reader.parse("{}", 0), reader.parse("not json", 0), reader.parse("", 0)]).toEqual([null, null, null]);
      else expect(reader.parse({}, 0)).toBeNull();
    }
  });

  test("every built-in CLI but those never run on an account says how its account's limit is told: by a refusal's shape, or by a read of its use", () => {
    // What moves an agent to its next account: without either, nothing ever would (`external-agents/rotation.ts`).
    expect(BUILT_IN_CLIS.map((row) => [row.id, Boolean(row.limit), row.readUse?.kind ?? null])).toEqual([
      ["claude-code", true, "http"],
      ["codex", true, "http"],
      ["antigravity", false, "command"],
      ["grok", false, "acp"],
    ]);
    // Codex's, as its connector's own code marks it: the protocol's code, and before that Codex's own word in the data.
    expect(BUILT_IN_CLIS.find((row) => row.id === "codex")!.limit).toEqual({ code: -32003, key: "codexErrorInfo", value: "usageLimitExceeded", resets: "resetsAt" });
  });

  /** Antigravity's use as its row reads it: what its own usage words printed, parsed. */
  const antigravityUse = (printed: string, now: number) => {
    const reader = BUILT_IN_CLIS.find((row) => row.id === "antigravity")!.readUse!;
    if (reader.kind !== "command") throw new Error("Antigravity's use is read by its own words");
    expect(reader.args).toEqual(["--print", "/usage", "--output-format", "json"]);
    return reader.parse(printed, now);
  };

  test("Antigravity's own usage command, as it printed on a real account: each group's windows, by the models it names", () => {
    const now = Date.parse("2026-11-28T22:00:00Z");
    // What `agy --print "/usage" --output-format json` printed on the live box, 1.5.18, its sentences shortened.
    const printed = JSON.stringify({
      conversation_id: "", status: "SUCCESS", response: "Gemini Models\tWeekly Limit Remaining\t89%\t2026-12-03T10:07:26Z\n", duration_seconds: 0, num_turns: 0,
      usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0 },
      command: { name: "usage", data: { description: "Within each group, models share a weekly limit and a 5-hour limit.", groups: [
        { name: "Gemini Models", description: "Models within this group: Gemini 4 Hydrogen, Gemini 3.8 Flash", buckets: [{ id: "gemini-weekly", name: "Weekly Limit Remaining", window: "weekly", remaining_fraction: 0.8919904232025146, reset_time: "2026-12-03T10:07:26Z" }] },
        { name: "Claude and GPT models", description: "Models within this group: Claude Sonnet 4.6, Claude Opus 4.6, GPT-OSS 120B", buckets: [
          { id: "3p-weekly", name: "Weekly Limit Remaining", window: "weekly", remaining_fraction: 1, reset_time: "1970-01-01T00:00:00Z" },
          { id: "3p-5h", name: "Five Hour Limit Remaining", window: "5h", remaining_fraction: 1, reset_time: "1970-01-01T00:00:00Z" },
        ] },
      ] } },
    });
    const use = antigravityUse(printed, now)!;
    // Nothing is said of credits: a Google plan may go on past a limit on AI credits, and its usage words do not say.
    expect("creditsLeft" in use).toBe(false);
    expect(use.limits.map((limit) => [limit.id, limit.label, limit.models, limit.windows[0]!.minutes, Math.round(limit.windows[0]!.usedPercent * 10) / 10, limit.windows[0]!.resetsAt])).toEqual([
      ["gemini-weekly", "Gemini Models, weekly", ["Gemini 4 Hydrogen", "Gemini 3.8 Flash"], 10_080, 10.8, Date.parse("2026-12-03T10:07:26Z")],
      // A window that has not begun says 1970: no end is known, and none is made up.
      ["3p-weekly", "Claude and GPT models, weekly", ["Claude Sonnet 4.6", "Claude Opus 4.6", "GPT-OSS 120B"], 10_080, 0, null],
      ["3p-5h", "Claude and GPT models, 5-hour", ["Claude Sonnet 4.6", "Claude Opus 4.6", "GPT-OSS 120B"], 300, 0, null],
    ]);
  });

  test("a group whose models it does not name is a limit of the group's own name, which no turn's model is: nothing is held for it", () => {
    const printed = JSON.stringify({ command: { data: { groups: [{ name: "New models", description: "Some other sentence.", buckets: [{ id: "new-weekly", window: "monthly", remaining_fraction: 0, reset_time: "2027-01-01T00:00:00Z" }, { id: "", remaining_fraction: 0 }, { id: "bad", remaining_fraction: "x" }] }, { name: "", buckets: [] }, { buckets: [] }] } } });
    expect(antigravityUse(printed, 0)!.limits).toEqual([{ id: "new-weekly", label: "New models", models: ["New models"], windows: [{ usedPercent: 100, minutes: null, resetsAt: Date.parse("2027-01-01T00:00:00Z") }] }]);
  });
});
