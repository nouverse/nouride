/**
 * What a bot's profile form holds to and says (`modules/agents/components/bot-profile.ts`): each chat app's limits before
 * anything is sent, only what changed, and what came of an update, field by field and by name.
 */

import { describe, expect, test } from "bun:test";
import type { ProfileLimits, ProfileOutcome } from "@nouride/wire";
import { bioFault, changedFrom, lengthOf, nameFault, outcomesOf, stillWaiting, tidyBio, tidyName, updatedWhen, updateSaid } from "@/modules/agents/components/bot-profile";

const TELEGRAM: ProfileLimits = { name: { min: 1, max: 64, without: [], not: [] }, bio: { max: 120 }, nameWithPicture: false };
const DISCORD: ProfileLimits = { name: { min: 2, max: 32, without: ["@", "#", ":", "```", "discord"], not: ["everyone", "here"] }, bio: { max: 400 }, nameWithPicture: true };
const NOW = 1_798_000_000_000;
const TAKEN: ProfileOutcome = { state: "taken" };
const wait = (seconds?: number): ProfileOutcome => ({ state: "wait", ...(seconds === undefined ? {} : { seconds }) });
const refused = (reason: string): ProfileOutcome => ({ state: "refused", reason });
const unanswered: ProfileOutcome = { state: "unanswered", reason: "The operation timed out." };

describe("what a chat app takes", () => {
  test("a name: how long, how short, and what it does not allow in one, each said before it is sent", () => {
    const telegram = (name: string) => nameFault(tidyName(name), TELEGRAM, "Telegram");
    const discord = (name: string) => nameFault(tidyName(name), DISCORD, "Discord");
    expect([telegram("Nix"), telegram("x".repeat(64)), telegram("My Discord bot @ home"), discord("Nix"), discord("x".repeat(32))]).toEqual([null, null, null, null, null]);
    expect(telegram("x".repeat(65))).toBe("1 character too long for Telegram. Shorten it here.");
    expect(telegram("   ")).toBe("Give it a name.");
    expect(discord("N")).toBe("Discord needs at least 2 characters.");
    expect(discord("x".repeat(40))).toBe("8 characters too long for Discord. Shorten it here.");
    expect(discord("My DISCORD bot")).toBe("Discord does not allow the word “discord” in a name.");
    expect(discord("nix@home")).toBe("Discord does not allow “@” in a name.");
    expect(discord("Everyone")).toBe("Discord does not allow “everyone” as a name.");
    expect(discord("Everyone's bot")).toBeNull();
  });

  test("a bio: 145 of 120 is 25 too many; none at all is one the app takes", () => {
    const telegram = (length: number) => bioFault("x".repeat(length), TELEGRAM, "Telegram");
    expect([telegram(145), telegram(121), telegram(120), telegram(0), bioFault("x".repeat(145), DISCORD, "Discord")]).toEqual(["25 characters too long for Telegram. Shorten it here.", "1 character too long for Telegram. Shorten it here.", null, null, null]);
  });

  test("counted as a person counts, and as it is sent: an emoji is one, and the space around a text is none", () => {
    expect([lengthOf("🦊 Nix"), nameFault("🦊".repeat(64), TELEGRAM, "Telegram")]).toEqual([5, null]);
    expect([tidyName("  Nix \n the  fox "), tidyBio("\n Builds it.\nFixes it. \n")]).toEqual(["Nix the fox", "Builds it.\nFixes it."]);
  });
});

test("only what the bot does not show already is a change, whatever space its own texts have around them", () => {
  const now = { name: "Nix Bot", bio: "An engineer \n" };
  expect(changedFrom(now, { name: "Nix Bot", bio: "An engineer", cat: false })).toEqual([]);
  expect(changedFrom(now, { name: "Nix", bio: "An engineer", cat: false })).toEqual(["name"]);
  expect(changedFrom(now, { name: "Nix Bot", bio: "", cat: true })).toEqual(["bio", "picture"]);
});

describe("what came of an update", () => {
  const said = (fields: Parameters<typeof outcomesOf>[0], app = "Telegram", later = 0) => updateSaid(outcomesOf(fields, NOW), app, NOW + later);

  test("every field taken, or none sent yet", () => {
    expect(said({ name: TAKEN, bio: TAKEN, picture: TAKEN })).toEqual({ all: true, text: "Telegram updated. Nouride keeps its own name and headline." });
    expect(said({})).toBeNull();
  });

  test("a part of it: what was changed and what was not, by name, with the app's own words for why", () => {
    expect(said({ name: TAKEN, bio: TAKEN, picture: refused("PHOTO_CROP_SIZE_SMALL") })).toEqual({ all: false, text: "The name and the bio were changed. The picture was not: Telegram refused it.", detail: "PHOTO_CROP_SIZE_SMALL" });
    // One request refused is one reason, said once.
    expect(said({ name: refused("too fast"), picture: refused("too fast"), bio: TAKEN }, "Discord")).toEqual({ all: false, text: "The bio was changed. The name and the picture were not: Discord refused them.", detail: "too fast" });
    expect(said({ name: TAKEN, picture: wait(700) })).toEqual({ all: false, text: "The name was changed. The picture was not: Telegram is not taking more changes right now. Try again in 12 minutes." });
    expect(said({ name: refused("taken"), bio: TAKEN, picture: wait(700) })?.text).toBe("The bio was changed. The name was not: Telegram refused it. The picture was not: Telegram is not taking more changes right now. Try again in 12 minutes.");
  });

  test("nothing of it, said only where that is so: an app that did not answer may have taken it", () => {
    expect(said({ name: wait(700), bio: wait(700), picture: wait(700) })?.text).toBe("Telegram is not taking more changes right now. Try again in 12 minutes. Nothing was changed.");
    expect(said({ name: refused("too fast"), picture: refused("too fast") }, "Discord")?.text).toBe("Discord refused the name and the picture. Nothing was changed.");
    expect(said({ name: refused("too fast"), bio: wait(60) })?.text).toBe("Telegram refused the name. Telegram is not taking more changes right now. Try again in 1 minute. Nothing was changed.");
    expect(said({ name: unanswered, bio: unanswered, picture: unanswered })).toEqual({ all: false, text: "Telegram did not answer, so the name, the bio and the picture may or may not have changed. Look there before you try again.", detail: "The operation timed out." });
    expect(said({ name: TAKEN, bio: unanswered })?.text).toBe("The name was changed. Telegram did not answer, so the bio may or may not have changed. Look there before you try again.");
    expect(said({ name: refused("taken"), bio: unanswered })?.text).not.toContain("Nothing was changed");
  });

  test("when to try again: the longest wait there is, counted down, in minutes, hours or days", () => {
    const again = (seconds: number | undefined, later = 0) => said({ name: wait(seconds) }, "Telegram", later)?.text.replace("Telegram is not taking more changes right now. ", "").replace(" Nothing was changed.", "");
    expect([again(20), again(60), again(700), again(700, 5 * 60_000), again(3_600), again(3 * 3_600 + 60), again(86_400), again(3 * 86_400), again(undefined), again(60, 61_000)]).toEqual([
      "Try again in 1 minute.",
      "Try again in 1 minute.",
      "Try again in 12 minutes.",
      "Try again in 7 minutes.",
      "Try again in 1 hour.",
      "Try again in 4 hours.",
      "Try again in 24 hours.",
      "Try again in 3 days.",
      "Try again later.",
      "You can try again now.",
    ]);
    expect(said({ name: wait(60), picture: wait(700) })?.text).toContain("in 12 minutes");
    expect(said({ name: wait(60), picture: wait() })?.text).toContain("Try again later.");
  });

  test("a wait is kept until it is over, and nothing else is; one with no time named holds nobody", () => {
    const outcomes = outcomesOf({ name: wait(60), bio: TAKEN, picture: wait() }, NOW);
    expect(stillWaiting(outcomes, NOW + 59_000)).toEqual({ name: { state: "wait", until: NOW + 60_000 } });
    expect(stillWaiting(outcomes, NOW + 60_000)).toEqual({});
  });
});

test("when a bot was last updated: not yet, just now, the day and the time, and the year once it is another", () => {
  expect([updatedWhen(undefined, NOW), updatedWhen(NOW - 59_000, NOW)]).toEqual(["Not updated from here yet", "Updated just now"]);
  const at = (year: number) => new Date(year, 11, 23, 17, 30).getTime();
  const now = new Date(2026, 11, 25, 9, 0).getTime();
  expect(updatedWhen(at(2026), now)).toMatch(/^Updated (?=.*23)(?=.*Dec)(?=.*30)(?!.*2026)/);
  expect(updatedWhen(at(2025), now)).toMatch(/^Updated (?=.*23)(?=.*2025)/);
});
