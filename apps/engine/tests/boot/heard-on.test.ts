/**
 * Where an agent is heard in a chat that is another agent's: what a mission given to it says, and what it asks in work
 * the other one handed it.
 */

import { describe, expect, test } from "bun:test";
import type { ChatType } from "@nouride/shared";
import { heardOn, questionOn } from "@/boot/heard-on.ts";

const types: Record<string, ChatType> = { "8142": "dm", "-100": "group", general: "channel" };
/** Nova has a bot of its own beside Nox's, whose chat with the person each of these is. */
const pipeline = { voiceGatewayId: (agentId: string) => `telegram:${agentId}`, chatTypeOf: (_gatewayId: string, chatId: string) => types[chatId] };

test("a mission is heard in the one-to-one chat it was asked for in, whichever agent works on it; in a room its agent speaks as itself", () => {
  const on = (chatId: string) => heardOn(pipeline, "nova", "telegram:nox", chatId);
  expect([on("8142"), on("-100"), on("general")]).toEqual(["telegram:nox", "telegram:nova", "telegram:nova"]);
  // Not known, as a one-to-one chat is after a restart until somebody writes there: the connection it was asked on reaches it.
  expect(on("9001")).toBe("telegram:nox");
});

describe("a question", () => {
  test("asked in work another agent handed over stands in the one-to-one chat with that agent; in a room its agent asks as itself", () => {
    const on = (chatId: string) => questionOn(pipeline, "nova", "telegram:nox", chatId, "nox");
    expect([on("8142"), on("-100"), on("general"), on("9001")]).toEqual(["telegram:nox", "telegram:nova", "telegram:nova", "telegram:nox"]);
  });

  test("of its own work goes out where the agent speaks, as its answer does", () => {
    expect(["8142", "-100", "9001"].map((chatId) => questionOn(pipeline, "nova", "telegram:nox", chatId))).toEqual(["telegram:nova", "telegram:nova", "telegram:nova"]);
  });
});
