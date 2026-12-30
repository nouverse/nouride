/**
 * A setting written by its key: one line of its file and nothing else of it, in force at once or waiting for a restart
 * as the setting is, in the text the dashboard's own save writes, with a row that says who. An agent's is made on a
 * person's yes to that very change, once, and not where the value moved under it.
 */

import { beforeEach, describe, expect, test } from "bun:test";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { SettingCommand } from "@nouride/cli-kit";
import { PACK_FIELDS } from "@nouride/persona";
import type { SettingValue } from "@nouride/wire";
import { changedElsewhere } from "@/modules/config/by-key/elsewhere.ts";
import type { ApprovedChange } from "@/modules/config/by-key/index.ts";
import { readConfigText } from "@/modules/config/global/index.ts";
import { describeConfig } from "@/modules/config/schema.ts";
import { SettingsService } from "@/modules/config/settings/index.ts";
import { INSTALL, NIX, sampleFor, settingsBench, WHOLE_INSTALL, type SettingsBench } from "./settings-bench.ts";

let bench: SettingsBench;
beforeEach(async () => {
  bench = await settingsBench();
});

const set = (key: string, value: string, agent?: string): SettingCommand => ({ action: "set", key, value, ...(agent ? { agent } : {}) });
const reset = (key: string, agent?: string): SettingCommand => ({ action: "reset", key, ...(agent ? { agent } : {}) });
const byAPerson = (command: SettingCommand) => bench.keys.change(command, { actor: "sam" });
const errorOf = (made: Awaited<ReturnType<typeof byAPerson>>) => (made.ok ? "made" : made.error);

/** A person's yes to what this agent would be asked now, as the approval is kept. */
function yesTo(command: SettingCommand, over: Partial<ApprovedChange> = {}, agentId = "nouva"): ApprovedChange {
  const verdict = bench.keys.verdict(agentId, command);
  if (verdict.action !== "ask") throw new Error(`not asked: ${JSON.stringify(verdict)}`);
  return { id: "apr_1", agentId, status: "approved", tool: "nouride", reason: verdict.reason, hardlineClass: verdict.hardlineClass, resolvedBy: "5550001111", gateway: "telegram:nouva" as ApprovedChange["gateway"], chatId: "42", ...over };
}
const byAnAgent = (command: SettingCommand, approval: ApprovedChange | null, agentId = "nouva") => bench.keys.change(command, { actor: "control-token", asker: { agentId, approval } });

describe("made by a person", () => {
  test("an agent's: that line of its file, the agent as it now is, and what it was", async () => {
    expect(await byAPerson(set("missions.per_agent", "4", "nix"))).toMatchObject({ ok: true, was: 2, setting: { key: "missions.per_agent", agent: "nix", value: 4, set: true } });
    expect(bench.pack()).toBe(NIX.replace("per_agent = 2", "per_agent = 4"));
    expect(bench.registry.get("nix")?.config.missionsPerAgent).toBe(4);
  });

  test("more than run now is saved all the same, and says so; within it, or put back, there is nothing to say", async () => {
    expect(await byAPerson(set("missions.per_agent", "10", "nix"))).toMatchObject({ ok: true, setting: { value: 10 }, caution: expect.stringContaining("at most 3 missions at once") });
    expect(bench.registry.get("nix")?.config.missionsPerAgent).toBe(10);
    for (const command of [set("missions.per_agent", "3", "nix"), reset("missions.per_agent", "nix")]) expect(await byAPerson(command)).not.toHaveProperty("caution");
  });

  test("the install's: that line, its comment kept, and the running daemon is what the next start would load", async () => {
    expect(await byAPerson(set("missions.max_running", "2"))).toMatchObject({ ok: true, was: 3, setting: { value: 2 } });
    expect(bench.file()).toBe(INSTALL.replace("max_running = 3 #", "max_running = 2 #"));
    expect(bench.config.missions.maxRunning).toBe(2);
    expect(bench.config).toEqual(readConfigText(bench.file(), bench.configPath));
  });

  test("one read as Nouride starts: saved, the running daemon as it was, and it reads back as waiting", async () => {
    const before = bench.config.cron.maxJobs;
    expect(await byAPerson(set("cron.max_jobs", "7"))).toMatchObject({ ok: true, was: before, setting: { value: before, waiting: { value: 7 } } });
    expect(bench.config.cron.maxJobs).toBe(before);
    expect(readConfigText(bench.file(), bench.configPath).cron.maxJobs).toBe(7);
  });

  test("put back: the line is gone, and an agent goes by the install's again", async () => {
    const made = await byAPerson(reset("missions.per_agent", "nix"));
    expect(made).toMatchObject({ ok: true, was: 2, setting: { set: false, follows: "missions.per_agent" } });
    expect(bench.pack()).not.toContain("per_agent");
    expect(bench.registry.get("nix")?.config.missionsPerAgent).toBeUndefined();
  });

  test("put back: a list written as tables of its own goes too, an agent's and the install's", async () => {
    const tables = (table: string) => `\n[[${table}.fallbacks]]\nprovider = "second"\nmodel = "m-8"\n\n[[${table}.fallbacks]]\nprovider = "second"\nmodel = "m-9"\n`;
    bench = await settingsBench({ install: `${WHOLE_INSTALL}${tables("llm.defaults")}`, nix: `${NIX}${tables("llm")}` });
    const models = (id: string) => bench.registry.get(id)?.config.llm.fallbacks?.map((one) => one.model);
    expect([models("nix"), bench.config.llm.defaults.fallbacks?.map((one) => one.model)]).toEqual([["m-8", "m-9"], ["m-8", "m-9"]]);
    expect(await byAPerson(reset("llm.fallbacks", "nix"))).toMatchObject({ ok: true, setting: { set: false } });
    expect(bench.pack().trimEnd()).toBe(NIX.trimEnd());
    expect(await byAPerson(reset("llm.defaults.fallbacks"))).toMatchObject({ ok: true, setting: { set: false } });
    expect(bench.file().trimEnd()).toBe(WHOLE_INSTALL.trimEnd());
  });

  test("given a new value: a list written as tables of its own is replaced, an agent's and the install's", async () => {
    const tables = (table: string) => `\n[[${table}.fallbacks]]\nprovider = "second"\nmodel = "m-8"\n\n[[${table}.fallbacks]]\nprovider = "second"\nmodel = "m-9"\n`;
    bench = await settingsBench({ install: `${WHOLE_INSTALL}${tables("llm.defaults")}`, nix: `${NIX}${tables("llm")}` });
    const one = '[{"provider":"second","model":"m-7"}]';
    expect(await byAPerson(set("llm.fallbacks", one, "nix"))).toMatchObject({ ok: true, setting: { set: true } });
    expect(await byAPerson(set("llm.defaults.fallbacks", one))).toMatchObject({ ok: true, setting: { set: true } });
    expect([bench.registry.get("nix")?.config.llm.fallbacks, readConfigText(bench.file(), bench.configPath).llm.defaults.fallbacks].map((list) => list?.map((model) => model.model))).toEqual([["m-7"], ["m-7"]]);
    expect(`${bench.pack()}${bench.file()}`).not.toContain("fallbacks]]");
  });

  test("refused: neither the file nor the daemon nor the audit log has anything of it", async () => {
    for (const [command, why] of [
      [set("missions.per_agent", "0", "nix"), "a whole number from 1 up"],
      [set("agent.enabled", "false", "nix"), "nouride agent disable"],
      [set("missions.per_agent", "4", "nobody"), 'There is no agent "nobody"'],
      [set("missions.max_running", "3"), "is that already"],
      [set("no.such_key", "1"), "no such key"],
    ] as const) {
      const made = await byAPerson(command);
      expect({ command, refused: made.ok ? null : made.refused }).toEqual({ command, refused: "change" });
      expect(errorOf(made)).toContain(why);
    }
    expect([bench.file(), bench.pack(), bench.audited()]).toEqual([INSTALL, NIX, []]);
  });

  test("an agent's name: the line of its IDENTITY.md it reads its own name from says it too", async () => {
    const identity = join(bench.dir, ".nouride", "agents", "nix", "IDENTITY.md");
    writeFileSync(identity, "# IDENTITY\n\n- **Name:** Nix\n- **Vibe:** Sharp\n");
    await bench.registry.reload("nix");
    expect(await byAPerson(set("agent.display_name", "Nyx", "nix"))).toMatchObject({ ok: true, setting: { value: "Nyx" } });
    expect(readFileSync(identity, "utf8")).toBe("# IDENTITY\n\n- **Name:** Nyx\n- **Vibe:** Sharp\n");
    const nix = bench.registry.get("nix")!;
    expect([nix.config.displayName, JSON.stringify(nix).includes("**Name:** Nyx")]).toEqual(["Nyx", true]);
    // One that says it already is left as it is.
    writeFileSync(identity, "# IDENTITY\n\n- **Name:** Nix\n");
    const kept = statSync(identity).ino;
    expect((await byAPerson(set("agent.display_name", "Nix", "nix"))).ok).toBe(true);
    expect(statSync(identity).ino).toBe(kept);
  });

  test("a skill turned off for the install: every agent is loaded again without it", async () => {
    let again = 0;
    const reloadAll = bench.registry.reloadAll.bind(bench.registry);
    bench.registry.reloadAll = async () => ((again += 1), await reloadAll());
    expect((await byAPerson(set("skills.off", '["diagrams"]'))).ok).toBe(true);
    expect([again, bench.config.skills.off]).toEqual([1, ["diagrams"]]);
    expect((await byAPerson(set("missions.max_running", "2"))).ok).toBe(true);
    expect(again).toBe(1);
  });

  test("the file is the one the dashboard's own save leaves", async () => {
    const saves: [SettingCommand, (settings: SettingsService) => Promise<{ ok: boolean }>][] = [
      [set("agents.mention_max_hops", "6"), (settings) => settings.setMentionMaxHops({ maxHops: 6, actor: "sam" })],
      [set("llm.limits.max_daily_cost_usd", "12.5"), (settings) => settings.setDailyCostCap({ usd: 12.5, actor: "sam" })],
      [set("cron.quiet_hours", "22:00-07:00"), (settings) => settings.setQuietHours({ hours: "22:00-07:00", actor: "sam" })],
      [set("retention.audit_days", "31"), (settings) => settings.setRetentionDays({ scope: "audit", days: 31, actor: "sam" })],
    ];
    for (const [command, save] of saves) {
      const theirs = await settingsBench();
      bench = await settingsBench();
      expect((await save(new SettingsService(theirs as unknown as ConstructorParameters<typeof SettingsService>[0]))).ok).toBe(true);
      expect(errorOf(await byAPerson(command))).toBe("made");
      expect({ key: command.key, text: bench.file() }).toEqual({ key: command.key, text: theirs.file() });
    }
  });
});

describe("made by an agent", () => {
  const FOUR = set("missions.per_agent", "4", "nix");

  test("on a person's yes: made, and the row says what of whose, who asked and who said yes", async () => {
    expect((await byAnAgent(FOUR, yesTo(FOUR))).ok).toBe(true);
    expect(bench.pack()).toBe(NIX.replace("per_agent = 2", "per_agent = 4"));
    expect(bench.audited()).toEqual([
      { action: "setting_changed", actor: "5550001111", agentId: "nix", gatewayId: "telegram:nouva", chatId: "42", details: { key: "missions.per_agent", whose: "nix", from: 2, to: 4, asked_by: "nouva", approval: "apr_1" } },
    ]);
  });

  test("with no yes, or with one that is not a person's to this: nothing is written", async () => {
    const yes = yesTo(FOUR);
    const other = yesTo(set("missions.per_agent", "3", "nix"));
    for (const approval of [
      null,
      { ...yes, status: "pending" as const },
      { ...yes, status: "denied" as const },
      { ...yes, status: "expired" as const },
      { ...yes, resolvedBy: "level" },
      { ...yes, resolvedBy: "timeout" },
      { ...yes, agentId: "nix" },
      { ...yes, tool: "exec" },
      { ...yes, hardlineClass: "config" as const },
      other,
    ]) {
      const made = await byAnAgent(FOUR, approval);
      expect({ approval, refused: made.ok ? null : made.refused }).toEqual({ approval, refused: "yes" });
    }
    expect([bench.pack(), bench.audited()]).toEqual([NIX, []]);
  });

  test("the value moved between the question and the yes: refused with the value now, and what was saved stays", async () => {
    const yes = yesTo(FOUR);
    await byAPerson(set("missions.per_agent", "3", "nix"));
    const made = await byAnAgent(FOUR, yes);
    expect(errorOf(made)).toContain("The setting has changed since that was asked");
    expect(errorOf(made)).toContain("from 3 to 4");
    expect(bench.pack()).toBe(NIX.replace("per_agent = 2", "per_agent = 3"));
  });

  test("two at once: worked out under the file's lock, so one is made and the other is told it is so already", async () => {
    const made = await Promise.all([byAnAgent(FOUR, yesTo(FOUR)), byAnAgent(FOUR, yesTo(FOUR, { id: "apr_2" }))]);
    expect(made.filter((one) => one.ok)).toHaveLength(1);
    expect(made.map(errorOf).find((why) => why !== "made")).toContain("is that already");
    expect(bench.audited()).toHaveLength(1);
  });

  test("two of one agent at once: neither writes over the other", async () => {
    const model = set("llm.model", "m-9", "nix");
    const made = await Promise.all([byAnAgent(FOUR, yesTo(FOUR)), byAnAgent(model, yesTo(model, { id: "apr_2" }))]);
    expect(made.map(errorOf)).toEqual(["made", "made"]);
    expect(bench.pack()).toBe(NIX.replace("per_agent = 2", "per_agent = 4").replace('model = "m-2"', 'model = "m-9"'));
  });

  test("one yes is for one change, though the setting is put back since", async () => {
    const yes = yesTo(FOUR);
    await byAnAgent(FOUR, yes);
    await byAPerson(set("missions.per_agent", "2", "nix"));
    expect(errorOf(await byAnAgent(FOUR, yes))).toContain("was to one change, which has been made");
    expect(bench.pack()).toBe(NIX);
  });

  test("one that is not the orchestrator: another's setting and the install's stay, whatever yes it brings", async () => {
    const theirs = set("llm.model", "m-9", "nouva");
    const yes = yesTo(theirs);
    for (const command of [theirs, set("missions.max_running", "2")]) expect(errorOf(await byAnAgent(command, { ...yes, agentId: "nix" }, "nix"))).toContain("changes its own settings only");
    expect([bench.pack("nouva"), bench.file()]).toEqual(['[llm]\nmodel = "m-1"\n', INSTALL]);
  });
});

describe("a secret", () => {
  test("its name is what is written and what is kept, and a value that is no name is in neither", async () => {
    expect((await byAPerson(set("security.web.search_api_key", "search_key"))).ok).toBe(true);
    expect(bench.audited()[0]?.details).toMatchObject({ key: "security.web.search_api_key", to: "search_key" });
    expect((await byAPerson(set("security.web.search_api_key", "hunter2-the-real-one"))).ok).toBe(false);
    expect(JSON.stringify([bench.audited(), bench.file()])).not.toContain("hunter2");
  });
});

describe("every setting there is", () => {
  const scopes: ["install" | "agent", readonly { path: string; type: string; enum?: readonly string[]; minimum?: number; maximum?: number; default?: unknown; secretRef?: boolean }[]][] = [["install", describeConfig()], ["agent", PACK_FIELDS]];
  test.each(scopes)(
    "of %s: written, read back and put back, the file as it was but for that key",
    async (scope, fields) => {
      const who = scope === "agent" ? "nix" : undefined;
      const wrong: string[] = [];
      let written = 0;
      for (const field of fields) {
        if (changedElsewhere(field.path, scope) !== null || field.path === "queue.max_concurrent_per_agent") continue;
        // What a coding CLI's agent has of its own means nothing on an agent that answers on a model.
        bench = await settingsBench({ install: WHOLE_INSTALL, ...(field.path.startsWith("external.") ? { nix: `${NIX}\n[external]\ncli = "claude-code"\n` } : {}) });
        const read = () => {
          const said = bench.keys.read({ key: field.path, ...(who ? { agent: who } : {}) });
          return said.ok ? said.settings[0]! : null;
        };
        const now = read()?.value ?? null;
        const typed = sampleFor(field, now);
        const made = await byAPerson(set(field.path, typed, who));
        const after = read();
        const is: SettingValue | null | undefined = after?.waiting ? after.waiting.value : after?.value;
        if (!made.ok || (typeof is === "string" ? is !== typed : JSON.stringify(is) !== typed.replace(/\s/g, ""))) wrong.push(`${field.path} set to ${typed}: ${errorOf(made)}, and it is ${JSON.stringify(is)}`);
        const back = await byAPerson(reset(field.path, who));
        if (!back.ok && !/would not start|is not changed/.test(back.error)) wrong.push(`${field.path} put back: ${back.error}`);
        written += 1;
      }
      expect(wrong).toEqual([]);
      expect(written).toBeGreaterThan(scope === "install" ? 100 : 40);
    },
    60_000,
  );
});
