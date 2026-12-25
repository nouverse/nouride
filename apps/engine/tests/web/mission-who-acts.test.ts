/**
 * Who may tell a mission something, answer it or start a draft, asked twice for the same person: on the mission's page,
 * and through an agent they speak to in a chat. One rule (`web/control/whose.ts` `mayNotAct`), so the two answers are
 * the same; a person's agent is no way past what their account may do.
 */

import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import type { ToolContext } from "@nouride/shared";
import { TERMINAL_SENDER } from "@/modules/gateways/local.ts";
import { createMissionTools } from "@/modules/tools/builtins/mission.ts";
import { questionId } from "@/modules/missions/types.ts";
import { registerMissionRoutes } from "@/modules/web/control/routes/missions.ts";
import { actorInChat, mayNotAct } from "@/modules/web/control/whose.ts";
import { missionsHarness, NO_APPROVALS } from "../missions/harness.ts";

const DASHBOARD = "web:dashboard";
const TELEGRAM = "telegram:nova";
const PEOPLE = [
  { key: "gading", name: "Gading", ids: ["web:usr_gading", "telegram:814"] },
  { key: "rina", name: "Rina", ids: ["web:usr_rina", "telegram:555"] },
  { key: "tamu", name: "Tamu", ids: ["web:usr_tamu", "telegram:777"] },
];
const ROLES: Record<string, "admin" | "operator" | "viewer"> = { usr_gading: "admin", usr_rina: "operator", usr_tamu: "viewer", usr_dodi: "operator" };

async function house() {
  const h = await missionsHarness({ settings: { perAgent: 9, maxRunning: 9 } });
  /** The accounts as they are now: a test takes one away, or has Pro keep one out. */
  const accounts = new Map(Object.entries(ROLES).map(([id, role]) => [id, { id, username: id.slice(4), displayName: id.slice(4), role }]));
  const keptOut = new Set<string>();
  const audited: { action: string; actor: string; details?: Record<string, unknown> }[] = [];
  const deps = {
    ctx: { config: { people: PEOPLE } },
    users: { byId: (id: string) => accounts.get(id) ?? null, comesIn: (user: { id: string }) => !keptOut.has(user.id) },
    // The chats the missions report to, each opened by the person on its other end.
    sessions: { openerOfChat: (_: string, chatId: string) => `telegram:${chatId}` },
    missions: h.missions,
    notes: h.notes,
    approvals: NO_APPROVALS,
    audit: { record: (entry: (typeof audited)[number]) => audited.push(entry) },
  };
  let principal: unknown;
  const control = new Hono<{ Variables: { principal: unknown } }>();
  control.use("*", async (c, next) => {
    c.set("principal", principal);
    await next();
  });
  registerMissionRoutes(control as never, deps as never);
  const { chat } = createMissionTools(h.missions, {
    speaker: (who) => ({ name: PEOPLE.find((one) => one.ids.includes(`${who.gatewayId.split(":")[0]}:${who.senderId}`))?.name, admin: false }),
    mayNot: (who, mission) => mayNotAct(deps as never, actorInChat(deps as never, who), mission),
    audit: deps.audit as never,
  });

  /**
   * One of Rina's, started from her Telegram; one of Tamu's, who may only read here, from theirs; a draft nobody owns;
   * and an admin's that reports to Rina's chat, which she sees and may not act on.
   */
  const rinas = await h.start("sort the receipts", { startedBy: "555", chatId: "555" });
  const seen = await h.start("plan her party", { startedBy: "814", chatId: "555" });
  const tamus = await h.start("find a flight", { startedBy: "777", chatId: "777" });
  const nobodys = await h.start("tidy the wiki", { startedBy: "nouride:system", byAgent: "nova", chatId: "555", proposed: true });

  const send = async (as: string, path: string, body: unknown) => {
    const account = accounts.get(as);
    principal = as === "token" ? { kind: "token", actor: "cli", role: "admin" } : { kind: "user", actor: as, role: account?.role, user: account };
    return await control.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  };
  /** Whether they may tell it something on its page. */
  const onPage = async (as: string, id: string) => (await send(as, `/missions/${id}/tell`, { text: "use the second tab" })).status === 200;
  const call = async (args: Record<string, unknown>, who: { gatewayId: string; senderId: string }) =>
    await chat.execute(args, { agentId: "nova", chatId: "c1", ...who } as ToolContext);
  /** Whether an agent may tell it that for them, from where they write. */
  const throughAgent = async (id: string, who: { gatewayId: string; senderId: string }) => !(await call({ action: "tell", id, text: "use the second tab" }, who)).isError;
  return { h, accounts, keptOut, audited, rinas, tamus, nobodys, seen, send, onPage, throughAgent, call };
}

describe("who may tell a mission something", () => {
  test("the page and the agent they speak to in the dashboard's chat answer the same, for each person and mission", async () => {
    const { rinas, tamus, nobodys, seen, onPage, throughAgent } = await house();
    const may: Record<string, [string, boolean][]> = {
      // Hers, and the draft her own chat holds; not another person's, though she reads it in her chat.
      usr_rina: [[rinas.id, true], [tamus.id, false], [nobodys.id, true], [seen.id, false]],
      // An admin's to act on, whoever's it is.
      usr_gading: [[rinas.id, true], [tamus.id, true], [nobodys.id, true]],
      // An account that may only read tells nothing, its own person's mission included.
      usr_tamu: [[rinas.id, false], [tamus.id, false], [nobodys.id, false]],
      // Somebody else, whose account no person in People holds.
      usr_dodi: [[rinas.id, false], [tamus.id, false], [nobodys.id, false]],
    };
    for (const [account, missions] of Object.entries(may)) {
      for (const [id, expected] of missions) {
        expect([account, id, await onPage(account, id)]).toEqual([account, id, expected]);
        expect([account, id, await throughAgent(id, { gatewayId: DASHBOARD, senderId: account })]).toEqual([account, id, expected]);
      }
    }
    // The command line, which holds the control token: every one, on both.
    for (const { id } of [rinas, tamus, nobodys]) {
      expect(await onPage("token", id)).toBe(true);
      expect(await throughAgent(id, { gatewayId: DASHBOARD, senderId: TERMINAL_SENDER })).toBe(true);
    }
  });

  test("on a chat app it is the person by People: hers from any account of hers, everyone's for an admin, nobody's for a stranger", async () => {
    const { h, rinas, tamus, seen, throughAgent } = await house();
    const from = (senderId: string) => ({ gatewayId: TELEGRAM, senderId });
    // Started on Telegram and told from another bot there, as from the dashboard above; and the other way round.
    expect(await throughAgent(rinas.id, { gatewayId: "telegram:nox", senderId: "555" })).toBe(true);
    const fromHerPage = await h.start("water the plants", { startedBy: "usr_rina", gatewayId: DASHBOARD, chatId: "web-r" });
    expect(await throughAgent(fromHerPage.id, from("555"))).toBe(true);
    expect(await throughAgent(fromHerPage.id, from("777"))).toBe(false);
    expect(await throughAgent(seen.id, from("555"))).toBe(false);
    expect(await throughAgent(tamus.id, from("555"))).toBe(false);
    expect(await throughAgent(rinas.id, from("814"))).toBe(true);
    // Whoever is let in on a chat app may act on what they started there, what their dashboard account may do aside.
    expect(await throughAgent(tamus.id, from("777"))).toBe(true);
    expect(await throughAgent(rinas.id, from("777"))).toBe(false);
    // Nobody People knows, and one who started their own.
    expect(await throughAgent(rinas.id, from("999"))).toBe(false);
    const strangers = await h.start("a stranger's own", { startedBy: "999", chatId: "999" });
    expect(await throughAgent(strangers.id, from("999"))).toBe(true);
    // An id alike on another app is another person's.
    expect(await throughAgent(strangers.id, { gatewayId: "discord:nova", senderId: "999" })).toBe(false);
  });

  test("an account that is gone, one Pro no longer lets in, and a name no account has act on nothing in the dashboard's chat", async () => {
    const { h, accounts, keptOut, rinas, throughAgent } = await house();
    const hers = { gatewayId: DASHBOARD, senderId: "usr_rina" };
    expect(await throughAgent(rinas.id, hers)).toBe(true);
    // A turn she began still runs, and her account was taken away or kept out under it.
    keptOut.add("usr_rina");
    expect(await throughAgent(rinas.id, hers)).toBe(false);
    keptOut.clear();
    accounts.delete("usr_rina");
    expect(await throughAgent(rinas.id, hers)).toBe(false);
    // A name a caller of the API gave: not the host's operator, though the token carried it.
    const named = await h.start("a kiosk's", { startedBy: "kiosk", gatewayId: DASHBOARD, chatId: "web-kiosk" });
    expect(await throughAgent(named.id, { gatewayId: DASHBOARD, senderId: "kiosk" })).toBe(false);
  });

  test("a refusal says which it is, and nothing is kept", async () => {
    const { h, rinas, call } = await house();
    const told = async (senderId: string) => (await call({ action: "tell", id: rinas.id, text: "stop at step two" }, { gatewayId: DASHBOARD, senderId })).content;
    expect(await told("usr_tamu")).toBe(`Nothing was sent. Tamu's account may not act on missions here, so nothing of theirs is passed on. Somebody who may act on mission ${rinas.id.slice(0, 10)} can tell it something on its page.`);
    expect(await told("usr_dodi")).toBe(`Nothing was sent. Only the person mission ${rinas.id.slice(0, 10)} is for, or an admin, can tell it something, and usr_dodi is neither.`);
    expect(h.store.get(rinas.id)!.told).toEqual([]);
  });
});

describe("who may start a draft", () => {
  test("from another chat of theirs, as from its page beside which they ask: the same people as may press Start it there", async () => {
    const { h, audited, send, call } = await house();
    /** Hers, drafted in her Telegram; an admin's, in his; and one an agent proposed in hers, which is nobody's yet. */
    const drafts = {
      hers: { startedBy: "555", chatId: "555" },
      his: { startedBy: "814", chatId: "814" },
      nobodys: { startedBy: "nouride:system", chatId: "555" },
    } as const;
    const fresh = (whose: keyof typeof drafts) => h.start(`a draft, ${whose}`, { ...drafts[whose], byAgent: "nova", proposed: true });
    const may: Record<string, Record<keyof typeof drafts, boolean>> = {
      usr_rina: { hers: true, his: false, nobodys: true },
      usr_gading: { hers: true, his: true, nobodys: true },
      // May only read, here; and somebody no person in People is.
      usr_tamu: { hers: false, his: false, nobodys: false },
      usr_dodi: { hers: false, his: false, nobodys: false },
    };
    for (const [account, answers] of Object.entries(may)) {
      // An agent drafts at most twenty in a day.
      h.tick(25 * 3_600_000);
      for (const whose of Object.keys(drafts) as (keyof typeof drafts)[]) {
        const pressed = await fresh(whose);
        const said = await fresh(whose);
        const onPage = (await send(account, `/missions/${pressed.id}/accept`, {})).status === 200;
        const answer = await call({ action: "run", id: said.id, text: "gas, mulai" }, { gatewayId: DASHBOARD, senderId: account });
        expect([account, whose, onPage, !answer.isError]).toEqual([account, whose, answers[whose], answers[whose]]);
        // Started is out of the Backlog, and refused is still in it.
        expect([account, whose, h.store.get(said.id)!.status !== "waiting"]).toEqual([account, whose, answers[whose]]);
      }
    }
    expect(audited.filter((one) => one.action === "mission_started").map(({ actor, details }) => [actor, details?.via, details?.said])).toEqual([
      ["Rina", "agent nova", "gas, mulai"],
      ["Rina", "agent nova", "gas, mulai"],
      ["Gading", "agent nova", "gas, mulai"],
      ["Gading", "agent nova", "gas, mulai"],
      ["Gading", "agent nova", "gas, mulai"],
    ]);
  });

  test("it says where the mission reports, which is not the chat the word came from, and a refusal says why", async () => {
    const { h, call } = await house();
    const draft = await h.start("sort the photos", { startedBy: "555", chatId: "555", byAgent: "nova", proposed: true });
    const id = draft.id.slice(0, 10);
    const said = async (senderId: string) => (await call({ action: "run", id: draft.id, text: "go" }, { gatewayId: DASHBOARD, senderId })).content;
    expect(await said("usr_tamu")).toBe(`Nothing was started. Tamu's account may not act on missions here, so nothing of theirs is passed on. Somebody who may act on mission ${id} can start it on its page.`);
    expect(await said("usr_dodi")).toBe(`Nothing was started. Only the person mission ${id} is for, or an admin, can start it, and usr_dodi is neither.`);
    expect(h.store.get(draft.id)!.status).toBe("waiting");
    expect(await said("usr_rina")).toBe(`Mission ${id} started on Rina's word: "go". It runs on its own and reports to the chat it was drafted for, not to this one; do not do the work here as well.`);
  });
});

describe("who may answer a mission's question", () => {
  test("the same people as may tell it something, on the page and through an agent; a refused answer leaves the question open", async () => {
    const { h, audited, rinas, send, call } = await house();
    const asks = async (question = "Which month?") => {
      h.turn(h.store.get(rinas.id)!, {}, () => h.missions.ask(rinas.id, { question }));
      await h.settle();
      h.tick(1000);
      return h.store.get(rinas.id)!.answers.at(-1)!;
    };
    let asked = await asks();
    const passed = async (senderId: string, gatewayId = DASHBOARD) =>
      await call({ action: "answer", id: rinas.id, text: "June", question_id: questionId(asked), whose: "person" }, { gatewayId, senderId });
    for (const [account, status] of [["usr_tamu", 403], ["usr_dodi", 404]] as const) {
      expect((await send(account, `/missions/${rinas.id}/answer`, { text: "June", question: asked.at })).status).toBe(status);
      const refused = await passed(account);
      expect([account, refused.isError]).toEqual([account, true]);
      expect(refused.content).toContain(account === "usr_tamu" ? "can answer it on its page" : "can answer it, and usr_dodi is neither");
    }
    expect(h.store.get(rinas.id)!.answers.at(-1)!.answer).toBeUndefined();
    expect(audited).toEqual([]);
    // Hers from the dashboard's chat, though she started it on Telegram; then an admin's, and hers on its page.
    expect((await passed("usr_rina")).isError).toBe(false);
    expect(h.store.get(rinas.id)!.answers.at(-1)).toMatchObject({ answer: "June", by: "Rina", from: "web:usr_rina", via: "nova" });
    asked = await asks("And which year?");
    expect((await passed("814", TELEGRAM)).isError).toBe(false);
    asked = await asks("In which folder?");
    expect((await send("usr_rina", `/missions/${rinas.id}/answer`, { text: "June", question: asked.at })).status).toBe(200);
    // The record of what was done says who said it and which agent carried it.
    expect(audited.map(({ action, actor, details }) => ({ action, actor, via: details?.via }))).toEqual([
      { action: "mission_answer", actor: "Rina", via: "agent nova" },
      { action: "mission_answer", actor: "Gading", via: "agent nova" },
      { action: "mission_answer", actor: "usr_rina", via: undefined },
    ]);
  });
});
