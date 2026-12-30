/**
 * Following a restart back (`commons/lib/restart.ts`, config-restart-ux): the page holds its queries while the daemon
 * is away, waits for the session's own answer, then refetches in place — or reloads into a build that changed — and a
 * restart nobody here asked for never reloads the page out from under whoever is typing in it.
 *
 * Driven through `follow` with a scripted daemon: each look at `/health` is the next answer in a list.
 */

import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import type { HealthPayload } from "@nouride/wire";
import { afterSlowAnswer, entryScript, follow, following, forgetRestart, markRestartPending, readBySince, restartPending, restartState, type RestartIo } from "@/commons/lib/restart";
import { POLL_MS } from "@/commons/lib/restart-watch";
import { eventually } from "./wait.ts";

const health = (uptime: number, status: HealthPayload["status"] = "ok", version = "0.7.11"): HealthPayload => ({ status, uptime, version, agents: 1, gateways: {} });

/** A daemon that answers `/health` from `looks` in turn, `/auth/me` after `meAfter` asks, and serves `served`. */
function scripted(input: { looks: (HealthPayload | null)[]; served?: string; page?: string; meAfter?: number }) {
  const log: string[] = [];
  let at = Date.now();
  let asked = 0;
  const looks = [...input.looks];
  const io: RestartIo = {
    health: async () => {
      const next = looks.length > 1 ? looks.shift()! : looks[0]!;
      log.push(`health:${next ? `${next.status}/${next.uptime}` : "none"}`);
      return next;
    },
    answersForSession: async () => {
      asked += 1;
      const answers = asked > (input.meAfter ?? 0);
      log.push(`me:${answers ? "answers" : "not yet"}`);
      return answers;
    },
    servedBuild: async () => input.served ?? "/dashboard/assets/index-aaaa.js",
    pageBuild: () => input.page ?? "/dashboard/assets/index-aaaa.js",
    setOnline: (online) => log.push(online ? "queries run" : "queries held"),
    refetchAll: () => log.push("refetch"),
    reload: () => log.push("reload"),
    now: () => at,
    sleep: async (ms) => {
      at += Math.max(ms, POLL_MS);
    },
  };
  return { io, log };
}

/**
 * The follower is the module's, and bun runs every test file in one process: each test starts from a tab that never
 * followed a restart, whatever order the tests run in, and leaves none behind for the file after this one.
 */
beforeEach(forgetRestart);
afterAll(forgetRestart);

describe("a restart asked for here", () => {
  test("holds the page's queries once the daemon is away, waits for the session's answer, then refetches in place", async () => {
    const { io, log } = scripted({ looks: [health(3_600), null, health(2, "starting"), health(3)], meAfter: 1 });
    await follow(io, { kind: "restart", before: 3_600, note: "waiting for 1 turn" });
    // The old process still answering is waiting, and holds nothing: the page keeps working while it finishes.
    expect(log.indexOf("queries held")).toBeGreaterThan(log.indexOf("health:ok/3600"));
    // Nothing is refetched into a daemon that is starting, or before the session answers.
    expect(log.slice(log.indexOf("health:ok/3"))).toEqual(["health:ok/3", "me:not yet", "me:answers", "queries run", "refetch", "queries run"]);
    expect(log).not.toContain("reload");
  });

  test("going down at once holds the queries from the start, and says restarting — not waiting for work", async () => {
    const { io, log } = scripted({ looks: [null, health(1)] });
    const said: string[] = [];
    const look = io.health;
    io.health = async () => {
      said.push(restartState().phase);
      return await look();
    };
    await follow(io, { kind: "restart", before: 50, held: true });
    expect(said[0]).toBe("restarting");
    expect(log[0]).toBe("queries held");
    expect(log).toContain("refetch");
  });

  test("back on another build reloads into it — and refetches nothing into the page that is going", async () => {
    const { io, log } = scripted({ looks: [null, health(1)], served: "/dashboard/assets/index-bbbb.js" });
    await follow(io, { kind: "restart", before: 50 });
    expect(log.at(-1)).toBe("reload");
    expect(log).not.toContain("refetch");
    // Held to the end: a query let loose now would ask the new daemon with the old code.
    expect(log.filter((entry) => entry.startsWith("queries")).at(-1)).toBe("queries held");
  });

  test("one unanswered look while it finishes its work lets the queries run again, and is not the restart", async () => {
    const { io, log } = scripted({ looks: [health(999), null, health(1_005), null, health(2)] });
    await follow(io, { kind: "restart", before: 998 });
    expect(log.slice(0, 6)).toEqual(["health:ok/999", "health:none", "queries held", "health:ok/1005", "queries run", "health:none"]);
    expect(log.indexOf("me:answers")).toBeGreaterThan(log.indexOf("health:ok/2"));
  });

  test("a restart applies every save that waited for one; a blip applies none", async () => {
    markRestartPending("Web search");
    await follow(scripted({ looks: [health(9_000)] }).io, { kind: "outage", before: null, held: true });
    expect(restartPending()).toEqual(["Web search"]);
    // Nor one whose first looks find nothing: a phone's Wi-Fi coming back, the same process behind it.
    await follow(scripted({ looks: [null, null, health(90_000)] }).io, { kind: "outage", before: null, held: true });
    expect(restartPending()).toEqual(["Web search"]);
    await follow(scripted({ looks: [null, health(1)] }).io, { kind: "restart", before: 50 });
    expect(restartPending()).toEqual([]);
    // One made in the same press as the restart, too: `/health` says its uptime in whole seconds, and by those the
    // process began before it.
    markRestartPending("LLM gateway", Date.now() + 3_500);
    await follow(scripted({ looks: [null, health(1)] }).io, { kind: "restart", before: 50 });
    expect(restartPending()).toEqual([]);
  });

  test("a restart nobody here asked for applies them too", async () => {
    markRestartPending("Web search");
    await follow(scripted({ looks: [null, health(1)] }).io, { kind: "outage", before: null, held: true });
    expect(restartPending()).toEqual([]);
  });

  test("…also one this tab noticed late: the process that answers began after the save", async () => {
    const minuteAgo = Date.now() - 60_000;
    for (const looks of [[health(10, "starting"), health(14)], [health(14)], [null, health(40)]]) {
      markRestartPending("Web search", minuteAgo);
      await follow(scripted({ looks }).io, { kind: "outage", before: null, held: true });
      expect(restartPending()).toEqual([]);
    }
  });

  test("an answer of its health applies what was saved before the process began, and nothing saved since", () => {
    const now = Date.now();
    markRestartPending("Web search", now - 600_000);
    markRestartPending("Spend cap", now - 10_000);
    readBySince(3_600, now);
    expect(restartPending()).toEqual(["Web search", "Spend cap"]);
    readBySince(60, now);
    expect(restartPending()).toEqual(["Spend cap"]);
    // Saved once more since that process began: it waits again.
    markRestartPending("Spend cap", now);
    readBySince(5, now);
    expect(restartPending()).toEqual(["Spend cap"]);
  });
});

describe("a restart nobody here asked for", () => {
  test("a blip — the same process answering again — refetches and holds nothing back", async () => {
    const { io, log } = scripted({ looks: [health(9_000)] });
    await follow(io, { kind: "outage", before: null, held: true });
    expect(log).toEqual(["queries held", "health:ok/9000", "me:answers", "queries run", "refetch", "queries run"]);
  });

  test("back on another build does not reload: whoever is typing here did not ask for it", async () => {
    const { io, log } = scripted({ looks: [null, null, health(1)], served: "/dashboard/assets/index-bbbb.js" });
    await follow(io, { kind: "outage", before: null, held: true });
    expect(log).not.toContain("reload");
    expect(log).toContain("refetch");
  });
});

/**
 * "Review now" on Skills ran for minutes, the client gave up on it at its own seconds, and the strip said Nouride was
 * probably restarting while it worked on and answered everything else. A request that ran out of time is a slow route
 * until `/health` is silent too.
 */
describe("a request that ran out of the page's patience", () => {
  test("says nothing and holds nothing while the daemon answers its health", async () => {
    const { io, log } = scripted({ looks: [health(9_000)] });
    const said: string[] = [];
    const look = io.health;
    io.health = async () => {
      const answer = await look();
      said.push(restartState().phase);
      return answer;
    };
    await afterSlowAnswer(io);
    expect(log).toEqual(["health:ok/9000"]);
    expect(said).toEqual(["idle"]);
    expect(restartState().phase).toBe("idle");
  });

  test("is followed as an outage once its health is silent too, or says it is going down", async () => {
    for (const first of [null, health(9_000, "shutting_down")]) {
      const { io, log } = scripted({ looks: [first, null, health(1)] });
      await afterSlowAnswer(io);
      expect(log.slice(0, 2)).toEqual([`health:${first ? "shutting_down/9000" : "none"}`, "queries held"]);
      expect(log.slice(-3)).toEqual(["queries run", "refetch", "queries run"]);
      expect(restartState().phase).toBe("idle");
    }
  });

  test("two at once look once", async () => {
    const { io, log } = scripted({ looks: [health(9_000)] });
    await Promise.all([afterSlowAnswer(io), afterSlowAnswer(io)]);
    expect(log).toEqual(["health:ok/9000"]);
  });
});

describe("an update's restart", () => {
  test("back on the version installed reloads, whatever the build says", async () => {
    const { io, log } = scripted({ looks: [health(3_600, "ok", "0.7.10"), null, health(2, "ok", "0.7.11")] });
    await follow(io, { kind: "install", before: 3_600, expected: "v0.7.11", note: "installed" });
    expect(log.at(-1)).toBe("reload");
  });

  test("back on another version is a rollback: said, the page kept, its queries let go", async () => {
    const { io, log } = scripted({ looks: [null, health(2, "ok", "0.7.10")] });
    await follow(io, { kind: "install", before: 3_600, expected: "v0.7.11", note: "installed" });
    expect(log).not.toContain("reload");
    expect(log.slice(-2)).toEqual(["refetch", "queries run"]);
  });
});

/**
 * What starting another follow waits for. It was any phase but idle, and a rollback's and a stuck follow's phase stay to
 * be said: the next outage in that tab went unfollowed — no strip, nothing held — and Restart did nothing. Found when the
 * test above ran before the mount test on Linux, which then waited for a strip that never came.
 */
describe("what counts as following", () => {
  test("a follow while it runs; not one that ended in a rollback or stuck, though both are still said", async () => {
    const during: boolean[] = [];
    const rolledBack = scripted({ looks: [null, health(2, "ok", "0.7.10")] });
    const look = rolledBack.io.health;
    rolledBack.io.health = async () => {
      during.push(following());
      return look();
    };
    await follow(rolledBack.io, { kind: "install", before: 3_600, expected: "v0.7.11", note: "installed" });
    expect(during.every(Boolean)).toBe(true);
    expect({ phase: restartState().phase, following: following() }).toEqual({ phase: "rolled-back", following: false });

    // Nothing answers for longer than a restart takes: said, and over. The first look at the clock is when it began.
    const { io } = scripted({ looks: [null] });
    const started = io.now();
    let looked = 0;
    io.now = () => (looked++ === 0 ? started : started + 13 * 60 * 60_000);
    await follow(io, { kind: "restart", before: 50 });
    expect({ phase: restartState().phase, following: following() }).toEqual({ phase: "stuck", following: false });
  });
});

/**
 * A test that ended while a restart was followed left the follow polling: it found no daemon in the answers of the files
 * after it and held their queries, so a page there never drew what it had asked for.
 */
describe("a follow the tab has forgotten", () => {
  /** A follow stopped at the `nth` time it waits for `at`, until `go`. */
  async function stoppedAt(at: "sleep" | "health" | "answersForSession" | "servedBuild", nth: number, start: Parameters<typeof follow>[1]) {
    const { io, log } = scripted({ looks: [null, health(2, "ok", "0.7.11")], served: "/dashboard/assets/index-bbbb.js", meAfter: 1 });
    let go: () => void = () => {};
    let times = 0;
    const real = io[at] as (ms: number) => Promise<unknown>;
    Object.assign(io, {
      [at]: async (ms: number) => {
        times += 1;
        if (times === nth) await new Promise<void>((resolve) => (go = resolve));
        return await real(ms);
      },
    });
    const over = follow(io, start);
    await eventually(() => times === nth, 2_000, `${at}, the ${nth}. time`);
    return { log, go: () => go(), over };
  }

  test("lets its queries run at once, and holds, refetches, reloads and says nothing more, whatever it waited for", async () => {
    const restart = { kind: "restart", before: 50, held: true } as const;
    const install = { kind: "install", before: 50, expected: "v0.7.11", held: true } as const;
    // Back on the version before: a rollback, which would be said on the update page's card.
    const undone = { ...install, expected: "v0.7.12" } as const;
    for (const [at, nth, start] of [["sleep", 1, restart], ["health", 1, restart], ["answersForSession", 1, restart], ["answersForSession", 2, restart], ["answersForSession", 2, undone], ["servedBuild", 1, restart], ["sleep", 4, install]] as const) {
      const { log, go, over } = await stoppedAt(at, nth, start);
      expect([at, following()]).toEqual([at, true]);
      forgetRestart();
      expect([at, log.at(-1)]).toEqual([at, "queries run"]);
      const then = log.length;
      go();
      await over;
      // At most the one answer it was waiting for, or the look after its pause.
      expect([at, nth, log.slice(then).slice(1), log.slice(then).filter((entry) => /queries|refetch|reload/.test(entry))]).toEqual([at, nth, [], []]);
      expect([at, restartState().phase, following()]).toEqual([at, "idle", false]);
    }
  });

  test("does not end the one followed after it", async () => {
    const first = await stoppedAt("health", 1, { kind: "restart", before: 50 });
    forgetRestart();
    const second = await stoppedAt("health", 1, { kind: "restart", before: 60 });
    first.go();
    await first.over;
    expect([following(), restartState().phase]).toEqual([true, "waiting"]);
    second.go();
    await second.over;
    expect([following(), second.log.at(-1)]).toEqual([false, "reload"]);
  });
});

describe("which build a page is", () => {
  test("is the hashed module script index.html loads, not the theme script before it", () => {
    const html = `<!doctype html><html><head><script src="/dashboard/theme-boot.js"></script>
      <script type="module" crossorigin src="/dashboard/assets/index-Ab12Cd.js"></script>
      <link rel="stylesheet" href="/dashboard/assets/index-Ef34.css"></head></html>`;
    expect(entryScript(html)).toBe("/dashboard/assets/index-Ab12Cd.js");
    expect(entryScript("<html><body>no scripts</body></html>")).toBeNull();
  });
});
