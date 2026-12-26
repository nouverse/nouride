/**
 * A message of files alone in the dashboard's chat. Reported with a screenshot: files sent with no words drew a bubble
 * reading "nix:" under them, and half a minute later the page said "Nouride took the message, but no agent started on
 * it" over an answer the agent had already given. The first was the daemon's (the agent's name kept as the words,
 * `tests/pipeline/files-alone.test.ts` in the engine); what is held here is the page's half: a turn of files alone has
 * no words to draw. It is known as the turn of the message just sent by that message's id (`chat-steer-poll.test.ts`).
 */

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ChatTurn, TurnAttachment } from "@nouride/wire";
import { filesWords, wordsOf } from "@/commons/lib/turn-display";

const picture = (direction: TurnAttachment["direction"] = "in"): TurnAttachment => ({ name: "quiz.png", mimeType: "image/png", kind: "image", direction });
const turn = (prompt: string, attachments?: TurnAttachment[]): Pick<ChatTurn, "prompt" | "attachments"> => ({ prompt, ...(attachments ? { attachments } : {}) });

describe("what a person wrote in a message of files alone", () => {
  test("is nothing: the daemon's stand-in for its words is not drawn under the files", () => {
    expect(wordsOf(turn("(attachment)", [picture()]))).toBe("");
    // Words that came with files are the words.
    expect(wordsOf(turn("look at this", [picture()]))).toBe("look at this");
    // With no file to draw, the stand-in is all there is to say a message came: it stays.
    expect(wordsOf(turn("(attachment)"))).toBe("(attachment)");
    // A file the agent sent back is not what the person sent.
    expect(wordsOf(turn("(attachment)", [picture("out")]))).toBe("(attachment)");
  });

  test("the stand-in is the one the daemon writes", () => {
    const daemon = (file: string) => readFileSync(join(import.meta.dir, "../../engine/src/modules", file), "utf8");
    expect(daemon("turns/columns.ts")).toContain('export const FILES_ALONE = "(attachment)";');
    expect(daemon("pipeline/turn-state.ts")).toContain("envelope.attachments?.length ? FILES_ALONE");
  });
});

describe("a message of files alone just sent", () => {
  test("what stands in for files alone until then says how many, as a person would", () => {
    expect([filesWords(1), filesWords(3)]).toEqual(["1 file", "3 files"]);
  });
});
