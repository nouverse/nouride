/**
 * The scan of which coding CLIs are installed, kept (`KeptScan`, `modules/external-agents/scan.ts`).
 *
 * Every page that lists the CLIs waited for each one to say its version whenever the last read was a minute old, and
 * at the first look after a start: a second and a half on a live box just started, before a row was drawn. A look
 * takes what was last read and the read is made again behind it. Each case is a way that could lie: an old answer
 * that never gets replaced, a look that waits when it need not, a fresh ask that takes the old answer, an install
 * that changed and is still listed as it was.
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { CliRow } from "@nouride/acp";
import { ExternalAgents } from "@/modules/external-agents/index.ts";
import { KeptScan, type ScannedCli } from "@/modules/external-agents/scan.ts";

const ROW = { id: "solo", name: "Solo CLI", command: "solo", args: [], install: "" } as unknown as CliRow;
const STANDS_MS = 60_000;

/** A scan a test answers by hand: each read of the CLI waits until the test says which version it found. */
function bench() {
  let clock = 1_000_000;
  const open: ((version: string) => void)[] = [];
  const kept = new KeptScan({
    rows: () => [ROW],
    scan: (row) => new Promise<ScannedCli>((found) => void open.push((version) => found({ id: row.id, name: row.name, command: row.command, installed: true, version, install: row.install, login: false }))),
    standsMs: STANDS_MS,
    now: () => clock,
  });
  const versions = async (read: Promise<ScannedCli[]>) => (await read).map((cli) => cli.version);
  /** Whether a read has answered yet, a turn of the loop after it was asked. */
  const answered = async (read: Promise<unknown>) => {
    let done = false;
    void read.then(() => void (done = true));
    await new Promise((turn) => setImmediate(turn));
    return done;
  };
  return { kept, open, versions, answered, pass: (ms: number) => void (clock += ms) };
}

describe("the scan, kept", () => {
  test("the first look waits for the read, and the looks after it take that answer without another", async () => {
    const b = bench();
    const first = b.kept.read();
    expect(await b.answered(first)).toBe(false);
    b.open.shift()!("1.0");
    expect(await b.versions(first)).toEqual(["1.0"]);
    b.pass(STANDS_MS);
    expect(await b.versions(b.kept.read())).toEqual(["1.0"]);
    expect(b.open).toHaveLength(0);
  });

  test("past its standing, a look takes the answer before at once and the CLI is read again behind it: once", async () => {
    const b = bench();
    const first = b.kept.read();
    b.open.shift()!("1.0");
    await first;
    b.pass(STANDS_MS + 1);
    // The CLI is updated meanwhile, and its new read is held open: the look does not wait for it.
    for (let look = 0; look < 3; look += 1) expect(await b.versions(b.kept.read())).toEqual(["1.0"]);
    expect(b.open).toHaveLength(1);
    b.open.shift()!("2.0");
    await new Promise((turn) => setImmediate(turn));
    expect(await b.versions(b.kept.read())).toEqual(["2.0"]);
  });

  test("asked fresh waits for a new read, though the answer before still stands", async () => {
    const b = bench();
    const first = b.kept.read();
    b.open.shift()!("1.0");
    await first;
    const fresh = b.kept.read(true);
    expect(await b.answered(fresh)).toBe(false);
    b.open.shift()!("2.0");
    expect(await b.versions(fresh)).toEqual(["2.0"]);
  });

  test("forgotten, the next look waits for a new read: the install changed, and the answer before is not shown", async () => {
    const b = bench();
    const first = b.kept.read();
    b.open.shift()!("1.0");
    await first;
    b.kept.forget();
    const next = b.kept.read();
    expect(await b.answered(next)).toBe(false);
    b.open.shift()!("2.0");
    expect(await b.versions(next)).toEqual(["2.0"]);
  });
});

describe("the service", () => {
  const timers: ReturnType<typeof setInterval>[] = [];
  afterEach(() => {
    for (const timer of timers.splice(0)) clearInterval(timer);
  });

  test("reads what is installed as it starts, so the first look at a page finds it done", async () => {
    const scanned: string[] = [];
    const service = new ExternalAgents({
      rows: () => [ROW],
      workspaceDir: () => "/tmp",
      secretsFor: () => ({}),
      sessions: { load: () => ({}), save: () => {} },
      scan: async (row) => (scanned.push(row.id), { id: row.id, name: row.name, command: row.command, installed: true, version: "1.0", install: row.install, login: false }),
    });
    expect(scanned).toEqual([]);
    timers.push(service.start());
    expect(scanned).toEqual(["solo"]);
    // The look that comes after takes that read: the CLI is not asked a second time.
    expect((await service.scan()).map((cli) => cli.version)).toEqual(["1.0"]);
    expect(scanned).toEqual(["solo"]);
  });
});
