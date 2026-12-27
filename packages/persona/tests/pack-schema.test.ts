/**
 * A pack's settings as they are described, against the parser that reads them: what the description says a setting may
 * be, an agent loads with, and a number the parser holds to bounds is held to the ones described. A description that
 * said more than the parser takes would have a person asked about a change that then does not load.
 */

import { describe, expect, test } from "bun:test";
import type { LLMDefaultsSection } from "@nouride/shared";
import { parseAgentConfig } from "../src/config.ts";
import { PACK_FIELDS, type PackField } from "../src/pack-schema.ts";

const DEFAULTS: LLMDefaultsSection = { provider: "main", model: "m-1", maxTokens: 0, temperature: 0.7 };

/** What a setting needs beside it to be read at all: a coding CLI for `[external]`, and an agent of its own for the rest. */
function packWith(field: PackField, value: unknown): Record<string, Record<string, unknown>> {
  const [table, key] = field.path.split(".") as [string, string | undefined];
  if (key === undefined) return { [table]: value as Record<string, unknown> };
  return { ...(table === "external" ? { external: { cli: "claude-code", [key]: value } } : { [table]: { [key]: value } }) };
}

const loads = (field: PackField, value: unknown) => () => void parseAgentConfig("nix", packWith(field, value) as never, { defaults: DEFAULTS, knownProviders: ["main", "other"], knownClis: ["claude-code"], knownGateways: ["telegram:nix"] });

/** A value of each kind that a pack may write where the description gives no bounds and no words to choose from. */
const EXAMPLE: Record<string, unknown> = {
  "llm.provider": "other",
  "llm.fallbacks": [{ provider: "other", model: "m-2" }],
  "llm.effort": "high",
  "llm.small_effort": "low",
  "llm.high_effort": "max",
  channels: { "telegram:nix": ["-100"] },
  "security.exec_secrets": { pypi_token: ["twine upload"] },
  "security.machine_groups": ["docker"],
  "tools.enabled": ["read"],
  "tools.approval_required": ["exec"],
  "security.model_guard": "m-guard",
  "external.cli": "claude-code",
  "external.profile": ["rina", "work"],
};

/** Values the description says a setting takes: each word of its list, each end of its range, or one of its kind. */
function allowed(field: PackField): unknown[] {
  if (field.path === "agent.access") return ["follow", "pair", "allowlist"];
  if (field.enum) return [...field.enum];
  if (field.type === "number") return [field.minimum, field.maximum].filter((bound) => bound !== undefined);
  if (field.path in EXAMPLE) return [EXAMPLE[field.path]];
  if (field.type === "boolean") return [true, false];
  if (field.type === "string[]") return [[], ["one"]];
  return ["a text"];
}

describe("a pack's settings, as described and as read", () => {
  test.each(PACK_FIELDS.map((field) => [field.path, field] as const))("%s: what it is said to take, an agent loads with", (_path, field) => {
    expect(allowed(field).length).toBeGreaterThan(0);
    for (const value of allowed(field)) expect(loads(field, value)).not.toThrow();
  });

  test("a number past the ends it is described with does not load, where the parser holds it to any", () => {
    // Held by a save alone: the parser reads any number here, as the daemon's own config does not.
    const loose = new Set(["llm.max_tokens", "llm.temperature", "jobs.quiet_after_minutes"]);
    const numbers = PACK_FIELDS.filter((field) => field.type === "number" && !loose.has(field.path));
    expect(numbers.length).toBeGreaterThan(8);
    for (const field of numbers) {
      expect(loads(field, field.minimum! - 1)).toThrow();
      if (field.maximum !== undefined) expect(loads(field, field.maximum + 1)).toThrow();
    }
  });

  test("each says what it does in a first sentence whole on its own, and a word outside a list does not load", () => {
    for (const field of PACK_FIELDS) {
      expect(field.description).toMatch(/^[A-Z][^.]*[.]/);
      if (field.enum) expect(loads(field, "not-one-of-them")).toThrow();
    }
  });
});
