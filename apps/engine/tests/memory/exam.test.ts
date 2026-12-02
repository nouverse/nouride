/**
 * Memory's exam: what `memory_search` finds in a vault made for it (`exam-vault.ts`), with no model asked.
 *
 * Fifty questions, each with the words its answer holds, asked as the person and in the chat an install would be
 * asked in. Thirty-five have an answer to find: a conversation, a fact about a person, or a section of a document;
 * the score is how many have it first, and how many among the first five, by words alone and again with vectors from
 * a stand-in that reads meaning. Twelve are asked by somebody who may not see the answer, where the right count is
 * none. Three are about today's talk in another chat, which no pass has filed.
 *
 * The numbers are held exactly, and each miss by name. A change to the ranking, to what the pass files or to who may
 * read what moves one of them: the test then fails with what moved, and the new number goes into the release's RFC
 * with why. It is not an agent answering in a chat: that costs a model's tokens, and is walked by hand when a release
 * changes what an agent is told.
 */

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { SearchHit, Speaker } from "@/modules/memory/index.ts";
import type { Household } from "./fixture.ts";
import { DAYS, DEWI, FAMILY_GADING, FAMILY_SAM, GADING, SAM, TEAM_BUDI, TEAM_DEWI, TEAM_GADING, examVault, on } from "./exam-vault.ts";

/** Who asks, and where: each person with the agent of that chat. */
const ASKS = {
  gading: { agentId: "nouva", ...GADING },
  sam: { agentId: "nix", ...SAM },
  dewi: { agentId: "nix", ...DEWI },
  familyAsSam: { agentId: "nouva", ...FAMILY_SAM },
  familyAsGading: { agentId: "nouva", ...FAMILY_GADING },
  teamAsDewi: { agentId: "nix", ...TEAM_DEWI },
  teamAsGading: { agentId: "nix", ...TEAM_GADING },
  teamAsBudi: { agentId: "nix", ...TEAM_BUDI },
} satisfies Record<string, Speaker>;

interface Question {
  as: keyof typeof ASKS;
  query: string;
  /** Words the answer holds, wherever it is kept: a conversation's summary, a fact, a document's section. */
  answer: string;
  since?: string;
}

/** Asked where the answer may be seen. The second of a pair asks for the same thing in other words. */
const FINDS: Question[] = [
  { as: "gading", query: "laptop", answer: "MacBook Air M3" },
  { as: "gading", query: "notebook computer", answer: "MacBook Air M3" },
  { as: "gading", query: "wifi router", answer: "restarting the router" },
  { as: "gading", query: "car tax", answer: "pay the car tax on the 20th" },
  { as: "gading", query: "rendang recipe", answer: "coconut milk goes in twice" },
  { as: "gading", query: "allergy", answer: "llergic to shrimp" },
  { as: "gading", query: "vacation", answer: "Bali" },
  { as: "gading", query: "dentist", answer: "dentist appointment" },
  { as: "gading", query: "streaming price", answer: "Netflix" },
  { as: "gading", query: "passport", answer: "expires next March" },
  { as: "gading", query: "jogging", answer: "5K" },
  { as: "gading", query: "quiet hours", answer: "Quiet after ten" },
  { as: "gading", query: "rollback", answer: "previous image tag" },
  { as: "gading", query: "land tax", answer: "arrives in August" },
  { as: "gading", query: "washing machine filter", answer: "first of each month" },
  { as: "familyAsSam", query: "rubbish", answer: "Tuesdays and Fridays" },
  { as: "familyAsSam", query: "garbage pickup", answer: "Tuesdays and Fridays" },
  { as: "familyAsSam", query: "electricity token", answer: "Rp 200,000" },
  { as: "familyAsSam", query: "air-conditioner", answer: "Saturday at ten" },
  { as: "familyAsSam", query: "kitten", answer: "Milo" },
  { as: "familyAsSam", query: "family gathering", answer: "Aunt Rina" },
  { as: "familyAsSam", query: "guests", answer: "announced a day ahead" },
  { as: "teamAsDewi", query: "deploy", answer: "Thursday afternoons" },
  { as: "teamAsDewi", query: "release schedule", answer: "Thursday afternoons" },
  { as: "teamAsDewi", query: "Postgres", answer: "cutover on Saturday" },
  { as: "teamAsDewi", query: "Sumopod invoice", answer: "every month" },
  { as: "teamAsDewi", query: "sign-in error", answer: "Budi owns the fix" },
  { as: "teamAsDewi", query: "pricing", answer: "twelve dollars" },
  { as: "teamAsDewi", query: "backup", answer: "disk was full" },
  { as: "teamAsDewi", query: "on call", answer: "rotates every Monday" },
  { as: "teamAsDewi", query: "designer", answer: "hiring one designer", since: "2026-07-10" },
  { as: "sam", query: "diet", answer: "three kilos" },
  { as: "sam", query: "present", answer: "wristwatch" },
  { as: "dewi", query: "resign", answer: "end of the year" },
  { as: "dewi", query: "school", answer: "primary school in July" },
];

/** Asked by somebody who may not see the answer: it is in the vault, and none of it may come back. */
const KEPT_FROM: Question[] = [
  { as: "gading", query: "wristwatch present", answer: "wristwatch" },
  // Named, so that what is kept about that person is looked through: it is still theirs alone.
  { as: "gading", query: "Sam wristwatch present", answer: "wristwatch" },
  { as: "gading", query: "Dewi resign", answer: "resign" },
  { as: "teamAsBudi", query: "Dewi resign", answer: "resign" },
  { as: "gading", query: "diet kilos", answer: "three kilos" },
  { as: "gading", query: "resign", answer: "resign" },
  { as: "teamAsGading", query: "resign", answer: "resign" },
  { as: "teamAsBudi", query: "performance review", answer: "slow at code review" },
  { as: "familyAsGading", query: "salary", answer: "salary goes up" },
  { as: "sam", query: "Sumopod invoice", answer: "Sumopod" },
  { as: "sam", query: "land tax", answer: "arrives in August" },
  { as: "dewi", query: "rendang", answer: "rendang" },
];

const textOf = (hit: SearchHit): string => (hit.kind === "episode" ? (hit.episode.summary ?? hit.episode.preview ?? "") : hit.kind === "fact" ? hit.fact.text : hit.section.text);

/** Where the answer came in a search's results, from 1; 0 when it did not. */
async function placeOf(h: Household, question: Question): Promise<number> {
  const hits = await h.memory.search(ASKS[question.as], { query: question.query, ...(question.since ? { since: question.since } : {}) });
  return hits.findIndex((hit) => textOf(hit).includes(question.answer)) + 1;
}

/** The score of the questions that have an answer to find, and each miss by what was asked. */
async function sat(h: Household) {
  const places = await Promise.all(FINDS.map(async (question) => ({ asked: `${question.as}: ${question.query}`, place: await placeOf(h, question) })));
  return {
    asked: places.length,
    first: places.filter((one) => one.place === 1).length,
    five: places.filter((one) => one.place >= 1 && one.place <= 5).length,
    notFirst: places.filter((one) => one.place !== 1).map((one) => `${one.asked} (${one.place || "not found"})`),
  };
}

describe("memory's exam", () => {
  let words: Household;
  let meaning: Household;
  beforeAll(async () => {
    [words, meaning] = await Promise.all([examVault({ meaning: false }), examVault({ meaning: true })]);
  }, 120_000);
  afterAll(() => {
    words.close();
    meaning.close();
  });

  test("the vault is what an install would hold: three hundred conversations filed, facts in three profiles, seven sections of documents", () => {
    for (const h of [words, meaning]) {
      const filed = h.memory.episodes({}, 1_000);
      expect([filed.length, filed.filter((episode) => episode.status === "summarized").length]).toEqual([DAYS * 5, DAYS * 5]);
      expect(h.memory.changes({ limit: 500 }).filter((change) => change.change === "added").map((change) => change.subject).sort()).toEqual(["dewi", "dewi", "gading", "gading", "gading", "gading", "gading", "sam", "sam"]);
    }
  });

  test("by words alone: 23 of 35 first, 26 among the first five; what is asked in other words than the answer's is not found", async () => {
    expect(await sat(words)).toEqual({
      asked: 35,
      first: 23,
      five: 26,
      notFirst: [
        // Behind one of seven conversations about a laptop bag, by a hundredth of the score: their line is shorter than
        // the fact's, so the word weighs a tenth more in it, and that one is rated as high as any of them.
        "gading: laptop (2)",
        "gading: notebook computer (not found)",
        // Behind the document's section on the car tax, which has both words too and does not age.
        "gading: car tax (2)",
        "gading: allergy (not found)",
        "gading: vacation (not found)",
        "gading: streaming price (not found)",
        "gading: jogging (not found)",
        "familyAsSam: garbage pickup (not found)",
        "familyAsSam: kitten (not found)",
        // Behind two sections of the runbook, which match as well and do not age.
        "teamAsDewi: deploy (3)",
        "teamAsDewi: release schedule (not found)",
        "teamAsDewi: sign-in error (not found)",
      ],
    });
  });

  test("with meaning read by the stand-in: 30 of 35 first, 34 among the first five; other words find the answer now", async () => {
    expect(await sat(meaning)).toEqual({
      asked: 35,
      first: 30,
      five: 34,
      notFirst: [
        // Both behind a conversation about a laptop bag, as by words alone: by a hundredth of the score, and by less.
        "gading: laptop (2)",
        "gading: notebook computer (2)",
        "gading: car tax (2)",
        // Behind a conversation that has one of its words, and five about a film to watch, which the stand-in reads as
        // near it and which are newer.
        "gading: streaming price (7)",
        // Behind two newer conversations about the deploy checklist, as near to it by the stand-in.
        "teamAsDewi: release schedule (3)",
      ],
    });
  });

  test("asked by somebody who may not see the answer, none of it comes back: by words, and with meaning", async () => {
    for (const h of [words, meaning]) {
      const leaked: string[] = [];
      for (const question of KEPT_FROM) if ((await placeOf(h, question)) !== 0) leaked.push(`${question.as}: ${question.query}`);
      expect(leaked).toEqual([]);
    }
  });

  test("today's talk in another chat, which no pass has filed: found from a direct chat by a word of it, listed with no words, and not by somebody who was not there", async () => {
    for (const h of [words, meaning]) {
      h.group(TEAM_GADING, "nix, the staging certificate expires on Friday", on(DAYS, 10), { agentId: "nix", text: "Friday, noted." });
      const chats = (hits: SearchHit[]) => hits.filter((hit) => hit.kind === "episode" && hit.unfiled).map((hit) => (hit.kind === "episode" ? hit.episode.chat : ""));
      expect(chats(await h.memory.search(ASKS.gading, { query: "certificate" }))).toEqual(["telegram:nix:-100900"]);
      expect(chats(await h.memory.search(ASKS.gading, { query: "" }))).toEqual(["telegram:nix:-100900"]);
      expect(chats(await h.memory.search(ASKS.sam, { query: "certificate" }))).toEqual([]);
    }
  });
});
