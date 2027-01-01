/** What an app's conversation is called by: its person's words, and none of those the app put before them. */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { removePath, type SqliteDb } from "@nouride/runtime";
import { openAndMigrate } from "@/db/index.ts";
import { restartResumeEnvelope } from "@/modules/pipeline/restart-resume.ts";
import { personsWords } from "@/modules/turns/persons-words.ts";
import { tempDir, turnStore } from "../helpers.ts";

const APP = "web:app";
const asked = (prompt: string) => personsWords({ gatewayId: APP, prompt });

const RULES = "<openbot-developer-instructions>\nYou are Mira over ACP.\nWrite plain words.\n</openbot-developer-instructions>";
const FROM = "This message is from member local-user:bcec5354-436f-4e1f-b4a1.";
/** The first message of a conversation, as OpenBot hands it over. */
const FIRST = `${RULES}\n\n<openbot_saved_memories>\nYou have 0 saved memories.\n</openbot_saved_memories>\n\nProactivity is on. Don't promise a check-in.\n\n--- current message ---\n${FROM}\nWhat grows in the shade?`;

describe("the words of an app's person", () => {
  test("are what stands after the app's own", () => {
    expect(asked(FIRST)).toBe("What grows in the shade?");
    expect(asked(`${RULES}\n\n${FROM}\nWhat grows in the shade?`)).toBe("What grows in the shade?");
    expect(asked("<rules>\nPlain words.\n</rules>\n\n<notes>\nNone.\n</notes>\n\nWhat grows in the shade?")).toBe("What grows in the shade?");
    // What the app asks of itself is told by its first words.
    expect(asked(`${RULES}\n\nFinish check. You check whether the work is done.`)).toBe("Finish check. You check whether the work is done.");
    expect(asked('<file path="notes.md">\n# Notes\n</file>\r\nSum this up')).toBe("Sum this up");
  });

  test("start after the last such line, and not after one an app's own words hold", () => {
    const earlier = "Before this:\n\n--- current message ---\nWhat is rain?\n\n";
    expect(asked(`${earlier}--- current message ---\n${FROM}\nAnd snow?`)).toBe("And snow?");
    expect(asked(`<rules>\nIt starts at\n--- current message ---\nand ends there.\n</rules>\nAnd snow?`)).toBe("And snow?");
  });

  test("keep a tag of their own, and a line that only looks like the app's", () => {
    for (const own of ["<b>Now</b>, please", "Why does <main> have no end?", "<main>\nwhy has this no end?", `Who wrote this?\n${FROM}\nhello`, "a < b and c > d"]) expect(asked(own)).toBe(own);
  });

  test("are the whole message where nothing is left beside the app's", () => {
    for (const all of [RULES, `${RULES}\n\n${FROM}\n`, "<task>Fix the login</task>", ""]) expect(asked(all)).toBe(all);
  });

  test("are all of a message that came another way", () => {
    for (const gatewayId of ["web:dashboard", "telegram:main"]) expect(personsWords({ gatewayId, prompt: FIRST })).toBe(FIRST);
  });

  test("are found in one go through a message made of nothing but blocks", () => {
    const long = (words: string, times: number) => {
      const message = words.repeat(times);
      const started = process.cpuUsage();
      for (let n = 0; n < 5; n++) asked(message);
      const { user, system } = process.cpuUsage(started);
      return (user + system) / 5_000;
    };
    for (const words of ["<a>\n", "<a></a>\n", "<a", " ", "\n--- current message ---\n", "<a b"]) expect([words, long(words, 100_000 / words.length) < 60]).toEqual([words, true]);
  });
});

describe("an app's conversation", () => {
  let db: SqliteDb;
  let dir: string;
  beforeEach(async () => {
    dir = tempDir("persons-words");
    db = await openAndMigrate(join(dir, "test.db"));
  });
  afterEach(() => {
    db.close();
    removePath(dir);
  });

  test("is called by what its person asked first, and one of the dashboard's by all of it", () => {
    const turns = turnStore(db);
    turns.begin({ sessionId: "ses_wren:web:app:mcp-1", agentId: "wren", gatewayId: APP, chatId: "mcp-1", prompt: FIRST });
    turns.begin({ sessionId: "ses_wren:web:dashboard:web-1", agentId: "wren", gatewayId: "web:dashboard", chatId: "web-1", prompt: RULES });
    expect([...turns.titles()].sort()).toEqual([["ses_wren:web:app:mcp-1", "What grows in the shade?"], ["ses_wren:web:dashboard:web-1", RULES]]);
    expect(turns.titles("ses_wren:web:app:mcp-1").get("ses_wren:web:app:mcp-1")).toBe("What grows in the shade?");
  });

  test("cut off by a restart is taken up with what its person asked", () => {
    const turn = { id: "turn_1", agentId: "wren", gatewayId: APP, chatId: "mcp-1", prompt: FIRST };
    expect(restartResumeEnvelope(turn, "web", "dm").text).toContain('working on "What grows in the shade?"');
  });
});
