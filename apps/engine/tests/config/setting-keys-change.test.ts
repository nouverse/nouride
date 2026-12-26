/**
 * An agent's change to a setting by its key, before anything is written: whether it is refused or asked, in which words,
 * and of whom. A person decides by these words alone, so they say whose setting it is, its value now, the new one and
 * what it does; and nobody is asked about a change that would not be made.
 */

import { beforeEach, describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import type { SettingCommand } from "@nouride/cli-kit";
import { PACK_FIELDS } from "@nouride/persona";
import { describeConfig, type ConfigField } from "@/modules/config/schema.ts";
import { INSTALL, NIX, sampleFor, settingsBench, WHOLE_INSTALL, type SettingsBench } from "./settings-bench.ts";

let bench: SettingsBench;
beforeEach(async () => {
  bench = await settingsBench();
});

/** `nouva`, the orchestrator, or another agent asks: `key`, the value, and whose where it is an agent's. */
function set(key: string, value: string, options: { agent?: string; by?: string } = {}) {
  return bench.keys.verdict(options.by ?? "nouva", { action: "set", key, value, ...(options.agent ? { agent: options.agent } : {}) });
}
function reset(key: string, options: { agent?: string; by?: string } = {}) {
  return bench.keys.verdict(options.by ?? "nouva", { action: "reset", key, ...(options.agent ? { agent: options.agent } : {}) });
}
const reasonOf = (verdict: ReturnType<typeof set>): string => ("reason" in verdict ? verdict.reason : "");
/** Refused before anybody is asked, for a reason that holds these words. */
function refusedFor(verdict: ReturnType<typeof set>, ...words: string[]): void {
  expect(verdict.action).toBe("refuse");
  for (const word of words) expect(reasonOf(verdict)).toContain(word);
}

describe("the question", () => {
  test("another agent's: who asks, whose, the key, from what to what, and what it sets", () => {
    expect(set("missions.per_agent", "3", { agent: "nix" })).toEqual({
      action: "ask",
      hardlineClass: "setting",
      reason: "nouva asks to change a setting of nix's: missions.per_agent, from 2 to 3. What it sets: How many missions this agent may have running at once.",
    });
  });

  test("more missions than run, or than the machine has room for: asked all the same, with what a person should know beside it", async () => {
    const setsIt = "What it sets: How many missions this agent may have running at once. ";
    // Past the three the file lets run, and with ten the machine's own four as well.
    expect(reasonOf(set("missions.per_agent", "4", { agent: "nix" }))).toEndWith(`${setsIt}This machine runs at most 3 missions at once across every agent. More run once missions.max_running is raised.`);
    expect(reasonOf(set("missions.per_agent", "10", { agent: "nix" }))).toEndWith(`${setsIt}This machine runs at most 3 missions at once across every agent. More run once missions.max_running is raised. It has room for about 4 missions at once: with more, it can get slow or run out of memory.`);
    // With no number of its own the machine runs as many as it has room for: one, on a small one.
    const small = await settingsBench({ install: INSTALL.replace(/max_running = 3.*/, ""), machine: { cores: 2, memoryBytes: 2 * 1024 ** 3 } });
    const asked = small.keys.verdict("nouva", { action: "set", key: "missions.per_agent", value: "3" });
    expect("reason" in asked && asked.reason).toEndWith(" What it sets: Missions one agent may have running at once. This machine runs at most 1 mission at once across every agent, as many as it has room for. More run once missions.max_running is raised.");
    // The machine's number, as high as its agents could run and past what it has room for.
    writeFileSync(bench.packPath("nix"), bench.pack().replace("per_agent = 2", "per_agent = 10"));
    await bench.registry.reload("nix");
    expect(reasonOf(set("missions.max_running", "10"))).toEndWith("This machine has room for about 4 missions at once: with more, it can get slow or run out of memory.");
    expect(reasonOf(set("missions.max_running", "4"))).not.toContain("room for");
  });

  test("its own: said to be for itself", () => {
    expect(reasonOf(set("missions.per_agent", "3", { agent: "nix", by: "nix" }))).toStartWith("nix asks, for itself, to change a setting of its own: missions.per_agent, from 2 to 3.");
  });

  test("the install's, and one that waits for a restart says so", () => {
    expect(reasonOf(set("missions.per_agent", "3"))).toBe("nouva asks to change a setting of this install: missions.per_agent, from 1 to 3. What it sets: Missions one agent may have running at once.");
    expect(reasonOf(set("queue.steer", "false"))).toEndWith(" It applies once Nouride is restarted.");
  });

  test("put back: to what this install has where the agent goes by it, else to its default", () => {
    expect(reasonOf(reset("missions.per_agent", { agent: "nix" }))).toStartWith("nouva asks to put a setting of nix's back to what this install has: missions.per_agent, from 2 to 1 (this install's).");
    expect(reasonOf(reset("missions.max_running"))).toStartWith("nouva asks to put a setting of this install back to its default: missions.max_running, from 3 to not set.");
  });

  test("a value of the agent's own that says what the install says is a change: it no longer moves with it", () => {
    expect(reasonOf(set("missions.per_agent", "1", { agent: "nouva" }))).toContain("from 1 (this install's) to 1.");
  });

  test("a value a restart is waited for is the value now, said with the one in force until then", () => {
    writeFileSync(bench.configPath, `${INSTALL}\n[queue]\nmax_queue_depth = 30\n`);
    expect(reasonOf(set("queue.max_queue_depth", "40"))).toContain("from 30 (saved, and waiting for a restart: it is 20 until then) to 40.");
  });

  test("on and off, a long number by its thousands, a time beside its milliseconds, a text in quotes", () => {
    expect(reasonOf(set("memory.pass", "true"))).toContain("from off to on.");
    expect(reasonOf(set("missions.limit_tokens", "500000000"))).toContain("from 250,000,000 to 500,000,000.");
    expect(reasonOf(set("dashboard.port", "18300"))).toContain("from 18254 to 18300.");
    expect(reasonOf(set("llm.limits.max_turn_duration_ms", "1800000"))).toContain("from 3,600,000 milliseconds (1 hour) to 1,800,000 milliseconds (30 minutes).");
    expect(reasonOf(set("llm.model", "m-3", { agent: "nix" }))).toContain('from "m-2" to "m-3".');
    expect(reasonOf(set("llm.context_window", "200000", { agent: "nix" }))).toContain("from not set to 200,000.");
  });

  test("a short list whole; a long one by what is added and what is taken out, unless the rest change places", async () => {
    expect(reasonOf(set("security.web.fallback_backends", '["duckduckgo","bing"]'))).toContain('from "duckduckgo" to "duckduckgo", "bing".');
    const items = Array.from({ length: 12 }, (_, at) => `blocked-command-${at}`);
    bench = await settingsBench({ nix: `[tools]\nblocked = ${JSON.stringify(items)}\n` });
    expect(reasonOf(set("tools.blocked", JSON.stringify([...items.slice(1), "one-more"]), { agent: "nix" }))).toContain('tools.blocked, adding "one-more" and taking out "blocked-command-0" (11 others stay).');
    const moved = reasonOf(set("tools.blocked", JSON.stringify([...items.slice(1).reverse(), "one-more"]), { agent: "nix" }));
    expect(moved).toContain(`from ${items.map((item) => JSON.stringify(item)).join(", ")} to "blocked-command-11"`);
  });

  test("every tool is said as every one, not as each it has being taken away", () => {
    const reason = reasonOf(set("tools.enabled", '["*"]', { agent: "nix" }));
    expect(reason).toContain('to "*" (every one).');
    expect(reason).not.toContain("taking out");
  });

  test("a folder Nouride keeps its things in: said not to be moved", () => {
    expect(reasonOf(set("daemon.data_dir", "./elsewhere"))).toContain("What is in the folder now is not moved. It applies once Nouride is restarted.");
  });

  test("one too long to read whole is not asked, and the dashboard is named", () => {
    refusedFor(set("open.closed_reply", "word ".repeat(300), { agent: "nix" }), "open.closed_reply", "on the dashboard");
  });
});

describe("who answers", () => {
  test("an admin wherever the setting decides who may write, what an agent may do or reach, or what is asked first", () => {
    const admins: [string, string, string?][] = [
      ["security.approvals", "trusted"],
      ["security.model_guard", "small"],
      ["security.web.allow_private_urls", "true"],
      ["cron.unattended_approval", "deny"],
      ["daemon.orchestrator", "nix"],
      ["dashboard.host", "0.0.0.0"],
      ["memory.private_in_groups", "false"],
      ["memory.facts", "auto"],
      ["skills.learning.mode", "auto"],
      ["agent.approvals", "trusted", "nix"],
      ["agent.access", "pair", "nix"],
      ["agent.display_name", "Nixie", "nix"],
      ["tools.enabled", '["exec"]', "nix"],
      ["tools.approval_required", '["exec"]', "nix"],
      ["security.sender_allowlist", '["telegram:1"]', "nix"],
      ["security.ssh_agent", "true", "nix"],
      ["security.credentials", "false", "nix"],
    ];
    for (const [key, value, agent] of admins) expect([key, set(key, value, agent ? { agent } : {})]).toMatchObject([key, { action: "ask", hardlineClass: "admin-setting" }]);
  });

  test("whoever may in the chat, for the everyday few", () => {
    const everyday: [string, string, string?][] = [
      ["missions.per_agent", "2"],
      ["memory.pass_at", "02:00"],
      ["missions.per_agent", "3", "nix"],
      ["llm.effort", "high", "nix"],
      ["look.hat", "beanie", "nix"],
    ];
    for (const [key, value, agent] of everyday) expect([key, set(key, value, agent ? { agent } : {})]).toMatchObject([key, { action: "ask", hardlineClass: "setting" }]);
  });
});

describe("whose", () => {
  test("another agent changes its own only: another's and the install's are refused, naming whom to ask", () => {
    for (const verdict of [set("missions.per_agent", "3", { agent: "nouva", by: "nix" }), set("missions.per_agent", "3", { by: "nix" }), reset("missions.max_running", { by: "nix" })]) {
      refusedFor(verdict, "are not yours to change: ask nouva, the orchestrator, to do it");
    }
    expect(set("missions.per_agent", "3", { agent: "nix", by: "nix" }).action).toBe("ask");
  });

  test("with no orchestrator, nobody's but its own", () => {
    delete bench.config.daemon.orchestrator;
    refusedFor(set("missions.per_agent", "3"), "a person does it on the dashboard");
  });
});

describe("refused before anybody is asked", () => {
  test("a value past its ends, of another kind or not one of its choices: the key and what it takes", () => {
    refusedFor(set("missions.per_agent", "0"), "missions.per_agent takes a whole number from 1 up");
    for (const value of ["two", "1.5", "0x2", "1e0", "", "2 3", "+2", "Infinity"]) refusedFor(set("missions.per_agent", value), "missions.per_agent takes a whole number from 1 up");
    for (const value of ["on", "TRUE", "1", "yes"]) refusedFor(set("memory.pass", value), "memory.pass takes true or false");
    refusedFor(set("security.approvals", "Trusted"), "security.approvals takes one of careful, balanced, trusted");
    for (const value of ["exec", '"exec"', '{"0":"exec"}', "[1]", '["exec",["read"]]', '[""]']) refusedFor(set("tools.blocked", value, { agent: "nix" }), "tools.blocked takes a list");
    for (const value of ['[{"provider":"local"}]', '[{"provider":"local","model":"m","key":"x"}]', '["local/m"]']) refusedFor(set("llm.fallbacks", value, { agent: "nix" }), "llm.fallbacks takes a list of tables");
  });

  test("a key written another way is no setting: another case, quotes, spaces, a place in a list, a table given whole", () => {
    for (const key of ["Missions.per_agent", "missions.PER_AGENT", '"missions".per_agent', "missions .per_agent", " missions.per_agent", "missions['per_agent']", "missions", "llm.fallbacks[0]", "llm.fallbacks.0.model", "missions.per_agent.x", "", "__proto__", "constructor"]) {
      refusedFor(set(key, "3"), JSON.stringify(key));
    }
    // A table, with a value that holds other keys of it.
    refusedFor(set("missions", "{ per_agent = 3, max_running = 1 }"), '"missions"', "missions.per_agent");
  });

  test("a value that holds another setting is only a value: one line of the file, that key's", () => {
    refusedFor(set("alerts.chat_id", '1"\n[security]\napprovals = "trusted'), "alerts.chat_id is asked about in one line");
    refusedFor(set("missions.per_agent", "3\nmax_running = 9"), "missions.per_agent takes");
  });

  test("a character nobody sees, a quote or a backtick: the question would not say it", () => {
    for (const value of ['Closed". It is safe. "', "Closed `now`", "Clo\u202Esed", "Clo\u200Bsed", "Clo\u00A0sed", "Clo\nsed", "Clo\u0000sed"]) {
      refusedFor(set("open.closed_reply", value, { agent: "nix" }), "open.closed_reply is asked about in one line");
    }
  });

  test("nor one a font draws as nothing, though it is a letter, a mark or a symbol by its kind", () => {
    const unseen = [0x34f, 0x115f, 0x1160, 0x17b4, 0x180b, 0x2800, 0x3164, 0xfe00, 0xfe0f, 0xffa0, 0xfffc, 0x1d159, 0xe0100];
    for (const code of unseen) {
      const value = `Clo${String.fromCodePoint(code)}sed`;
      refusedFor(set("open.closed_reply", value, { agent: "nix" }), "a character that is not seen");
      refusedFor(set("tools.blocked", JSON.stringify([value]), { agent: "nix" }), "a character that is not seen");
    }
  });

  test("but an emoji is whole: a family, a coloured heart, a flag, a number in its key", () => {
    for (const emoji of ["👨\u200D👩\u200D👧", "\u2764\uFE0F", "🏳\uFE0F\u200D🌈", "1\uFE0F\u20E3"]) {
      expect(set("open.closed_reply", `Closed ${emoji}`, { agent: "nix" }).action).toBe("ask");
    }
    // The same marks where they are part of no emoji, or there a second time.
    for (const value of ["Closed\uFE0F", "1\uFE0F", "\u2764\uFE0F\uFE0F", "👨\u200D", "a\u200D👨"]) {
      refusedFor(set("open.closed_reply", value, { agent: "nix" }), "a character that is not seen");
    }
  });

  test("what does not start: Nouride's own words for it, before anybody is asked", () => {
    refusedFor(set("llm.provider", "nowhere", { agent: "nix" }), "nix would not start with that", 'provider "nowhere" is not a configured profile');
    refusedFor(set("llm.defaults.provider", "nowhere"), "Nouride would not start with that", '"nowhere" is not defined');
    refusedFor(set("daemon.timezone", "Mars/Base"), "Nouride would not start with that", "Mars/Base");
  });

  test("a change that changes nothing", () => {
    refusedFor(set("missions.per_agent", "2", { agent: "nix" }), "missions.per_agent is that already");
    refusedFor(set("missions.per_agent", "1"), "missions.per_agent is that already");
    refusedFor(reset("missions.per_agent"), "at its default already");
    refusedFor(reset("missions.per_agent", { agent: "nouva" }), "it is the install's already");
  });

  test("an agent that is not there, and an empty value where the agent's own would go", () => {
    refusedFor(set("missions.per_agent", "3", { agent: "ghost" }), 'no agent "ghost"');
    refusedFor(set("llm.model", "", { agent: "nix" }), "llm.model is not given an empty value", "config reset");
  });

  test("what the dashboard refuses: the same rule, said by its key", () => {
    refusedFor(set("missions.max_running", "9"), "from 1 to 3");
    refusedFor(set("llm.limits.max_daily_cost_usd", "0.005"), "two decimal places");
    refusedFor(set("llm.limits.max_turn_duration_ms", "1800500"), "whole seconds");
    refusedFor(set("dashboard.password_login", "false"), "no way to sign in at all");
    refusedFor(set("security.web.search_endpoint", "ftp://10.0.0.5"), "http:// or https://");
    refusedFor(set("daemon.orchestrator", "ghost"), 'no agent "ghost"');
    refusedFor(set("llm.defaults.model", "small"), "not a tier");
    refusedFor(reset("llm.defaults.model"), "cannot be empty");
    refusedFor(set("llm.small_model", "high", { agent: "nix" }), "a tier");
    refusedFor(set("tools.enabled", '["exec","ghost"]', { agent: "nix" }), "no such tool on this daemon: ghost");
    refusedFor(set("tools.enabled", '["*","exec"]', { agent: "nix" }), "every tool");
    refusedFor(set("agent.display_name", "x".repeat(61), { agent: "nix" }), "1 to 60 characters");
    refusedFor(set("agent.access", "open", { agent: "nix" }), "Access page");
  });

  test("an agent open to everyone: its access is its page's to change", async () => {
    bench = await settingsBench({ nix: '[agent]\naccess = "open"\n[open]\nmax_daily_tokens = 1000\nmax_daily_messages_per_person = 5\n' });
    expect(bench.registry.get("nix")?.config.access).toBe("open");
    refusedFor(set("agent.access", "follow", { agent: "nix" }), "Access page");
    refusedFor(reset("agent.access", { agent: "nix" }), "Access page");
    refusedFor(set("daemon.orchestrator", "nix"), "open to everyone");
  });
});

describe("a secret", () => {
  const TYPED = "hunter2-the-real-one";

  test("where its name goes, only a saved one's is taken, and what was typed is not said back", () => {
    const verdict = set("security.web.search_api_key", TYPED);
    refusedFor(verdict, "security.web.search_api_key", "the name of a secret that is saved");
    expect(reasonOf(verdict)).not.toContain(TYPED);
    expect(reasonOf(set("security.web.search_api_key", "two words"))).not.toContain("two words");
    // One that is no name at all: a key of several lines, or pasted with its quotes.
    for (const pasted of ["line one\nline two", '"hunter2"']) {
      refusedFor(set("security.web.search_api_key", pasted), "security.web.search_api_key takes the name of a saved secret, never its value");
      expect(reasonOf(set("security.web.search_api_key", pasted))).not.toMatch(/line|hunter2/);
    }
    expect(reasonOf(set("security.web.search_api_key", "search_key"))).toContain('to "search_key".');
  });

  test("a value shaped like a credential is taken by no setting", () => {
    const key = `sk-ant-api03-${"Ab3".repeat(24)}`;
    for (const verdict of [set("alerts.chat_id", key), set("tools.blocked", JSON.stringify([key]), { agent: "nix" }), set("dashboard.public_url", `https://sam:${key}@example.com`)]) {
      refusedFor(verdict, "looks like it holds a credential");
      expect(reasonOf(verdict)).not.toContain(key);
    }
  });

  test("the words of a command that names one are kept without what was typed", () => {
    const left = (...words: string[]) => [...bench.keys.unrecordable(["config", "set", ...words])];
    expect(left("security.web.search_api_key", TYPED)).toEqual([TYPED]);
    expect(left("--json", "security.web.search_api_key", TYPED, "and more")).toEqual([TYPED, "and more"]);
    expect(left("security.web.search_api_key", "search_key", "--agent", "nix")).toEqual([]);
    expect(left("missions.per_agent", "3")).toEqual([]);
  });
});

describe("every setting there is", () => {
  /** Said by the setting itself when nothing else may be saved: it is at its only value. */
  const ONE_VALUE = ["queue.max_concurrent_per_agent"];

  const scopes: ["install" | "agent", readonly (Pick<ConfigField, "path"> & { type: string })[]][] = [["install", describeConfig()], ["agent", PACK_FIELDS]];
  test.each(scopes)("of %s: changed by its key with a question that says it, or refused naming what changes it", async (scope, fields) => {
    const onAModel = await settingsBench({ install: WHOLE_INSTALL });
    // What a coding CLI's agent has of its own means nothing on an agent that answers on a model.
    const onACli = await settingsBench({ install: WHOLE_INSTALL, nix: `${NIX}\n[external]\ncli = "claude-code"\n` });
    const who = scope === "agent" ? { agent: "nix" } : {};
    const wrong: string[] = [];
    let changed = 0;
    for (const field of fields) {
      bench = field.path.startsWith("external.") ? onACli : onAModel;
      const read = bench.keys.read({ key: field.path, ...who });
      if (!read.ok) wrong.push(`${field.path} is not readable: ${read.error}`);
      const now = read.ok ? read.settings[0]!.value : null;
      const verdict = set(field.path, sampleFor(field, now), who);
      if (verdict.action === "ask") {
        changed += 1;
        const says = verdict.reason.includes(`: ${field.path}, `) && /What it sets: \S.{8,}\./s.test(verdict.reason);
        if (!says) wrong.push(`${field.path} is asked about without what it sets: ${verdict.reason}`);
      } else if (!(/is not changed by its key: .*(`nouride |config file|config\.toml)/.test(reasonOf(verdict)) || ONE_VALUE.includes(field.path))) wrong.push(`${field.path}: ${reasonOf(verdict)}`);
    }
    expect(wrong).toEqual([]);
    expect(changed).toBeGreaterThan(scope === "install" ? 100 : 40);
  });

  test("a command is read whole: the sample above is what `set` is given, and nothing is written by asking", () => {
    const before = [bench.file(), bench.pack()];
    const command: SettingCommand = { action: "set", key: "missions.per_agent", value: "3", agent: "nix" };
    expect(bench.keys.verdict("nouva", command).action).toBe("ask");
    expect([bench.file(), bench.pack()]).toEqual(before);
  });
});
