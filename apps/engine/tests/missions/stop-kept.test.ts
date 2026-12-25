/**
 * What a mission keeps when it is ended over a turn still at work: the turn's count, and a word about the work it left.
 *
 * A stop ends the mission and then its turn, so the turn's end found a mission that had ended and counted nothing. A
 * coding CLI's mission is one long turn: msn_fec04791 was stopped at 26.7M tokens with seven files staged, and its record
 * read 0 turns and tokens unknown while its notice said "stopped by agent nix" and nothing of the files.
 */

import { describe, expect, test } from "bun:test";
import { leftLine } from "@/modules/missions/notices.ts";
import { tellEnded } from "@/modules/missions/results.ts";
import { missionsHarness } from "./harness.ts";

const cli = (agentId: string) => agentId === "nova";

describe("a turn cut short by its mission's end", () => {
  test("a stop still counts it: its turn and its tokens, on the record", async () => {
    const h = await missionsHarness({ runsOnCli: cli, helperTokens: () => 500 });
    const mission = await h.start();
    // The stop comes while the turn is at work; the turn's end comes after it, as a cancelled CLI's does.
    h.turn(mission, { tokens: 26_742_673 }, () => h.missions.stop(mission.id, "Gading"));
    const stopped = h.store.get(mission.id)!;
    expect(stopped.status).toBe("stopped");
    expect(stopped).toMatchObject({ turnsUsed: 1, tokensUsed: 26_742_673 + 500, cliTurns: 1, cliUnreported: 0 });
    // Known, where it read "tokens unknown (the CLI reports none)".
    expect(h.missions.limitsShown(stopped)).toEqual({ turns: false, tokens: "known" });
    expect(h.missions.limitsLine(stopped)).toContain("26.7M of 50M tokens");
    // Nothing else of the turn is acted on: no next turn, no second notice.
    expect(h.queued.filter((one) => one.chatId === mission.id)).toHaveLength(1);
    expect(h.told.filter((one) => one.text.includes("stopped"))).toHaveLength(1);
  });

  test("a close outside its checks counts it too, and a turn that reported no tokens is counted as one that did not", async () => {
    const h = await missionsHarness({ runsOnCli: cli });
    const mission = await h.start();
    h.turn(mission, { tokens: 0, tokensUnknown: true }, () => h.missions.acceptOutside(mission.id, "merged by hand", "Gading"));
    const closed = h.store.get(mission.id)!;
    expect(closed.status).toBe("done");
    expect(closed).toMatchObject({ turnsUsed: 1, cliTurns: 1, cliUnreported: 1 });
  });

  test("an agent on a model: the turn and its tokens", async () => {
    const h = await missionsHarness();
    const mission = await h.start();
    h.turn(mission, { tokens: 4000 });
    h.turn(h.store.get(mission.id)!, { tokens: 6000 }, () => h.missions.stop(mission.id, "Gading"));
    expect(h.store.get(mission.id)!).toMatchObject({ status: "stopped", turnsUsed: 2, tokensUsed: 10_000 });
  });
});

describe("the notice of a mission that stopped", () => {
  const worktree = (id: string) => `/srv/agents/nova/missions/${id}/worktree`;

  const WEEK = 7 * 24 * 60 * 60_000;
  /** The day a notice names: a week after the mission ended, as the harness has no clock of an install's own. */
  const goes = (h: Awaited<ReturnType<typeof missionsHarness>>, id: string) => new Date(h.store.get(id)!.endedAt! + WEEK).toISOString().slice(0, 10);

  test("names the files nobody committed, the branch they are not on, and the day the folder goes", async () => {
    const asked: string[] = [];
    const h = await missionsHarness({ prepare: async (mission) => worktree(mission.id), leftUncommitted: async (mission) => (asked.push(mission.id), ["src/parser.ts", "notes.md"]) });
    const mission = await h.start("fix the parser");
    h.missions.stop(mission.id, "Gading");
    await h.settle();
    expect(asked).toEqual([mission.id]);
    expect(h.told.at(-1)!.text).toBe(
      `✗ fix the parser (${mission.id.slice(0, 10)}) stopped: stopped by Gading\n\nNot committed in its folder, so not on mission/${mission.id}: src/parser.ts, notes.md. The folder is removed on ${goes(h, mission.id)} with whatever is in it: have what should be kept committed before then.`,
    );
    // It said the folder was kept while the work was there, and kept it for good.
    expect(h.told.at(-1)!.text).not.toContain("kept while");
  });

  test("a long list is its first six names and how many more; a folder with no branch says none", () => {
    const many = ["a.ts", "b.ts", "c.ts", "d.ts", "e.ts", "f.ts", "g.ts", "h.ts"];
    expect(leftLine({ id: "msn_1", workdir: "/srv/agents/nova/missions/msn_1/worktree", branch: null }, many, "2026-12-09")).toBe(
      "Not committed in its folder, so not on mission/msn_1: a.ts, b.ts, c.ts, d.ts, e.ts, f.ts and 2 more. The folder is removed on 2026-12-09 with whatever is in it: have what should be kept committed before then.",
    );
    // Six are all named, and nothing more is said to follow.
    expect(leftLine({ id: "msn_1", workdir: "/srv/agents/nova/missions/msn_1/worktree", branch: null }, many.slice(0, 6), "2026-12-09")).toContain(": a.ts, b.ts, c.ts, d.ts, e.ts, f.ts. The folder");
    expect(leftLine({ id: "msn_1", workdir: "/srv/agents/nova/missions/msn_1", branch: null }, ["notes.md"], "2026-12-09")).toStartWith("Not committed in its folder: notes.md. The folder is removed on 2026-12-09");
    expect(leftLine({ id: "msn_1", workdir: "/srv/agents/nova/missions/msn_1/worktree", branch: null }, [], "2026-12-09")).toBe("");
  });

  test("the day is the install's own, where it has a clock of its own", async () => {
    const h = await missionsHarness({ prepare: async (mission) => worktree(mission.id) });
    const mission = await h.start("fix the parser");
    h.missions.stop(mission.id, "Gading");
    await h.settle();
    const ended = h.store.get(mission.id)!;
    const told: string[] = [];
    const asked: number[] = [];
    tellEnded({ tell: async (_mission, text) => void told.push(text), leftBehind: async () => ["notes.md"], dayOf: (at) => (asked.push(at), "2026-12-09") }, ended, { why: "stopped by Gading", accepted: false, reportShown: true });
    await h.settle();
    expect(asked).toEqual([ended.endedAt! + WEEK]);
    expect(told).toEqual([`✗ fix the parser (${mission.id.slice(0, 10)}) stopped: stopped by Gading\n\nNot committed in its folder, so not on mission/${mission.id}: notes.md. The folder is removed on 2026-12-09 with whatever is in it: have what should be kept committed before then.`]);
  });

  test("says nothing of it where all is committed, or where it could not be read", async () => {
    const clean = await missionsHarness({ prepare: async (mission) => worktree(mission.id), leftUncommitted: async () => [] });
    const one = await clean.start();
    clean.missions.stop(one.id, "Gading");
    await clean.settle();
    expect(clean.told.at(-1)!.text).toBe(`✗ write the report (${one.id.slice(0, 10)}) stopped: stopped by Gading`);

    const broken = await missionsHarness({ leftUncommitted: async () => Promise.reject(new Error("git is not there")) });
    const two = await broken.start();
    broken.missions.stop(two.id, "Gading");
    await broken.settle();
    expect(broken.told.at(-1)!.text).toBe(`✗ write the report (${two.id.slice(0, 10)}) stopped: stopped by Gading`);
  });

  test("a mission that gave up is told the same way, and a done one too, less its own results; a draft dropped is not looked at", async () => {
    const asked: string[] = [];
    // What a done mission hands over is sent to its chat: it is not left behind, alone or in a folder git never saw.
    const left = ["next-env.d.ts", "report.pdf", "out/"];
    const h = await missionsHarness({ prepare: async (mission) => worktree(mission.id), leftUncommitted: async (mission) => (asked.push(mission.id), left) });
    const failed = await h.start("fix the parser");
    h.turn(h.store.get(failed.id)!, {}, () => h.missions.claim(failed.id, { kind: "fail", reason: "the parser is gone", report: "Nothing to fix." }));
    await h.settle();
    expect(h.told.find((one) => one.text.includes("ended: gave up"))!.text).toContain(`Not committed in its folder, so not on mission/${failed.id}: next-env.d.ts, report.pdf, out/. The folder is removed on ${goes(h, failed.id)}`);

    const draft = await h.start("write the notes", { byAgent: "nova", proposed: true });
    h.missions.stop(draft.id, "Gading");
    await h.settle();
    expect(asked).toEqual([failed.id]);

    const done = await h.start("fix the lexer");
    h.turn(h.store.get(done.id)!, {}, () => h.missions.claim(done.id, { kind: "done", summary: "Fixed.", report: "Fixed.", files: [{ path: "report.pdf", send: true }, { path: `${worktree(done.id)}/out/chart.png`, send: true }] }));
    await h.settle();
    h.missions.accept(done.id, "Gading");
    await h.settle();
    expect(asked).toEqual([failed.id, done.id]);
    const notice = h.told.findLast((one) => one.text.startsWith("✓"))!.text;
    expect(notice).toContain(`Branch: mission/${done.id}`);
    expect(notice).toContain(`\n\nNot committed in its folder, so not on mission/${done.id}: next-env.d.ts. The folder is removed on ${goes(h, done.id)} with whatever is in it: have what should be kept committed before then.\n\n`);
  });
});
