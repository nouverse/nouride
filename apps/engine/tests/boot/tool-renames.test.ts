/**
 * The tools that were merged are written by their new names on every list of an install the release before left
 * (`boot/tool-renames.ts`). Each case is a folder of packs as that release wrote them, loaded by the real loader after
 * the step ran: the loader is what refuses an old name, so it is what says the step did its work.
 */

import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AgentRegistry } from "@nouride/persona";
import { openDatabase } from "@nouride/runtime";
import { packsWithOldToolNames, renameRetiredTools, withNewToolNames } from "@/boot/tool-renames.ts";
import { tempDir } from "../temp-dirs.ts";

const HEAD = '# my coder\n[llm]\nprovider = "p"   # the big one\nmodel = "m"\n\n';
const TAIL = '\n# kept as written\n[security]\nshared_tools = true  # as it was\n';

/** An install's agents folder, each pack with its `config.toml` as given and the files a pack needs to load. */
function install(packs: Record<string, string>): string {
  const agentsDir = join(tempDir("tool-renames"), "agents");
  for (const [id, toml] of Object.entries(packs)) {
    mkdirSync(join(agentsDir, id), { recursive: true });
    writeFileSync(join(agentsDir, id, "config.toml"), toml);
    writeFileSync(join(agentsDir, id, "IDENTITY.md"), `# IDENTITY\n- Name: ${id}\n`);
  }
  return agentsDir;
}
const text = (agentsDir: string, id: string) => readFileSync(join(agentsDir, id, "config.toml"), "utf8");
const pack = (tools: string) => `${HEAD}[tools]\n${tools}\n${TAIL}`;
const loaded = async (agentsDir: string, id: string) =>
  (await AgentRegistry.create({ agentsDir, llmDefaults: { provider: "p", model: "m", maxTokens: 1000, temperature: 0.5 }, knownProviders: ["p"] })).get(id)?.config.tools;
/** What `fn` logs, as the lines the logger writes. */
async function said<T>(fn: () => Promise<T>): Promise<{ value: T; lines: string[] }> {
  const lines: string[] = [];
  const log = console.log;
  console.log = (...parts: unknown[]) => void lines.push(parts.join(" "));
  try {
    return { value: await fn(), lines };
  } finally {
    console.log = log;
  }
}
const memoryDb = () => {
  const db = openDatabase(":memory:");
  db.exec("CREATE TABLE tool_grants (id TEXT PRIMARY KEY, grant_key TEXT NOT NULL, agent_id TEXT NOT NULL, tool TEXT NOT NULL, scope_dir TEXT NOT NULL, revoked_at INTEGER)");
  return db;
};
/** Every list the release before could hold, with every old name it could name. */
const ALL_OLD = '["read", "multi_edit", "memory_search", "memory_read", "memory_recent", "person_record", "person_notes", "send_file", "send_message", "plan", "task_plan", "session_status", "skill_create", "skill_improve", "update", "mcp_search", "skill_toggle", "exec"]';

describe("[tools] enabled", () => {
  test("every old name is written by its new one, in the place of the first, deduped; a tool reached through nouride is taken out", () => {
    const done = withNewToolNames(pack(`enabled = ${ALL_OLD}`));
    expect(done.text).toContain('enabled = ["read", "edit", "memory", "person", "send", "notes", "work", "skill_write", "exec"]');
    expect(done.changes.filter((change) => change.to === null).map((change) => change.from)).toEqual(["update", "mcp_search", "skill_toggle"]);
  });

  test("the star stays, and so does a name that is not an old one, an MCP tool among them", () => {
    const done = withNewToolNames(pack('enabled = ["*", "send_file", "notion__search"]'));
    expect(done.text).toContain('enabled = ["*", "send", "notion__search"]');
  });

  test("the pack loads afterwards, which the loader refuses before", async () => {
    const agentsDir = install({ old: pack(`enabled = ["read", "multi_edit", "plan", "memory_read"]\napproval_required = ["multi_edit", "send_message"]\nblocked = ["send_file", "plan", "rm"]`) });
    // The loader leaves an agent out that names an old tool: it is not there to be asked for.
    expect(await loaded(agentsDir, "old")).toBeUndefined();
    expect(await renameRetiredTools({ agentsDir, db: memoryDb() })).toEqual(["old"]);
    expect(await loaded(agentsDir, "old")).toMatchObject({ enabled: ["read", "edit", "notes", "memory"], approvalRequired: ["edit"], blocked: ["send", "rm"] });
  });
});

describe("[tools] approval_required", () => {
  test("a merged tool asks where its old one did, and a tool with a gate of its own is taken out, not written as the merged one", () => {
    const done = withNewToolNames(pack(`approval_required = ${ALL_OLD}`));
    // read and exec stay; send_message, skill_improve, plan, task_plan, session_status and the three behind nouride are gone.
    expect(done.text).toContain('approval_required = ["read", "edit", "memory", "person", "send", "skill_write", "exec"]');
  });

  test("send_message alone leaves the list empty rather than gating send for its other calls", () => {
    expect(withNewToolNames(pack('approval_required = ["send_message", "skill_improve"]')).text).toContain("approval_required = []");
  });
});

describe("[tools] blocked", () => {
  test("a block never gets looser: every old name of a merged tool blocks it, and what is only a part of a bigger tool is taken out", () => {
    const done = withNewToolNames(pack(`blocked = ${ALL_OLD}`));
    expect(done.text).toContain('blocked = ["read", "edit", "memory", "person", "send", "skill_write", "exec"]');
    const blocked = (source: string) => withNewToolNames(pack(`blocked = ${source}`)).text;
    expect(blocked('["send_message"]')).toContain('blocked = ["send"]');
    expect(blocked('["skill_improve", "skill_create"]')).toContain('blocked = ["skill_write"]');
    expect(blocked('["plan", "session_status", "rm"]')).toContain('blocked = ["rm"]');
  });
});

describe("what the step leaves alone", () => {
  test("comments, other tables and other keys stay byte for byte", () => {
    const source = pack('enabled = ["read", "send_file"]   # what it may use\napproval_required = ["exec"]  # asked\nblocked = ["rm"]');
    const done = withNewToolNames(source);
    expect(done.text).toBe(source.replace('"send_file"]   # what it may use', '"send"]   # what it may use'));
  });

  test("a pack with no old name is not written, and a second start writes nothing and says nothing", async () => {
    const agentsDir = install({ clean: pack('enabled = ["read", "send"]'), old: pack('enabled = ["send_file", "update"]') });
    const cleanAt = statSync(join(agentsDir, "clean", "config.toml")).mtimeMs;
    const first = await said(() => renameRetiredTools({ agentsDir, db: memoryDb() }));
    expect(first.value).toEqual(["old"]);
    // The first start says each change once (agent, list, from, to) and warns of the name taken out, with the command.
    expect(first.lines.filter((line) => line.includes('"from":"send_file"') && line.includes('"to":"send"') && line.includes('"list":"enabled"') && line.includes('"agent":"old"'))).toHaveLength(1);
    expect(first.lines.filter((line) => line.includes('"level":"warn"') && line.includes("nouride update"))).toHaveLength(1);
    expect(statSync(join(agentsDir, "clean", "config.toml")).mtimeMs).toBe(cleanAt);
    const once = { text: text(agentsDir, "old"), at: statSync(join(agentsDir, "old", "config.toml")).mtimeMs };
    const second = await said(() => renameRetiredTools({ agentsDir, db: memoryDb() }));
    expect(second.value).toEqual([]);
    expect(second.lines).toEqual([]);
    expect(text(agentsDir, "old")).toBe(once.text);
    expect(statSync(join(agentsDir, "old", "config.toml")).mtimeMs).toBe(once.at);
  });

  test("the lists as the release before wrote its example pack come out loading", async () => {
    const agentsDir = install({
      example: pack('enabled = ["read", "web_search", "web_fetch", "memory_read", "memory_write", "person_record", "person_notes", "send_file"]\napproval_required = ["exec", "write", "edit"]\nblocked = ["rm", "shutdown", "reboot"]'),
    });
    await renameRetiredTools({ agentsDir, db: memoryDb() });
    expect((await loaded(agentsDir, "example"))?.enabled).toEqual(["read", "web_search", "web_fetch", "memory", "memory_write", "person", "send"]);
    expect(text(agentsDir, "example")).toContain("approval_required = [\"exec\", \"write\", \"edit\"]");
  });

  test("a pack that cannot be written does not stop the start, and is written at the next one", async () => {
    const agentsDir = install({ locked: pack('enabled = ["send_file"]'), fine: pack('enabled = ["send_file"]') });
    chmodSync(join(agentsDir, "locked"), 0o555);
    try {
      expect(await renameRetiredTools({ agentsDir, db: memoryDb() })).toEqual(["fine"]);
      expect(text(agentsDir, "locked")).toContain("send_file");
    } finally {
      chmodSync(join(agentsDir, "locked"), 0o755);
    }
    expect(await renameRetiredTools({ agentsDir, db: memoryDb() })).toEqual(["locked"]);
  });

  test("nor does a file nobody can read: a pipe, or one of somebody else's", async () => {
    for (const how of ["pipe", ...(process.getuid?.() === 0 ? [] : ["closed"])]) {
      const agentsDir = install({ broken: pack('enabled = ["send_file"]'), fine: pack('enabled = ["send_file"]') });
      const file = join(agentsDir, "broken", "config.toml");
      if (how === "closed") chmodSync(file, 0);
      else {
        rmSync(file);
        spawnSync("mkfifo", [file]);
      }
      // What a check of the settings lists, before a start writes it.
      expect([how, await packsWithOldToolNames(agentsDir)]).toEqual([how, ["fine"]]);
      expect([how, await renameRetiredTools({ agentsDir, db: memoryDb() })]).toEqual([how, ["fine"]]);
    }
  });
});
