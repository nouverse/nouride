/**
 * An agent's own notes against their limit, on its Files tab.
 *
 * The notes go whole with everything the agent is asked, and nothing showed how long they had grown: one agent's were
 * two and a half times the limit before anybody looked. The tab now says how full they are, and from the length the
 * agent itself is warned at, what happens past the line.
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { memoryRoom } from "@/commons/lib/agents";

const CEILING = { chars: 12_400, limit: 32_000, nearAt: 25_600 };

describe("how full an agent's notes are, as its Files tab says it", () => {
  test("the figure alone while there is room", () => {
    expect(memoryRoom(CEILING)).toEqual({ share: "38%", tone: "plain", text: "12,400 of 32,000 characters" });
    // The length the agent is warned past is still room: the tab changes its tone where the agent's answers do.
    expect(memoryRoom({ ...CEILING, chars: 25_600 }).tone).toBe("plain");
  });

  test("past that length, what happens at the limit", () => {
    expect(memoryRoom({ ...CEILING, chars: 26_017 })).toEqual({
      share: "81%",
      tone: "near",
      text: "26,017 of 32,000 characters. Past 32,000 the agent cannot add to these notes until it tidies them.",
    });
    // The limit itself is inside it.
    expect(memoryRoom({ ...CEILING, chars: 32_000 }).tone).toBe("near");
  });

  test("over the limit, what the agent can still do", () => {
    expect(memoryRoom({ ...CEILING, chars: 80_812 })).toEqual({
      share: "252%",
      tone: "over",
      text: "80,812 of 32,000 characters. Until these notes are under 32,000, the agent can shorten them but not add to them.",
    });
  });

  test("an agent's own limit is the one counted against", () => {
    expect(memoryRoom({ chars: 40_000, limit: 48_000, nearAt: 38_400 }).text).toBe("40,000 of 48,000 characters. Past 48,000 the agent cannot add to these notes until it tidies them.");
  });

  test("the text being edited is what is counted while the file is open", () => {
    expect(memoryRoom(CEILING, 33_000).tone).toBe("over");
    const editor = readFileSync(join(import.meta.dir, "../src/modules/agents/components/FileEditor.tsx"), "utf8");
    expect(editor).toContain("{ceiling ? <MemoryRoom ceiling={ceiling} chars={draft.length} /> : null}");
    expect(editor).toContain("memoryRoom(file.ceiling).share");
  });
});
