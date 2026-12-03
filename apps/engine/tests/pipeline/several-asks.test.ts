/**
 * Several agents asked in one `ask_agent` call, through the real pipeline (`ask-bench.ts`): they work at the same time
 * and answer in one result; one failing or refused is said beside the others; past the wait the unfinished move and the
 * finished are in the result; the one limit holds for each; a turn that may hold no work in the background waits.
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { GlobalConfig, ToolContext } from "@nouride/shared";
import { ONE_REPLY_FOR_ALL } from "@/modules/jobs/answers-together-text.ts";
import { createBuiltinTools } from "@/modules/tools/registry.ts";
import { peersFrom } from "@/modules/tools/builtins/ask-agent.ts";
import { conversationOf } from "../helpers.ts";
import { eventually, sleep } from "../wait.ts";
import { cleanUp, type Body, type Daemon, PACK, type Said, WAIT_MS, type Who, daemon, gate, lastUser, never, nouvas, replies, say, toolResults } from "./ask-bench.ts";

afterEach(cleanUp);

describe("several agents asked in one call", () => {
  const FOUR = ["nouva", "nox", "nera", "nero"];
  const HEALTH = "Check staging answers on /health.";
  const LOGS = "Rotate the staging logs.";
  const INCIDENTS = "Count the open incidents.";
  const THREE = [{ agent: "nox", task: HEALTH }, { agent: "nera", task: LOGS }, { agent: "nero", task: INCIDENTS }];
  const askSeveral = (asks: { agent: string; task: string }[], args: Record<string, unknown> = {}): Said => ({ toolCalls: [{ id: "s1", name: "ask_agent", args: { asks, ...args } }] });
  /** The asking agent says what its tool result was, so a test reads it off the chat. */
  const seen = (body: Body): Said | null => (conversationOf(body.messages).at(-1)?.role === "tool" ? { text: `seen: ${toolResults(body).at(-1)}` } : null);
  const peer = (who: Who): string | null => (who.kind === "agent" && who.id !== "nouva" ? who.id : null);

  test("three asked at once work at the same time, and their answers come back in one result, each under its agent", async () => {
    const working = new Set<string>();
    const began: number[] = [];
    const ended: number[] = [];
    const d = await daemon({
      agents: FOUR,
      // Longer than the test: nothing moves to the background here.
      waitMs: 60_000,
      answer: async (who, body) => {
        const id = peer(who);
        if (id) {
          working.add(id);
          began.push(performance.now());
          // Each answers only once all three are at work: asked one after another, the first would wait for ever.
          await eventually(() => working.size === 3, 4_000, `${id} waiting for the other two to be asked`);
          ended.push(performance.now());
          return { text: `${id} is done.` };
        }
        return seen(body) ?? askSeveral(THREE);
      },
    });

    say(d.gateway, "check staging", "m1");
    await eventually(() => replies(d.gateway).some((text) => text.startsWith("seen: ")), 8_000, "the three answers");
    // At the same time: the last to begin began before the first to end.
    expect(Math.max(...began)).toBeLessThan(Math.min(...ended));
    // One call and one result, each answer under its agent and the ask it answers, in the order asked.
    const result = replies(d.gateway).at(-1)!.slice("seen: ".length);
    expect(toolResults(nouvas(d).at(-1)!.body)).toHaveLength(1);
    const blocks = result.split("\n\n── ");
    expect(blocks).toHaveLength(3);
    expect(blocks[0]).toStartWith(`── nox: ${HEALTH}\n[nox · success]\nnox is done.`);
    expect(blocks[1]).toStartWith(`nera: ${LOGS}\n[nera · success]\nnera is done.`);
    expect(blocks[2]).toStartWith(`nero: ${INCIDENTS}\n[nero · success]\nnero is done.`);
    // Waited for and answered: nothing became a job, and the turn went on to its reply.
    expect(d.jobs.list({})).toEqual([]);
  });

  test("one that fails, one that is asleep, the asking agent itself and a name nobody has are each said in place, beside the answer that came", async () => {
    const d = await daemon({
      agents: FOUR,
      waitMs: 60_000,
      answer: async (who, body) => {
        const id = peer(who);
        if (id === "nera") throw new Error("upstream unavailable");
        if (id) return { text: `${id} is done.` };
        return (
          seen(body) ??
          askSeveral([
            { agent: "nox", task: HEALTH },
            { agent: "nera", task: LOGS },
            { agent: "nero", task: INCIDENTS },
            { agent: "nouva", task: "Summarise it." },
          ])
        );
      },
    });
    d.bench.registry.pause("nero");

    say(d.gateway, "check staging", "m1");
    await eventually(() => replies(d.gateway).some((text) => text.startsWith("seen: ")), 8_000, "the result");
    const result = replies(d.gateway).at(-1)!;
    // The answer that came is whole, and the three that did not are each said for what they are.
    expect(result).toContain(`── nox: ${HEALTH}\n[nox · success]\nnox is done.`);
    expect(result).toContain(`── nera: ${LOGS}\n[nera · failed]\n(no report)\n\nThe model is not responding right now.`);
    expect(result).toContain(`── nero: ${INCIDENTS}\n[nero · failed]\n(no report)\n\nnero is asleep and takes no work until a person wakes it`);
    expect(result).toContain("── nouva: Summarise it.\nNot asked: That is you. Do the work yourself, or ask a different agent.");
    // The asleep one and the asking agent itself were never run.
    expect(d.asked.some((request) => peer(request.who) === "nero")).toBe(false);

    // And a name nobody has is answered with the ones there are, beside the rest.
    const ghost = createBuiltinTools({ security: d.bench.config.security, askAgent: { run: d.bench.pipeline.peerTurnRunner(), ...peersFrom(d.bench.registry, () => true) } }).get("ask_agent")!;
    const ctx = { agentId: "nouva", sessionId: "ses_x", chatId: "chat-9", gateway: "telegram", gatewayId: "telegram:main", senderId: "u", chatType: "dm", signal: new AbortController().signal } as unknown as ToolContext;
    const answer = await ghost.execute({ asks: [{ agent: "ghost", task: "Anything." }, { agent: "nox", task: HEALTH }] }, ctx);
    expect(answer.isError).toBe(false);
    expect(answer.content).toContain('── ghost: Anything.\nNot asked: There is no agent called "ghost". Available:');
    expect(answer.content).toContain(`── nox: ${HEALTH}\n[nox · success]`);
    expect(answer.metadata).toMatchObject({ asks: 2, agents: ["ghost", "nox"], failed: 1, statuses: ["refused", "success"] });
  });

  test("the same agent asked twice in one call takes one after the other, and answers both", async () => {
    const d = await daemon({
      waitMs: 60_000,
      answer: async (who, body) => (peer(who) ? { text: `Done: ${lastUser(body).includes(LOGS) ? "logs" : "health"}.` } : (seen(body) ?? askSeveral([{ agent: "nox", task: HEALTH }, { agent: "nox", task: LOGS }]))),
    });
    say(d.gateway, "check staging", "m1");
    await eventually(() => replies(d.gateway).some((text) => text.startsWith("seen: ")), 8_000, "the result");
    const result = replies(d.gateway).at(-1)!;
    expect(result).toContain(`── nox: ${HEALTH}\n[nox · success]\nDone: health.`);
    expect(result).toContain(`── nox: ${LOGS}\n[nox · success]\nDone: logs.`);
    expect(result).not.toContain("already working in this chat");
  });

  test("past the wait, the ones still working move to the background and the ones that answered are in the result", async () => {
    const finish = { nera: gate(), nero: gate() };
    const d = await daemon({
      agents: FOUR,
      answer: async (who, body) => {
        const id = peer(who);
        if (id === "nox") return { text: "Staging answers 200." };
        if (id === "nera" || id === "nero") {
          await finish[id].opened;
          return { text: `${id} is done.` };
        }
        const asked = lastUser(body);
        if (!body.stream) return { text: `wrapped up: ${toolResults(body).at(-1)}` };
        if (asked.includes("[System event")) return { text: `passed on: ${[...asked.matchAll(/── (\w+): /g)].map((match) => match[1]).join(",")}` };
        return askSeveral(THREE);
      },
    });

    say(d.gateway, "check staging", "m1");
    await eventually(() => replies(d.gateway).some((text) => text.startsWith("wrapped up: ")), 6_000, "the asking turn's reply");
    // Two jobs of the asking agent's, one for each agent still at work.
    const jobs = d.jobs.backgroundTurns("nouva");
    expect(jobs.map((job) => [job.kind, job.ask?.agent, job.status])).toEqual([["ask", "nera", "running"], ["ask", "nero", "running"]]);
    const [nera, nero] = jobs;
    const result = replies(d.gateway).at(-1)!;
    // The one that answered is in the result, whole; the two still at work say where they went.
    expect(result).toContain(`── nox: ${HEALTH}\n[nox · success]\nStaging answers 200.`);
    expect(result).toContain(`── nera: ${LOGS}\nNo answer after 300ms: still working on it, now in the background, as ${nera!.id}.`);
    expect(result).toContain(`── nero: ${INCIDENTS}\nNo answer after 300ms: still working on it, now in the background, as ${nero!.id}.`);
    expect(result).toContain(`Still working, now in the background: nera as ${nera!.id}; nero as ${nero!.id}.`);
    expect(result).toContain("Their answers come to you together, in one message, once they have all ended (or after a few minutes, with the ones that have): you have not seen them, so do not say what they will be.");
    expect(result).toContain("Tell the person what the agents that answered said, and that the others are still on it and you will pass their answers on when they come.");
    // The turn ended on it, as a single ask's does.
    expect(lastUser(nouvas(d).find((request) => !request.body.stream)!.body)).toContain("An agent you asked is still working, now in the background");

    // Moved by one call, their answers come together: nero's waits for nera's, and one wake-up passes on both.
    finish.nero.open();
    await eventually(() => d.ended.includes(nero!.id), 6_000, "nero's answer in");
    await d.bench.pipeline.idle();
    expect(replies(d.gateway).filter((text) => text.startsWith("passed on"))).toEqual([]);
    finish.nera.open();
    await eventually(() => replies(d.gateway).includes("passed on: nero,nera"), 6_000, "both answers in one wake-up");
    expect(nouvas(d).filter((request) => lastUser(request.body).includes("[System event"))).toHaveLength(1);
  });

  test("the one limit holds for each: with room for one, the first still working moves and the next is waited for, saying why", async () => {
    const finish = { nera: gate(), nero: gate() };
    const d = await daemon({
      agents: FOUR,
      packs: { nouva: `${PACK}\n[delegate]\nmax_background = 1\n` },
      answer: async (who, body) => {
        const id = peer(who);
        if (id === "nox") return { text: "Staging answers 200." };
        if (id === "nera" || id === "nero") {
          await finish[id].opened;
          return { text: `${id} is done.` };
        }
        if (!body.stream) return { text: `wrapped up: ${toolResults(body).at(-1)}` };
        return askSeveral(THREE);
      },
    });

    say(d.gateway, "check staging", "m1");
    await eventually(() => d.jobs.backgroundTurns("nouva").length === 1, 6_000, "the first to move");
    const [nera] = d.jobs.backgroundTurns("nouva");
    expect(nera).toMatchObject({ kind: "ask", ask: { agent: "nera" } });
    // The call is still waiting on nero, which had no room to move: no reply yet.
    expect(replies(d.gateway)).toEqual([]);
    finish.nero.open();
    await eventually(() => replies(d.gateway).some((text) => text.startsWith("wrapped up: ")), 6_000, "the asking turn's reply");
    const result = replies(d.gateway).at(-1)!;
    expect(result).toContain(`── nera: ${LOGS}\nNo answer after 300ms: still working on it, now in the background, as ${nera!.id}.`);
    expect(result).toContain(
      `── nero: ${INCIDENTS}\n[nero · success]\nnero is done.`,
    );
    expect(result).toContain("(This took longer than 300ms and stayed in the foreground: you already have 1 job working in the background (helpers and asks), the most this agent may have (`[delegate] max_background = 1`).)");
    expect(d.jobs.backgroundTurns("nouva").map((job) => job.ask?.agent)).toEqual(["nera"]);
    finish.nera.open();
  });

  test("`background: true` starts each at once, one after another, and the one over the limit is not started, said with what is running", async () => {
    const d = await daemon({
      agents: FOUR,
      waitMs: 60_000,
      answer: async (who, body) => {
        if (peer(who)) return await never();
        if (!body.stream) return { text: `wrapped up: ${toolResults(body).at(-1)}` };
        return askSeveral(THREE, { background: true });
      },
    });

    say(d.gateway, "check staging", "m1");
    await eventually(() => replies(d.gateway).some((text) => text.startsWith("wrapped up: ")), 6_000, "the asking turn's reply");
    // Nothing set, so the bench's machine gives two: nox and nera started, nero did not.
    const jobs = d.jobs.backgroundTurns("nouva");
    expect(jobs.map((job) => job.ask?.agent)).toEqual(["nox", "nera"]);
    const result = replies(d.gateway).at(-1)!;
    expect(result).toContain(`── nox: ${HEALTH}\nWorking on it in the background, as ${jobs[0]!.id}.`);
    expect(result).toContain(`── nera: ${LOGS}\nWorking on it in the background, as ${jobs[1]!.id}.`);
    expect(result).toContain(
      `── nero: ${INCIDENTS}\nNot started: you already have 2 jobs working in the background (helpers and asks), the most this agent may have (2, what this machine has room for: \`[delegate] max_background\` is not set): `,
    );
    expect(result).toContain("leave `background` off to wait for nero's answer.");
    expect(result).toContain("Tell the person who is on what, and that you will pass their answers on when they come.");
    expect(d.asked.some((request) => peer(request.who) === "nero")).toBe(false);
  });

  test("a turn that may hold no work in the background waits for every answer to the end: a helper's asks move nothing", async () => {
    const d = await daemon({
      answer: async (who, body) => {
        if (who.kind === "helper") {
          if (toolResults(body).length === 0) return askSeveral([{ agent: "nox", task: "Which version runs on staging?" }, { agent: "nera", task: "Which version runs on production?" }]);
          return { text: `They say: ${toolResults(body)[0]!.replaceAll("\n", " | ")}` };
        }
        const id = peer(who);
        if (id) {
          // A fixed sleep, pacing the fake: well past the wait an ask gives, which a helper's asks must sit through.
          await sleep(WAIT_MS * 3);
          return { text: `${id} runs v1.9.` };
        }
        if (!body.stream) return { text: "The helper is on it." };
        if (lastUser(body).includes("[System event")) return { text: `Report: ${/They say: [^\n]+/.exec(lastUser(body))?.[0] ?? "?"}` };
        return { toolCalls: [{ id: "d1", name: "delegate", args: { tasks: [{ goal: "Find the versions", context: "Nox runs staging, Nera production.", deliverable: "Both versions." }], background: true } }] };
      },
    });
    say(d.gateway, "which versions run?", "m1");
    await eventually(() => replies(d.gateway).some((text) => text.startsWith("Report: ")), 8_000, "the helper's report");
    const report = replies(d.gateway).at(-1)!;
    expect(report).toContain("[nox · success] | nox runs v1.9.");
    expect(report).toContain("[nera · success] | nera runs v1.9.");
    expect(report).not.toContain("in the background");
    // One job: the helper's. Neither ask became one.
    expect(d.jobs.list({}).map((job) => job.kind)).toEqual(["helper"]);
  });

  describe("their answers from the background, together", () => {
    /** Room for three in the background, where the bench's machine gives two. */
    const roomForThree = (config: GlobalConfig) => void (config.delegate.maxBackground = 3);
    const wakes = (d: Daemon) => nouvas(d).filter((request) => lastUser(request.body).includes("[System event"));

    test("three answers wake the asking agent once, each under its agent, and one that failed is named as ending with nothing", async () => {
      const finish = { nox: gate(), nera: gate(), nero: gate() };
      const d = await daemon({
        agents: FOUR,
        configure: roomForThree,
        answer: async (who, body) => {
          const id = peer(who);
          if (id === "nox" || id === "nera" || id === "nero") {
            await finish[id].opened;
            if (id === "nera") throw new Error("upstream unavailable");
            return { text: `${id}: all clear.` };
          }
          if (!body.stream) return { text: "on it" };
          if (lastUser(body).includes("[System event")) return { text: "one summary for the three" };
          return askSeveral(THREE, { background: true });
        },
      });
      say(d.gateway, "check staging", "m1");
      await eventually(() => d.jobs.backgroundTurns("nouva").length === 3 && replies(d.gateway).includes("on it"), 6_000, "three in the background");
      const [nox, nera, nero] = d.jobs.backgroundTurns("nouva");

      finish.nox.open();
      finish.nera.open();
      await eventually(() => d.ended.includes(nox!.id) && d.ended.includes(nera!.id), 6_000, "two in");
      await d.bench.pipeline.idle();
      expect(wakes(d)).toHaveLength(0);
      finish.nero.open();
      await eventually(() => replies(d.gateway).includes("one summary for the three"), 6_000, "one wake-up");

      expect(wakes(d)).toHaveLength(1);
      const wake = lastUser(wakes(d)[0]!.body);
      expect(wake).toContain("in one call, have come back: 3 of 3, in this one message rather than one each.");
      expect(wake).toContain("Ended with nothing to pass on as an answer: nera (stopped before it finished");
      expect(wake).toContain(`── nox: "${HEALTH}" (${nox!.id}, answered)\n[nox · success]\nnox: all clear.`);
      expect(wake).toContain(`── nera: "${LOGS}" (${nera!.id}, stopped before it finished`);
      expect(wake).toContain(`── nero: "${INCIDENTS}" (${nero!.id}, answered)\n[nero · success]\nnero: all clear.`);
      expect(wake).toContain(ONE_REPLY_FOR_ALL);
      // The daemon's own line for the failed one, before the turn; every job taken, so a restart does not tell them again.
      expect(d.notices).toEqual([expect.stringMatching(new RegExp(`^⚠️ nera stopped before finishing ${nera!.id}`))]);
      await eventually(() => d.bench.db.prepare<{ n: number }>("SELECT count(*) AS n FROM jobs WHERE woke_at IS NOT NULL").get()?.n === 3, 2_000, "all three marked woken");
      // The chat draws the three answers on the one turn that passed them on.
      const [woken] = d.bench.turns.forChat(nox!.gatewayId, nox!.chatId).filter((turn) => turn.agentId === "nouva" && turn.cause?.jobs);
      expect(woken!.cause?.via).toBe("job completion");
      expect([...woken!.cause!.jobs!].sort()).toEqual([nox!.id, nera!.id, nero!.id].sort());
      expect(d.bench.turns.answersFor([woken!]).get(woken!.id)?.map((answer) => answer.agentId).sort()).toEqual(["nera", "nero", "nox"]);
    });

    test("past the bound the ones in go, naming the one still at work, whose answer then comes on its own", async () => {
      const finish = { nox: gate(), nera: gate() };
      const d = await daemon({
        agents: FOUR,
        answersWaitMs: 400,
        answer: async (who, body) => {
          const id = peer(who);
          if (id === "nox" || id === "nera") {
            await finish[id].opened;
            return { text: `${id}: done.` };
          }
          const asked = lastUser(body);
          if (!body.stream) return { text: "on it" };
          if (asked.includes("[System event")) return { text: asked.includes("have come back") ? "together" : "alone" };
          return askSeveral(THREE.slice(0, 2), { background: true });
        },
      });
      say(d.gateway, "check staging", "m1");
      await eventually(() => d.jobs.backgroundTurns("nouva").length === 2 && replies(d.gateway).includes("on it"), 6_000, "two in the background");

      finish.nox.open();
      await eventually(() => replies(d.gateway).includes("together"), 6_000, "the bound runs out");
      const wake = lastUser(wakes(d)[0]!.body);
      expect(wake).toContain("have come back: 1 of 2, in this one message rather than one each.");
      expect(wake).toContain("Still at work after the wait: nera. Each of those answers comes to you as a message of its own");
      finish.nera.open();
      await eventually(() => replies(d.gateway).includes("alone"), 6_000, "nera's answer on its own");
      expect(lastUser(wakes(d)[1]!.body)).toContain("The answer from nera has arrived");
    });

    test("a person's message does not wait: its turn takes the answer in, and the other comes on its own", async () => {
      const finish = { nox: gate(), nera: gate() };
      const d = await daemon({
        agents: FOUR,
        answer: async (who, body) => {
          const id = peer(who);
          if (id === "nox" || id === "nera") {
            await finish[id].opened;
            return { text: `${id}: done.` };
          }
          const asked = lastUser(body);
          if (!body.stream) return { text: "on it" };
          if (asked.includes("[System event")) return { text: "the rest" };
          if (asked.includes("any news?")) return { text: "news given" };
          return askSeveral(THREE.slice(0, 2), { background: true });
        },
      });
      say(d.gateway, "check staging", "m1");
      await eventually(() => d.jobs.backgroundTurns("nouva").length === 2 && replies(d.gateway).includes("on it"), 6_000, "two in the background");
      const [nox, nera] = d.jobs.backgroundTurns("nouva");

      finish.nox.open();
      await eventually(() => d.ended.includes(nox!.id), 6_000, "nox's answer in");
      await d.bench.pipeline.idle();
      say(d.gateway, "any news?", "m2");
      await eventually(() => replies(d.gateway).includes("news given"), 6_000, "the person answered at once");
      const turn = nouvas(d).find((request) => lastUser(request.body).includes("any news?"))!;
      const message = lastUser(turn.body);
      expect(message).toContain("[Before this message came, these answers arrived from agents you asked together with ask_agent");
      expect(message).toContain(`── nox: "${HEALTH}" (${nox!.id}, answered)\n[nox · success]\nnox: done.`);
      expect(message.indexOf("nox: done.")).toBeLessThan(message.indexOf("any news?"));
      expect(wakes(d)).toHaveLength(0);
      const [took] = d.bench.turns.forChat(nox!.gatewayId, nox!.chatId).filter((one) => one.agentId === "nouva" && one.cause?.jobs);
      expect(took!.cause).toEqual({ via: "answers in", jobs: [nox!.id] });

      finish.nera.open();
      await eventually(() => replies(d.gateway).includes("the rest"), 6_000, "nera's answer");
      expect(wakes(d)).toHaveLength(1);
      expect(lastUser(wakes(d)[0]!.body)).toContain("The answer from nera has arrived");
      expect(lastUser(wakes(d)[0]!.body)).not.toContain("nox: done.");
      expect(d.jobs.get(nera!.id)?.status).toBe("succeeded");
    });
  });
});
