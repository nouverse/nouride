/**
 * What is known of each agent's coding CLI sign-in, and the asking (`modules/external-agents/sign-in-checks.ts`).
 *
 * The pages that list accounts waited for every CLI to be asked, one after another, with nothing drawn, and a restart
 * forgot every answer. Each case here is a way that came back, or a way the fix could lie: a look that waits for a
 * CLI, a second ask started beside one still running, an old answer shown as if it were new, one agent's slow CLI
 * holding another's row, an answer from before a sign-in kept after it, a restart that knows nothing.
 */

import { describe, expect, test } from "bun:test";
import type { LoadedAgent } from "@nouride/shared";
import { cliSignInChecksState } from "@/commons/daemon-state.ts";
import { SignInChecks, type SignInFound } from "@/modules/external-agents/sign-in-checks.ts";
import { stateRows } from "../helpers.ts";
import { eventually } from "../wait.ts";

const agent = (id: string): LoadedAgent => ({ config: { id } }) as LoadedAgent;
const NIX = agent("nix");
const NOX = agent("nox");
const STANDS_MS = 600_000;

/** Checks over a CLI a test answers for by hand: each ask waits until the test lets it go. */
function bench(file?: ReturnType<typeof cliSignInChecksState>) {
  let clock = 1_000_000;
  const asked: { key: string; answer: (found: SignInFound) => void; fail: (err: Error) => void }[] = [];
  const checks = new SignInChecks({
    probe: (who, profile) => new Promise<SignInFound>((answer, fail) => void asked.push({ key: `${who.config.id}|${profile}`, answer, fail })),
    standsMs: STANDS_MS,
    now: () => clock,
    ...(file ? { file } : {}),
  });
  /** The CLI answers the oldest ask still open for this agent and account. */
  const answers = async (key: string, found: SignInFound | Error) => {
    await eventually(() => asked.some((one) => one.key === key), 2_000, `an ask of ${key}`);
    const one = asked.splice(asked.findIndex((entry) => entry.key === key), 1)[0]!;
    if (found instanceof Error) one.fail(found);
    else one.answer(found);
    // The answer is kept a turn of the loop after the CLI gave it.
    await new Promise((done) => setImmediate(done));
  };
  /** The asks the CLI holds open now, once the turn of the loop a glance starts one in has passed. */
  const open = async (): Promise<string[]> => {
    await new Promise((done) => setImmediate(done));
    return asked.map((one) => one.key);
  };
  return { checks, asked, answers, open, pass: (ms: number) => void (clock += ms), now: () => clock };
}

const IN: SignInFound = { signedIn: true, reason: null };
const OUT: SignInFound = { signedIn: false, reason: "Fake CLI is not signed in" };

describe("a glance", () => {
  test("with nothing known answers at once that it is being asked, and has the answer once the CLI gave it", async () => {
    const b = bench();
    // Not waited for: the CLI has not answered, and will not until the test says.
    expect(b.checks.glance(NIX, "work")).toEqual({ signedIn: null, reason: null, checking: true });
    expect(await b.open()).toEqual(["nix|work"]);
    await b.answers("nix|work", IN);
    expect(b.checks.glance(NIX, "work")).toEqual({ signedIn: true, reason: null, checkedAt: b.now() });
  });

  test("of an answer that still stands asks nothing again", async () => {
    const b = bench();
    b.checks.glance(NIX, "work");
    await b.answers("nix|work", OUT);
    b.pass(STANDS_MS - 1);
    expect(b.checks.glance(NIX, "work")).toEqual({ ...OUT, checkedAt: b.now() - (STANDS_MS - 1) });
    expect(await b.open()).toEqual([]);
  });

  test("of an answer past its standing shows it, with when it was found, and asks again behind it: once", async () => {
    const b = bench();
    b.checks.glance(NIX, "work");
    await b.answers("nix|work", OUT);
    const found = b.now();
    b.pass(STANDS_MS);
    for (let look = 0; look < 3; look += 1) expect(b.checks.glance(NIX, "work")).toEqual({ ...OUT, checkedAt: found, checking: true });
    // Three looks, one ask: each started a CLI of its own before.
    expect(await b.open()).toEqual(["nix|work"]);
    await b.answers("nix|work", IN);
    expect(b.checks.glance(NIX, "work")).toEqual({ ...IN, checkedAt: b.now() });
  });

  test("asked fresh asks again though the answer stands, and shows the one before meanwhile", async () => {
    const b = bench();
    b.checks.glance(NIX, "work");
    await b.answers("nix|work", IN);
    expect(b.checks.glance(NIX, "work", true)).toEqual({ ...IN, checkedAt: b.now(), checking: true });
    expect(await b.open()).toEqual(["nix|work"]);
  });

  test("of a CLI that throws keeps why, and does not ask again until that no longer stands", async () => {
    const b = bench();
    b.checks.glance(NIX, "work");
    await b.answers("nix|work", new Error("the CLI is not installed"));
    expect(b.checks.glance(NIX, "work")).toEqual({ signedIn: null, reason: "the CLI is not installed", checkedAt: b.now() });
    expect(await b.open()).toEqual([]);
  });
});

describe("an ask", () => {
  test("waits for the answer, takes the one kept while it stands, and asks again once it does not", async () => {
    const b = bench();
    const first = b.checks.ask(NIX, "work");
    await b.answers("nix|work", IN);
    expect(await first).toEqual(IN);
    expect(await b.checks.ask(NIX, "work")).toEqual(IN);
    expect(await b.open()).toEqual([]);
    b.pass(STANDS_MS);
    const again = b.checks.ask(NIX, "work");
    await b.answers("nix|work", OUT);
    expect(await again).toEqual(OUT);
  });

  test("while one is on its way is that one, fresh or not: a second CLI is not started beside it", async () => {
    const b = bench();
    b.checks.glance(NIX, "work");
    const waiting = [b.checks.ask(NIX, "work"), b.checks.ask(NIX, "work", true)];
    await b.answers("nix|work", IN);
    expect(await Promise.all(waiting)).toEqual([IN, IN]);
    expect(await b.open()).toEqual([]);
  });
});

describe("side by side", () => {
  test("one agent's accounts are asked one at a time; another agent's is asked beside them", async () => {
    const b = bench();
    b.checks.glance(NIX, "work");
    b.checks.glance(NIX, "home");
    b.checks.glance(NOX, "work");
    // Nix's second waits for its first, each a CLI of a few hundred MB. Nox's own does not wait for Nix's.
    expect((await b.open()).sort()).toEqual(["nix|work", "nox|work"]);
    // A slow CLI holds its own rows and nobody else's: Nox's answer lands while Nix's first is still out.
    await b.answers("nox|work", IN);
    expect(b.checks.glance(NOX, "work")).toEqual({ ...IN, checkedAt: b.now() });
    expect(b.checks.glance(NIX, "home")).toEqual({ signedIn: null, reason: null, checking: true });
    await b.answers("nix|work", IN);
    await b.answers("nix|home", OUT);
    expect(b.checks.glance(NIX, "home")).toEqual({ ...OUT, checkedAt: b.now() });
  });
});

describe("what was found and is no longer true", () => {
  test("is forgotten for the ones named and kept for the rest", async () => {
    const b = bench();
    for (const [who, profile] of [[NIX, "work"], [NIX, "home"], [NOX, "work"]] as const) b.checks.glance(who, profile);
    await b.answers("nix|work", OUT);
    await b.answers("nix|home", OUT);
    await b.answers("nox|work", OUT);
    // The account `work` was signed in just now: every agent's answer for it is older than that.
    b.checks.forget((_agent, profile) => profile === "work");
    expect(b.checks.glance(NIX, "home")).toEqual({ ...OUT, checkedAt: b.now() });
    expect(b.checks.glance(NIX, "work")).toEqual({ signedIn: null, reason: null, checking: true });
    expect(b.checks.glance(NOX, "work")).toEqual({ signedIn: null, reason: null, checking: true });
  });

  test("an ask that began before the change is not kept when it lands", async () => {
    const b = bench();
    b.checks.glance(NIX, "work");
    // Signed in while its CLI was being asked: the answer on its way says signed out, of a moment before.
    b.checks.forget((id) => id === "nix");
    const after = b.checks.glance(NIX, "work");
    expect(after).toEqual({ signedIn: null, reason: null, checking: true });
    await b.answers("nix|work", OUT);
    expect(b.checks.glance(NIX, "work")).toEqual({ signedIn: null, reason: null, checking: true });
    await b.answers("nix|work", IN);
    expect(b.checks.glance(NIX, "work")).toEqual({ ...IN, checkedAt: b.now() });
  });
});

describe("across a restart", () => {
  test("what was found is kept: the next process answers at once with it and when, and asks again behind it", async () => {
    const rows = stateRows();
    const before = bench(cliSignInChecksState(rows));
    before.checks.glance(NIX, "work");
    await before.answers("nix|work", IN);
    const found = before.now();

    // The next process, the daemon down a quarter of an hour: nothing in memory, and the answer past its standing.
    const after = bench(cliSignInChecksState(rows));
    after.pass(900_000);
    expect(after.checks.glance(NIX, "work")).toEqual({ ...IN, checkedAt: found, checking: true });
    expect(after.checks.glance(NOX, "work")).toEqual({ signedIn: null, reason: null, checking: true });
  });

  test("what is forgotten is forgotten where it is kept too", async () => {
    const rows = stateRows();
    const b = bench(cliSignInChecksState(rows));
    b.checks.glance(NIX, "work");
    b.checks.glance(NOX, "work");
    await b.answers("nix|work", IN);
    await b.answers("nox|work", OUT);
    b.checks.forget((id) => id === "nix");
    expect(Object.keys(cliSignInChecksState(rows).load())).toEqual(["nox|work"]);
  });

  test("a row that is not an answer is left out, and the rest read", () => {
    const rows = stateRows();
    rows.set("cli-sign-ins", JSON.stringify({ good: { signedIn: false, reason: "why", at: 5 }, unknown: { signedIn: null, reason: null, at: 6 }, noTime: { signedIn: true, reason: null }, wrong: { signedIn: "yes", reason: null, at: 7 }, worse: 7 }));
    expect(cliSignInChecksState(rows).load()).toEqual({ good: { signedIn: false, reason: "why", at: 5 }, unknown: { signedIn: null, reason: null, at: 6 } });
    rows.set("cli-sign-ins", "[1, 2]");
    expect(cliSignInChecksState(rows).load()).toEqual({});
  });
});
