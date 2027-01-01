/**
 * How long transcripts are kept, on the Timeline: a field saved on leaving it, where empty must not read as "for ever".
 */

import { describe, expect, test } from "bun:test";
import { answer, renderPage, RESPONSES, type, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

describe("the days transcripts are kept", () => {
  test("the days field emptied and left saves nothing and shows the number that holds: empty is not for ever", async () => {
    answer({ "/memory/settings": { status: 200, body: { ...(RESPONSES["/memory/settings"] as object), transcriptDays: 180 } } });
    const sent: unknown[] = [];
    await renderPage("/memories?tab=timeline", async (host) => {
      const before = globalThis.fetch;
      globalThis.fetch = ((input: unknown, init?: RequestInit) => {
        if (init?.method === "PUT") sent.push(JSON.parse(String(init.body)));
        return (before as typeof fetch)(input as RequestInfo, init);
      }) as typeof fetch;
      try {
        const field = () => host.querySelector<HTMLInputElement>('input[type="number"][max="3650"]');
        await eventually(() => field()?.value === "180", 2_000, "the days");
        field()!.focus();
        type(field()!, "");
        field()!.blur();
        await eventually(() => field()?.value === "180", 2_000, "the number that holds");
      } finally {
        globalThis.fetch = before;
      }
    });
    expect(sent).toEqual([]);
  });
});
