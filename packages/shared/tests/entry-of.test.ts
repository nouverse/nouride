import { describe, expect, test } from "bun:test";
import { entryOf } from "../src/index.ts";

describe("what a table says of a name", () => {
  test("is what stands in it, also where that is nothing", () => {
    const table: Record<string, string | null> = { curl: "sends", nc: null };
    expect([entryOf(table, "curl"), entryOf(table, "nc"), entryOf(table, "cat")]).toEqual(["sends", null, undefined]);
  });

  test("is nothing for what every object has by itself", () => {
    const names = Object.getOwnPropertyNames(Object.prototype);
    expect(names).toContain("constructor");
    expect(names.filter((name) => entryOf({ curl: "sends" }, name) !== undefined)).toEqual([]);
    expect(entryOf({ constructor: "its own" }, "constructor")).toBe("its own");
  });
});
