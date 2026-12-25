/**
 * Every setting is read by its key: each key of the schema for the install, and each a pack has for one agent, with its
 * value now, its default, what it takes and what it does. No secret, header or account is read back, and a key is only
 * its exact path.
 */

import { describe, expect, test } from "bun:test";
import { appendFileSync } from "node:fs";
import { PACK_FIELDS } from "@nouride/persona";
import type { SettingRead } from "@nouride/wire";
import { describeConfig } from "@/modules/config/schema.ts";
import { ACCOUNT, HEADER_VALUE, INSTALL, settingsBench, type SettingsBench } from "./settings-bench.ts";

function one(bench: SettingsBench, key: string, agent?: string): SettingRead {
  const read = bench.keys.read({ key, ...(agent ? { agent } : {}) });
  if (!read.ok) throw new Error(`${key}: ${read.error}`);
  expect(read.settings).toHaveLength(1);
  return read.settings[0]!;
}

const refusal = (bench: SettingsBench, key: string, agent?: string) => {
  const read = bench.keys.read({ key, ...(agent ? { agent } : {}) });
  return read.ok ? "read" : `${read.error} ${read.hint ?? ""}`;
};

describe("a setting read by its key", () => {
  test("every key of the install's schema: its value, its default, what it takes and what it does", async () => {
    const bench = await settingsBench();
    const fields = describeConfig();
    expect(fields.length).toBeGreaterThan(150);
    for (const field of fields) {
      const read = one(bench, field.path);
      expect(read).toMatchObject({ key: field.path, live: field.live });
      expect(read.takes).not.toBe("");
      expect(read.description).not.toBe("");
      expect(read.agent).toBeUndefined();
    }
  });

  test("every key of a pack, for an agent that says nothing: the install's value it follows by name, or its own default", async () => {
    const bench = await settingsBench({ nix: "" });
    for (const field of PACK_FIELDS) {
      const read = one(bench, field.path, "nix");
      expect(read).toMatchObject({ key: field.path, agent: "nix", set: false, live: true });
      expect(read.follows).toBe(field.follows);
      if (!field.follows) expect(read.value).toEqual((field.default ?? null) as never);
      expect(read.description).not.toBe("");
    }
    expect(one(bench, "missions.per_agent", "nix")).toMatchObject({ value: bench.config.missions.perAgent, follows: "missions.per_agent" });
  });

  test("the agent's own where its pack says it, and the install's own where its file does", async () => {
    const bench = await settingsBench();
    expect(one(bench, "missions.per_agent", "nix")).toMatchObject({ value: 2, set: true, takes: "a whole number from 1 to 4" });
    expect(one(bench, "missions.per_agent", "nix").follows).toBeUndefined();
    expect(one(bench, "missions.max_running")).toMatchObject({ value: 3, set: true, default: null });
    expect(one(bench, "missions.limit_hours")).toMatchObject({ set: false, value: bench.config.missions.limitHours });
  });

  test("how long an agent's turn may take is said in its own unit, seconds, where it follows the install's milliseconds", async () => {
    const bench = await settingsBench();
    expect(bench.config.llm.limits.maxTurnDurationMs).toBe(3_600_000);
    expect(one(bench, "llm.max_turn_seconds", "nix")).toMatchObject({ value: 3_600, follows: "llm.limits.max_turn_duration_ms" });
  });

  test("a table's name reads every setting in it", async () => {
    const bench = await settingsBench();
    const read = bench.keys.read({ key: "missions" });
    expect(read.ok && read.settings.map((setting) => setting.key)).toEqual(["missions.limit_hours", "missions.limit_tokens", "missions.limit_turns", "missions.max_running", "missions.per_agent"]);
    const own = bench.keys.read({ key: "look", agent: "nix" });
    expect(own.ok && own.settings.length).toBe(7);
  });

  test("what the file says and the daemon has not read yet is said beside what is in force", async () => {
    const bench = await settingsBench();
    expect(one(bench, "cron.max_jobs").waiting).toBeUndefined();
    appendFileSync(bench.configPath, "\n[cron]\nmax_jobs = 7\n");
    expect(one(bench, "cron.max_jobs")).toMatchObject({ value: bench.config.cron.maxJobs, waiting: { value: 7 }, live: false });
  });

  test("an agent on another provider does not follow the install's small and high model, a name that provider may not have", async () => {
    const install = INSTALL.replace('model = "m-1"', 'model = "m-1"\nsmall_model = "m-small"').replace("[providers.local]", '[providers.other]\nkind = "openai"\nbase_url = "http://127.0.0.1:9/v1"\napi_key = "other_key"\n\n[providers.local]');
    expect(one(await settingsBench({ install }), "llm.small_model", "nix")).toMatchObject({ value: "m-small", follows: "llm.defaults.small_model" });
    const elsewhere = one(await settingsBench({ install, nix: '[llm]\nprovider = "other"\nmodel = "o-1"\n' }), "llm.small_model", "nix");
    expect(elsewhere.value).toBeNull();
    expect(elsewhere.follows).toBeUndefined();
  });

  test("a file that no longer loads is said, not read as its defaults", async () => {
    const bench = await settingsBench();
    appendFileSync(bench.configPath, "\n[cron\n");
    expect(refusal(bench, "cron.max_jobs")).toContain("config.toml does not load as it is");
  });
});

describe("what is not read back", () => {
  test("a profile's headers and a person's accounts: a table of the operator's own is its names", async () => {
    const bench = await settingsBench();
    expect(one(bench, "providers").value).toContain("local");
    expect(one(bench, "gateways").value).toEqual(["telegram:nouva"]);
    expect(one(bench, "people").value).toEqual(["sam"]);
    const everything = JSON.stringify(describeConfig().map((field) => one(bench, field.path)));
    expect(everything).not.toContain(HEADER_VALUE);
    expect(everything).not.toContain(ACCOUNT);
  });

  test("a setting that names a secret shows the name, and never what stands there if it is no name", async () => {
    const bench = await settingsBench({ install: `${INSTALL}\n[security.web]\nsearch_api_key = "brave_key"\n` });
    expect(one(bench, "security.web.search_api_key")).toMatchObject({ value: "brave_key", secretName: true, takes: "the name of a saved secret, never its value" });
    const pasted = "not a name but something pasted";
    bench.config.security.web.searchApiKey = pasted;
    expect(JSON.stringify(one(bench, "security.web.search_api_key").value)).not.toContain(pasted);
  });

  test("a credential inside an address is masked, and the backup seal is only said to be there", async () => {
    const bench = await settingsBench();
    const inside = ["http://deploy:", "made-up-pass-0001", "@proxy.example.com/v1"].join("");
    bench.config.security.web.searchEndpoint = inside;
    bench.config.daemon.backupSeal = "public-half-of-a-key";
    const shown = JSON.stringify([one(bench, "security.web.search_endpoint").value, one(bench, "daemon.backup_seal").value]);
    expect(shown).toContain("proxy.example.com");
    expect(shown).not.toContain("made-up-pass-0001");
    expect(shown).not.toContain("public-half");
  });

  test("every setting whose name says it holds a secret's is flagged as one", () => {
    const named = describeConfig().filter((field) => field.type === "string" && /(_key|_token|secret_name|_secret)$/.test(field.path));
    expect(named.map((field) => field.path)).toEqual(["dashboard.oauth.secret_name", "security.web.search_api_key"]);
    for (const field of named) expect(field.secretRef).toBe(true);
  });
});

describe("what is no key", () => {
  test("another case, quotes, a place in a list, spaces, a prototype's word: none is a setting", async () => {
    const bench = await settingsBench();
    for (const key of ["Missions.per_agent", "missions.perAgent", '"missions".per_agent', 'missions."per_agent"', " missions.per_agent", "missions.per_agent ", "security.exec.blocked[0]", "security.exec.blocked.0", "[missions]", "missions.", ".", "", "__proto__", "constructor", "missions.__proto__"]) {
      expect(`${JSON.stringify(key)}: ${refusal(bench, key)}`).toContain("no such key");
      expect(refusal(bench, key, "nix")).toContain("an agent has no setting");
    }
  });

  test("the near ones are said: the table's keys, or the same setting under its name on the other side", async () => {
    const bench = await settingsBench();
    expect(refusal(bench, "missions.per_agents")).toContain("    missions.per_agent");
    expect(refusal(bench, "llm.limits.max_tool_iterations", "nix")).toContain("an agent's own is llm.max_tool_iterations");
    expect(refusal(bench, "llm.model")).toContain("name the agent with --agent <id>");
    expect(refusal(bench, "nothing.like_it")).toContain("tables: agents, alerts");
    expect(refusal(bench, "missions.per_agent", "nobody")).toContain('no agent "nobody"');
  });
});
