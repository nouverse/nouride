/**
 * An optional argument sent as its empty value is one left out.
 *
 * Some models fill every property of a tool's schema and send the ones they did not mean as `""`, `[]`, `{}` or
 * `null`. Read as given, the empty value met the check for a real one and the call was refused before the tool did
 * anything: `web_search` first (issue #46), and the same reading in a dozen other places. The helper is here; each
 * tool's own case is beside that tool's tests.
 */

import { describe, expect, test } from "bun:test";
import type { ToolContext } from "@nouride/shared";
import { given } from "@/modules/tools/arguments.ts";
import { createMissionTools } from "@/modules/tools/builtins/mission.ts";
import { createSecretSaveTool } from "@/modules/tools/builtins/secret-save.ts";
import { missionsHarness } from "../missions/harness.ts";

describe("whether an optional argument was given", () => {
  test("nothing, and each empty value a model sends for nothing, is not", () => {
    for (const empty of [undefined, null, "", [], {}]) expect(given(empty)).toBe(false);
  });

  test("anything with something in it is, a zero and a false among them: those are values a tool reads itself", () => {
    for (const value of ["a", " ", ["a"], [""], { a: "" }, 0, false, true]) expect(given(value)).toBe(true);
  });
});

describe("secret_save's gate", () => {
  const tool = createSecretSaveTool({ held: { get: () => ({ value: "held" }) }, keeping: { has: () => false } } as never);
  const ctx = { agentId: "nouva", gatewayId: "telegram:nouva", chatId: "1", senderId: "1" } as ToolContext;

  test("a `from` sent empty is a change to what is said about a secret, which asks nobody, as the tool itself reads it", () => {
    expect(tool.gate!({ name: "github_token", from: "", fields: { domain: "github.com" } }, ctx)).toEqual({ action: "run", via: "ceiling" });
    // A handle named is a credential kept, which asks.
    expect(tool.gate!({ name: "github_token", from: "$TMP_SECRET_1" }, ctx)).toMatchObject({ action: "ask", grantable: true });
  });
});

describe("a mission drafted with its limits sent as nothing", () => {
  test("keeps the settings' limits, where a 0 was refused as a limit below the least", async () => {
    const h = await missionsHarness();
    const ctx = { agentId: "nova", gatewayId: "telegram:nova", chatId: "8142", senderId: "8142", turnId: "turn_1" } as ToolContext;
    const result = await createMissionTools(h.missions).chat.execute(
      { action: "start", title: "A test mission", goal: "count the lines", limit_hours: 0, limit_turns: "", limit_tokens: null },
      ctx,
    );
    expect(result.isError).toBe(false);
    const drafted = h.store.open().find((one) => one.title === "A test mission")!;
    expect(drafted.limits).toEqual({ hours: 8, turns: 50, tokens: 50_000_000 });
  });
});
