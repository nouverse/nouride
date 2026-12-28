import { describe, expect, test } from "bun:test";
import { holdsKey } from "../src/made-up.ts";

const both = (text: string) => [text, holdsKey(text, { hex: false }), holdsKey(text, { hex: true })];

describe("a key by its look alone", () => {
  test("is what a program made up, with dashes in it or none", () => {
    for (const text of ["Zq9xW2vB7nM4kL8p", "k3y9x2m7q4w8r1t6z5", "zQ3-xW9vB7nM_4kL8pTr2", "zQ3xW9vB-key-7nM4kL8p", "crm-production-server-Zq9xW2vB7nM4kL8p", "Zq9xW2vB7nM4+kL8pTr3s", "opened with Zq9xW2vB7nM4kL8p, twice"]) expect(both(text)).toEqual([text, true, true]);
  });

  test("in hex it is as often an id, and counts only where one is looked for", () => {
    for (const text of ["9f8e7d6c5b4a39281706f5e4d3c2b1a0", "7c9e6679-7425-40de-944b-e07fc1f90ae7", "gnt_cde9677532964bfb9b81", "4F2A9D8C7B6E5F4A3B2C1D0E", "44440000-7425-4444-9444-000011112222aaaa"]) expect(both(text)).toEqual([text, false, true]);
  });

  test("is no word, name or number, nor the name of a model", () => {
    for (const text of [
      "a-long-name-with-words-in-it", "TheNameOfSomeClassInCode", "2026-10-18T09:30:00Z", "1234567890123456789012", "server-everything.2.1.0-beta", "MAX_CONCURRENT_TURNS_2", "short9xW2", "nightly-a7x9q2m4k1-build",
      "claude-haiku-5-5-20251001", "DeepSeek-V4.1-Flash-1214-fast", "Muse-Spark-Open-816B-A42B", "NVIDIA-Nemotron-3.5-Super-VL-120B-A12B", "qwen3p8-2p4t-a95b", "MiniCPM-V-4.7-35B-A3B",
    ]) expect(both(text)).toEqual([text, false, false]);
  });
});
