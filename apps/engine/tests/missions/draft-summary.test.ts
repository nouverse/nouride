/**
 * What an agent is asked for, and told, where its draft is a card (`tools/builtins/mission-drafted.ts`).
 *
 * The card says the brief in its person's language, in the agent's words: a goal in English stood there, and told a
 * person who does not read it as an instruction nothing of what they would get. And the agent was told of a file under
 * the notice, which a card does not have, and of buttons where there were none, and sent its person looking for them.
 */

import { describe, expect, test } from "bun:test";
import type { ToolContext } from "@nouride/shared";
import type { MissionsDeps } from "@/modules/missions/deps.ts";
import { createMissionTools } from "@/modules/tools/builtins/mission.ts";
import { missionsHarness } from "./harness.ts";

const GOAL = "The product is on the shop with its price and three pictures";
const BRIEF = "Read the catalogue first. Done means the page answers with the price.";
const GIST = "Produknya dipasang di toko, lengkap dengan harga dan tiga foto.";
const person = (extra: Partial<ToolContext> = {}) => ({ agentId: "nova", gatewayId: "telegram:nova", chatId: "8142", chatType: "dm", senderId: "8142", ...extra }) as ToolContext;
type PageOf = NonNullable<MissionsDeps["pageOf"]>;
const OPENS: PageOf = (mission) => ({ link: `https://box.example/dashboard/missions/${mission.id}` });
/** The dashboard's own chat, whose card opens the page beside it. */
const BESIDE: PageOf = () => ({});

/** `draws`: whether the chat draws buttons under what it is sent. */
async function setup(pageOf: PageOf, draws = true) {
  const asked: Parameters<PageOf>[0][] = [];
  const h = await missionsHarness({ settings: { perAgent: 5, maxRunning: 5 }, pageOf: (mission) => (asked.push(mission), pageOf(mission)), ports: { drawsButtons: () => draws } });
  const tools = createMissionTools(h.missions);
  const call = async (args: Record<string, unknown>, ctx = person()) => {
    const answer = await tools.chat.execute(args, ctx);
    await h.settle();
    return answer;
  };
  const start = (args: Record<string, unknown> = {}, ctx = person()) => call({ action: "start", title: "The shop page", goal: GOAL, checks: ["true"], ...args }, ctx);
  const drafted = () => h.store.open()[0]!;
  return { h, call, start, drafted, asked };
}

describe("where the draft is a card", () => {
  test("a draft with no summary is not made: the agent is told what one is, and nothing is sent", async () => {
    const { h, start, asked } = await setup(OPENS);
    for (const summary of [undefined, "", "   "]) {
      const refused = await start({ brief: BRIEF, summary });
      expect(refused.isError).toBe(true);
      expect(refused.content).toStartWith("No mission was drafted or started. A draft needs a `summary`: its brief told to the person, two to four sentences in their language");
    }
    expect([h.store.open(), h.told]).toEqual([[], []]);
    // Asked of the chat the draft would report to, and of who speaks there: a room and a person's DM differ.
    expect(asked[0]).toMatchObject({ gatewayId: "telegram:nova", chatId: "8142", startedBy: "8142" });
  });

  test("with one, the card says it, and the agent is told what the person has: its buttons, and a page with the brief and the limits on it", async () => {
    const { h, start, drafted } = await setup(OPENS);
    const answer = await start({ brief: BRIEF, summary: GIST, limit_hours: 24 });
    expect(answer.isError).toBe(false);
    expect(h.told.at(-1)!.card).toMatchObject({ mark: "draft", words: GIST });
    expect(answer.content).toContain(`Its brief: /work/private/nova/missions/${drafted().id}/BRIEF.md. The person reads it on the mission's page: do not paste it into the chat as well.`);
    expect(answer.content).toContain("24h of work (usually 8h). The person sees this on its page.");
    expect(answer.content).toContain("Its notice is in this chat as a card: its title, your summary, Start it and Drop it, and Open page, which leads to its page. Nothing runs until the person starts it: a tap on Start it here in the chat, the same button on its page, or their \"go\" passed on with action \"run\". Change it before then");
    for (const gone of ["/mission accept", "BRIEF.md under the notice", "sent it again", "in its notice", "no buttons"]) expect(answer.content).not.toContain(gone);
  });

  test("in a chat that draws no buttons it is told so, and of the reply that starts it or drops it", async () => {
    const { start } = await setup(OPENS, false);
    const { content } = await start({ summary: GIST });
    expect(content).toContain(
      "Its notice is in this chat as a card: its title, your summary, and the address of its page. This chat draws no buttons, so the card says that a reply here starts it or drops it. " +
        "Nothing runs until the person starts it: their \"go\" passed on with action \"run\", or Start it on that page. Where they say to drop it, that is action \"stop\". Change it before then",
    );
    expect(content).not.toContain("a tap on");
    expect(content).not.toContain("Open page");
  });

  test("in the dashboard's own chat, of Open, and of the start on the page it opens", async () => {
    for (const draws of [true, false]) {
      const { start } = await setup(BESIDE, draws);
      const { content } = await start({ summary: GIST });
      expect(content).toContain("Its notice is in this chat as a card: its title, your summary, and Open, which leads to its page. Nothing runs until the person starts it: Start it on that page, or their \"go\" passed on with action \"run\". Change it before then");
      expect(content).not.toContain("a tap on");
      expect(content).not.toContain("Drop it");
    }
  });

  test("one with no brief is told where the person would read it", async () => {
    const { start, drafted } = await setup(OPENS);
    expect((await start({ summary: GIST })).content).toContain(`It has no brief. One given with \`edit\` is kept as /work/private/nova/missions/${drafted().id}/BRIEF.md, and the person reads it on the mission's page.`);
  });

  test("a new goal or a new brief comes with its summary: else nothing changes, and the one there is said so it can be given again", async () => {
    const { h, call, start, drafted } = await setup(OPENS);
    await start({ brief: BRIEF, summary: GIST });
    const id = drafted().id;
    for (const change of [{ goal: "Both products are on the shop" }, { brief: "Read both catalogues first." }]) {
      const refused = await call({ action: "edit", id, ...change });
      expect(refused.isError).toBe(true);
      expect(refused.content).toStartWith("Nothing was changed. A changed goal or brief needs its `summary` with it");
      expect(refused.content).toEndWith(`Its notice says now: "${GIST}" Give that again if it still holds.`);
    }
    expect(drafted()).toMatchObject({ goal: GOAL, gist: GIST });
    expect(h.briefs.get(id)).toBe(BRIEF);
    // The rest of a draft says nothing else of what the work is.
    expect((await call({ action: "edit", id, title: "The shop", goal: GOAL, checks: ["test -s shop.html"] })).isError).toBe(false);
    expect(drafted().gist).toBe(GIST);
    expect((await call({ action: "edit", id, goal: "Both products are on the shop", summary: "Dua produk dipasang di toko." })).content).toContain("changed: goal.");
    expect(drafted()).toMatchObject({ goal: "Both products are on the shop", gist: "Dua produk dipasang di toko." });
  });

  test("a draft from before, or a person's new goal, has no summary to say: the agent is asked for one all the same", async () => {
    const { h, call, start, drafted } = await setup(OPENS);
    await start({ summary: GIST });
    await h.missions.edit(drafted().id, { goal: "One product is on the shop" }, {});
    const refused = await call({ action: "edit", id: drafted().id, brief: BRIEF });
    expect(refused.content).toBe("Nothing was changed. A changed goal or brief needs its `summary` with it: the brief told to the person, two to four sentences in their language. Give one.");
  });
});

test("a piece a mission hands out starts at once: the agent is told its brief is on its page where that opens, and under the notice where it does not", async () => {
  for (const [pageOf, has] of [[OPENS, "and the person reads it on its page."], [() => null, "and the person is sent it under the notice that it started."]] as const) {
    const { h } = await setup(pageOf);
    const parent = await h.start("the whole report", { agentId: "nova" });
    const answer = await createMissionTools(h.missions).inside.execute({ action: "start", title: "A piece", goal: "the appendix, checked against the sources", agent: "nox", brief: BRIEF }, person({ gatewayId: "web:mission", chatId: parent.id }));
    await h.settle();
    expect(answer.isError).toBe(false);
    expect(answer.content).toContain(`Its brief is in its folder as BRIEF.md, ${has}`);
  }
});

describe("where it is the notice in words", () => {
  test("none is asked for, and the agent is told of the buttons and the file that are there", async () => {
    const { call, start, drafted } = await setup(() => null);
    const answer = await start({ brief: BRIEF, limit_hours: 24 });
    expect(answer.isError).toBe(false);
    expect(answer.content).toContain("The person was sent it as BRIEF.md under the notice: do not paste it into the chat as well. Change it before it starts with `edit`, and they are sent it again.");
    expect(answer.content).toContain("The person sees this in its notice.");
    expect(answer.content).toContain(`Its notice is in this chat with Start it and Drop it. Nothing runs until the person starts it: a tap on Start it here in the chat, /mission accept ${drafted().id.slice(0, 10)}, the dashboard, or their "go" passed on with action "run".`);
    expect(answer.content).not.toContain("Open");
    const undrawn = await (await setup(() => null, false)).start({ brief: BRIEF });
    expect(undrawn.content).toContain("Its notice is in this chat in words, with the commands that start it and drop it: this chat draws no buttons. Nothing runs until the person starts it: /mission accept msn_");
    expect(undrawn.content).not.toContain("a tap on");
    expect((await call({ action: "edit", id: drafted().id, goal: "Both products are on the shop" })).isError).toBe(false);
    // One given all the same is kept: the dashboard draws that chat's card.
    await call({ action: "edit", id: drafted().id, summary: GIST });
    expect(drafted().gist).toBe(GIST);
  });
});

test("the chat's tool asks for it in the person's language; in a mission `summary` is its result's", () => {
  const fields = (tool: { definition: { parameters: unknown } }) => (tool.definition.parameters as { properties: Record<string, { description: string }> }).properties;
  const tools = createMissionTools({} as never);
  expect(fields(tools.chat).summary!.description).toBe("start, edit: the brief told to the person, two to four sentences in their language: what they get, what it takes. The notice says it; give it again with a new goal or brief.");
  expect(fields(tools.inside).summary!.description).toStartWith("done: the result");
});
