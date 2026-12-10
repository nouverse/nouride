/**
 * A credential sent from the dashboard's own chat. The daemon keeps the message with a handle in the credential's
 * place (`chat-secrets.ts`), and the page drew the bubble from what was typed until a turn's prompt was the same words:
 * they never were, so the value stayed on screen until a reload, and the page then said no agent had started on a
 * message an agent was answering. The send now answers with the words as kept, and the turn carries the message's id,
 * which is how the page knows it. The notice writes each handle as code: two in one line read as a formula.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { TransientSecrets } from "@nouride/secrets";
import { ChatEventStore } from "@/modules/chat-events/chat-events.store.ts";
import { LocalGateway } from "@/modules/gateways/local.ts";
import { toTurnPayload } from "@/modules/turns/transcript.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";
import { eventually } from "../wait.ts";

/** A GitHub token's shape and an AWS key's, made here rather than written out: a scanner reads the source too. */
const TOKEN = `ghp_${"Zq9xW2vB7nM4kL8p".repeat(3).slice(0, 36)}`;
const AWS = `AKIA${"Q7ZRX2MPL4KD9VNB".slice(0, 16)}`;
const HANDLE = /\$TMP_SECRET_[0-9A-F]{12}/g;

const benches: Bench[] = [];
afterEach(() => {
  for (const bench of benches.splice(0)) bench.dispose();
});

async function dashboard() {
  const local = new LocalGateway();
  let events: ChatEventStore | undefined;
  const bench = await pipelineBench({
    gateways: [local],
    turns: [{ text: "on it" }],
    deps: (built) => {
      events = new ChatEventStore(built.db);
      return { heldSecrets: new TransientSecrets(), chatEvents: events };
    },
  });
  benches.push(bench);
  bench.pipeline.attach();
  return { local, bench, events: () => events!.forChat(local.id, "dash-1") };
}

describe("a credential sent from the dashboard's chat", () => {
  test("the send answers with the words as kept, the handle in the value's place, and the agent's name not among them", async () => {
    const { local, bench } = await dashboard();
    const sent = local.dispatch({ agent: "nouva", chatId: "dash-1", text: `deploy pakai token ${TOKEN} ya`, senderId: "u1", senderVerified: true });
    const handle = sent.text.match(HANDLE)?.[0];
    expect(handle).toBeDefined();
    expect(sent.text).toBe(`deploy pakai token ${handle} ya`);
    expect(sent.text).not.toContain(TOKEN);

    // Its turn says which message it answers, by the id the send gave: the page's bubble goes when that turn comes.
    await eventually(() => bench.turns.forChat(local.id, "dash-1").some((turn) => turn.status !== "running"), 10_000, "the turn to end");
    await bench.pipeline.idle();
    const [turn] = bench.turns.forChat(local.id, "dash-1");
    expect(turn!.prompt).toBe(sent.text);
    expect(toTurnPayload(turn!).messageId).toBe(sent.messageId);
  });

  test("words with nothing taken come back as they were written, a command too", async () => {
    const { local } = await dashboard();
    expect(local.dispatch({ agent: "nouva", chatId: "dash-1", text: "halo" }).text).toBe("halo");
    expect(local.dispatch({ agent: "nouva", chatId: "dash-1", text: "/status" }).text).toBe("/status");
  });

  test("the notice writes each handle as code, so two in one line are never read as a formula", async () => {
    const { local, bench, events } = await dashboard();
    const sent = local.dispatch({ agent: "nouva", chatId: "dash-1", text: `token ${TOKEN} dan key ${AWS}`, senderId: "u1", senderVerified: true });
    const handles = sent.text.match(HANDLE) ?? [];
    expect(handles).toHaveLength(2);
    await bench.pipeline.idle();
    const notice = events().find((event) => event.kind === "secret")?.text ?? "";
    for (const handle of handles) expect(notice).toContain(`\`${handle}\``);
    // No bare handle left in it: every `$` in the notice is inside code.
    expect(notice.replace(/`[^`]*`/g, "")).not.toContain("$");
  });
});
