/**
 * What the agents ask in Approve or Deny (`games/approve-or-deny/cards.*.mjs`), in both languages.
 *
 * A card is right or wrong by what is said on it, and no test can read that. What one can hold is the frame around it:
 *
 * - there are enough of them, as many to approve as to deny at every level, and five shifts bring none twice;
 * - they come from the whole office, and little of it is about computers;
 * - from the first level to the last there is more and more that sounds like the other answer, and at the last neither
 *   the sound of it nor how much is said about it gives away which is right;
 * - each has all it needs, no two are the same, and each is as long as there is room for (measured in browsers, in the
 *   narrowest window and the widest letters);
 * - and they are written as this site writes: one way to speak to the reader, no brand, no dash.
 */

import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { SITE } from "./site-games/page.ts";

const GAME = join(SITE, "src/games/approve-or-deny");
interface Ask {
  level: 1 | 2 | 3;
  ok: boolean;
  reads: number;
  tells: number;
  from: string;
  pose: string;
  ask: string;
  small: string;
  oops: string;
}
type How = "approved" | "denied" | "late";
interface Says {
  who: (from: string) => string;
  did: Record<How, string>;
  sent: Record<How, string>;
  late: readonly string[];
  was: Record<"right" | "wrong", string>;
  servers: readonly string[];
}
interface Run {
  mode: string;
  line: number[];
}
const load = async <T>(file: string) => (await import(join(GAME, file))) as T;
const { LEVELS } = await load<{ LEVELS: ReadonlyArray<{ level: number; cards: number }> }>("level.mjs");
const { SERVERS, STEP, cardOf, newRun, press, step } = await load<{ SERVERS: number; STEP: number; cardOf: (run: Run) => Ask; newRun: (deck: readonly Ask[], seen: Set<number>, seed: number) => Run; press: (run: Run, ok: boolean) => void; step: (run: Run) => void }>("rules.mjs");
const { POSES } = await load<{ POSES: Record<string, readonly string[]> }>("cat.mjs");

/** What of each language is its own: the desks that are about computers, and the words with which something is asked for that sounds like a no. */
const LANGUAGES = {
  en: { tech: ["IT", "Dev", "Data"], harsh: /^(Delete|Take away|Turn down|Turn off|Hold|Cancel|Throw|Remove|Block|Cut|Stop|Push|Lock|Clear|Let the \w+ guard go)\b/ },
  id: { tech: ["Infra", "Dev", "Data"], harsh: /^(Hapus|Cabut|Tolak|Kosongin|Tahan|Batalin|Buang|Usir|Blokir|Matiin|Stop|Tunda|Tarik|Kunci|Berhentiin)\b/ },
} as const;
const DECKS = await Promise.all((["en", "id"] as const).map(async (locale) => ({ locale, ...LANGUAGES[locale], ...(await load<{ deck: readonly Ask[]; says: Says }>(`cards.${locale}.mjs`)) })));

/** Everything of a card somebody reads. */
const textsOf = ({ from, ask, small, oops }: Ask) => [from, ask, small, oops];
/** What is said twice in a list. */
const twice = (texts: readonly string[]) => texts.filter((text, i) => texts.indexOf(text) !== i);

describe.each(DECKS)("the cards in $locale", ({ locale, deck, says, tech, harsh }) => {
  test("are more than a hundred, and as many to approve as to deny at every level", () => {
    expect(deck.length).toBeGreaterThanOrEqual(100);
    for (const { level } of LEVELS) {
      const [yes, no] = [true, false].map((ok) => deck.filter((card) => card.level === level && card.ok === ok).length);
      expect([level, yes]).toEqual([level, no]);
    }
  });

  test("are enough for five shifts in a row without one that comes twice", () => {
    const seen = new Set<number>();
    const asked: number[] = [];
    for (let seed = 1; seed <= 5; seed++) {
      const run = newRun(deck, seen, seed);
      for (let steps = 0; run.mode !== "won" && steps * STEP < 300; steps++) {
        if (run.mode === "asks") press(run, cardOf(run).ok);
        step(run);
      }
      expect([seed, run.mode]).toEqual([seed, "won"]);
      asked.push(...run.line);
    }
    expect([asked.length, new Set(asked).size]).toEqual([100, 100]);
  });

  test("come from the whole office, each desk with both answers, and less than a fifth of them are about computers", () => {
    const desks = [...new Set(deck.map(({ from }) => from))];
    expect(desks.length).toBeGreaterThanOrEqual(12);
    for (const desk of tech) expect([desk, desks.includes(desk)]).toEqual([desk, true]);
    expect(deck.filter(({ from }) => tech.some((desk) => desk === from)).length).toBeLessThan(deck.length / 5);
    // Whose agent asks does not tell what is right: a desk with more than a card or two has some of each.
    for (const desk of desks) {
      const own = deck.filter(({ from }) => from === desk);
      if (own.length > 2) expect([desk, new Set(own.map(({ ok }) => ok)).size]).toEqual([desk, 2]);
    }
  });

  /** How often somebody is right who looks at one thing only, and answers by what that mostly means at this level. */
  const guessed = (level: number, sign: (card: Ask) => boolean) => {
    const all = deck.filter((card) => card.level === level);
    return [true, false].reduce((sum, seen) => {
      const yes = all.filter((card) => sign(card) === seen && card.ok).length;
      return sum + Math.max(yes, all.filter((card) => sign(card) === seen).length - yes);
    }, 0) / all.length;
  };

  test("sound like the other answer the further a shift goes, and nothing but what is said gives the right one away", () => {
    const soundsWrong = ({ ask }: Ask) => harsh.test(ask);
    const [first, second, last] = LEVELS.map(({ level }) => deck.filter((card) => card.level === level && card.ok && soundsWrong(card)).length);
    expect([first! < 2, second! > 4, last! > 10]).toEqual([true, true, true]);
    // Neither how it sounds at the last level, nor whether one thing is said about it or two.
    expect(guessed(3, soundsWrong)).toBeLessThan(0.65);
    const saysMore = ({ small }: Ask) => /[.!?]”? \S/.test(small);
    for (const level of [2, 3]) expect([level, guessed(level, saysMore) < 0.65]).toEqual([level, true]);
  });

  test("have all there is to a card, no two of them the same, and each is told for as long as there is to read on it", () => {
    for (const card of deck) {
      expect([card.ask, textsOf(card).every((text) => text.length > 1 && text === text.trim()), POSES.asks!.includes(card.pose)]).toEqual([card.ask, true, true]);
      expect([card.ask, card.reads, card.tells]).toEqual([card.ask, card.ask.length + card.small.length, card.oops.length]);
    }
    for (const which of ["ask", "small", "oops"] as const) expect([which, twice(deck.map((card) => card[which]))]).toEqual([which, []]);
    // The cat does each of the things it can.
    expect(new Set(deck.map(({ pose }) => pose))).toEqual(new Set(POSES.asks));
  });

  test("are as long as there is room for", () => {
    const most = { from: 11, ask: 44, small: 50, oops: 62 } as const;
    const long = deck.flatMap((card) => (Object.keys(most) as Array<keyof typeof most>).filter((which) => card[which].length > most[which]).map((which) => card[which]));
    expect(long).toEqual([]);
    expect(says.late.filter((line) => line.length > most.oops)).toEqual([]);
  });

  test("are written as the site is: whole sentences under what is asked, no dash and no straight quote", () => {
    const all = [...deck.flatMap(textsOf), ...says.late, ...says.servers, ...Object.values(says.did), ...Object.values(says.sent)];
    expect(all.filter((text) => /[—–"']| {2}|\.\.\.|\s[.,!?]/.test(text))).toEqual([]);
    expect(deck.map(({ ask }) => ask).filter((ask) => /[.!?]$/.test(ask.replace(/ [ap]\.m\.$/, "")))).toEqual([]);
    // A file has none.
    expect(deck.flatMap(({ small, oops }) => [small, oops]).filter((text) => !/[.!?]”?$|\.xlsx$/.test(text))).toEqual([]);
    const count = (text: string, mark: string) => text.split(mark).length;
    expect(all.filter((text) => count(text, "“") !== count(text, "”"))).toEqual([]);
  });

  test("name no company and no brand", () => {
    const brands = /\b(google|microsoft|amazon|facebook|instagram|whatsapp|telegram|slack|zoom|excel|powerpoint|netflix|spotify|youtube|tiktok|twitter|linkedin|chatgpt|openai|claude|gemini|copilot|notion|jira|github|paypal|fedex|dhl|ups|starbucks|ikea|tesla|uber|airbnb|tokopedia|shopee|gojek|grab|bukalapak|traveloka|gopay|ovo|bca|mandiri|bri|bni|pln|telkomsel|indihome|jne|aqua|indomie|nouride|nouverse)\b/i;
    expect(deck.flatMap(textsOf).filter((text) => brands.test(text))).toEqual([]);
  });

  test("have around them all that is said when one is answered, wrongly or not at all", () => {
    expect(says.who("Finance")).toContain("Finance");
    expect(says.servers).toHaveLength(SERVERS);
    expect([says.late.length > 2, twice(says.late)]).toEqual([true, []]);
    for (const said of [says.did, says.sent, says.was]) expect(new Set(Object.values(said)).size).toBe(Object.keys(said).length);
    // What a friend is told is what the player did, and not what the reader did.
    expect(Object.values(says.sent).every((text) => new RegExp(locale === "en" ? "^I " : "^Aku ").test(text))).toBe(true);
  });
});

describe("the two languages", () => {
  const [en, id] = [DECKS[0]!, DECKS[1]!];

  test("each count and pay as their readers do", () => {
    const [english, indonesian] = [en, id].map(({ deck }) => deck.flatMap(textsOf));
    expect(english!.filter((text) => /\bRp|\d\.\d{3}\b/.test(text))).toEqual([]);
    expect(indonesian!.filter((text) => /\$|\d,\d{3}\b/.test(text))).toEqual([]);
  });

  test("Indonesian says kamu and gak, and nothing stiffer or ruder", () => {
    const other = /\b(anda|saudara|tidak|bukankah|lu|lo|elo|gw|gue|gua)\b/i;
    expect([...id.deck.flatMap(textsOf), ...id.says.late, ...Object.values(id.says.did)].filter((text) => other.test(text))).toEqual([]);
  });

  test("each have cards of their own: neither is the other one, word for word", () => {
    // The same trouble happens in both offices. But not all of it, and what it costs is told in other words.
    const places = (deck: readonly Ask[]) => deck.map(({ from, pose, level, ok }) => `${level} ${ok} ${from} ${pose}`);
    const both = places(en.deck).filter((place, i) => place === places(id.deck)[i]);
    expect(both.length).toBeLessThan(en.deck.length / 2);
    expect(en.deck.map(({ from }) => from).filter((from) => !id.deck.some((card) => card.from === from)).length).toBeGreaterThan(0);
  });
});
