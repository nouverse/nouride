/** Two facts in nearly the same words: one told again, or two — `restate.ts`. */

import { describe, expect, test } from "bun:test";
import { likeness, saysMore } from "@/modules/memory/restate.ts";
import { SAME_FACT } from "@/modules/memory/terms.ts";

const one = (a: string, b: string) => likeness(a, b) >= SAME_FACT && likeness(b, a) >= SAME_FACT;

describe("two facts, though they share most of their words", () => {
  test.each([
    ["the same of two people", "Mia takes piano lessons on Mondays.", "Tom takes piano lessons on Mondays."],
    ["a name that ends as a verb does", "James plays football on Saturdays.", "Tom plays football on Saturdays."],
    ["a verb with no ending to know it by", "Mia went to Bali with her class in June.", "Tom went to Bali with his class in June."],
    ["whose it is", "Mia's school is on Jalan Merdeka 12 in Bandung.", "Tom's school is on Jalan Merdeka 12 in Bandung."],
    ["two of a kind, by name", "Has a cat named Miko.", "Has a cat named Luna."],
    ["one letter", "Takes vitamin C every morning with breakfast.", "Takes vitamin D every morning with breakfast."],
    ["two things in one place", "The garage door code is on the fridge.", "The kitchen door code is on the fridge."],
    ["two things by number", "Lamp 1 is at 192.168.0.31.", "Lamp 2 is at 192.168.0.32."],
    ["one of them denied", "Allergic to nuts.", "Not allergic to nuts."],
    ["one no longer so", "Works at Acme as a designer.", "No longer works at Acme as a designer."],
    ["one that does not", "Drinks coffee in the morning.", "Doesn’t drink coffee in the morning."],
    ["with and without", "Drinks coffee with sugar in the morning.", "Drinks coffee without sugar in the morning."],
  ])("%s", (_, a, b) => {
    expect(one(a, b)).toBe(false);
  });
});

describe("one fact told again", () => {
  test.each([
    ["in another verb", "Uses an Apple MacBook Air M1 laptop.", "Owns an Apple MacBook Air M1 laptop."],
    ["at another time", "The porch light turns off at 22:00.", "The porch light turns off at 23:00."],
    ["on another day", "Mia takes piano lessons on Mondays.", "Mia takes piano lessons on Tuesdays."],
    ["with another amount", "The family has 3 cats and a dog.", "The family has 2 cats and a dog."],
    ["with something new", "Owns a MacBook Air M1.", "Owns a MacBook Air M1, bought in Bandung."],
    ["with their name in front", "Works from home as a backend engineer.", "Gading works from home as a backend engineer."],
    ["with a pronoun for the name", "Gading works from home as a backend engineer.", "He works from home as a backend engineer."],
    ["at another path", "FFmpeg is a static binary at ~/workspace/bin/ffmpeg.", "FFmpeg is a static binary at /srv/bin/ffmpeg."],
    ["both denied", "Does not eat meat.", "Does not eat meat or fish."],
  ])("%s", (_, a, b) => {
    expect(one(a, b)).toBe(true);
  });
});

describe("a long fact told again with one word changed", () => {
  const camera = (port: string, by: string) =>
    `The camera in the garage records to the family server through a wired connection on port ${port}, keeps thirty days of video, wakes when somebody walks past at night and was set up by ${by} during the holidays.`;

  test("a new number or a new name is worth its place, a new filler word is not", () => {
    expect(saysMore(camera("9", "Rina"), camera("8", "Rina"))).toBe(true);
    expect(saysMore(camera("8", "Rina Putri"), camera("8", "Rina"))).toBe(true);
    expect(saysMore(camera("8", "Rina").replace("during", "over"), camera("8", "Rina"))).toBe(false);
  });
});
