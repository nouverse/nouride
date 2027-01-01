/**
 * One decision on a draft wins. An approval reads the status, then waits for the disk and a reload before it marks the
 * row: a discard in between answered "discarded", and the skill was written all the same.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { ButtonPress } from "@nouride/shared";
import { Notifier } from "@/commons/notify.ts";
import { routePresses } from "@/modules/gateways/presses.ts";
import { draftHooks } from "@/modules/hooks/builtins/drafts.ts";
import type { HookContext } from "@/modules/hooks/types.ts";
import { DraftCards } from "@/modules/reflection/draft-cards.ts";
import { eventually, FakeGateway } from "../helpers.ts";
import { createAnswer, learning, recovered, removeTempDirs, SKILL_ANSWER, updateAnswer } from "./harness.ts";

afterEach(removeTempDirs);

/** Learning with a draft waiting and told to its chat, and an approval of it that stays under way until let go. */
async function approving() {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  const gateway = new FakeGateway("telegram:nouva");
  gateway.buttons = true;
  const notifier = new Notifier({ gateways: new Map([[gateway.id, gateway]]) });
  const cards: DraftCards = new DraftCards({ notifier, drafts: () => h.engine, mayAnswer: () => true, nameOf: (id) => id });
  const h = learning({ notifier, cards, reloadAll: () => held, triage: [createAnswer(), createAnswer(), updateAnswer("restart-stuck-ingress")], written: [SKILL_ANSWER, JSON.stringify({ description: "", requires: "", edits: [{ old: "- 502 after a reboot", new: "- 502 after a reboot or a drain" }] })], tuning: { refusedRestMs: 0 } });
  routePresses([gateway], [cards]);
  await h.engine.observe(recovered("ses_0"));
  await h.engine.observe(recovered("ses_1"));
  const draft = h.engine.pending()[0]!;
  const notice = `${gateway.id}#${gateway.sent.length}`;
  const press = (verb: "yes" | "no") => gateway.press({ chatId: "123", chatType: "dm", messageId: notice, data: `draft:${verb}:${draft.id}`, senderId: "100", senderName: "Ann" } as Omit<ButtonPress, "gatewayId">);
  const skill = join(h.agentsDir, "skills", draft.name, "SKILL.md");
  const approval = h.engine.approve(draft.id, "gading");
  // Written, and waiting for the agents to be loaded again.
  await eventually(() => existsSync(skill));
  return { h, gateway, draft, press, approval, release, notice };
}

const BEING_DECIDED = "is being decided right now";

describe("a draft whose approval is under way", () => {
  test("is not discarded, and not approved a second time: each is told it is being decided", async () => {
    const { h, draft, approval, release } = await approving();
    expect(h.engine.deny(draft.id, "gading")).toMatchObject({ ok: false, error: BEING_DECIDED });
    expect(await h.engine.approve(draft.id, "gading")).toMatchObject({ ok: false, error: `the draft ${BEING_DECIDED}` });
    const said = await draftHooks[0]!.handler({ senderId: "100", args: ["deny", draft.id], buttons: false, deps: { drafts: h.engine, registry: { get: () => undefined } } } as unknown as HookContext);
    expect(said).toMatchObject({ reply: `**${draft.name}** ${BEING_DECIDED}.` });
    release();
    expect(await approval).toMatchObject({ ok: true, draft: { id: draft.id, status: "approved" } });
  });

  test("answers a button with the same, and the approval still rewrites the message that carries it", async () => {
    const { gateway, draft, press, approval, release, notice } = await approving();
    for (const verb of ["no", "yes"] as const) expect(await press(verb)).toEqual({ notice: `${draft.name} ${BEING_DECIDED}.` });
    release();
    await approval;
    await eventually(() => gateway.settled.length === 1);
    expect(gateway.settled[0]!.messageId).toBe(notice);
  });

  test("is not taken away by an agent's correction, which is told to send it again", async () => {
    const { h, draft, approval, release } = await approving();
    const correction = await h.engine.propose({ agentId: "nouva", target: draft.name, why: "a step was missing", body: "## Procedure\n1. Drain first.", replaces: draft.id });
    expect(correction).toMatchObject({ ok: false, error: expect.stringContaining(BEING_DECIDED) });
    release();
    expect(await approval).toMatchObject({ ok: true, draft: { status: "approved" } });
  });

  test("is not taken away by a newer draft of the pass, which waits beside it", async () => {
    const { h, draft, approval, release } = await approving();
    await h.engine.observe(recovered("ses_2"));
    release();
    expect(await approval).toMatchObject({ ok: true, draft: { status: "approved" } });
    expect(h.engine.pending().map((one) => one.target)).toEqual([draft.name]);
  });
});
