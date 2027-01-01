/**
 * A later word from an asked agent (`tell_asker`), through the real pipeline (`ask-bench.ts`): sent while it works in the
 * background, it wakes the asking agent in the chat it asked from, which says it on, or ends quiet with nothing sent.
 * Refused while the asking agent still waits for the answer, to an agent that never asked it there, and from an ask a
 * turn woken by an update made, so two agents cannot keep each other going. The chat draws it on the turn it woke.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { childSessionId, sessionIdFor } from "@nouride/shared";
import { TELL_ASKER_RULE, tellAskerSaid } from "@/modules/pipeline/ask-update.ts";
import { conversationOf } from "../helpers.ts";
import { eventually } from "../wait.ts";
import { cleanUp, type Body, type Daemon, DEPLOY, askNox, daemon, gate, lastUser, nouvas, offered, replies, say, toolResults } from "./ask-bench.ts";

afterEach(cleanUp);

const CORRECTION = "Correction: the Fokus list does not exist; I had read the Inbox list.";
const tellAsker = (args: Record<string, unknown>, id = "t1") => ({ toolCalls: [{ id, name: "tell_asker", args }] });
const isNox = (who: { kind: string; id?: string }) => who.kind === "agent" && who.id === "nox";
const updateWake = (d: Daemon) => nouvas(d).find((request) => lastUser(request.body).includes(`An update from nox`));
/** What nox's tool call came back with, once it has. */
const noxSaw = (d: Daemon): string[] => d.asked.filter((request) => isNox(request.who)).flatMap((request) => toolResults(request.body));
/** The asking agent's turn, by what it was woken with: its reply here says which. */
const asking = (body: Body, said: { moved: string; update: string; answer: string }) => {
  const asked = lastUser(body);
  if (!body.stream) return { text: said.moved };
  if (asked.includes("An update from nox")) return { text: said.update };
  if (asked.includes("[System event")) return { text: said.answer };
  return askNox();
};

describe("a later word from the asked agent", () => {
  test("sent from the background, it wakes the asking agent in that chat, which says it on; the chat draws it on that turn", async () => {
    const finish = gate();
    const d: Daemon = await daemon({
      answer: async (who, body) => {
        if (isNox(who)) {
          if (toolResults(body).length === 0) {
            await eventually(() => replies(d.gateway).includes("Nox lagi jalan."), 4_000, "the ask moved to the background");
            return tellAsker({ text: CORRECTION });
          }
          await finish.opened;
          return { text: "Done: the Inbox list is clean." };
        }
        return asking(body, { moved: "Nox lagi jalan.", update: "Nox meralat: list Fokus ternyata tidak ada.", answer: "Nox selesai." });
      },
    });
    say(d.gateway, "check my lists", "m1");
    await eventually(() => replies(d.gateway).includes("Nox meralat: list Fokus ternyata tidak ada."), 6_000, "the update passed on");

    const noxAsked = d.asked.find((request) => isNox(request.who))!;
    expect(offered(noxAsked.body, "tell_asker")).toEqual(["text", "to"]);
    expect(noxAsked.body.tools?.find((tool) => tool.function.name === "tell_asker")).toBeDefined();
    // Said in its brief too: a coding CLI reads an MCP tool's description only once it looks the tool up.
    expect(lastUser(noxAsked.body)).toContain(tellAskerSaid("nouva"));
    expect(noxSaw(d).join("\n")).toContain("Sent to nouva, in the conversation it asked you from.");
    const wake = lastUser(updateWake(d)!.body);
    expect(wake).toContain("[System event: not a message from a person. Nobody is waiting on a reply.]\n@nouva");
    expect(wake).toContain(`An update from nox, about what you asked it: "${DEPLOY}"`);
    expect(wake).toContain(`nox's words:\n${CORRECTION}`);
    expect(wake).toContain('If there is nothing in it for the person, reply with only "." (it is not sent).');

    // The chat draws it on the turn it woke, as the asked agent's update.
    const job = d.jobs.backgroundTurns("nouva")[0]!;
    const woken = d.bench.turns.forChat(job.gatewayId, job.chatId).find((turn) => turn.agentId === "nouva" && turn.cause?.via === "ask update")!;
    expect(woken.cause).toMatchObject({ via: "ask update", asked: "nox" });
    expect(d.bench.turns.answersFor([woken]).get(woken.id)).toEqual([expect.objectContaining({ agentId: "nox", text: CORRECTION, update: true, task: DEPLOY })]);

    // Its answer still comes, on its own wake-up.
    finish.open();
    await eventually(() => replies(d.gateway).includes("Nox selesai."), 6_000, "the answer after it");
  });

  test("an update with nothing for the person ends quiet: nothing is sent, and nothing is posted by the daemon", async () => {
    const d: Daemon = await daemon({
      answer: async (who, body) => {
        if (isNox(who)) {
          if (toolResults(body).length === 0) {
            await eventually(() => replies(d.gateway).includes("Nox lagi jalan."), 4_000, "the ask moved to the background");
            return tellAsker({ text: "Still on it: the second list is longer than the first." });
          }
          return await new Promise<never>(() => {});
        }
        return asking(body, { moved: "Nox lagi jalan.", update: ".", answer: "?" });
      },
    });
    say(d.gateway, "check my lists", "m1");
    await eventually(() => updateWake(d) !== undefined, 6_000, "the asking agent woken by the update");
    await d.bench.pipeline.idle();
    expect(replies(d.gateway)).toEqual(["Nox lagi jalan."]);
    expect(d.notices).toEqual([]);
  });

  test("while the asking agent still waits for the answer, it is refused: the answer carries it", async () => {
    const d: Daemon = await daemon({
      waitMs: 60_000,
      answer: async (who, body) => {
        if (isNox(who)) return toolResults(body).length === 0 ? tellAsker({ text: CORRECTION }) : { text: "Done." };
        return asking(body, { moved: "?", update: "should not happen", answer: "?" });
      },
    });
    say(d.gateway, "check my lists", "m1");
    await eventually(() => noxSaw(d).length > 0, 6_000, "nox's call answered");
    expect(noxSaw(d)[0]).toBe("nouva is waiting for your answer now: put this in your answer instead.");
    await d.bench.pipeline.idle();
    expect(updateWake(d)).toBeUndefined();
  });

  test("to an agent that never asked it in this conversation, it is refused", async () => {
    const d: Daemon = await daemon({
      answer: async (who, body) => {
        if (isNox(who)) {
          if (toolResults(body).length === 0) {
            await eventually(() => replies(d.gateway).includes("Nox lagi jalan."), 4_000, "the ask moved to the background");
            return tellAsker({ to: "nera", text: CORRECTION });
          }
          return { text: "Done." };
        }
        return asking(body, { moved: "Nox lagi jalan.", update: "should not happen", answer: "Nox selesai." });
      },
    });
    say(d.gateway, "check my lists", "m1");
    await eventually(() => replies(d.gateway).includes("Nox selesai."), 6_000, "the answer");
    expect(noxSaw(d)[0]).toBe("nera never asked you anything in this conversation: an update goes only to an agent that asked you here. Put it in your answer to nouva.");
    expect(updateWake(d)).toBeUndefined();
  });

  test("to an agent that asked it earlier in the conversation, it is about what that agent asked, not what is asked now", async () => {
    const EARLIER = "Count the March invoices";
    const d: Daemon = await daemon({
      answer: async (who, body) => {
        if (isNox(who)) {
          if (toolResults(body).length > 0) return { text: "Done." };
          await eventually(() => replies(d.gateway).includes("Nox lagi jalan."), 4_000, "the ask moved to the background");
          // An ask of nera's, answered in this chat before.
          const { gatewayId, chatId } = d.jobs.backgroundTurns("nouva")[0]!;
          const asking = sessionIdFor({ agentId: "nera", gatewayId, chatId });
          const id = d.bench.turns.begin({ sessionId: childSessionId(asking, "peer"), agentId: "nox", gatewayId, chatId, prompt: EARLIER, cause: { via: "ask_agent" } });
          d.bench.turns.finish(id, { status: "done", reply: "41 invoices." });
          return tellAsker({ to: "nera", text: "Correction: 42 invoices, one was filed late." });
        }
        if (who.kind === "agent" && who.id === "nera") return { text: "." };
        return asking(body, { moved: "Nox lagi jalan.", update: "?", answer: "Nox selesai." });
      },
    });
    say(d.gateway, "check my lists", "m1");
    const wake = () => d.asked.find((request) => request.who.kind === "agent" && request.who.id === "nera");
    await eventually(() => wake() !== undefined, 6_000, "the earlier asker woken");
    expect(lastUser(wake()!.body)).toContain(`An update from nox, about what you asked it: "${EARLIER}"`);
    expect(lastUser(wake()!.body)).not.toContain(DEPLOY);
    // The asked agent's own record of it, which its next ask from that agent reads back, names the same ask.
    await d.bench.pipeline.idle();
    expect(d.bench.db.prepare<{ prompt: string }>("SELECT prompt FROM turn_records WHERE agent_id = 'nox' AND reply LIKE 'Correction: 42%'").all()).toEqual([{ prompt: EARLIER }]);
  });

  test("a turn an update woke cannot have one sent back: its ask's update is refused, and the two stop there", async () => {
    let asks = 0;
    const d: Daemon = await daemon({
      answer: async (who, body) => {
        if (isNox(who)) {
          if (toolResults(body).length > 0) return { text: "Done." };
          if (lastUser(body).includes("Double-check")) return tellAsker({ text: "Again: one more thing changed." }, "t2");
          await eventually(() => replies(d.gateway).includes("Nox lagi jalan."), 4_000, "the ask moved to the background");
          return tellAsker({ text: CORRECTION });
        }
        const asked = lastUser(body);
        if (!body.stream) return { text: "Nox lagi jalan." };
        if (asked.includes("An update from nox") && conversationOf(body.messages).at(-1)?.role === "user") {
          asks += 1;
          return { toolCalls: [{ id: "a2", name: "ask_agent", args: { agent: "nox", task: "Double-check the Fokus list." } }] };
        }
        if (asked.includes("[System event")) return { text: "." };
        return askNox();
      },
    });
    say(d.gateway, "check my lists", "m1");
    await eventually(() => noxSaw(d).some((seen) => seen.includes("asked you from a turn an update woke")), 8_000, "the update sent back refused");
    expect(noxSaw(d)).toContain("nouva asked you from a turn an update woke, so an update now would wake it again for nothing a person said. Put it in your answer.");
    await d.bench.pipeline.idle();
    expect(asks).toBe(1);
    // One turn woken by an update: its first request is the one whose last message is the wake-up itself.
    expect(nouvas(d).filter((request) => conversationOf(request.body.messages).at(-1)?.role === "user" && lastUser(request.body).includes("An update from nox"))).toHaveLength(1);
  });

  test("the tool says what it is for, and that the answer still says everything", () => {
    expect(TELL_ASKER_RULE).toContain("a correction of something you told it");
    expect(TELL_ASKER_RULE).toContain("your answer at the end still says everything");
  });
});
