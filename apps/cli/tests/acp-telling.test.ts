/**
 * What an editor is told of one session: each row once and in its order, whoever brings it; a turn's files behind its
 * answer; and a session from before as it stood, with what was asked in it.
 */

import { trouble, waitsForYou } from "../src/acp/door.ts";
import { describe, expect, test } from "bun:test";
import type { SessionChannel, SessionUpdate } from "@nouride/acp";
import { SYSTEM_SENDER } from "@nouride/shared";
import { fileLine, type Row, type SentFile, Telling } from "../src/acp/telling.ts";

const row = (seq: number, kind: string, data: Record<string, unknown>, turnId = "t1"): Row => ({ seq, turnId, kind, data });
const tool = (seq: number, callId: string, turnId = "t1") => row(seq, "tool", { step: seq, text: callId, callId, name: "look" }, turnId);
const end = (seq: number, reply: string, turnId = "t1", more: object = {}) => row(seq, "turn", { phase: "end", status: "done", reply, ...more }, turnId);
const start = (seq: number, prompt: string, turnId = "t1", more: object = {}) => row(seq, "turn", { phase: "start", prompt, senderId: "web:usr_mira", ...more }, turnId);
const file = (turn: string, more: Partial<SentFile> = {}): SentFile => ({ id: `${turn}.0`, turn, name: "chart.png", link: "https://nouride.example/f", ...more });

/** An editor that keeps what it is told, in a line each. */
function editor() {
  const got: string[] = [];
  const channel: SessionChannel = {
    sessionId: "acp-1",
    update: (update: SessionUpdate) => {
      if (update.sessionUpdate === "tool_call") return void got.push(update.toolCallId);
      if (update.sessionUpdate !== "agent_message_chunk" && update.sessionUpdate !== "user_message_chunk") return;
      const said = update.content.type === "text" ? update.content.text : update.content.type;
      got.push(update.sessionUpdate === "user_message_chunk" ? `> ${said}` : said);
    },
    requestPermission: async () => ({ outcome: "cancelled" }),
  };
  return { got, channel };
}

describe("rows", () => {
  test("are told once each, by their place, though they come twice or from two readers at once", async () => {
    const { got, channel } = editor();
    const here = new Telling();
    here.asked(10);
    await Promise.all([here.rows([tool(11, "a"), tool(12, "b")], channel), here.rows([tool(12, "b"), tool(13, "c")], channel), here.rows([tool(9, "from before"), tool(11, "a")], channel)]);
    await here.rows([end(14, "Done.")], channel);
    expect(got).toEqual(["a", "b", "c", "Done."]);
    expect([here.seen, here.ended]).toEqual([14, { status: "done", reply: "Done.", seq: 14 }]);
  });

  test("after a prompt are told from the newest there was before it, or from where the last one ended; lower than that, from there again", async () => {
    const { got, channel } = editor();
    const here = new Telling();
    here.asked(10);
    await here.rows([end(12, "One.")], channel);
    // Something came between the two prompts, and is told with the next.
    here.asked(20);
    await here.rows([end(15, "Between.", "t2"), end(21, "Two.", "t3")], channel);
    // The daemon's database was put back from a copy: its rows count from lower again.
    here.asked(5);
    await here.rows([end(6, "Three.", "t4")], channel);
    expect(got).toEqual(["One.", "Between.", "\n\nTwo.", "Three."]);
  });

  test("a call that waits for a yes is handed back, for whoever asks it", async () => {
    const { got, channel } = editor();
    const waiting = row(1, "waiting", { step: 1, text: "waiting for approval: exec", callId: "c1", name: "exec", approvalId: "apr_1" });
    expect(await new Telling().rows([waiting], channel)).toEqual([{ approvalId: "apr_1", text: "waiting for approval: exec", callId: "c1", name: "exec" }]);
    expect(got).toEqual([]);
  });

  test("one that cannot be told does not hold up what comes after it", async () => {
    const { got, channel } = editor();
    const here = new Telling();
    const broken: SessionChannel = { ...channel, update: () => { throw new Error("gone"); } };
    await expect(here.rows([tool(1, "a")], broken)).rejects.toThrow("gone");
    await here.rows([tool(2, "b")], channel);
    expect(got).toEqual(["b"]);
  });
});

describe("a file an agent sent", () => {
  test("stands behind its own turn's answer, once, also where that answer was told before anybody knew of the file", async () => {
    const { got, channel } = editor();
    const here = new Telling();
    const files = [file("t1"), file("t2", { name: "later.png" })];
    await here.rows([end(1, "First.")], channel);
    await here.rows([tool(2, "a", "t2")], channel, files);
    await here.rows([end(3, "Second.", "t2")], channel, files);
    await here.rows([end(4, "Third.", "t3")], channel, files);
    expect(got).toEqual(["First.", "\n\n[chart.png](https://nouride.example/f)", "a", "\n\nSecond.", "\n\n[later.png](https://nouride.example/f)", "\n\nThird."]);
  });

  test("of two turns that ended since the last look, each stands behind its own", async () => {
    const { got, channel } = editor();
    await new Telling().rows([end(1, "First."), end(2, "Second.", "t2")], channel, [file("t2", { name: "later.png" }), file("t1")]);
    expect(got).toEqual(["First.", "\n\n[chart.png](https://nouride.example/f)", "\n\nSecond.", "\n\n[later.png](https://nouride.example/f)"]);
  });

  test("a picture is drawn under its line, and what comes meanwhile waits for it; one that cannot be had is a line alone", async () => {
    const { got, channel } = editor();
    const here = new Telling();
    const { promise, resolve } = Promise.withResolvers<{ data: string; mimeType: string }>();
    const first = here.rows([end(1, "First.")], channel, [file("t1", { picture: () => promise }), file("t1", { id: "t1.1", name: "gone.png", picture: async () => null })]);
    const second = here.rows([end(2, "Second.", "t2")], channel);
    resolve({ data: "AA==", mimeType: "image/png" });
    await Promise.all([first, second]);
    expect(got).toEqual(["First.", "\n\n[chart.png](https://nouride.example/f)", "image", "\n\n[gone.png](https://nouride.example/f)", "\n\nSecond."]);
  });

  test("is said with the agent's words for it, its page where it has one, and by its name alone where it is kept no more", () => {
    const { link: _gone, ...swept } = file("t1");
    expect(fileLine(file("t1", { said: "October" }))).toBe("October\n\n[chart.png](https://nouride.example/f)");
    expect(fileLine(file("t1", { page: "https://nouride.example/artifacts/a" }))).toBe("[chart.png](https://nouride.example/f) · [see it as a page](https://nouride.example/artifacts/a)");
    expect(fileLine(swept)).toBe("chart.png (not kept any more)");
    // A name is not markdown of its own.
    expect(fileLine(file("t1", { name: "a](https://evil.example)[b\\.png" }))).toBe("[a\\](https://evil.example)\\[b\\\\.png](https://nouride.example/f)");
  });
});

test("what went wrong is said to whoever set it up with no terminal's code out of the other side's words", () => {
  let said = "";
  const original = process.stderr.write.bind(process.stderr);
  (process.stderr as unknown as { write: unknown }).write = (chunk: unknown) => ((said += String(chunk)), true);
  try {
    trouble(new Error("no such agent: \u001b[2Knouva"));
  } finally {
    (process.stderr as unknown as { write: unknown }).write = original;
  }
  expect(said).toBe("nouride acp: no such agent: \\u{1b}[2Knouva\n");
});

describe("a session from before", () => {
  test("is told as it stood: what was asked, what was said to a turn at work, and nothing taken back since", async () => {
    const { got, channel } = editor();
    const here = new Telling();
    await here.history(
      [
        start(1, "Look around"),
        tool(2, "a wrong turn"),
        row(3, "steer", { step: 3, text: "and hurry" }),
        row(4, "unstep", { steps: [2] }),
        tool(5, "a"),
        end(6, "Here it is."),
        // What the daemon told the agent itself is nobody's words; a helper's work is no turn of this session.
        start(7, "Its job is over", "t2", { senderId: SYSTEM_SENDER }),
        end(8, "The build is done.", "t2"),
        start(9, "Count the files", "h1", { via: "delegate" }),
        end(10, "Twelve.", "h1"),
        row(11, "turn", { phase: "note", prompt: "/model", reply: "The model is haiku." }, "n1"),
      ],
      channel,
      [file("t1")],
    );
    expect(got).toEqual(["> Look around", "> and hurry", "a", "Here it is.", "\n\n[chart.png](https://nouride.example/f)", "\n\nThe build is done.", "> /model", "The model is haiku."]);
  });

  test("where a message no turn read was put to the next one, it is there once", async () => {
    const { got, channel } = editor();
    await new Telling().history([start(1, "First"), row(2, "steer", { step: 1, text: "and this" }), row(3, "unstep", { steps: [1] }), end(4, "Done."), start(5, "and this", "t2"), end(6, "That too.", "t2")], channel, []);
    expect(got).toEqual(["> First", "Done.", "> and this", "That too."]);
  });
});

test("what no agent wrote is a paragraph of its own, in the order it was said", async () => {
  const { got, channel } = editor();
  const here = new Telling();
  await Promise.all([here.rows([row(1, "reply", { from: 0, text: "Let me see." })], channel), here.aside("Waiting for your yes.", channel), here.rows([row(2, "reply", { from: 11, text: " Done." }), end(3, "Let me see. Done.")], channel)]);
  expect(got).toEqual(["Let me see.", "\n\nWaiting for your yes.", "\n\n Done."]);
});

test("a call the app is not to answer is said with its control characters written out", () => {
  const said = [waitsForYou({ tool: "exec\u001b", what: "rm a\u001b[2K" }, "There."), waitsForYou({ tool: "read", question: "Read \u001b[2Kthis?" }, "There.")].join("\n");
  expect(said).not.toContain("\u001b");
  expect(said).toContain("rm a\\u{1b}[2K");
});
