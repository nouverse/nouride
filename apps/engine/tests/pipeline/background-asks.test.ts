/**
 * An ask that does not hold the asking turn hostage (0.7.19), through the real pipeline: a person's message, the asking
 * agent's turn, the other agent's turn that outlasts its wait and carries on as a job, the asking turn ending, and the
 * answer waking the asking agent in the chat — with a model that answers each request by who is asking.
 *
 * What each test holds: the ask waits, then moves to the background and the asking turn ends while the other agent works
 * on; `background: true` returns at once; the job is the asking agent's, listed and bounded like a helper; the answer
 * wakes the asking agent — never the asked one — saying what it answers; a failure, the time limit, a stop and a restart
 * wake it too, saying which; a wake waits for the turn the asking agent is in; the one limit counts asks with helpers;
 * a helper's ask, and the asked agent's own turn, never move one behind them; an approval the asked agent needs after
 * the asking turn ended still reaches the chat and works; a restart in the middle starts it again once. Several
 * agents asked in one call are `several-asks.test.ts`, on the same daemon (`ask-bench.ts`).
 */

import { afterEach, describe, expect, test } from "bun:test";
import { utimesSync } from "node:fs";
import { readTextFileIfExists } from "@nouride/runtime";
import type { ApprovalRequest, ToolContext } from "@nouride/shared";
import { ASKED_TO_SAY, BLOCKED_FORM } from "@/modules/pipeline/peer-turn.ts";
import { createWorkTool } from "@/modules/tools/builtins/work.ts";
import type { ApprovalAsk, ApprovalGate, ApprovalOutcome } from "@/modules/tools/approval.ts";
import { reportInterruptedJobs } from "@/boot/jobs.ts";
import { CHECK_BEFORE_AGAIN } from "@/modules/jobs/again-text.ts";
import { TurnInspector } from "@/modules/turns/inspection.store.ts";
import { conversationOf } from "../helpers.ts";
import { jobPageOf } from "../job-pages.ts";
import { eventually, sleep } from "../wait.ts";
import { cleanUp, DEPLOY, PACK, WAIT_MS, askNox, bubbles, daemon, gate, lastUser, never, nouvas, offered, replies, say, textOf, toolResults, wakeOf } from "./ask-bench.ts";

afterEach(cleanUp);

// ── the tests ─────────────────────────────────────────────────────────────────────────────────────────────────────

describe("an ask that runs long", () => {
  test("waits, then moves to the background: the asking turn ends, the person is answered meanwhile, and the answer wakes the asking agent", async () => {
    const noxFinishes = gate();
    const d = await daemon({
      answer: async (who, body) => {
        if (who.kind === "agent" && who.id === "nox") {
          const done = toolResults(body).length;
          // One step before the wait runs out, one after it — then held until the test lets it answer.
          if (done === 0) return { toolCalls: [{ id: "x1", name: "probe", args: { what: "staging before" } }] };
          if (done === 1) {
            await eventually(() => replies(gatewayOf()).length > 0, 4_000, "the asking turn's reply");
            return { toolCalls: [{ id: "x2", name: "probe", args: { what: "staging after" } }] };
          }
          await noxFinishes.opened;
          return { text: "Deployed v2 to staging; /health answers 200." };
        }
        const asked = lastUser(body);
        if (!body.stream) return { text: "Nox lagi deploy ke staging — nanti gw kabarin begitu beres." };
        if (asked.includes("[System event")) return { text: `Beres: ${/Deployed [^\n]+/.exec(asked)?.[0] ?? "(no answer)"}` };
        if (asked.includes("jam berapa")) return { text: "Jam 12 siang." };
        return askNox();
      },
    });
    const gatewayOf = () => d.gateway;

    say(d.gateway, "deploy v2 ke staging dong", "m1");
    // The asking turn ends with what is happening — the asked agent is still at work.
    await eventually(() => replies(d.gateway).includes("Nox lagi deploy ke staging — nanti gw kabarin begitu beres."), 4_000, "the asking turn's reply");
    const [job] = d.jobs.backgroundTurns("nouva");
    expect(job).toMatchObject({ kind: "ask", agentId: "nouva", status: "running", chatId: "chat-1", gatewayId: "telegram:main", ask: { agent: "nox", task: DEPLOY } });
    expect(job!.command).toStartWith("ask nox: Deploy v2 to staging");
    const session = d.bench.sessions.load({ agentId: "nouva", gatewayId: "telegram:main", chatId: "chat-1" }).id;
    const [asking] = d.bench.turns.forSession(session);
    expect(asking).toMatchObject({ status: "done", id: job!.turnId });
    // What the asking agent was told — and the turn it ended on.
    const wrapUp = nouvas(d).find((request) => !request.body.stream)!;
    expect(toolResults(wrapUp.body).at(-1)).toContain(`nox has not answered after 300ms and is still working on it, now in the background, as ${job!.id}.`);
    expect(toolResults(wrapUp.body).at(-1)).toContain("you have not seen it, so do not say what it will be");
    expect(lastUser(wrapUp.body)).toContain("An agent you asked is still working, now in the background");
    // Its bubble says where it went, and says nothing more.
    expect(bubbles(d.gateway).at(-1)).toContain("(working in the background)");

    // Talked to meanwhile — and told what is still at work for it.
    say(d.gateway, "jam berapa sekarang?", "m2");
    await eventually(() => replies(d.gateway).includes("Jam 12 siang."), 4_000, "the answer meanwhile");
    const meanwhile = nouvas(d).find((request) => lastUser(request.body).includes("jam berapa"))!;
    expect(lastUser(meanwhile.body)).toContain(`(Still working in the background for you: ${job!.id} "ask nox: Deploy v2 to staging`);
    await eventually(() => d.ran.length === 2, 4_000, "the asked agent's step in the background");
    expect(d.jobs.get(job!.id)?.status).toBe("running");

    // The answer arrives by itself, and wakes the asking agent — not the asked one — saying what it answers.
    noxFinishes.open();
    await eventually(() => replies(d.gateway).some((text) => text.startsWith("Beres:")), 4_000, "the answer passed on");
    expect(replies(d.gateway).at(-1)).toBe("Beres: Deployed v2 to staging; /health answers 200.");
    const wake = lastUser(wakeOf(d)!.body);
    expect(wake).toContain("@nouva");
    expect(wake).not.toContain("@nox");
    expect(wake).toMatch(new RegExp(`The answer from nox has arrived, to what you asked at \\d\\d:\\d\\d \\(\\d+(ms|s)( \\d+s)? ago\\), in the background as ${job!.id}:`));
    expect(wake).toContain('"Deploy v2 to staging, then check it answers on /health.');
    expect(wake).toContain("nox's handoff:\n[nox · success]");
    expect(wake).toContain("What it is the answer to: what you asked, and when. They may have moved on to something else since.");
    expect(d.asked.filter((request) => request.who.kind === "agent" && request.who.id === "nox" && lastUser(request.body).includes("[System event"))).toEqual([]);
    expect(d.jobs.get(job!.id)).toMatchObject({ status: "succeeded", report: { agentId: "nox", status: "success" } });

    // Its steps: before the move, rows of the asking turn and the job's log; after it, the job's log alone.
    const log = (await readTextFileIfExists(job!.logPath)) ?? "";
    expect(log).toContain("started: nouva asked nox: Deploy v2 to staging");
    expect(log).toContain('→ probe {"what":"staging before"}');
    expect(log).toContain('→ probe {"what":"staging after"}');
    const steps = d.bench.turns.stepsSince(asking!.id).map((step) => step.text);
    expect(steps.some((text) => text.includes("staging before"))).toBe(true);
    expect(steps.some((text) => text.includes("staging after"))).toBe(false);

    // From the move on, a turn of nox's own (0.7.26), named in the log: what it did there and the answer it handed back.
    const [handed] = new TurnInspector(d.bench.db).inspect(asking!.id)!.delegated ?? [];
    expect(handed).toMatchObject({ agentId: "nox", status: "done", prompt: DEPLOY, cause: { via: "ask_agent", job: job!.id, parent: asking!.id } });
    expect(log).toContain(`its turn is ${handed!.id}`);
    const own = new TurnInspector(d.bench.db).inspect(handed!.id)!;
    expect(own.steps[0]?.text).toBe(`moved to the background as ${job!.id} (its steps before this are turn ${asking!.id}'s)`);
    expect(own.steps.map((step) => step.text).some((text) => text.includes("staging after"))).toBe(true);
    expect(own.steps.map((step) => step.text).some((text) => text.includes("staging before"))).toBe(false);
    expect(own.turn.reply).toBe("Deployed v2 to staging; /health answers 200.");
    // Its page has the whole of it, from the first step, and the answer.
    const page = await jobPageOf(d.bench, d.jobs, job!.id);
    expect(page.steps.filter((step) => step.kind === "tool").map((step) => step.text)).toEqual(['probe {"what":"staging before"}', 'probe {"what":"staging after"}']);
    expect(page).toMatchObject({ turnId: handed!.id, job: { status: "succeeded", report: { summary: "Deployed v2 to staging; /health answers 200." } } });
  });

  test("while it works, /helpers at the asked agent says whom it is working for and what was asked; once it has answered, nobody", async () => {
    // The ask is a job of the agent that asked: at the agent doing the work the list said "no helper is working" and
    // nothing else, which read as that agent doing nothing.
    const noxFinishes = gate();
    const d = await daemon({
      answer: async (who, body) => {
        if (who.kind === "agent" && who.id === "nox") {
          await noxFinishes.opened;
          return { text: "Deployed v2 to staging." };
        }
        const asked = lastUser(body);
        if (!body.stream) return { text: "Nox is on it." };
        if (asked.includes("[System event")) return { text: "Done: deployed." };
        return askNox();
      },
    });
    const helpersSaid = () => d.gateway.sent.map((message) => message.text).filter((text) => text.includes("No helper is working for") || text.includes("Helpers working for"));

    say(d.gateway, "deploy v2 ke staging dong", "m1");
    // Inside the wait, before it is anybody's job: the agent asked is already at work for the one that asked.
    await eventually(() => d.asked.some((request) => request.who.kind === "agent" && request.who.id === "nox"), 4_000, "the asked agent's turn");
    say(d.gateway, "/helpers", "m2", { mentions: ["nox"] });
    await eventually(() => helpersSaid().length === 1, 4_000, "/helpers at the asked agent, inside the wait");
    expect(helpersSaid()[0]).toMatch(/^No helper is working for nox now\.\n\n\*\*nox is working for\*\* \(1\)\n\n\*\*1\. nouva\*\* · \S+\nDeploy v2 to staging, then check it answers on \/health\./i);

    // Past the wait, as a job of the asking agent's: still said at the agent doing the work, and listed at the other.
    await eventually(() => replies(d.gateway).includes("Nox is on it."), 4_000, "the asking turn's reply");
    say(d.gateway, "/helpers", "m3", { mentions: ["nox"] });
    await eventually(() => helpersSaid().length === 2, 4_000, "/helpers at the asked agent, in the background");
    expect(helpersSaid()[1]).toMatch(/\*\*nox is working for\*\* \(1\)\n\n\*\*1\. nouva\*\* · \S+\nDeploy v2 to staging/i);
    say(d.gateway, "/helpers", "m4");
    await eventually(() => helpersSaid().length === 3, 4_000, "/helpers at the asking agent");
    expect(helpersSaid()[2]).toMatch(/^\*\*Helpers working for nouva\*\* \(1\)\n\n\*\*1\. nox\*\*, asked/i);
    expect(helpersSaid()[2]).not.toContain("is working for**");

    noxFinishes.open();
    await eventually(() => replies(d.gateway).includes("Done: deployed."), 4_000, "the answer passed on");
    say(d.gateway, "/helpers", "m5", { mentions: ["nox"] });
    await eventually(() => helpersSaid().length === 4, 4_000, "/helpers at the asked agent, once it answered");
    expect(helpersSaid()[3]).toMatch(/^No helper is working for nox now\.$/i);
  });

  test("`background: true` returns at once, and the answer still comes back", async () => {
    const noxFinishes = gate();
    const d = await daemon({
      // A wait it would never sit through here: the turn must not wait at all.
      waitMs: 60_000,
      answer: async (who, body) => {
        if (who.kind === "agent" && who.id === "nox") {
          await noxFinishes.opened;
          return { text: "Audit done: 2 findings." };
        }
        const asked = lastUser(body);
        if (!body.stream) return { text: "Nox lagi audit di belakang." };
        if (asked.includes("[System event")) return { text: "Audit beres: 2 temuan." };
        return askNox({ task: "Audit the staging firewall rules.", background: true });
      },
    });

    say(d.gateway, "audit firewall staging", "m1");
    await eventually(() => replies(d.gateway).includes("Nox lagi audit di belakang."), 4_000, "the asking turn's reply");
    const [job] = d.jobs.backgroundTurns("nouva");
    expect(job).toMatchObject({ kind: "ask", ask: { agent: "nox", task: "Audit the staging firewall rules." } });
    const wrapUp = nouvas(d).find((request) => !request.body.stream)!;
    expect(toolResults(wrapUp.body).at(-1)).toStartWith(`nox is working on it in the background, as ${job!.id}.`);

    noxFinishes.open();
    await eventually(() => replies(d.gateway).includes("Audit beres: 2 temuan."), 4_000, "the answer passed on");
  });

  test("asked again while it works in the background, the same agent takes the second ask when the first ends: a job that waits its turn", async () => {
    // It was refused ("ask again after that"), and the asking agent had to remember to: seen live, two things asked of
    // one agent a minute apart.
    const RESTART = "Also restart the worker.";
    const firstEnds = gate();
    let turn = 0;
    const d = await daemon({
      answer: async (who, body) => {
        if (who.kind === "agent" && who.id === "nox") {
          if (lastUser(body).includes(RESTART)) return { text: "Worker restarted." };
          await firstEnds.opened;
          return { text: "Deployed v2." };
        }
        const asked = lastUser(body);
        if (asked.includes("[System event")) return { text: `Passed on: ${/(Deployed v2|Worker restarted)\./.exec(asked)?.[0] ?? "(no answer)"}` };
        if (!body.stream) return { text: "ok" };
        if (conversationOf(body.messages).at(-1)?.role === "tool") return { text: `seen: ${toolResults(body).at(-1)}` };
        turn += 1;
        return askNox({ task: turn === 1 ? DEPLOY : RESTART, background: true });
      },
    });
    const noxs = () => d.asked.filter((request) => request.who.kind === "agent" && request.who.id === "nox");
    say(d.gateway, "deploy", "m1");
    await eventually(() => d.jobs.backgroundTurns("nouva").length === 1, 4_000, "the first ask in the background");
    say(d.gateway, "restart the worker too", "m2");
    await eventually(() => d.jobs.backgroundTurns("nouva").length === 2, 4_000, "the second ask, a job of its own");
    const second = d.jobs.backgroundTurns("nouva").find((job) => job.ask?.task === RESTART)!;
    // Told as any ask in the background is, by its own job; and nothing of it has run: one request at nox's model.
    await eventually(() => nouvas(d).some((request) => !request.body.stream && (toolResults(request.body).at(-1) ?? "").startsWith(`nox is working on it in the background, as ${second.id}.`)), 4_000, "the second ask's result, as the turn wrapped up on it");
    expect(replies(d.gateway).some((text) => text.includes("[nox · failed]"))).toBe(false);
    expect(noxs()).toHaveLength(1);
    expect((await readTextFileIfExists(second.logPath)) ?? "").toContain("waiting its turn: nox is at work in this chat on an earlier ask");

    // The first ends: the second starts by itself, and each answer wakes the asking agent.
    firstEnds.open();
    await eventually(() => replies(d.gateway).includes("Passed on: Deployed v2."), 4_000, "the first answer passed on");
    await eventually(() => replies(d.gateway).includes("Passed on: Worker restarted."), 4_000, "the second answer passed on");
    expect(noxs().filter((request) => lastUser(request.body).includes(RESTART))).toHaveLength(1);
    expect(d.jobs.backgroundTurns("nouva")).toHaveLength(0);
  });

  test("a waiting ask is stopped by its job: nothing of it ever runs", async () => {
    const RESTART = "Also restart the worker.";
    let turn = 0;
    const d = await daemon({
      answer: async (who, body) => {
        if (who.kind === "agent" && who.id === "nox") return await never();
        // Woken with the stop: it says so, and asks nothing more.
        if (lastUser(body).includes("[System event")) return { text: "The restart was stopped." };
        if (!body.stream) return { text: "ok" };
        if (conversationOf(body.messages).at(-1)?.role === "tool") return { text: `seen: ${toolResults(body).at(-1)}` };
        turn += 1;
        return askNox({ task: turn === 1 ? DEPLOY : RESTART, background: true });
      },
    });
    say(d.gateway, "deploy", "m1");
    await eventually(() => d.jobs.backgroundTurns("nouva").length === 1, 4_000, "the first ask in the background");
    say(d.gateway, "restart the worker too", "m2");
    await eventually(() => d.jobs.backgroundTurns("nouva").length === 2, 4_000, "the second ask waiting");
    const second = d.jobs.backgroundTurns("nouva").find((job) => job.ask?.task === RESTART)!;
    expect(d.jobs.kill(second.id, "the test")).toBe(true);
    await eventually(() => d.jobs.backgroundTurns("nouva").length === 1, 4_000, "the waiting ask gone");
    await eventually(() => replies(d.gateway).includes("The restart was stopped."), 4_000, "the asking agent told of the stop");
    expect(d.jobs.get(second.id)?.status).toBe("killed");
    expect(d.asked.filter((request) => request.who.kind === "agent" && request.who.id === "nox")).toHaveLength(1);
  });

  test("an ask answered inside the wait is what an ask always was: no job, the answer in the turn", async () => {
    const d = await daemon({
      answer: (who, body) => {
        if (who.kind === "agent" && who.id === "nox") return { text: "Staging runs v1.9." };
        if (toolResults(body).length > 0) return { text: `Kata Nox: ${toolResults(body)[0]!.split("\n")[1]}` };
        return askNox({ task: "Which version runs on staging?" });
      },
    });
    say(d.gateway, "staging versi berapa?", "m1");
    await eventually(() => replies(d.gateway).some((text) => text.startsWith("Kata Nox:")), 4_000, "the answer");
    expect(replies(d.gateway)).toEqual(["Kata Nox: Staging runs v1.9."]);
    expect(d.jobs.list({})).toEqual([]);
  });
});

describe("an asked agent that is blocked", () => {
  test("its answer in the blocked form reaches the agent that asked with what to do: tell the person, ask nobody again", async () => {
    let told = "";
    const d = await daemon({
      answer: (who, body) => {
        if (who.kind === "agent" && who.id === "nox") return { text: "Tried the deploy.\nBlocked: the registry sign-in has expired.\nTo unblock: sign in to the registry again." };
        if (toolResults(body).length > 0) {
          told = toolResults(body)[0]!;
          return { text: "Nox is blocked: the registry sign-in has expired. Sign in again and I will ask it once more." };
        }
        return askNox();
      },
    });
    say(d.gateway, "deploy v2 ke staging", "m1");
    await eventually(() => told !== "", 4_000, "the answer read by the agent that asked");
    expect(told).toContain("Blocked: the registry sign-in has expired.");
    expect(told).toContain("nox is blocked by something only a person can change. Do not ask it again, or another agent or a helper, for the same thing");
    await eventually(() => replies(d.gateway).some((text) => text.startsWith("Nox is blocked")), 4_000, "the person told");
  });
});

describe("the brief an ask was given (0.8.7)", () => {
  test("is kept with its job, whole, and read back through `work`; the asked agent is told to say where it went past it", async () => {
    const noxFinishes = gate();
    const brief = "Audit the staging firewall rules.\nOnly read; change nothing.\nReport each open port.";
    let noxWasAsked = "";
    const d = await daemon({
      waitMs: 60_000,
      answer: async (who, body) => {
        if (who.kind === "agent" && who.id === "nox") {
          noxWasAsked = textOf(body.messages.find((message) => message.role === "user")?.content);
          await noxFinishes.opened;
          return { text: "Audit done." };
        }
        const asked = lastUser(body);
        if (!body.stream) return { text: "Nox is on it." };
        if (asked.includes("[System event")) return { text: "Done." };
        return askNox({ task: brief, background: true });
      },
    });
    say(d.gateway, "audit firewall staging", "m1");
    await eventually(() => noxWasAsked !== "", 4_000, "nox asked");
    expect(noxWasAsked).toContain(brief);
    expect(noxWasAsked).toContain(ASKED_TO_SAY);
    expect(noxWasAsked).toContain(BLOCKED_FORM);
    const [job] = d.jobs.backgroundTurns("nouva");
    const work = createWorkTool({ now: () => Date.now(), jobs: d.jobs, approvals: {} as never });
    const shown = await work.execute({ action: "job", id: job!.id }, { agentId: "nouva" } as ToolContext);
    expect(shown.content).toContain(`Asked nox:\n${brief}`);
    expect((await work.execute({ action: "job", id: job!.id }, { agentId: "nox" } as ToolContext)).isError).toBe(true);
    noxFinishes.open();
    await eventually(() => replies(d.gateway).includes("Done."), 4_000, "the answer passed on");
  });
});

describe("how an ask in the background ends", () => {
  test("a failure wakes the asking agent saying so, and the daemon says it first", async () => {
    const d = await daemon({
      answer: async (who, body) => {
        if (who.kind === "agent" && who.id === "nox") {
          // Once the ask has moved — the asking turn has answered — the provider fails it.
          await eventually(() => replies(d.gateway).includes("Nox masih ngerjain."), 4_000, "the asking turn's reply");
          throw new Error("upstream unavailable");
        }
        if (!body.stream) return { text: "Nox masih ngerjain." };
        if (lastUser(body).includes("[System event")) return { text: "Nox gagal." };
        return askNox();
      },
    });
    say(d.gateway, "deploy", "m1");
    await eventually(() => replies(d.gateway).includes("Nox gagal."), 6_000, "the failure passed on");
    const [job] = d.jobs.list({ agentId: "nouva" });
    expect(job).toMatchObject({ kind: "ask", status: "failed", report: { agentId: "nox", status: "failed" } });
    expect(d.notices).toEqual([expect.stringMatching(new RegExp(`^⚠️ nox stopped before finishing ${job!.id}`))]);
    expect(lastUser(wakeOf(d)!.body)).toContain("nox stopped before it finished what you asked at");
    expect(lastUser(wakeOf(d)!.body)).toContain("nox did NOT finish.");
  });

  test("`job_max_ms` stops it like any job, counted from when it was asked — and the asking agent is told it ran out of time", async () => {
    const d = await daemon({
      configure: (config) => void (config.security.jobMaxMs = WAIT_MS * 3),
      answer: async (who, body) => {
        if (who.kind === "agent" && who.id === "nox") return await never();
        if (!body.stream) return { text: "Nox masih jalan." };
        if (lastUser(body).includes("[System event")) return { text: "Nox kehabisan waktu." };
        return askNox();
      },
    });
    say(d.gateway, "deploy", "m1");
    await eventually(() => replies(d.gateway).includes("Nox kehabisan waktu."), 6_000, "the stop passed on");
    const [job] = d.jobs.list({ agentId: "nouva" });
    expect(job).toMatchObject({ kind: "ask", status: "killed" });
    expect(job!.endedAt! - job!.startedAt).toBeLessThan(WAIT_MS * 3 + 1_500);
    expect(d.notices).toEqual([`⏱️ nox's work in the background on ${job!.id} was stopped after 900ms, this install's limit for a background job (\`[security] job_max_ms\`). It had not finished.`]);
    expect(lastUser(wakeOf(d)!.body)).toContain("nox was stopped by the daemon after 900ms, this install's limit for a background job (`[security] job_max_ms`), before it finished what you asked at");
  });

  test("/stop in the chat stops it, and says so; `nouride jobs kill` stops one too, and the asking agent hears it was stopped", async () => {
    const d = await daemon({
      answer: async (who, body) => {
        if (who.kind === "agent") {
          if (who.id === "nox" || who.id === "nera") return await never();
          if (!body.stream) return { text: "Lagi dikerjain." };
          const asked = lastUser(body);
          if (asked.includes("[System event")) return { text: asked.includes("nera was stopped before it finished") ? "Nera dihentikan." : "?" };
          return asked.includes("nera") ? { toolCalls: [{ id: "a2", name: "ask_agent", args: { agent: "nera", task: "Rotate the staging logs.", background: true } }] } : askNox({ background: true });
        }
        return { text: "?" };
      },
    });

    // `nouride jobs kill <id>`, as the control route does it.
    say(d.gateway, "minta nera rotate logs", "m1");
    await eventually(() => d.jobs.backgroundTurns("nouva").length === 1 && replies(d.gateway).includes("Lagi dikerjain."), 4_000, "nera at work");
    const [nera] = d.jobs.backgroundTurns("nouva");
    expect(d.jobs.getSnapshot(nera!.id)?.processAlive).toBe(true);
    expect(d.jobs.kill(nera!.id, "cli")).toBe(true);
    await eventually(() => replies(d.gateway).includes("Nera dihentikan."), 4_000, "the stop passed on");
    expect(d.jobs.get(nera!.id)?.status).toBe("killed");

    // `/stop` in the chat: the turn, and what the agent has working in the background for it.
    say(d.gateway, "deploy", "m2");
    await eventually(() => d.jobs.backgroundTurns("nouva").length === 1, 4_000, "nox at work");
    const [nox] = d.jobs.backgroundTurns("nouva");
    say(d.gateway, "/stop", "m3");
    await eventually(() => replies(d.gateway).some((text) => text.includes("Stopped what nox was doing in the background for me too.")), 4_000, "the stop");
    await eventually(() => d.jobs.get(nox!.id)?.status === "killed", 4_000, "nox stopped");
  });

  test("a restart in the middle starts it again once, as nox with the same task, handed its log and told to check what is done first", async () => {
    const { first, job } = await cutOffInTheBackground();
    const next = await daemon({
      after: first.bench,
      answer: async (who, body) => {
        if (who.kind === "agent" && who.id === "nox") return { text: "Already on staging; /health answers. Nothing deployed twice." };
        return { text: lastUser(body).includes("[System event") ? "Nox: udah di staging, /health jalan." : "?" };
      },
    });
    reportInterruptedJobs({ jobs: next.jobs, orphanedJobs: next.jobs.interruptOrphaned(), pipeline: next.bench.pipeline });

    await eventually(() => replies(next.gateway).includes("Nox: udah di staging, /health jalan."), 4_000, "the answer of the second try wakes the asking agent");
    const again = next.asked.find((request) => request.who.kind === "agent" && request.who.id === "nox")!;
    const told = lastUser(again.body);
    expect(told).toContain(DEPLOY);
    expect(told).toContain(`[A restart of Nouride cut this work off`);
    expect(told).toContain(`(${job.id}). It is started again now, once: cut off again, it is not started a third time.]`);
    expect(told).toContain(CHECK_BEFORE_AGAIN);
    expect(told).toContain("What was done before the restart, its log to where it stopped:");
    expect(told).toContain('→ probe {"what":"staging"}');
    // Said before the brief, so the brief is read knowing it.
    expect(told.indexOf(CHECK_BEFORE_AGAIN)).toBeLessThan(told.lastIndexOf(DEPLOY));

    // A new row of the asking agent's, with the same ask and the job it starts again; the first stays interrupted.
    const rows = next.jobs.listSnapshots({ limit: 10 });
    const second = rows.find((row) => row.id !== job.id)!;
    expect(second).toMatchObject({ kind: "ask", agentId: "nouva", ask: { agent: "nox", task: DEPLOY }, again: job.id, status: "succeeded" });
    expect(next.jobs.get(job.id)?.status).toBe("interrupted");
    // Nobody was told it was cut off: it went on, and its answer is what the chat hears.
    expect(next.notices).toEqual([]);
    expect(lastUser(wakeOf(next)!.body)).toContain("Already on staging; /health answers.");
  });

  test("cut off a second time, it is not started a third time: the asking agent is woken with what it had done and how to ask again", async () => {
    const { first, job } = await cutOffInTheBackground();
    const second = await daemon({
      after: first.bench,
      answer: async (who, body) => {
        if (who.kind === "agent" && who.id === "nox") {
          if (toolResults(body).length === 0) return { toolCalls: [{ id: "x2", name: "probe", args: { what: "staging again" } }] };
          return await never();
        }
        return { text: "?" };
      },
    });
    reportInterruptedJobs({ jobs: second.jobs, orphanedJobs: second.jobs.interruptOrphaned(), pipeline: second.bench.pipeline });
    await eventually(() => second.ran.includes("staging again"), 4_000, "the second try at work");
    const [again] = second.jobs.backgroundTurns("nouva");
    expect(again!.again).toBe(job.id);
    await second.jobs.killAll();

    const third = await daemon({
      after: first.bench,
      answer: async (who, body) => {
        if (who.kind === "agent" && who.id === "nox") return { text: "a third try" };
        return { text: lastUser(body).includes("was interrupted by a restart") ? "Nox keputus restart lagi; mau gw tanya lagi?" : "?" };
      },
    });
    reportInterruptedJobs({ jobs: third.jobs, orphanedJobs: third.jobs.interruptOrphaned(), pipeline: third.bench.pipeline });

    await eventually(() => replies(third.gateway).includes("Nox keputus restart lagi; mau gw tanya lagi?"), 4_000, "the asking agent woken");
    const wake = lastUser(wakeOf(third)!.body);
    expect(wake).toContain("@nouva");
    expect(wake).toContain("nox was interrupted by a restart before it finished what you asked at");
    expect(wake).toContain("Its log, to where it stopped:");
    expect(wake).toContain('→ probe {"what":"staging again"}');
    expect(wake).toContain("ask nox again with `ask_agent`");
    expect(third.asked.some((request) => request.who.kind === "agent" && request.who.id === "nox")).toBe(false);
    expect(third.jobs.get(again!.id)?.status).toBe("interrupted");
    expect(third.notices).toEqual([`⚠️ nox's work in the background on ${again!.id} was interrupted by a restart and is not resumed.`]);
  });

  test("cut off longer ago than a quarter of an hour, it is not started again: the asking agent is told, as before", async () => {
    const { first, job } = await cutOffInTheBackground();
    // Asked half an hour ago, and its log's last line, where its work stopped, twenty minutes ago.
    first.bench.db.prepare("UPDATE jobs SET started_at = ? WHERE id = ?").run(Date.now() - 30 * 60_000, job.id);
    const past = new Date(Date.now() - 20 * 60_000);
    utimesSync(job.logPath, past, past);
    const next = await daemon({
      after: first.bench,
      answer: async (who, body) => {
        if (who.kind === "agent" && who.id === "nox") return { text: "should not run" };
        return { text: lastUser(body).includes("was interrupted by a restart") ? "Nox keputus restart; mau gw tanya lagi?" : "?" };
      },
    });
    reportInterruptedJobs({ jobs: next.jobs, orphanedJobs: next.jobs.interruptOrphaned(), pipeline: next.bench.pipeline });

    await eventually(() => replies(next.gateway).includes("Nox keputus restart; mau gw tanya lagi?"), 4_000, "the asking agent woken");
    expect(next.asked.some((request) => request.who.kind === "agent" && request.who.id === "nox")).toBe(false);
    expect(next.jobs.listSnapshots({ limit: 10 }).map((row) => row.id)).toEqual([job.id]);
    expect(next.notices).toEqual([`⚠️ nox's work in the background on ${job.id} was interrupted by a restart and is not resumed.`]);
  });
});

/** Nox at work on an ask in the background, one step taken, when the daemon goes: the store stops it and writes nothing. */
async function cutOffInTheBackground() {
  const first = await daemon({
    answer: async (who, body) => {
      if (who.kind === "agent" && who.id === "nox") {
        if (toolResults(body).length === 0) return { toolCalls: [{ id: "x1", name: "probe", args: { what: "staging" } }] };
        return await never();
      }
      if (!body.stream) return { text: "Nox lagi jalan." };
      return askNox();
    },
  });
  say(first.gateway, "deploy", "m1");
  await eventually(() => first.jobs.backgroundTurns("nouva").length === 1 && first.ran.length === 1, 4_000, "nox in the background");
  const [job] = first.jobs.backgroundTurns("nouva");
  await first.jobs.killAll();
  expect(first.jobs.get(job!.id)?.status).toBe("running");
  return { first, job: job! };
}

describe("the one limit", () => {
  test("counts asks with helpers: `background: true` over it is refused naming it, and an ask that runs long stays in the foreground, saying why", async () => {
    const neraFinishes = gate();
    let turn = 0;
    const d = await daemon({
      packs: { nouva: `${PACK}\n[delegate]\nmax_background = 1\n` },
      answer: async (who, body) => {
        if (who.kind === "agent" && who.id === "nox") return await never();
        if (who.kind === "agent" && who.id === "nera") {
          await neraFinishes.opened;
          return { text: "Logs rotated." };
        }
        if (who.kind === "helper") return { text: "?" };
        if (!body.stream) return { text: "ok" };
        if (conversationOf(body.messages).at(-1)?.role === "tool") return { text: `seen: ${toolResults(body).at(-1)}` };
        turn += 1;
        if (turn === 1) return askNox({ background: true });
        if (turn === 2) return { toolCalls: [{ id: "a2", name: "ask_agent", args: { agent: "nera", task: "Rotate the staging logs.", background: true } }] };
        if (turn === 3) return { toolCalls: [{ id: "d1", name: "delegate", args: { tasks: [{ goal: "Check the docs links", context: "The docs are in /srv/docs.", deliverable: "Broken links." }], background: true } }] };
        return { toolCalls: [{ id: "a3", name: "ask_agent", args: { agent: "nera", task: "Rotate the staging logs." } }] };
      },
    });

    say(d.gateway, "deploy", "m1");
    await eventually(() => d.jobs.backgroundTurns("nouva").length === 1, 4_000, "the first ask in the background");
    const [nox] = d.jobs.backgroundTurns("nouva");

    // `background: true` with no room: refused, naming the limit and what holds it — and nothing ran.
    say(d.gateway, "rotate logs", "m2");
    await eventually(() => replies(d.gateway).some((text) => text.startsWith("seen: Not started")), 4_000, "the refusal");
    expect(replies(d.gateway).at(-1)).toStartWith(
      `seen: Not started: you already have 1 job working in the background (helpers and asks), the most this agent may have (\`[delegate] max_background = 1\`): ${nox!.id} "ask nox: Deploy v2 to staging, then check it answers on /health. The person wants it out before the demo." (`,
    );
    expect(replies(d.gateway).at(-1)).toContain("leave `background` off to wait for nera's answer.");
    expect(d.asked.some((request) => request.who.kind === "agent" && request.who.id === "nera")).toBe(false);

    // A helper is held to the same one.
    say(d.gateway, "cek link docs", "m3");
    await eventually(() => replies(d.gateway).some((text) => text.includes("the most this agent may have (`[delegate] max_background = 1`)") && text.includes("Check the docs links")), 4_000, "the helper refused");
    expect(d.jobs.backgroundTurns("nouva").map((job) => job.id)).toEqual([nox!.id]);

    // An ask that outlasts its wait with no room stays in the foreground to the end — and the answer says why it took so long.
    say(d.gateway, "rotate logs, wait for it", "m4");
    await eventually(() => d.asked.some((request) => request.who.kind === "agent" && request.who.id === "nera"), 4_000, "nera asked");
    // A fixed sleep, and it has to be: nera must still be at work when the ask's wait runs out, and the move it then
    // tries — and is refused — leaves nothing to wait for. Its answer below says it stayed.
    await sleep(WAIT_MS * 2);
    expect(d.jobs.backgroundTurns("nouva").map((job) => job.id)).toEqual([nox!.id]);
    neraFinishes.open();
    await eventually(() => replies(d.gateway).some((text) => text.startsWith("seen: [nera · success]")), 4_000, "the answer, waited for");
    expect(replies(d.gateway).at(-1)).toContain("Logs rotated.");
    expect(replies(d.gateway).at(-1)).toContain(
      "(This took longer than 300ms and stayed in the foreground: you already have 1 job working in the background (helpers and asks), the most this agent may have (`[delegate] max_background = 1`).)",
    );
  });
});

describe("no ping-pong", () => {
  test("a helper's ask waits for its answer however long it takes: it moves nothing behind itself", async () => {
    const d = await daemon({
      answer: async (who, body) => {
        if (who.kind === "helper") {
          if (toolResults(body).length === 0) return { toolCalls: [{ id: "h1", name: "ask_agent", args: { agent: "nox", task: "Which version runs on staging?" } }] };
          return { text: `Nox says: ${toolResults(body)[0]!.split("\n")[1]}` };
        }
        if (who.kind === "agent" && who.id === "nox") {
          // A fixed sleep, pacing the fake: well past the wait an ask gives, which a helper's ask must sit through.
          await sleep(WAIT_MS * 3);
          return { text: "Staging runs v1.9." };
        }
        if (!body.stream) return { text: "Helper lagi jalan." };
        if (lastUser(body).includes("[System event")) return { text: `Laporan: ${/Nox says: [^\n]+/.exec(lastUser(body))?.[0] ?? "?"}` };
        return { toolCalls: [{ id: "d1", name: "delegate", args: { tasks: [{ goal: "Find the staging version", context: "Nox runs staging.", deliverable: "The version." }], background: true } }] };
      },
    });
    say(d.gateway, "cek versi staging", "m1");
    await eventually(() => replies(d.gateway).includes("Laporan: Nox says: Staging runs v1.9."), 6_000, "the helper's report");
    // One job: the helper's. Its ask never became one.
    expect(d.jobs.list({}).map((job) => job.kind)).toEqual(["helper"]);
    const helper = d.asked.find((request) => request.who.kind === "helper")!;
    expect(offered(helper.body, "ask_agent")).toEqual(["agent", "task", "asks", "tier"]);
    // And the asking agent's own turn was offered the parameter.
    expect(offered(nouvas(d)[0]!.body, "ask_agent")).toEqual(["agent", "task", "asks", "tier", "background"]);
  });

  test("a scheduled turn's ask waits too: nobody to stay free for, and no chat an answer could wake", async () => {
    const d = await daemon({ answer: async () => ({ text: "done" }) });
    const job = { id: "job_report", name: "report", agentId: "nouva", session: "isolated", trigger: { kind: "every", everyMs: 60_000 }, payload: { kind: "agentTurn", message: "check" }, target: { gatewayId: "telegram:main", chatId: "chat-1" }, delivery: { mode: "none" }, enabled: true };
    await d.bench.pipeline.cronExecutors().runTurn({ job: job as never, session: { gatewayId: "telegram:main", chatId: "cron:job_report" }, message: "check", signal: new AbortController().signal });
    expect(offered(nouvas(d)[0]!.body, "ask_agent")).toEqual(["agent", "task", "asks", "tier"]);
  });

  test("the asked agent's tools are told who asked it — `exec` keeps its commands in the foreground by it (0.8.8)", async () => {
    // A job an asked agent starts reports to the agent that asked (`job-wakes.ts` `reportsTo`); on 0.8.7 its commands went
    // to the background on their own, and its "I'll follow up" reached nobody.
    const d = await daemon({
      answer: (who, body) => {
        if (!body.stream) return { text: "ok" };
        const results = toolResults(body);
        if (who.kind === "agent" && who.id === "nox") return results.length === 0 ? { toolCalls: [{ id: "p1", name: "probe", args: { what: "staging" } }] } : { text: "Staging answers." };
        if (results.length === 0 && lastUser(body).startsWith("deploy")) return { toolCalls: [{ id: "p0", name: "probe", args: { what: "own" } }] };
        if (results.length === 1 && lastUser(body).startsWith("deploy")) return askNox();
        return { text: "Done." };
      },
    });
    say(d.gateway, "deploy", "m1");
    await eventually(() => d.ran.length === 2, 4_000, "both probes");
    expect(d.ran).toEqual(["own", "staging"]);
    expect(d.askers).toEqual([undefined, "nouva"]);
  });

  test("an asked agent that starts a job is wrapped up told its end goes to the agent that asked — no follow-up promised (0.8.8)", async () => {
    const d = await daemon({
      answer: (who, body) => {
        if (who.kind === "agent" && who.id === "nox") return body.stream ? { toolCalls: [{ id: "p1", name: "probe", args: { what: "bg" } }] } : { text: "Started the scan as job_bg; nouva gets its result." };
        if (!body.stream) return { text: "ok" };
        return toolResults(body).length === 0 ? askNox() : { text: "Done." };
      },
    });
    say(d.gateway, "deploy", "m1");
    await eventually(() => d.asked.some((request) => request.who.kind === "agent" && request.who.id === "nox" && !request.body.stream), 4_000, "nox's wrap-up");
    const wrapUp = d.asked.find((request) => request.who.kind === "agent" && request.who.id === "nox" && !request.body.stream)!;
    expect(JSON.stringify(wrapUp.body.messages)).toContain("not to you, and you are not woken when it finishes");
    expect(JSON.stringify(wrapUp.body.messages)).not.toContain("you will follow up with the result");
  });

  test("the asked agent, working in the background, has no `ask_agent` at all", async () => {
    const d = await daemon({
      answer: async (who, body) => {
        if (who.kind === "agent" && who.id === "nox") return await never();
        if (!body.stream) return { text: "ok" };
        return askNox({ background: true });
      },
    });
    say(d.gateway, "deploy", "m1");
    await eventually(() => d.asked.some((request) => request.who.kind === "agent" && request.who.id === "nox"), 4_000, "nox at work");
    const nox = d.asked.find((request) => request.who.kind === "agent" && request.who.id === "nox")!;
    expect(nox.body.tools?.map((tool) => tool.function.name)).not.toContain("ask_agent");
  });
});

describe("an approval the asked agent needs after the asking turn ended", () => {
  test("is asked in the chat, in its name, saying whose work it is — and once answered the work goes on and the answer comes back", async () => {
    const asks: ApprovalAsk[] = [];
    const answer = gate();
    const recording: ApprovalGate = {
      available: true,
      canAsk: () => true,
      pending: (): ApprovalRequest[] => [],
      expireAll: () => 0,
      request: async (ask): Promise<ApprovalOutcome> => {
        asks.push(ask);
        await answer.opened;
        return { status: "approved", by: "user-1", decision: "allow-once" };
      },
    };
    const d = await daemon({
      approvals: recording,
      packs: { nox: '[llm]\nprovider = "test"\n\n[tools]\nenabled = ["probe"]\napproval_required = ["probe"]\n\n[agent]\napprovals = "careful"\n' },
      answer: async (who, body) => {
        if (who.kind === "agent" && who.id === "nox") {
          if (toolResults(body).length === 0) {
            // Only once the asking turn is over.
            await eventually(() => replies(d.gateway).includes("Nox lagi kerja."), 4_000, "the asking turn's reply");
            return { toolCalls: [{ id: "x1", name: "probe", args: { what: "the staging database" } }] };
          }
          return { text: "Migrated the staging database." };
        }
        if (!body.stream) return { text: "Nox lagi kerja." };
        if (lastUser(body).includes("[System event")) return { text: "Migrasi beres." };
        return askNox({ task: "Migrate the staging database." });
      },
    });

    say(d.gateway, "migrate db staging", "m1");
    await eventually(() => asks.length === 1, 4_000, "the approval asked");
    const [job] = d.jobs.backgroundTurns("nouva");
    expect(replies(d.gateway)).toEqual(["Nox lagi kerja."]);
    expect(asks[0]).toMatchObject({ agentId: "nox", askedBy: "nouva", gatewayId: "telegram:main", chatId: "chat-1", tool: "probe", senderId: "user-1" });
    expect(asks[0]!.reason).toStartWith(`nox, working in the background on what nouva asked (${job!.id}: "Migrate the staging database."), wants to run this: `);
    expect(d.ran).toEqual([]);

    answer.open();
    await eventually(() => replies(d.gateway).includes("Migrasi beres."), 4_000, "the answer passed on");
    expect(d.ran).toEqual(["the staging database"]);
    expect(d.jobs.get(job!.id)?.status).toBe("succeeded");
  });
});

describe("in a room", () => {
  test("the answer wakes the asking agent in the room it was asked from — once the turn it is in there has ended", async () => {
    const noxFinishes = gate();
    const storyFinishes = gate();
    const d = await daemon({
      answer: async (who, body) => {
        if (who.kind === "agent" && who.id === "nox") {
          await noxFinishes.opened;
          return { text: "Deployed v2." };
        }
        const asked = lastUser(body);
        if (!body.stream) return { text: "Nox lagi deploy." };
        if (asked.includes("[System event")) return { text: "Deploy beres." };
        if (asked.includes("cerita")) {
          await storyFinishes.opened;
          return { text: "Dahulu kala..." };
        }
        return askNox({ background: true });
      },
    });
    const room = { chatId: "group-1", chatType: "group" as const };

    say(d.gateway, "nouva: deploy v2 ke staging", "m1", room);
    await eventually(() => replies(d.gateway).includes("Nox lagi deploy."), 4_000, "the asking turn's reply");
    expect(d.gateway.sent.find((message) => message.text === "Nox lagi deploy.")?.chatId).toBe("group-1");

    // The asking agent is at work in the room when the answer comes: the wake-up waits for that turn.
    say(d.gateway, "nouva: ceritain sesuatu", "m2", room);
    await eventually(() => nouvas(d).some((request) => lastUser(request.body).includes("cerita")), 4_000, "the story under way");
    noxFinishes.open();
    await eventually(() => d.jobs.list({}).every((job) => job.status === "succeeded"), 4_000, "nox done");
    // A fixed sleep: what is shown is that the wake-up did *not* start while the story turn runs.
    await sleep(50);
    expect(wakeOf(d)).toBeUndefined();

    storyFinishes.open();
    await eventually(() => replies(d.gateway).includes("Deploy beres."), 4_000, "the answer passed on");
    expect(replies(d.gateway)).toEqual(["Nox lagi deploy.", "Dahulu kala...", "Deploy beres."]);
    expect(d.gateway.sent.find((message) => message.text === "Deploy beres.")?.chatId).toBe("group-1");
  });
});

describe("once in the background", () => {
  test("the asking turn's stop no longer reaches it — its job's does; before it moved, the asking turn's stop did", async () => {
    const d = await daemon({ answer: async (who) => (who.kind === "agent" && who.id === "nox" ? await never() : { text: "?" }) });
    const asking = (signal: AbortSignal): ToolContext =>
      ({ agentId: "nouva", sessionId: "ses_nouva", turnId: "turn_1", chatId: "chat-1", chatType: "dm", gateway: "telegram", gatewayId: "telegram:main", senderId: "user-1", workspaceDir: d.bench.dataDir, agentDir: d.bench.dataDir, workspaceRoots: [d.bench.dataDir], signal }) as ToolContext;
    const noxCalls = () => d.asked.filter((request) => request.who.kind === "agent" && request.who.id === "nox").length;

    // Waited on: the asking turn's stop stops it.
    const before = new AbortController();
    const waited = d.bench.pipeline.askRunner()({ to: "nox", from: "nouva", task: "Check staging.", ctx: asking(before.signal) }, false);
    if (!("run" in waited)) throw new Error("refused");
    await eventually(() => noxCalls() === 1, 4_000, "nox asked");
    before.abort("stopped-by-person");
    expect((await waited.run.answer).status).not.toBe("success");

    // Behind the asking turn: the asking turn's abort is nothing to it; its job's stop is.
    const after = new AbortController();
    const moved = d.bench.pipeline.askRunner()({ to: "nox", from: "nouva", task: "Check staging again.", ctx: asking(after.signal) }, false);
    if (!("run" in moved)) throw new Error("refused");
    await eventually(() => noxCalls() === 2, 4_000, "nox asked again");
    const detached = moved.run.detach();
    if (!("job" in detached)) throw new Error(`not moved: ${JSON.stringify(detached)}`);
    after.abort("stopped-by-person");
    // A fixed sleep: what is shown is that the asking turn's abort did *not* end it.
    await sleep(50);
    expect(d.jobs.get(detached.job)?.status).toBe("running");
    expect(d.jobs.kill(detached.job, "cli")).toBe(true);
    await eventually(() => d.jobs.get(detached.job)?.status === "killed", 4_000, "stopped by its job");
  });
});
