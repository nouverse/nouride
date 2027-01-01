/**
 * What a landed save lets go of (`commons/lib/unsent.ts`): only what it sent. A form cleared whole on the answer
 * dropped what was typed while the save was on its way.
 */

import { describe, expect, test } from "bun:test";
import { unlessSent, without } from "@/commons/lib/unsent";

describe("after a save", () => {
  test("a field still as it was sent is let go, one changed since or added since stays", () => {
    expect(without<{ model: string; effort: string; small: string }>({ model: "a", effort: "high, then low", small: "c" }, { model: "a", effort: "high" })).toEqual({ effort: "high, then low", small: "c" });
  });

  test("a single field likewise, and one nothing was typed in stays empty", () => {
    expect(unlessSent<string | null>("a")("a")).toBeNull();
    expect(unlessSent<string | null>("a")("ab")).toBe("ab");
    expect(unlessSent<string | null>(null)(null)).toBeNull();
  });
});
