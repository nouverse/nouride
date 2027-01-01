/**
 * How much of an answer `web_fetch` takes in. It kept the first 200 KB of a page and read all of it for that: a page of
 * 1.5 GB took two seconds and two gigabytes, and one without an end took what memory there was.
 */

import { describe, expect, test } from "bun:test";
import { createWebFetchTool } from "@/modules/tools/builtins/web/index.ts";
import type { ToolContext } from "@nouride/shared";

const CAP = 200 * 1024;
const ctx = { signal: new AbortController().signal } as ToolContext;

/** An answer of one piece again and again, up to a gigabyte, and how much of it was asked for. */
function goingOn(piece: string, before = "") {
  const seen = { bytes: 0, letGo: false };
  const bytes = new TextEncoder().encode(piece);
  const body = new ReadableStream<Uint8Array>({
    start: (controller) => controller.enqueue(new TextEncoder().encode(before)),
    pull(controller) {
      if (seen.bytes > 1024 ** 3) return controller.close();
      seen.bytes += bytes.byteLength;
      controller.enqueue(bytes);
    },
    cancel() {
      seen.letGo = true;
    },
  });
  return { body, seen };
}

/** A tool whose addresses answer as `answers` says, by path, and the signals its requests were given. */
function toolServing(answers: Record<string, () => Response>) {
  const signals: AbortSignal[] = [];
  const tool = createWebFetchTool({
    checkUrlImpl: async () => ({ allowed: true }),
    fetchImpl: (async (url: string, init: RequestInit) => {
      signals.push(init.signal!);
      return answers[new URL(url).pathname]?.() ?? new Response("", { status: 404 });
    }) as unknown as typeof fetch,
  });
  return { tool, signals };
}

const html = { headers: { "content-type": "text/html" } };
const plain = { headers: { "content-type": "text/plain" } };

describe("a page that goes on", () => {
  test("is read to the size that is kept and let go of, and the answer says it is a beginning", async () => {
    const { body, seen } = goingOn(`<p>${"word ".repeat(2000)}</p>`);
    const result = await toolServing({ "/": () => new Response(body, html) }).tool.execute({ url: "https://example.com/" }, ctx);

    expect(result.isError).toBe(false);
    expect(result.content).toContain("word word");
    expect(result.content).toContain("[Truncated at the 200KB fetch cap");
    expect(seen.letGo).toBe(true);
    expect(seen.bytes).toBeLessThan(4 * CAP);
  });

  test("keeps as many characters as before in a script of three bytes each, and no half of one", async () => {
    const fetched = async (page: string) => {
      const result = await toolServing({ "/": () => new Response(page, plain) }).tool.execute({ url: "https://example.com/" }, ctx);
      return { content: String(result.content), metadata: result.metadata as { bytes: number; truncated?: boolean } };
    };
    const whole = await fetched("字".repeat(CAP));
    expect([whole.metadata.bytes, whole.metadata.truncated]).toEqual([CAP, undefined]);

    const cut = await fetched(`a${"字".repeat(2 * CAP)}`);
    expect([cut.metadata.bytes, cut.metadata.truncated]).toEqual([CAP, true]);
    expect(cut.content).not.toContain("\uFFFD");
  });
});

describe("a body nobody reads", () => {
  test("is let go of with the call: an error's, and a redirect's", async () => {
    const cases: Record<string, () => Response>[] = [
      { "/": () => new Response(goingOn("x").body, { status: 500 }) },
      { "/": () => new Response(goingOn("x").body, { status: 302, headers: { location: "/next" } }), "/next": () => new Response("There.", plain) },
    ];
    for (const answers of cases) {
      const { tool, signals } = toolServing(answers);
      await tool.execute({ url: "https://example.com/" }, ctx);
      expect(signals.map((signal) => signal.aborted)).toEqual(signals.map(() => true));
    }
  });
});

describe("a `robots.txt`", () => {
  const sitemapWith = async (robots: () => Response) => {
    const answers = { "/": () => new Response("<body><p>Here.</p></body>", html), "/robots.txt": robots };
    const result = await toolServing(answers).tool.execute({ url: "https://example.com/" }, ctx);
    return /^sitemap: "(.*)"$/m.exec(String(result.content))?.[1];
  };

  test("that goes on is read to its size, and the sitemap at its start is found", async () => {
    const { body, seen } = goingOn("# more\n".repeat(500), "User-agent: *\r\n  Sitemap: https://example.com/map.xml \r\n");
    expect(await sitemapWith(() => new Response(body))).toBe("https://example.com/map.xml");
    expect(seen.letGo).toBe(true);
    expect(seen.bytes).toBeLessThan(CAP);
  });

  test("of nothing but line ends is looked through once", async () => {
    const began = performance.now();
    expect(await sitemapWith(() => new Response(`${"\n".repeat(60_000)}Disallow: /`))).toBeUndefined();
    expect(performance.now() - began).toBeLessThan(1000);
  });
});
