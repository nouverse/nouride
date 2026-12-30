import { expect, spyOn, test } from "bun:test";
import type { Client } from "@nouride/cli-kit";
import { LogBuffer } from "../../engine/src/commons/log-buffer.ts";
import { logs } from "../src/commands/logs.ts";

/** Everything the command printed and the code it exited with. */
async function ran(run: () => Promise<unknown>): Promise<{ out: string; code: number | null }> {
  const lines: string[] = [];
  let code: number | null = null;
  const exit = spyOn(process, "exit").mockImplementation(((c?: number) => {
    code = c ?? 0;
    throw new Error("exited");
  }) as never);
  const log = spyOn(console, "log").mockImplementation((line = "") => void lines.push(String(line)));
  const err = spyOn(console, "error").mockImplementation((line = "") => void lines.push(String(line)));
  try {
    await run();
  } catch (thrown) {
    if ((thrown as Error).message !== "exited") throw thrown;
  } finally {
    exit.mockRestore();
    log.mockRestore();
    err.mockRestore();
  }
  return { out: lines.join("\n"), code };
}

/** `logs -f` over a real ring: `written` lands between the first page and the first poll, and the second poll ends it. */
async function follow(ring: LogBuffer, args: string[], written: string[]) {
  const write = (message: string) => ring.record({ timestamp: new Date().toISOString(), level: "info", component: "x", message });
  write("first");
  let polls = 0;
  // As the route reads the query (`web/control/routes/logs.ts`).
  const answer = (path: string) => {
    const query = new URLSearchParams(path.split("?")[1]);
    const since = query.get("since");
    const entries = ring.query({ limit: Number(query.get("limit")), ...(since ? { since: Number(since) } : {}) });
    return { entries, oldest: ring.oldestSeq(), latest: ring.latestSeq() };
  };
  const client = {
    get: async (path: string) => answer(path),
    softGet: async (path: string) => {
      if (++polls > 1) throw Object.assign(new Error("stop"), { status: 400 });
      written.forEach(write);
      return answer(path);
    },
  } as unknown as Client;
  return ran(() => logs(client, args));
}

test("-n bounds the first page only: a follow prints every line written after it", async () => {
  const { out } = await follow(new LogBuffer(), ["-n", "1", "-f"], ["line-a", "line-b", "line-c"]);
  expect(out).toContain("line-a");
  expect(out).toContain("line-b");
  expect(out).not.toContain("dropped before");
}, 20_000);

test("a follow says how many lines the ring dropped between two polls", async () => {
  const { out } = await follow(new LogBuffer(2), ["-f"], ["line-a", "line-b", "line-c", "line-d"]);
  expect(out).toContain("(2 lines were written and dropped before they could be read)");
  expect(out).toContain("line-d");
}, 20_000);

test("a --level that is no level is misuse, naming the four", async () => {
  const { out, code } = await ran(() => logs({} as Client, ["--level", "warning"]));
  expect(code).toBe(2);
  expect(out).toContain("debug, info, warn or error");
});
