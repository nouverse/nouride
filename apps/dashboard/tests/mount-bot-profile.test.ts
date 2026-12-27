/**
 * A bot's profile on its connection's card, as a person uses it: opened, edited for that one chat app, updated, and what
 * came of it. Mounted on the agent's Connections page, with the answers as the server gives them and a canvas that keeps
 * its pixels, since the picture is drawn and looked at in the browser.
 */

import { describe, expect, test } from "bun:test";
import type { ConnectionProfile, ProfileLimits, ProfileOutcome } from "@nouride/wire";
import { lookOf, type Look } from "@/commons/cat/look";
import { drawnFrom } from "@/commons/cat/picture";
import { answer, buttons, overrides, press, recordPosts, renderPage, type, useMountHarness, type MountedApp } from "./mount-harness.ts";
import { guarded, usePixelCanvas } from "./pixel-canvas.ts";
import { eventually } from "./wait.ts";

useMountHarness();
usePixelCanvas();

const LOOK: Look = lookOf("nix");
const HEADLINE = "Builds Nouride, its dashboard and its core API";
const LONG = "x".repeat(145);
const LIMITS: Record<string, ProfileLimits> = {
  Telegram: { name: { min: 1, max: 64, without: [], not: [] }, bio: { max: 120 }, nameWithPicture: false },
  Discord: { name: { min: 2, max: 32, without: ["discord"], not: [] }, bio: { max: 400 }, nameWithPicture: true },
};
const AT = { Telegram: "/gateways/telegram%3Anix/profile", Discord: "/gateways/discord%3Anix/profile" };
const TAKEN: ProfileOutcome = { state: "taken" };
const LAST_WEEK = Date.now() - 7 * 86_400_000;

const profile = (now: { name: string; bio: string }, last?: ConnectionProfile["last"], app = "Telegram", bot = "111"): ConnectionProfile => ({ bot, now, limits: LIMITS[app]!, ...(last ? { last } : {}) });
const BOTS = { name: "Nix Bot", bio: "An engineering agent" };
const connection = (platform: string, extra: Record<string, unknown> = {}) => ({ id: `${platform}:nix`, platform, name: "nix", agent: "nix", enabled: true, status: "connected", hasCredential: true, ...extra });
const connections = (...gateways: ReturnType<typeof connection>[]) => ({ status: 200, body: { editable: true, groupContextDefault: 20, gateways } });

function daemon(telegram: ConnectionProfile, { headline = HEADLINE, updatedAt }: { headline?: string | null; updatedAt?: number } = {}) {
  answer({
    "/gateways": connections(connection("telegram", { profile: updatedAt === undefined ? {} : { updatedAt } }), connection("discord", { profile: {} }), connection("whatsapp")),
    "/gateways/whatsapp%3Anix/pairing": { status: 200, body: { status: "connected", linked: true, loggedOut: false, tryingAgain: false, qr: null } },
    "/status": { status: 200, body: { agents: [{ id: "nix", displayName: "Nix", headline, access: "pair", look: LOOK }] } },
    [AT.Telegram]: { status: 200, body: telegram },
    [AT.Discord]: { status: 200, body: profile(BOTS, undefined, "Discord", "222") },
  });
}
/** What the server says of an update, and the profile after it. */
const updated = (fields: Partial<Record<"name" | "bio" | "picture", ProfileOutcome>>, after: ConnectionProfile | null) => ({ status: 200, body: { fields, profile: after } });

const section = (host: HTMLElement, app: string) => host.querySelector<HTMLElement>(`section[aria-label="${app} profile"]`);
const words = (element: Element | null | undefined) => element?.textContent?.replace(/\s+/g, " ").trim() ?? "";
/** One card's profile, by what a person sees of it. */
function card(host: HTMLElement, app = "Telegram") {
  const all = () => section(host, app)!;
  const head = () => all().querySelector<HTMLButtonElement>("button[aria-expanded]")!;
  const field = (label: string) => host.ownerDocument.getElementById([...all().querySelectorAll("label")].find((one) => one.textContent === label)!.htmlFor) as HTMLInputElement | HTMLTextAreaElement;
  const said = (one: HTMLElement) => words(host.ownerDocument.getElementById(one.getAttribute("aria-describedby")!));
  const box = () => all().querySelector<HTMLInputElement>('input[type="checkbox"]')!;
  const send = () => all().querySelector<HTMLButtonElement>('button[type="submit"]')!;
  return {
    all,
    head,
    form: () => all().querySelector("form"),
    values: () => [field("Name").value, field("Bio").value],
    write: (label: string, text: string) => type(field(label), text),
    under: (label: string) => said(field(label)),
    box,
    hint: () => said(box()),
    send,
    note: () => words(all().querySelector('[role="status"]')),
    now: () => words([...all().querySelectorAll("p")].find((one) => one.textContent === `On ${app} now`)?.parentElement),
    own: () => buttons(all()).filter((label) => label === "Use Nouride's").length,
    open: async () => {
      await eventually(() => section(host, app) !== null, 3_000, `the ${app} card's profile`);
      head().click();
      await eventually(() => all().querySelector("form") !== null, 3_000, "its form");
    },
    ready: (label: string) => eventually(() => send().textContent === label && !send().disabled, 3_000, `${label}, to be pressed`),
  };
}
const page = (interact: (host: HTMLElement, app: MountedApp) => Promise<void>) => renderPage("/agents/nix/gateways", interact);
/** The peach buttons somebody can see, which a page has one of. */
const peach = (host: HTMLElement) => [...host.querySelectorAll(".btn-primary")].filter((one) => !one.closest("[hidden]")).map(words);

describe("the first time", () => {
  test("each connection whose bot has a profile has a line for it, and the chat app is asked nothing until one is opened", async () => {
    daemon(profile(BOTS));
    await page(async (host, app) => {
      await eventually(() => section(host, "Discord") !== null, 3_000, "the cards");
      expect(["Telegram", "Discord", "WhatsApp"].map((one) => section(host, one) !== null)).toEqual([true, true, false]);
      expect(words(card(host).head())).toBe("ProfileThe name, bio and picture people see on TelegramNot updated from here yet");
      expect(app.queryClient.getQueryState(["gateway-profile", "telegram:nix"])?.dataUpdateCount).toBe(0);
      await card(host).open();
      expect(app.queryClient.getQueryState(["gateway-profile", "telegram:nix"])?.dataUpdateCount).toBe(1);
      expect(app.queryClient.getQueryState(["gateway-profile", "discord:nix"])?.dataUpdateCount).toBe(0);
    });
  });

  test("its fields start from the agent's own name, headline and cat, beside what the bot has now", async () => {
    daemon(profile(BOTS));
    await page(async (host) => {
      const telegram = card(host);
      await telegram.open();
      expect(telegram.values()).toEqual(["Nix", HEADLINE]);
      expect([telegram.under("Name"), telegram.under("Bio")]).toEqual(["From Nix's name in Nouride3/64", `From Nix's headline in Nouride${HEADLINE.length}/120`]);
      expect([telegram.box().checked, telegram.hint(), telegram.own()]).toEqual([true, "Replaces the picture on Telegram now.", 0]);
      expect(telegram.now()).toBe("On Telegram nowNix BotAn engineering agent");
      expect(words(telegram.form())).toContain("Changes Telegram only. Nix's name and headline in Nouride stay as they are.");
      expect(words(telegram.form())).not.toContain("takes the name and picture together");
      await telegram.ready("Update Telegram");
      const discord = card(host, "Discord");
      await discord.open();
      expect(words(discord.form())).toContain("Discord takes the name and picture together: if it refuses one, neither changes.");
    });
  });

  test("an agent nobody wrote a headline for leaves the bio its bot has, and offers none of its own", async () => {
    daemon(profile(BOTS), { headline: null });
    await page(async (host) => {
      const telegram = card(host);
      await telegram.open();
      expect(telegram.values()).toEqual(["Nix", "An engineering agent"]);
      telegram.write("Bio", "Something else");
      await eventually(() => telegram.under("Bio") === "Only for Telegram14/120", 2_000, "its count");
      expect(telegram.own()).toBe(0);
    });
  });
});

describe("before it is sent", () => {
  test("a text over the app's limit says by how much and turns Update off; shortening it turns it on", async () => {
    daemon(profile(BOTS), { headline: LONG });
    await page(async (host) => {
      const telegram = card(host);
      await telegram.open();
      expect([telegram.under("Bio"), telegram.send().textContent, telegram.send().disabled]).toEqual(["25 characters too long for Telegram. Shorten it here.145/120", "Update Telegram", true]);
      telegram.write("Bio", "x".repeat(120));
      await telegram.ready("Update Telegram");
      expect(telegram.under("Bio")).toBe("Only for Telegram120/120");
      telegram.write("Name", " ");
      await eventually(() => telegram.send().disabled, 2_000, "Update off without a name");
      expect(telegram.under("Name")).toBe("Give it a name.0/64");
    });
  });

  test("the fields open with what was last set there, and Use Nouride's puts back the one it stands by", async () => {
    daemon(profile({ name: "Nix the fox", bio: "Fixes things on Telegram" }, { at: LAST_WEEK, name: "Nix the fox", bio: "Fixes things on Telegram", cat: { drawn: drawnFrom(LOOK) } }), { updatedAt: LAST_WEEK });
    await page(async (host) => {
      const telegram = card(host);
      await telegram.open();
      expect(words(telegram.head())).toMatch(/people see on TelegramUpdated .*\d/);
      expect([telegram.values(), telegram.hint(), telegram.send().textContent, telegram.send().disabled]).toEqual([["Nix the fox", "Fixes things on Telegram"], "Already the picture on Telegram.", "Up to date", true]);
      expect(telegram.own()).toBe(2);
      press(telegram.all(), "Use Nouride's");
      await telegram.ready("Update Telegram");
      expect([telegram.values(), telegram.own()]).toEqual([["Nix", "Fixes things on Telegram"], 1]);
    });
  });

  test("a cat dressed otherwise since, or a picture somebody changed there, is offered again and never said to be there", async () => {
    for (const cat of [{ drawn: "another" }, {}]) {
      daemon(profile({ name: "Nix", bio: HEADLINE }, { at: LAST_WEEK, name: "Nix", bio: HEADLINE, cat }), { updatedAt: LAST_WEEK });
      await page(async (host) => {
        const telegram = card(host);
        await telegram.open();
        await telegram.ready("Update Telegram");
        expect(telegram.hint()).toBe("Replaces the picture on Telegram now.");
      });
    }
  });
});

describe("an update", () => {
  test("sends only what changed, to that one bot, and says what it did", async () => {
    daemon(profile({ name: "Nix", bio: "An engineering agent" }));
    const after = profile({ name: "Nix", bio: HEADLINE }, { at: Date.now(), bio: HEADLINE, cat: { drawn: drawnFrom(LOOK) } });
    const { posts, restore } = recordPosts({ [AT.Telegram]: updated({ bio: TAKEN, picture: TAKEN }, after) });
    try {
      await page(async (host, app) => {
        const telegram = card(host);
        await telegram.open();
        await telegram.ready("Update Telegram");
        // Every drawing in between, not only the last: one that says it is updated never offers the same update again.
        const offered: string[] = [];
        const watch = new MutationObserver(() => telegram.note() !== "" && !telegram.send().disabled && offered.push(telegram.note()));
        watch.observe(telegram.all(), { subtree: true, childList: true, characterData: true, attributes: true });
        telegram.send().click();
        await eventually(() => telegram.note() !== "", 3_000, "what came of it");
        watch.disconnect();
        expect(offered).toEqual([]);
        expect(telegram.note()).toBe("Telegram updated. Nouride keeps its own name and headline.");
        expect([telegram.hint(), telegram.send().textContent, telegram.send().disabled]).toEqual(["Already the picture on Telegram.", "Up to date", true]);
        expect(words(telegram.head())).toContain("Updated just now");
        expect(telegram.now()).toBe(`On Telegram nowNix${HEADLINE}`);
        // The card's own line comes from the list, which is asked again.
        await eventually(() => app.queryClient.getQueryState(["gateways"])?.dataUpdateCount === 2, 3_000, "the list asked again");
        // Said of that update, and over with the next change.
        telegram.write("Name", "Nix the fox");
        await eventually(() => telegram.note() === "", 2_000, "nothing said of the next one yet");
      });
      // The name was there already, and nothing else anywhere was written.
      expect(posts).toEqual([{ path: AT.Telegram, body: { bio: HEADLINE, picture: { jpeg: expect.stringMatching(/^\/9j\//), drawn: drawnFrom(LOOK) } } }]);
    } finally {
      restore();
    }
  });

  test("with the cat unticked sends no picture, says the bot's own is kept, and opens that way the next time", async () => {
    daemon(profile(BOTS));
    const kept = profile({ name: "Nix", bio: HEADLINE }, { at: Date.now(), name: "Nix", bio: HEADLINE });
    const { posts, restore } = recordPosts({ [AT.Telegram]: updated({ name: TAKEN, bio: TAKEN }, kept) });
    try {
      await page(async (host) => {
        const telegram = card(host);
        await telegram.open();
        telegram.box().click();
        await eventually(() => telegram.hint() === "Keeps the picture on Telegram now.", 2_000, "the box's own words");
        telegram.send().click();
        await eventually(() => telegram.send().textContent === "Up to date", 3_000, "the update");
      });
      expect(posts).toEqual([{ path: AT.Telegram, body: { name: "Nix", bio: HEADLINE, keepPicture: true } }]);
      daemon(kept);
      await page(async (host) => {
        const telegram = card(host);
        await telegram.open();
        expect([telegram.box().checked, telegram.send().textContent]).toEqual([false, "Up to date"]);
      });
    } finally {
      restore();
    }
  });

  test("that went through in part says which part, why under Details, and sends the rest alone when pressed again", async () => {
    daemon(profile(BOTS));
    const after = profile({ name: "Nix", bio: HEADLINE }, { at: Date.now(), name: "Nix", bio: HEADLINE, cat: {} });
    const answers = { [AT.Telegram]: updated({ name: TAKEN, bio: TAKEN, picture: { state: "refused", reason: "Bad Request: PHOTO_CROP_SIZE_SMALL" } }, after) };
    const { posts, restore } = recordPosts(answers);
    try {
      await page(async (host) => {
        const telegram = card(host);
        await telegram.open();
        await telegram.ready("Update Telegram");
        telegram.send().click();
        await eventually(() => telegram.note() !== "", 3_000, "what came of it");
        expect(telegram.note()).toBe("The name and the bio were changed. The picture was not: Telegram refused it.DetailsBad Request: PHOTO_CROP_SIZE_SMALL");
        // The app's own words are for whoever runs the server: there, and closed until somebody asks.
        expect(words(telegram.all().querySelector("[role=status] details:not([open])"))).toBe("DetailsBad Request: PHOTO_CROP_SIZE_SMALL");
        await telegram.ready("Update Telegram");
        telegram.send().click();
        await eventually(() => posts.length === 2, 3_000, "the second one");
      });
      expect(posts.map((post) => Object.keys(post.body as object))).toEqual([["name", "bio", "picture"], ["picture"]]);
    } finally {
      restore();
    }
  });

  test("the app asks to wait for says until when, keeps every word typed, and still sends a field that need not wait", async () => {
    daemon(profile({ name: "Nix", bio: "An engineering agent" }));
    const answers = { [AT.Telegram]: updated({ bio: { state: "wait", seconds: 700 } }, profile({ name: "Nix", bio: "An engineering agent" })) };
    const { posts, restore } = recordPosts(answers);
    try {
      await page(async (host) => {
        const telegram = card(host);
        await telegram.open();
        telegram.box().click();
        telegram.write("Bio", "A better one");
        await telegram.ready("Update Telegram");
        telegram.send().click();
        const wait = "Telegram is not taking more changes right now. Try again in 12 minutes. Nothing was changed.";
        await eventually(() => telegram.note() === wait, 3_000, "the wait");
        expect([telegram.values()[1], telegram.send().textContent, telegram.send().disabled]).toEqual(["A better one", "Update Telegram", true]);
        // Typed on: the wait is not over for that.
        telegram.write("Bio", "A better one still");
        await eventually(() => telegram.under("Bio") === "Only for Telegram18/120", 2_000, "the new text");
        expect([telegram.note(), telegram.send().disabled]).toEqual([wait, true]);
        telegram.write("Name", "Nix the fox");
        await telegram.ready("Update Telegram");
        answers[AT.Telegram] = updated({ name: TAKEN }, profile({ name: "Nix the fox", bio: "An engineering agent" }, { at: Date.now(), name: "Nix the fox" }));
        telegram.send().click();
        await eventually(() => telegram.note().startsWith("The name was changed."), 3_000, "the name's own answer");
        expect(telegram.note()).toBe("The name was changed. The bio was not: Telegram is not taking more changes right now. Try again in 12 minutes.");
      });
      expect(posts.map((post) => post.body)).toEqual([{ bio: "A better one", keepPicture: true }, { name: "Nix the fox", keepPicture: true }]);
    } finally {
      restore();
    }
  });

  test("Nouride turned down is said in its words, keeps what was typed, and looks again at what the bot has", async () => {
    daemon(profile(BOTS));
    const plain = "This connection is not up right now. Its profile can be changed once it is connected again.";
    const { restore } = recordPosts({ [AT.Telegram]: { status: 409, body: { error: "the gateway is not connected", plain } } });
    try {
      await page(async (host, app) => {
        const telegram = card(host);
        await telegram.open();
        telegram.write("Name", "Nix the fox");
        await telegram.ready("Update Telegram");
        telegram.send().click();
        await eventually(() => words(telegram.form()).includes(plain), 3_000, "why");
        expect([telegram.values()[0], telegram.note()]).toEqual(["Nix the fox", ""]);
        await eventually(() => app.queryClient.getQueryState(["gateway-profile", "telegram:nix"])?.dataUpdateCount === 2, 3_000, "the second look");
        telegram.write("Name", "Nix");
        await eventually(() => !words(telegram.form()).includes(plain), 2_000, "the reason gone with the next change");
      });
    } finally {
      restore();
    }
  });
});

describe("the picture", () => {
  test("a browser that does not hand over what a page draws sends none: the box is off and says why, and the rest is updated", async () => {
    guarded("blank");
    daemon(profile(BOTS));
    const { posts, restore } = recordPosts({ [AT.Telegram]: updated({ name: TAKEN, bio: TAKEN }, profile({ name: "Nix", bio: HEADLINE }, { at: Date.now(), name: "Nix", bio: HEADLINE, cat: {} })) });
    try {
      await page(async (host) => {
        const telegram = card(host);
        await telegram.open();
        await eventually(() => telegram.box().disabled, 3_000, "the box off");
        expect(telegram.box().checked).toBe(false);
        expect(telegram.hint()).toBe("This browser does not hand over the pictures a page draws, so the cat cannot be sent from it. Telegram keeps its picture. Another browser can send it.");
        await telegram.ready("Update Telegram");
        telegram.send().click();
        await eventually(() => telegram.send().textContent === "Up to date", 3_000, "the update");
      });
      // Not the person's own choice to keep the bot's: another browser opens with the cat ticked.
      expect(posts).toEqual([{ path: AT.Telegram, body: { name: "Nix", bio: HEADLINE } }]);
    } finally {
      restore();
    }
  });

  test("an app that does not say which picture its bot has: taken, it is not offered again at once, and is the next time", async () => {
    daemon(profile({ name: "Nix", bio: HEADLINE }));
    const after = profile({ name: "Nix", bio: HEADLINE }, { at: Date.now(), cat: {} });
    const { restore } = recordPosts({ [AT.Telegram]: updated({ picture: TAKEN }, after) });
    try {
      await page(async (host) => {
        const telegram = card(host);
        await telegram.open();
        await telegram.ready("Update Telegram");
        telegram.send().click();
        await eventually(() => telegram.send().textContent === "Up to date", 3_000, "the update");
      });
      daemon(after);
      await page(async (host) => {
        const telegram = card(host);
        await telegram.open();
        await telegram.ready("Update Telegram");
        expect(telegram.hint()).toBe("Replaces the picture on Telegram now.");
      });
    } finally {
      restore();
    }
  });
});

describe("the card", () => {
  test("says in three facts what the connection is set to: whether it starts by itself, what it reads of a group, and its key", async () => {
    daemon(profile(BOTS));
    const facts = (host: HTMLElement) => [...host.querySelectorAll("dl")].map((list) => [...list.querySelectorAll("dt")].map((title) => [words(title), words(title.nextElementSibling)]));
    overrides["/gateways"] = connections(connection("telegram", { tokenSecret: "telegram-nix" }), connection("discord", { enabled: false, status: null, groupContextMessages: 0, hasCredential: false }), connection("whatsapp", { groupContextMessages: 5 }));
    await page(async (host) => {
      await eventually(() => facts(host).length === 3, 3_000, "the cards");
      expect(facts(host)).toEqual([
        [["Connects when Nouride starts", "Yes"], ["Group context", "20 messages (the default)"], ["Its key", "SavedDetailsAs the secret telegram-nix"]],
        [["Connects when Nouride starts", "No"], ["Group context", "Off"], ["Its key", "Not saved yet"]],
        [["Connects when Nouride starts", "Yes"], ["Group context", "5 messages"], ["Its key", "SavedDetailsAs the secret whatsapp:nix-key"]],
      ]);
      // And no profile where the server offers none: to an account that may not change it, or for a number of one's own.
      expect(host.querySelector('section[aria-label$=" profile"]')).toBeNull();
    });
  });

  test("a chat app that does not answer is said in plain words, with a way to try again that shows the form once it does", async () => {
    daemon(profile(BOTS));
    const plain = "The chat app did not answer, so what this bot shows there is not known right now. Try again in a moment.";
    overrides[AT.Telegram] = { status: 424, body: { error: "the profile could not be read: ETIMEDOUT", plain } };
    await page(async (host) => {
      await eventually(() => section(host, "Telegram") !== null, 3_000, "the card");
      const telegram = card(host);
      telegram.head().click();
      await eventually(() => words(telegram.all()).includes(plain), 3_000, "why");
      expect(telegram.form()).toBeNull();
      overrides[AT.Telegram] = { status: 200, body: profile(BOTS) };
      press(telegram.all(), "Try again");
      await eventually(() => telegram.form() !== null, 3_000, "the form");
    });
  });

  test("one profile is open at a time, whose button is the page's one peach, and what was typed in another is still there", async () => {
    daemon(profile(BOTS));
    await page(async (host) => {
      const [telegram, discord] = [card(host), card(host, "Discord")];
      await eventually(() => section(host, "Telegram") !== null, 3_000, "the cards");
      expect(peach(host)).toEqual([]);
      await telegram.open();
      telegram.write("Name", "Nix the fox");
      await telegram.ready("Update Telegram");
      await discord.open();
      expect([telegram.head(), discord.head()].map((one) => one.getAttribute("aria-expanded"))).toEqual(["false", "true"]);
      expect(peach(host)).toEqual(["Update Discord"]);
      telegram.head().click();
      await eventually(() => telegram.head().getAttribute("aria-expanded") === "true", 2_000, "the first again");
      expect([telegram.values()[0], peach(host)]).toEqual(["Nix the fox", ["Update Telegram"]]);
    });
  });

  test("Add Connection is the peach one until a profile is opened", async () => {
    daemon(profile(BOTS));
    overrides["/gateways"] = connections(connection("telegram", { profile: {} }));
    await page(async (host) => {
      await eventually(() => section(host, "Telegram") !== null, 3_000, "the card");
      expect(peach(host)).toEqual(["Add Connection"]);
      await card(host).open();
      expect(peach(host)).toEqual(["Update Telegram"]);
      card(host).head().click();
      await eventually(() => peach(host).join() === "Add Connection", 2_000, "the page's own again");
    });
  });

  test("a connection that drops for a moment keeps the form and what was typed; one switched off has none", async () => {
    daemon(profile(BOTS));
    await page(async (host, app) => {
      const telegram = card(host);
      await telegram.open();
      telegram.write("Name", "Nix the fox");
      const again = async (gateway: ReturnType<typeof connection>) => {
        overrides["/gateways"] = connections(gateway);
        await app.queryClient.invalidateQueries({ queryKey: ["gateways"] });
      };
      await again(connection("telegram", { status: "reconnecting" }));
      await eventually(() => words(host).includes("reconnecting"), 3_000, "the drop");
      expect(telegram.values()[0]).toBe("Nix the fox");
      await again(connection("telegram", { enabled: false, status: null }));
      await eventually(() => section(host, "Telegram") === null, 3_000, "no profile");
    });
  });

  test("another bot's key: nothing of the first one stays, whoever changed the key", async () => {
    const first = profile({ name: "Nix the fox", bio: "Fixes things" }, { at: LAST_WEEK, name: "Nix the fox", bio: "Fixes things" });
    const second = profile({ name: "A new bot", bio: "" }, undefined, "Telegram", "333");
    daemon(first, { updatedAt: LAST_WEEK });
    const { restore } = recordPosts({ "/gateways": { status: 200, body: { ok: true } } });
    try {
      // Changed elsewhere, and seen the next time the page asks.
      await page(async (host, app) => {
        const telegram = card(host);
        await telegram.open();
        telegram.write("Bio", "Half written for the first");
        overrides[AT.Telegram] = { status: 200, body: second };
        await app.queryClient.invalidateQueries({ queryKey: ["gateway-profile"] });
        await eventually(() => telegram.now() === "On Telegram nowA new botNo bio", 3_000, "the other bot");
        expect([telegram.values(), telegram.box().checked]).toEqual([["Nix", HEADLINE], true]);
      });
      // Changed on this card: not shown even while the new one is asked for.
      daemon(first, { updatedAt: LAST_WEEK });
      await page(async (host) => {
        const telegram = card(host);
        await telegram.open();
        press(host, "Edit");
        await eventually(() => host.querySelector('input[type="password"]') !== null, 2_000, "the connection's own form");
        // One form to a card: the profile waits out of sight, its button with it.
        expect(peach(host)).toEqual(["Save Changes"]);
        type(host.querySelector<HTMLInputElement>('input[type="password"]')!, "a-made-up-key");
        overrides[AT.Telegram] = { status: 200, body: null, hold: true };
        press(host, "Save Changes");
        await eventually(() => host.querySelector('input[type="password"]') === null, 3_000, "the save");
        await eventually(() => telegram.form() === null, 2_000, "the first bot's form gone");
        expect(words(telegram.all())).not.toContain("Nix the fox");
      });
    } finally {
      restore();
    }
  });
});
