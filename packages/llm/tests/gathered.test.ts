/**
 * A whole answer read from a stream (`collect.ts`, `gathered`).
 *
 * Asked for in one piece, an answer's headers come once all of it is written, and a request's deadline is for its
 * headers: a mission's reviewer that took longer than that over its verdict was given up on twice, "The model is not
 * responding right now.", and the mission went to a person with nothing checked.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { LLMError, type ChatParams, type LLMProvider, type StreamChunk } from "@nouride/shared";
import { gathered } from "../src/collect.ts";
import { OpenAIProvider } from "../src/openai.ts";
import { noSleep } from "./helpers.ts";

const ask: ChatParams = { model: "m", messages: [{ role: "user", content: "hi" }] };
const on = () => true;

describe("an answer that takes longer than the deadline for its headers", () => {
  const servers: Server[] = [];
  afterEach(() => {
    for (const server of servers.splice(0)) {
      server.closeAllConnections();
      server.close();
    }
  });

  /** A model that writes five words, 100 ms apart: as they come where a stream was asked for, else all at the end. */
  async function slowModel(): Promise<string> {
    const words = ["one ", "two ", "three ", "four ", "five"];
    const server = createServer((req, res) => {
      let body = "";
      req.on("data", (piece) => (body += String(piece)));
      req.on("end", () => {
        const streams = (JSON.parse(body) as { stream?: boolean }).stream === true;
        if (streams) res.writeHead(200, { "content-type": "text/event-stream" });
        let written = 0;
        const tick = setInterval(() => {
          if (written < words.length) {
            const content = words[written++];
            if (streams) res.write(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`);
            return;
          }
          clearInterval(tick);
          if (streams) return void res.end(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "length" }], usage: { prompt_tokens: 7, completion_tokens: 5 } })}\n\ndata: [DONE]\n\n`);
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ choices: [{ message: { content: words.join("") }, finish_reason: "length" }] }));
        }, 100);
        res.on("close", () => clearInterval(tick));
      });
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  }

  test("arrives whole, with why it ended and what it cost; asked for in one piece it was given up on", async () => {
    const provider = new OpenAIProvider({ baseUrl: await slowModel(), apiKey: "k", http: { sleep: noSleep, timeoutMs: 250, streamIdleTimeoutMs: 2_000, maxAttempts: 2 } });
    await expect(provider.chat(ask)).rejects.toThrow(/no response within 250ms/);

    const answer = await gathered(provider, on).chat(ask);
    expect(answer).toMatchObject({ text: "one two three four five", stopReason: "max_tokens", cutAtLimit: true, model: "m", usage: { inputTokens: 7, outputTokens: 5 } });
    expect(answer.usage.latencyMs).toBeGreaterThan(250);
  });
});

/** A provider whose streams go as `scripts` say, one for each request: its pieces, then the failure it ends in. */
function scripted(...scripts: { pieces: string[]; fails?: Error }[]) {
  const asked: ChatParams[] = [];
  let whole = 0;
  const provider = {
    kind: "openai",
    baseUrl: "https://gw.test/v1",
    cacheLifetimeMs: 60_000,
    embed: async () => ({ vectors: [[1]], inputTokens: 1 }),
    chat: async () => ((whole += 1), { text: "in one piece", toolCalls: [], stopReason: "stop", usage: { inputTokens: 1, outputTokens: 1 }, model: "m" }),
    async *stream(params: ChatParams): AsyncIterable<StreamChunk> {
      const script = scripts[asked.push(params) - 1]!;
      for (const delta of script.pieces) yield { type: "text", delta };
      if (script.fails) throw script.fails;
      yield { type: "usage", usage: { inputTokens: 3, outputTokens: script.pieces.length } };
      yield { type: "done", stopReason: "stop" };
    },
  } as unknown as LLMProvider;
  return { provider, asked, whole: () => whole };
}

const brokeOff = () => new LLMError("stream ended mid-reply", 503, { streamCut: true });

describe("a stream that breaks off", () => {
  test("is asked for once more, and the answer is the second's alone", async () => {
    const model = scripted({ pieces: ["half of "], fails: brokeOff() }, { pieces: ["the whole", " answer"] });
    const answer = await gathered(model.provider, on).chat(ask);
    expect(answer).toMatchObject({ text: "the whole answer", usage: { inputTokens: 3, outputTokens: 2 } });
    expect(model.asked).toHaveLength(2);
  });

  test("a second time is a failure, said as it was", async () => {
    const model = scripted({ pieces: [], fails: brokeOff() }, { pieces: ["half"], fails: brokeOff() }, { pieces: ["never asked for"] });
    await expect(gathered(model.provider, on).chat(ask)).rejects.toThrow("stream ended mid-reply");
    expect(model.asked).toHaveLength(2);
  });

  test("is left alone once the caller has stopped, and so is one that failed for another reason", async () => {
    const stop = new AbortController();
    const stopped = scripted({ pieces: ["half"], fails: brokeOff() }, { pieces: ["again"] });
    const asking = gathered(stopped.provider, on).chat({ ...ask, signal: stop.signal });
    stop.abort();
    await expect(asking).rejects.toThrow("stream ended mid-reply");
    expect(stopped.asked).toHaveLength(1);

    const refused = scripted({ pieces: [], fails: new LLMError("400 Bad Request", 400) }, { pieces: ["again"] });
    await expect(gathered(refused.provider, on).chat(ask)).rejects.toThrow("400 Bad Request");
    expect(refused.asked).toHaveLength(1);
  });
});

test("with streams switched off the answer is asked for in one piece, from the next request on; the rest of the provider is as it was", async () => {
  const model = scripted({ pieces: ["from a stream"] });
  let streams = true;
  const provider = gathered(model.provider, () => streams);
  expect((await provider.chat(ask)).text).toBe("from a stream");
  streams = false;
  expect((await provider.chat(ask)).text).toBe("in one piece");
  expect([model.asked.length, model.whole()]).toEqual([1, 1]);

  expect(provider).toMatchObject({ kind: "openai", baseUrl: "https://gw.test/v1", cacheLifetimeMs: 60_000 });
  expect(await provider.embed!({ model: "e", input: ["a"] })).toEqual({ vectors: [[1]], inputTokens: 1 });
});
