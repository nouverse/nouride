/**
 * The ends a number may have, as `config schema` says them and a change by its key is held to: the ones the loader and
 * the dashboard's own setters refuse at. Said wider, a person is asked about a value the save then refuses, or an agent
 * is told that one is fine which stops the next start.
 */

import { describe, expect, test } from "bun:test";
import { JOB_QUIET_MINUTES_MAX } from "@nouride/shared";
import { settingField } from "@/modules/config/by-key/fields.ts";
import { dailyCostRefusal } from "@/modules/config/settings/policy.ts";
import { upsertTomlTable } from "@/modules/config/edit.ts";
import { readConfigText } from "@/modules/config/global/index.ts";
import { describeConfig } from "@/modules/config/schema.ts";
import { SettingsService } from "@/modules/config/settings/index.ts";
import { INSTALL, settingsBench } from "./settings-bench.ts";

/** Why the loader does not start with this one number set; null where it does. */
function refusedAtLoad(path: string, value: number): string | null {
  const at = path.lastIndexOf(".");
  try {
    readConfigText(upsertTomlTable(INSTALL, path.slice(0, at), { [path.slice(at + 1)]: value }), "/srv/x/config.toml");
    return null;
  } catch (err) {
    return String(err);
  }
}

const numbers = describeConfig().filter((field) => field.type === "number");
/** What one step past an end is: a whole number's next, or a little of a part. */
const step = (integer: boolean | undefined) => (integer === false ? 0.01 : 1);

describe("the ends the loader keeps", () => {
  test("a number past one is refused at load, so none is said wider than it is", () => {
    const taken = numbers.flatMap((field) => [
      ...(field.maximum !== undefined && refusedAtLoad(field.path, field.maximum + step(field.integer)) === null ? [`${field.path} over ${field.maximum}`] : []),
      ...(field.minimum !== undefined && refusedAtLoad(field.path, field.minimum - step(field.integer)) === null ? [`${field.path} under ${field.minimum}`] : []),
    ]);
    expect(taken).toEqual([]);
    expect(numbers.length).toBeGreaterThan(50);
  });

  test("a number at one is taken, and where none is said so is none and a very large one, but for a part that has to be more than none", () => {
    const refused = numbers.flatMap((field) => [field.minimum ?? 0, field.maximum ?? 1_000_000_000_000].flatMap((end) => (refusedAtLoad(field.path, end) === null ? [] : [`${field.path} at ${end}`])));
    expect(refused).toEqual(["llm.context.compact_at_ratio at 0", "llm.context.max_context_ratio at 0"]);
  });
});

describe("the ends a save keeps", () => {
  test("where the dashboard's setter stops short of the loader, a change by its key does too", async () => {
    const { config, configPath, registry } = await settingsBench();
    const settings = new SettingsService({ config, configPath, registry } as unknown as ConstructorParameters<typeof SettingsService>[0]);
    const within = (path: string) => (({ minimum, maximum }) => [minimum ?? 0, maximum])(settingField(path, "install")!);
    const ok = async (saved: Promise<{ ok: boolean }>) => (await saved).ok;

    const [fewest, most] = within("agents.mention_max_hops");
    expect(await Promise.all([fewest! - 1, most! + 1].map((maxHops) => ok(settings.setMentionMaxHops({ maxHops, actor: "test" }))))).toEqual([false, false]);
    expect([await ok(settings.setMentionMaxHops({ maxHops: fewest!, actor: "test" })), await ok(settings.setMentionMaxHops({ maxHops: most!, actor: "test" }))]).toEqual([true, true]);

    const cost = within("llm.limits.max_daily_cost_usd")[1]!;
    expect([await ok(settings.setDailyCostCap({ usd: cost + 1, actor: "test" })), await ok(settings.setDailyCostCap({ usd: cost, actor: "test" }))]).toEqual([false, true]);

    expect(within("jobs.quiet_after_minutes")[1]).toBe(JOB_QUIET_MINUTES_MAX);
    for (const [scope, path] of [["log", "retention.log_days"], ["audit", "retention.audit_days"]] as const) {
      const days = within(path)[1]!;
      expect({ path, over: await ok(settings.setRetentionDays({ scope, days: days + 1, actor: "test" })), at: await ok(settings.setRetentionDays({ scope, days, actor: "test" })) }).toEqual({ path, over: false, at: true });
    }
  });

  test("a daily cap takes every amount of dollars and cents, and nothing finer", () => {
    const refused = [];
    for (let cents = 1; cents <= 100_000; cents += 1) if (dailyCostRefusal(Number((cents / 100).toFixed(2))) !== null) refused.push(cents);
    expect(refused).toEqual([]);
    for (const usd of [0.005, 1.234, 1e-7]) expect(dailyCostRefusal(usd)).toContain("two decimal places");
  });
});
