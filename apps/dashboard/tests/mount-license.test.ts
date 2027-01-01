/**
 * The License page, drawn against the daemon's answers: the two editions beside each other in the Vault's own words,
 * what a person finds in each state a Nouride can be in, and what each press does. Getting Pro and connecting a license
 * open Nouverse in a tab with this machine named in the address, and the code to compare stays on the page.
 *
 * The sentences are `license-words.test.ts`'s. What the daemon answers is `license-states.ts`, and that its real route
 * answers so is the engine's (`tests/web/license-routes.test.ts`, `tests/license/`).
 */

import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import type { LicenseEdition, LicenseShown, LicenseStatus } from "@nouride/wire";
import { DOCS_URL } from "@/commons/lib/docs";
import { dollars, rupiah } from "@/modules/license/nou";
import { CARRIED } from "@/modules/license/release-copy";
import { answer, dom, enabled, press, recordPosts, renderPage, RESPONSES, type, useMountHarness, WIRE } from "./mount-harness.ts";
import { READ_AT, STATES, type StateName } from "./license-states.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const ok = (body: unknown) => ({ status: 200, body });
const said = (element: Element | null | undefined) => (element?.textContent ?? "").replace(/\s+/g, " ").trim();
const text = (host: HTMLElement) => said(host.querySelector("main"));
const drawn = (host: HTMLElement, words: string) => eventually(() => text(host).includes(words), 3_000, words);
const cards = (host: HTMLElement) => [...host.querySelectorAll("main section h2")].map(said);
const mains = (host: HTMLElement) => [...host.querySelectorAll("main .btn-primary")].map(said);
const link = (host: HTMLElement, words: string) => [...host.querySelectorAll<HTMLAnchorElement>("main a")].find((one) => said(one) === words);
const button = (host: HTMLElement, words: string) => [...host.querySelectorAll<HTMLButtonElement>("main button")].find((one) => said(one) === words);
/** One of the two cards. */
const card = (host: HTMLElement, edition: "community" | "pro") => host.querySelector<HTMLElement>(`main [data-edition="${edition}"]`)!;
const benefits = (host: HTMLElement, edition: "community" | "pro") => [...card(host, edition).querySelectorAll("li")].map(said);
/** What the Pro card has to press: beside its price what NOU is, and under it the ways to have it. */
const pressable = (host: HTMLElement) => [...card(host, "pro").querySelectorAll("a, button")].map(said);
const code = (host: HTMLElement) => host.querySelector<HTMLInputElement>("main details input")!;
const pictures = (host: HTMLElement) => [...host.querySelectorAll<HTMLImageElement>("main [data-edition] img")];
const drawnAt = (host: HTMLElement) => pictures(host).map((one) => [one.getAttribute("src"), one.alt]);
/** What the Vault says of one, in `community`'s answer. */
const inVault = (shown: LicenseShown | null) => (shown as { edition: LicenseEdition }).edition;
const [COMMUNITY, PRO] = [inVault(STATES.community.community), inVault(STATES.community.pro)];
/** An amount by the release's own copy of what a NOU costs. */
const [dollarsBy, rupiahBy] = [(credits: string) => dollars(credits, CARRIED.rate), (credits: string) => rupiah(credits, CARRIED.rate)];
/** A Community whose Vault has Pro so now. */
const withPro = (over: Partial<LicenseEdition>): LicenseStatus => ({ ...STATES.community, pro: { from: "vault", edition: { ...PRO, ...over } } });

type App = Parameters<NonNullable<Parameters<typeof renderPage>[1]>>[1];

/** The page as it is answered so, once its cards are there. */
async function drawnAs(status: LicenseStatus, look: (host: HTMLElement, app: App) => Promise<void> | void): Promise<void> {
  answer({ "/license": ok(status) });
  await renderPage("/license", async (host, app) => {
    await eventually(() => cards(host).length > 0, 3_000, "the page's cards");
    await look(host, app);
  });
}
const page = (state: StateName, look: (host: HTMLElement, app: App) => Promise<void> | void) => drawnAs(STATES[state], look);

/** The tabs the page opened, in a browser's place: none where it refuses. */
function browserTabs(refuses = false) {
  const tabs: { opener: unknown; closed: boolean; location: { href: string }; close(): void }[] = [];
  const source = dom as unknown as { open: unknown };
  const real = source.open;
  let asked = 0;
  source.open = () => {
    asked += 1;
    if (refuses) return null;
    const tab = { opener: "this page" as unknown, closed: false, location: { href: "about:blank" }, close: () => void (tab.closed = true) };
    tabs.push(tab);
    return tab;
  };
  return { tabs, asked: () => asked, restore: () => void (source.open = real) };
}

const TWO = ["Community", "Pro"];
/** Over the two, where they are not the Vault's word now. */
const AWAY = "The Vault could not be reached";

/** What a person finds: the cards by their titles, the edition marked as theirs, the one thing to do first if there is one, what is wrong if anything is, and whether a code can be typed. */
const FOUND: Record<StateName, { cards: string[]; here?: "community" | "pro"; main?: string; note?: string; code?: true; again?: false }> = {
  community: { cards: TWO, here: "community", main: "Get Pro in the Vault", code: true },
  notOnSale: { cards: TWO, here: "community", main: "I have a license, connect it", code: true },
  communityNotListed: { cards: TWO, here: "community", main: "Get Pro in the Vault", code: true },
  noBuild: { cards: TWO, here: "community" },
  olderPro: { cards: TWO, here: "community" },
  updateFirst: { cards: TWO, here: "community", main: "Open Update" },
  container: { cards: TWO, here: "community", main: "Get Pro in the Vault" },
  homeApp: { cards: TWO, here: "community" },
  byHand: { cards: TWO, here: "community", main: "Get Pro in the Vault" },
  unreachable: { cards: [AWAY, ...TWO], here: "community", main: "Try again", again: false },
  unreachableNow: { cards: [AWAY, ...TWO], here: "community", main: "Try again", again: false },
  notOnSaleAndUnreachable: { cards: [AWAY, ...TWO], here: "community", main: "Try again", again: false },
  containerAndUnreachable: { cards: [AWAY, ...TWO], here: "community", main: "Try again", again: false },
  unreadable: { cards: [AWAY, ...TWO], here: "community", main: "I have a license, connect it", code: true, again: false },
  unreadableNow: { cards: [AWAY, ...TWO], here: "community", main: "I have a license, connect it", code: true, again: false },
  containerAndUnreadable: { cards: [AWAY, ...TWO], here: "community", again: false },
  connecting: { cards: ["Say yes at Nouverse"], main: "Open Nouverse", again: false },
  turnedDown: { cards: TWO, here: "community", main: "Get Pro in the Vault", note: "Nothing was connected", code: true },
  ranOut: { cards: TWO, here: "community", main: "Get Pro in the Vault", note: "Nothing was connected", code: true },
  downloading: { cards: ["Changing to Pro"], again: false },
  installing: { cards: ["Changing to Pro"], again: false },
  restarting: { cards: ["Changing to Pro"], again: false },
  didNotStart: { cards: ["Nouride did not change to Pro", ...TWO, "Your license"], here: "community", main: "Try again" },
  heldOnCommunity: { cards: [...TWO, "Your license"], here: "community", main: "Change to Pro" },
  heldAndOlder: { cards: [...TWO, "Your license"], here: "community" },
  heldAndContainer: { cards: [...TWO, "Your license"], here: "community" },
  heldAndUnreachable: { cards: [AWAY, ...TWO, "Your license"], here: "community", main: "Try again", again: false },
  didNotStartAndUnreachable: { cards: ["Nouride did not change to Pro", AWAY, ...TWO, "Your license"], here: "community", main: "Try again", again: false },
  didNotStartAndUnreadable: { cards: ["Nouride did not change to Pro", AWAY, ...TWO, "Your license"], here: "community", main: "Try again", again: false },
  refundedOnCommunity: { cards: TWO, here: "community", main: "Get Pro in the Vault", note: "This license was refunded on", code: true },
  movedOnCommunity: { cards: TWO, here: "community", main: "Get Pro in the Vault", note: "This license is on another machine now", code: true },
  movedAndOlder: { cards: TWO, here: "community", note: "This license is on another machine now" },
  movedAndContainer: { cards: TWO, here: "community", main: "Get Pro in the Vault", note: "This license is on another machine now" },
  unlicensedPro: { cards: TWO, here: "pro", main: "Get a license in the Vault", code: true },
  unlicensedAndNotOnSale: { cards: TWO, here: "pro", main: "I have a license, connect it", code: true },
  unlicensedAndUnreachable: { cards: [AWAY, ...TWO], here: "pro", main: "Try again", again: false },
  licensed: { cards: [...TWO, "Your license"], here: "pro" },
  licensedAndNotOnSale: { cards: [...TWO, "Your license"], here: "pro" },
  pending: { cards: [...TWO, "Your license"], here: "pro" },
  suspended: { cards: [...TWO, "Your license"], here: "pro", note: "Nouverse has suspended this license" },
  otherHardware: { cards: [...TWO, "Your license"], here: "pro", main: "Get a license in the Vault", note: "This license was set up on another machine", code: true },
  moved: { cards: TWO, here: "pro", main: "Get a license in the Vault", note: "This license is on another machine now", code: true },
  movedAndOff: { cards: TWO, here: "community", main: "Get Pro in the Vault", note: "This license is on another machine now, so Pro is off here", code: true },
  refundedAndOff: { cards: TWO, here: "community", main: "Get Pro in the Vault", note: "This license was refunded, so Pro is off here", code: true },
  revoked: { cards: [...TWO, "Your license"], here: "pro", main: "Get a license in the Vault", note: "Nouverse ended this license on", code: true },
  refundedAndUnreachable: { cards: [AWAY, ...TWO], here: "community", main: "Try again", note: "This license was refunded, so Pro is off here", again: false },
  licensedAndUnreachable: { cards: [AWAY, ...TWO, "Your license"], here: "pro", main: "Try again", again: false },
  licensedAndNotAsked: { cards: [...TWO, "Your license"], here: "pro" },
  box: { cards: ["Your license"] },
  hosted: { cards: ["Your license"] },
};

describe("what a person finds", () => {
  for (const [state, found] of Object.entries(FOUND) as [StateName, (typeof FOUND)[StateName]][]) {
    test(state, () =>
      page(state, (host) => {
        const here = [...host.querySelectorAll<HTMLElement>("main [data-edition]")].filter((one) => said(one).includes("You have this")).map((one) => one.dataset.edition);
        const note = said([...host.querySelectorAll('main [role="status"]')].find((one) => !one.closest("section")));
        expect({ cards: cards(host), here, mains: mains(host), code: code(host) !== null, again: button(host, "Check again") !== undefined }).toEqual({
          cards: found.cards,
          here: found.here ? [found.here] : [],
          mains: found.main ? [found.main] : [],
          code: found.code ?? false,
          again: found.again ?? true,
        });
        if (found.note) expect(note).toStartWith(found.note);
        else expect(note).toBe("");
      }));
  }

  test("which edition it is on is said under the title, and is Community while Pro is off", async () => {
    const under = async (state: StateName) => {
      let words = "";
      await page(state, (host) => void (words = said(host.querySelector("main header p"))));
      return words;
    };
    expect(await under("community")).toBe("You are on Community.");
    expect(await under("licensed")).toBe("You are on Pro.");
    expect(await under("movedAndOff")).toBe("You are on Community.");
    expect(await under("unreachable")).toBe("You are on Community.");
    // Neither, while it changes.
    expect(await under("downloading")).toBe("");
  });
});

describe("the two editions", () => {
  test("each says what the Vault says of it: what it is, what it brings, and what it costs", () =>
    page("community", (host) => {
      expect(benefits(host, "community")).toEqual(COMMUNITY.benefits);
      expect(benefits(host, "pro")).toEqual(["Everything in Community", ...PRO.benefits]);
      expect(said(card(host, "community"))).toContain("Free");
      expect(said(card(host, "community"))).toContain("Under the FSL-1.1 license");
      // The terms themselves, on a page of the manual that is there.
      const terms = new URL([...card(host, "community").querySelectorAll("a")].find((link) => said(link).includes("FSL"))!.href);
      expect(terms.href).toBe(`${DOCS_URL}/docs/reference/license/`);
      expect(existsSync(new URL(`../../site/src/content/docs/en${terms.pathname.replace(/\/$/, "")}.mdx`, import.meta.url))).toBe(true);
      expect(said(card(host, "community"))).toContain(COMMUNITY.description!);
      expect(said(card(host, "pro"))).toContain("500 NOU · $50 or Rp500.000Pay once, for one machine");
      expect(said(card(host, "pro"))).toContain(PRO.description!);
    }));

  test("what is changed in the Vault is on the page with nothing changed here", async () => {
    await drawnAs(withPro({ description: "For the whole house.", benefits: ["A door for everyone"], price: { credits: "1250000", was: "2000000", unit: "NOU" } }), (host) => {
      expect(benefits(host, "pro")).toEqual(["Everything in Community", "A door for everyone"]);
      expect(said(card(host, "pro"))).toContain("For the whole house.");
      expect(said(card(host, "pro"))).toContain("Before: 2,000,000 1,250,000 NOU · $125,000 or Rp1.250.000.000Pay once, for one machine");
      expect(said(card(host, "pro").querySelector("s"))).toBe("Before: 2,000,000");
    });
    await drawnAs(withPro({ price: null }), (host) => expect(said(card(host, "pro"))).toContain("FreeFor one machine"));
  });

  test("what a NOU costs is Nouverse's to say, beside the price and where NOU is explained, and the release's where it was never read", async () => {
    const costs = async (status: LicenseStatus, [dollars, rupiah]: [string, string], [ten, sepuluh]: [string, string]) =>
      drawnAs(status, async (host) => {
        expect(said(card(host, "pro"))).toContain(`500 NOU · ${dollars} or ${rupiah}Pay once`);
        press(host, "NOU");
        const explained = () => said(dom.document.querySelector("[role='dialog']") as unknown as Element);
        await eventually(() => explained().includes("What is NOU?"), 3_000, "what NOU is");
        expect(explained()).toContain(`10 NOU costsUS dollar${ten}Indonesian rupiah${sepuluh}`);
      });
    await costs(STATES.community, ["$50", "Rp500.000"], ["$1", "Rp10.000"]);
    await costs({ ...STATES.community, rate: { USD: "12", IDR: "1500" } }, ["$60", "Rp750.000"], ["$1.20", "Rp15.000"]);
    // Kept from before Nouverse went away, it is still the one there.
    await costs({ ...STATES.unreachableNow, rate: { USD: "12", IDR: "1500" } }, ["$60", "Rp750.000"], ["$1.20", "Rp15.000"]);
    await costs({ ...STATES.community, rate: null }, [dollarsBy("500"), rupiahBy("500")], [dollarsBy("10"), rupiahBy("10")]);
  });

  test("its picture is asked of this Nouride, by the name the Vault's has now, and one that does not come leaves no hole", () =>
    page("community", async (host) => {
      expect(drawnAt(host)).toEqual([
        [`/api/control/license/picture/community?v=${COMMUNITY.picture!.v}`, COMMUNITY.picture!.alt],
        [`/api/control/license/picture/pro?v=${PRO.picture!.v}`, PRO.picture!.alt],
      ]);
      pictures(host)[1]!.dispatchEvent(new dom.Event("error") as unknown as Event);
      await eventually(() => pictures(host).length === 1, 3_000, "the picture that did not come, gone");
      expect(cards(host)).toEqual(TWO);
    }));

  test("a Pro the Vault does not have on sale is there by name, and says so; a Community it does not list is whole all the same", async () => {
    await page("communityNotListed", (host) => {
      expect(benefits(host, "community")).toEqual(CARRIED.community.benefits);
      expect(said(card(host, "community"))).toStartWith(`Community You have thisFreeUnder the FSL-1.1 license${CARRIED.community.description}`);
    });
    await page("notOnSale", (host) => {
      expect(said(card(host, "pro"))).toBe("ProPro is not on sale just now.I have a license, connect it");
      expect(button(host, "Get Pro in the Vault")).toBeUndefined();
    });
    await page("licensedAndNotOnSale", (host) => expect(said(card(host, "pro"))).toBe("Pro You have thisPro is not on sale just now."));
  });
});

describe("without the Vault", () => {
  const readOn = new Date(READ_AT).toLocaleDateString(undefined, { dateStyle: "long" });
  const nou = (host: HTMLElement) => host.querySelector("main button[aria-haspopup='dialog']");

  test("on a Nouride that never read it the two are whole, in the release's words and pictures, with the way to the price in its place", async () => {
    for (const state of ["unreachable", "unreadable"] as const) {
      await page(state, (host) => {
        expect(benefits(host, "community")).toEqual(CARRIED.community.benefits);
        expect(benefits(host, "pro")).toEqual(["Everything in Community", ...CARRIED.pro.benefits]);
        expect(said(card(host, "community"))).toContain(`FreeUnder the FSL-1.1 license${CARRIED.community.description}`);
        expect(said(card(host, "pro"))).toContain(`See the price in the Vault Pay once, for one machine${CARRIED.pro.description}`);
        // Each its own, of the files the release brings.
        expect(drawnAt(host)).toEqual((["community", "pro"] as const).map((which) => [expect.stringMatching(new RegExp(`/${which}\\.webp$`)) as string, CARRIED[which].picture.alt]));
        const price = link(host, "See the price in the Vault")!;
        expect([price.href, price.target, price.rel]).toEqual([CARRIED.pro.url, "_blank", "noreferrer"]);
        // The release has no price, so none is said, nor what one is in.
        expect(text(host)).not.toMatch(/NOU|\$|Rp\d/);
        expect(nou(host)).toBeNull();
      });
    }
  });

  test("on one that has, they are as it last gave them, with their pictures from here and the day the price was read", async () => {
    for (const state of ["unreachableNow", "unreadableNow", "licensedAndUnreachable"] as const) {
      await page(state, (host) => {
        expect(benefits(host, "pro")).toEqual(["Everything in Community", ...PRO.benefits]);
        expect(said(card(host, "pro"))).toContain(`500 NOU · $50 or Rp500.000Pay once, for one machine. Price read on ${readOn}.${PRO.description}`);
        expect(drawnAt(host).map(([src]) => src)).toEqual([`/api/control/license/picture/community?v=${COMMUNITY.picture!.v}`, `/api/control/license/picture/pro?v=${PRO.picture!.v}`]);
        expect(nou(host)).not.toBeNull();
        expect(link(host, "See the price in the Vault")).toBeUndefined();
      });
    }
    await page("notOnSaleAndUnreachable", (host) => expect(said(card(host, "pro"))).toBe(`ProPro was not on sale on ${readOn}, when the Vault was last read.`));
  });

  test("nothing is sold by a price that is not the Vault's own now, and nothing is connected while Nouverse is away", async () => {
    for (const state of ["unreachableNow", "containerAndUnreachable", "unlicensedAndUnreachable", "unreadableNow", "containerAndUnreadable"] as const) {
      await page(state, (host) => {
        const doors = ["Get Pro in the Vault", "Get a license in the Vault", "I have a license, connect it"].filter((words) => button(host, words) ?? link(host, words));
        expect({ state, doors }).toEqual({ state, doors: state === "unreadableNow" ? ["I have a license, connect it"] : [] });
      });
    }
    // How a container is moved is in the docs, whether or not Nouverse is there.
    await page("containerAndUnreachable", (host) => expect(link(host, "How to move it")).toBeDefined());
  });

  test("how often a license can move is the Vault's to say now: it is left out until it does", async () => {
    await page("licensedAndUnreachable", (host) => expect(text(host)).toContain("You can move it in your Nouverse Library. This Nouride then goes back"));
  });

  test("Try again asks it once more, and the page is then in its words", () =>
    page("unreachable", async (host) => {
      answer({ "/license": ok(STATES.community) });
      press(host, "Try again");
      await drawn(host, "500 NOU · $50 or Rp500.000");
      expect(cards(host)).toEqual(TWO);
      expect(mains(host)).toEqual(["Get Pro in the Vault"]);
    }));
});

describe("Pro, where it cannot be had from here", () => {
  test("no Pro is made for this machine: said, and nothing to buy", () =>
    page("noBuild", (host) => {
      expect(said(card(host, "pro"))).toEndWith("Pro is not available for this machine yet.");
      expect(pressable(host)).toEqual(["NOU"]);
    }));

  test("an older Pro than this, and one that needs an update first, each say what to wait for or do", async () => {
    await page("olderPro", (host) => {
      expect(text(host)).toContain("Pro for this version is not out yet.");
      expect(pressable(host)).toEqual(["NOU"]);
    });
    await page("updateFirst", (host) => {
      expect(text(host)).toContain("Update Nouride first to get Pro.");
      expect(link(host, "Open Update")!.getAttribute("href")).toBe("/dashboard/update");
    });
  });

  test("in a container it is moved to the machine once, by whoever runs it: the way is in the docs, and never another image", () =>
    page("container", (host) => {
      expect(text(host)).toContain("Pro does not run in a container. You need to move Nouride out of it first.");
      // Nothing is taken here, so what is pressed is its page in the Vault and not a request for this machine.
      const buy = link(host, "Get Pro in the Vault")!;
      expect([buy.getAttribute("href"), buy.target, buy.rel]).toEqual([PRO.url, "_blank", "noreferrer"]);
      expect(link(host, "How to move it")!.href).toBe("https://nouride.com/docs/deployment/docker/#moving-to-pro");
      expect(said(card(host, "pro"))).not.toMatch(/image|pull|compose/i);
    }));

  test("where Nouride cannot put it in place itself, the Library's command does, and the Library is a press away", () =>
    page("byHand", (host) => {
      expect(text(host)).toContain("Pro is installed with one command here. You will find it in your Library.");
      expect(link(host, "Open your Library")!.href).toBe(STATES.byHand.libraryUrl);
    }));

  test("inside Nouride Home Pro is not to be had yet, and is not sold as if it were", () =>
    page("homeApp", (host) => {
      expect(text(host)).toContain("Pro is not available in Nouride Home yet.");
      expect(pressable(host)).toEqual(["NOU"]);
    }));

  test("a license that is here already is not sold again on a machine Pro is put on by hand", () =>
    page("heldAndContainer", (host) => {
      expect(link(host, "Get Pro in the Vault")).toBeUndefined();
      expect(link(host, "How to move it")).toBeDefined();
    }));
});

describe("getting Pro, and connecting a license there is", () => {
  const { userCode, link: about, url } = STATES.connecting.connect!;
  const buyUrl = STATES.connecting.connect!.buyUrl!;
  /** A press on Community that ends with Nouverse waited for. */
  const pressed = async (words: string, look: (host: HTMLElement, tabs: ReturnType<typeof browserTabs>) => Promise<void> | void, over: Partial<LicenseStatus> = {}, refuses = false) => {
    const browser = browserTabs(refuses);
    const { posts, restore } = recordPosts({ "/license/connect": ok({ ...STATES.connecting, ...over }) });
    try {
      await page("community", async (host) => {
        press(host, words);
        // Before anything came back: a browser lets no tab be opened later.
        expect(browser.asked()).toBe(1);
        await drawn(host, "Say yes at Nouverse");
        await look(host, browser);
      });
    } finally {
      restore();
      browser.restore();
    }
    expect(posts.filter(({ path }) => path.startsWith("/license")).map(({ path }) => path)).toEqual(["/license/connect"]);
  };

  test("Get Pro opens it in the Vault with this machine's request, and the page waits with the code to compare", () =>
    pressed("Get Pro in the Vault", (host, { tabs }) => {
      expect(tabs.map(({ location, opener, closed }) => ({ at: location.href, opener, closed }))).toEqual([{ at: buyUrl, opener: null, closed: false }]);
      expect(text(host)).toContain(userCode);
      expect(text(host)).toContain("The Vault opened in a new tab. Once you have bought it, check that it shows this same code, and press yes.");
      const back = link(host, "Open the Vault")!;
      expect([back.href, back.target, back.rel]).toEqual([buyUrl, "_blank", "noreferrer"]);
    }));

  test("connecting one opens Nouverse on this machine's own page, with nothing to type; the code is typed on another device alone", () =>
    pressed("I have a license, connect it", (host, { tabs }) => {
      expect(tabs.map(({ location, opener }) => ({ at: location.href, opener }))).toEqual([{ at: about, opener: null }]);
      expect(text(host)).toContain("It opened in a new tab. Sign in there, check that it shows this same code, and press yes.");
      expect(link(host, "Open Nouverse")!.href).toBe(about);
      expect(text(host)).toContain(`To use your phone instead, open ${url.replace("https://", "")} there and type the code.`);
      // Nothing to buy or to type while this is waited for.
      expect(cards(host)).toEqual(["Say yes at Nouverse"]);
      expect(host.querySelector("main form")).toBeNull();
    }));

  test("a browser that opens no tab: the page says to open it, and the button goes to the same place", async () => {
    await pressed("I have a license, connect it", (host) => expect(text(host)).toContain("Open Nouverse and sign in, check that it shows this same code, and press yes."), {}, true);
    await pressed(
      "Get Pro in the Vault",
      (host) => {
        expect(text(host)).toContain("Open the Vault and buy it there. Then check that it shows this same code, and press yes.");
        expect(link(host, "Open the Vault")!.href).toBe(buyUrl);
      },
      {},
      true,
    );
  });

  test("Pro taken off the shelf since the page was drawn: its page about this machine says so, and no empty tab is left", () =>
    pressed(
      "Get Pro in the Vault",
      (host, { tabs }) => {
        expect(tabs.map(({ location }) => location.href)).toEqual([about]);
        expect(text(host)).toContain("It opened in a new tab.");
        expect(link(host, "Open Nouverse")!.href).toBe(about);
      },
      { connect: { ...STATES.connecting.connect!, buyUrl: null } },
    ));

  test("Nouverse did not answer: the tab is closed, why is said under the button, and the page is as it was", async () => {
    const browser = browserTabs();
    const { restore } = recordPosts({ "/license/connect": { status: 424, body: { error: "fetch failed", plain: "Nouverse could not be reached. Check this machine's internet connection, and try again." } } });
    try {
      await page("community", async (host) => {
        press(host, "Get Pro in the Vault");
        await drawn(host, "Nouverse could not be reached. Check this machine's internet connection, and try again.");
        expect(browser.tabs.map(({ closed, location }) => ({ closed, at: location.href }))).toEqual([{ closed: true, at: "about:blank" }]);
        expect(card(host, "pro").querySelector('[role="alert"]')).not.toBeNull();
        expect(cards(host)).toEqual(TWO);
        await enabled(host, "Get Pro in the Vault");
      });
    } finally {
      restore();
      browser.restore();
    }
  });

  test("one that waits already, begun before this page was opened, is not said to have opened a tab", () =>
    page("connecting", (host) => {
      expect(text(host)).toContain("Open Nouverse and sign in, check that it shows this same code, and press yes.");
      expect(link(host, "Open Nouverse")!.href).toBe(about);
    }));

  test("Stop takes it back, and the page is as it was before", async () => {
    const asked: string[] = [];
    const stub = globalThis.fetch;
    globalThis.fetch = ((input: unknown, init?: RequestInit) => {
      if (init?.method === "DELETE") {
        asked.push(new URL(String(input), "http://localhost").pathname);
        return Promise.resolve(new Response(JSON.stringify(STATES.community), { status: 200, headers: { "content-type": "application/json" } }));
      }
      return (stub as typeof fetch)(input as RequestInfo, init);
    }) as typeof fetch;
    try {
      await page("connecting", async (host) => {
        press(host, "Stop");
        await eventually(() => cards(host).length === 2, 3_000, "the two editions again");
        expect(cards(host)).toEqual(TWO);
      });
    } finally {
      globalThis.fetch = stub;
    }
    expect(asked).toEqual(["/api/control/license/connect"]);
  });

  test("turned down, or not made in time, is said over the two, which are there to try again with", async () => {
    await page("turnedDown", (host) => expect(text(host)).toContain("The connection was turned down at Nouverse. Nothing changed here."));
    await page("ranOut", (host) => expect(text(host)).toContain("The connection was not made in time. Nothing changed here, and you can start again."));
  });
});

describe("taking one with a code", () => {
  test("it is folded away; what was typed is sent without the blanks around it, and the page is then what the daemon answered", async () => {
    const { posts, restore } = recordPosts({ "/license/code": ok(STATES.downloading) });
    try {
      await page("community", async (host) => {
        expect(code(host).closest("details")!.open).toBe(false);
        expect(said(host.querySelector(`main label[for="${code(host).id}"]`))).toBe("Get it in your Nouverse Library. It works once.");
        expect(button(host, "Use it")!.disabled).toBe(true);
        type(code(host), "  abcd-1234  ");
        await enabled(host, "Use it");
        press(host, "Use it");
        await drawn(host, "Changing to Pro");
      });
    } finally {
      restore();
    }
    expect(posts.filter(({ path }) => path.startsWith("/license"))).toEqual([{ path: "/license/code", body: { code: "abcd-1234" } }]);
  });

  test("a refusal is said in words beside it, and what was typed stays to be put right", async () => {
    const { restore } = recordPosts({ "/license/code": { status: 409, body: { error: "ON_MACHINE", plain: "This license is on another machine. Move it in your Nouverse Library first." } } });
    try {
      await page("community", async (host) => {
        type(code(host), "abcd-1234");
        await enabled(host, "Use it");
        press(host, "Use it");
        await drawn(host, "This license is on another machine. Move it in your Nouverse Library first.");
        expect(host.querySelector('main details [role="alert"]')).not.toBeNull();
        expect(code(host).value).toBe("abcd-1234");
        expect(cards(host)).toEqual(TWO);
      });
    } finally {
      restore();
    }
  });
});

describe("Community becoming Pro", () => {
  test("the page follows it by itself, a step at a time, and then its restart is every page's", () =>
    page("downloading", async (host) => {
      const now = () => said(host.querySelector('main [role="status"]'));
      const done = () => Number(host.querySelector('main [role="progressbar"]')!.getAttribute("aria-valuenow"));
      expect(now()).toBe("Downloading Pro, 42%");
      expect(text(host)).toContain("It restarts once, when nothing is running. Everything on it stays as it is.");
      const bar = [done()];
      answer({ "/license": ok({ ...STATES.downloading, change: { step: "downloading", percent: 99 } } satisfies LicenseStatus) });
      await eventually(() => now() === "Downloading Pro, 99%", 3_000, "the download's end");
      bar.push(done());
      answer({ "/license": ok(STATES.installing) });
      await eventually(() => now() === "Checking it, and putting it in place", 3_000, "the second step");
      bar.push(done());
      answer({ "/license": ok(STATES.restarting) });
      await eventually(() => now() === "Restarting, once nothing is running", 3_000, "the third step");
      // The bar only ever goes on, and is not full before Pro runs.
      bar.push(done());
      expect(bar.every((share, at) => at === 0 || share > bar[at - 1]!)).toBe(true);
      expect(done()).toBeLessThan(100);
      const strip = () => [...host.querySelectorAll('[role="status"]')].find((one) => one.textContent?.includes("Restart asked. Nouride finishes what is running first."));
      await eventually(() => strip() !== undefined, 3_000, "the strip over every page");
      expect(strip()!.querySelector("[title]")!.getAttribute("title")).toBe("Nouride changes to Pro with this restart.");
    }), 15_000);

  test("a download that has not said how big it is claims no share of it", () =>
    drawnAs({ ...STATES.downloading, change: { step: "downloading", percent: null } }, (host) => {
      expect(said(host.querySelector('main [role="status"]'))).toBe("Downloading Pro");
      expect(host.querySelector('main [role="progressbar"]')!.getAttribute("aria-valuenow")).toBe("0");
    }));

  test("a Pro that did not start: what happened, the build's own words under Details, and one more try", async () => {
    const { posts, restore } = recordPosts({ "/license/upgrade": ok(STATES.downloading) });
    try {
      await page("didNotStart", async (host) => {
        expect(text(host)).toContain("Pro was put in place and did not start, so Nouride went back to Community by itself. Everything on it is as it was. If it stops here again, write to contact@nouverse.tech.");
        expect(host.querySelector("main details")!.textContent).toContain("the Pro build did not come up on this machine");
        expect(host.querySelector<HTMLDetailsElement>("main details")!.open).toBe(false);
        press(host, "Try again");
        await drawn(host, "Changing to Pro");
      });
    } finally {
      restore();
    }
    expect(posts.filter(({ path }) => path.startsWith("/license")).map(({ path }) => path)).toEqual(["/license/upgrade"]);
  });

  test("a license on Community and nothing under way: Change to Pro goes on, and a refusal is said under it", async () => {
    const { restore } = recordPosts({ "/license/upgrade": { status: 409, body: { error: "busy", plain: "Something else is being installed just now." } } });
    try {
      await page("heldOnCommunity", async (host) => {
        expect(said(card(host, "pro"))).toContain("Everything on this Nouride stays as it is, and it restarts once, when nothing is running.");
        press(host, "Change to Pro");
        await drawn(host, "Something else is being installed just now.");
        expect(card(host, "pro").querySelector('[role="alert"]')).not.toBeNull();
      });
    } finally {
      restore();
    }
  });
});

describe("the license there is", () => {
  const rows = (host: HTMLElement) => {
    const values = [...host.querySelectorAll("main dl dd")].map(said);
    return Object.fromEntries([...host.querySelectorAll("main dl dt")].map((name, at) => [said(name), values[at]]));
  };

  test("a server's: whose it is, this machine, and where it is moved, with its updates to switch on or off", async () => {
    const { posts, restore } = recordPosts({ "/appliance/updates": ok({}) });
    try {
      await page("licensed", async (host) => {
        expect(rows(host)).toMatchObject({ "Licensed to": "Ana Wijaya · ana@example.com", "This machine": "attic", License: "NRD-SERV-TEST-0002" });
        const move = link(host, "Move to another machine")!;
        expect([move.href, move.target]).toEqual([STATES.licensed.license!.libraryUrl, "_blank"]);
        // The limit is the one the Vault has now.
        expect(text(host)).toContain("You can move it in your Nouverse Library, up to 3 times in 3 months. This Nouride then goes back to one account, and keeps everything on it.");
        const updates = () => host.querySelector<HTMLInputElement>('main input[type="checkbox"]')!;
        expect(updates().checked).toBe(true);
        answer({ "/license": ok({ ...STATES.licensed, license: { ...STATES.licensed.license!, automaticUpdates: false } } satisfies LicenseStatus) });
        updates().click();
        await eventually(() => updates().checked === false && !updates().disabled, 3_000, "the switch, off");
      });
    } finally {
      restore();
    }
    expect(posts.filter(({ path }) => path === "/appliance/updates")).toEqual([{ path: "/appliance/updates", body: { automatic: false } }]);
  });

  test("on Community the updates are not the license's, and moving it takes nothing from this machine", () =>
    page("heldOnCommunity", (host) => {
      expect(host.querySelector('main input[type="checkbox"]')).toBeNull();
      expect(text(host)).toContain("up to 3 times in 3 months.");
      expect(text(host)).not.toContain("goes back to one account");
      expect(link(host, "Move to another machine")).toBeDefined();
    }));

  test("a Box's came with it, and a Nouride that Nouverse runs has none of its own: whose each is, and nothing to buy, take or move", async () => {
    await page("box", (host) => {
      expect(rows(host)).toMatchObject({ "Licensed to": "Ana Wijaya · ana@example.com", License: "NRD-BOX-TEST-0001" });
      expect(link(host, "Open My Box")!.getAttribute("href")).toBe("/dashboard/box");
      expect(link(host, "Move to another machine")).toBeUndefined();
      expect(host.querySelector('main input[type="checkbox"]')).toBeNull();
    });
    await page("hosted", (host) => {
      expect(rows(host)).toEqual({ "Licensed to": "ana@example.com" });
      expect(text(host)).toContain("Nouverse runs this Nouride for you and keeps it up to date.");
      expect(host.querySelectorAll("main section a, main section button, main section input")).toHaveLength(0);
    });
  });

  test("one that is over, or held back, says why and where to write; it is not moved, and its updates have no switch", async () => {
    for (const [state, words] of [["revoked", "If that looks wrong, write to contact@nouverse.tech."], ["suspended", "To have that lifted, write to contact@nouverse.tech."]] as const) {
      await page(state, (host) => {
        expect(text(host)).toContain(words);
        expect(link(host, "contact@nouverse.tech")!.getAttribute("href")).toBe("mailto:contact@nouverse.tech");
        // Its number is what they will be asked for.
        expect(rows(host)).toMatchObject({ License: "NRD-SERV-TEST-0002" });
        expect({ state, moves: link(host, "Move to another machine") !== undefined, updates: host.querySelector('main input[type="checkbox"]') !== null }).toEqual({ state, moves: false, updates: false });
      });
    }
  });

  test("Pro switched off says who still signs in, and offers to buy one or to connect one", () =>
    page("movedAndOff", (host) => {
      expect(text(host)).toContain("Only your admin account can sign in. The other accounts and their chats are kept, and come back with a license.");
      expect(button(host, "Get Pro in the Vault")).toBeDefined();
      expect(button(host, "I have a license, connect it")).toBeDefined();
    }));

  test("a Pro with none has everything it does, and is told what one brings", async () => {
    await page("unlicensedPro", (host) => expect(said(card(host, "pro"))).toContain("This Nouride has no license. Everything on it works, and a license is what brings it Pro updates."));
    // One that is over has that in its note, and the card does not say it twice.
    await page("revoked", (host) => expect(said(card(host, "pro"))).not.toContain("This Nouride has no license."));
  });

  test("not asked about just now, it is shown as it was known, wherever the Vault itself answered", async () => {
    for (const state of ["licensedAndNotAsked", "licensedAndUnreachable"] as const) {
      await page(state, (host) => {
        expect(text(host)).toContain("Nouverse could not be reached just now, so this is what was known before.");
        expect(rows(host)).toMatchObject({ License: "NRD-SERV-TEST-0002" });
      });
    }
    await page("licensed", (host) => expect(text(host)).not.toContain("could not be reached"));
    // Whether anything is on sale is the Vault's word, and nobody has it then.
    for (const state of ["unlicensedAndUnreachable", "refundedAndUnreachable", "unreachable"] as const) await page(state, (host) => expect(text(host)).not.toContain("on sale"));
  });
});

describe("the ways to it", () => {
  const UPDATE = RESPONSES["/update"] as { check: Record<string, unknown> } & Record<string, unknown>;
  const update = (check: Record<string, unknown>) => answer({ "/update": ok({ ...UPDATE, install: { ...(UPDATE.install as object), edition: "pro" }, check: { ...UPDATE.check, ...check } }) });

  test("from Update, where a license that is over or held back is why none comes: said, with no word of being up to date", async () => {
    update({ latest: "0.7.9", newer: false, plan: undefined, refused: "its license was refunded" });
    await renderPage("/update", async (host) => {
      await drawn(host, "No updates come to this Nouride: its license was refunded. Everything on it goes on as it is.");
      expect([...host.querySelectorAll("main .badge")].map((badge) => badge.textContent?.trim())).toContain("No updates");
      expect(text(host)).not.toContain("Up to date");
      expect(link(host, "Open License")!.getAttribute("href")).toBe("/dashboard/license");
    });
  });

  test("from Update, where a Pro has none: the new version is said to come with one, not to be put in by hand", async () => {
    update({ plan: { can: false, from: "0.7.9", to: "v0.7.10", reason: "it has no license, and pro builds go only to an install that has one", instead: ["or by hand:", "sh install.sh"], waitsFor: "license" } });
    await renderPage("/update", async (host) => {
      await drawn(host, "v0.7.10 comes with a license");
      expect(mains(host)).toEqual(["Open License"]);
      expect(link(host, "Open License")!.getAttribute("href")).toBe("/dashboard/license");
      expect(text(host)).not.toContain("install.sh");
    });
  });

  test("and none where Nouverse runs it: the new version is Nouverse's to put on it", async () => {
    update({ plan: { can: false, from: "0.7.9", to: "v0.7.10", reason: "Nouverse runs this Nouride, and updates it", instead: ["nothing here: the new version comes by itself"], waitsFor: "nouverse" } });
    await renderPage("/update", async (host) => {
      await drawn(host, "v0.7.10 comes from Nouverse");
      expect(text(host)).toContain("There is nothing to do here.");
      expect(link(host, "Open License")).toBeUndefined();
      expect(text(host)).not.toContain("Whoever runs this server");
    });
  });

  test("from Users, on Community, where more than one account is what Pro adds; on Pro nothing is offered", async () => {
    const users = [{ id: "u1", username: "tester", role: "admin", createdAt: 0, mustChangePassword: false }];
    answer({ "/users": ok({ multiUser: false, users }) });
    await renderPage("/users", async (host) => {
      await drawn(host, "More than one account, each with a role of its own, comes with Pro.");
      expect(link(host, "See what Pro adds")!.getAttribute("href")).toBe("/dashboard/license");
    });
    answer({ "/users": ok({ multiUser: true, users }) });
    await renderPage("/users", async (host) => {
      await drawn(host, "tester");
      expect(link(host, "See what Pro adds")).toBeUndefined();
    });
  });
});

describe("asking Nouverse", () => {
  /** How often the page asked for the license and for the updates. */
  function counted() {
    const asked = { "/api/control/license": 0, "/api/control/update": 0 };
    const stub = globalThis.fetch;
    globalThis.fetch = ((input: unknown, init?: RequestInit) => {
      const path = new URL(String(input), "http://localhost").pathname;
      if (path in asked) asked[path as keyof typeof asked] += 1;
      return (stub as typeof fetch)(input as RequestInfo, init);
    }) as typeof fetch;
    return { asked, uncounted: () => void (globalThis.fetch = stub) };
  }

  /** What the page asked of `/license`, and with what. */
  async function asked(state: StateName, words: string): Promise<string[]> {
    const urls: string[] = [];
    const stub = globalThis.fetch;
    globalThis.fetch = ((input: unknown, init?: RequestInit) => {
      const url = new URL(String(input), "http://localhost");
      if (url.pathname === "/api/control/license") urls.push(url.search);
      return (stub as typeof fetch)(input as RequestInfo, init);
    }) as typeof fetch;
    try {
      await page(state, async (host) => {
        answer({ "/license": ok(STATES.licensed) });
        press(host, words);
        await drawn(host, "Your license");
      });
    } finally {
      globalThis.fetch = stub;
    }
    return urls;
  }

  test("opening the page asks for what is known, and a press asks Nouverse again", async () => {
    expect(await asked("community", "Check again")).toEqual(["", "?force=1"]);
    expect(await asked("unreachable", "Try again")).toEqual(["", "?force=1"]);
  });

  test("which updates come is asked again once the license changed, and not at every look", async () => {
    const { asked, uncounted } = counted();
    const { restore } = recordPosts({ "/license/code": ok(STATES.pending) });
    const checks = () => asked["/api/control/update"];
    /** A press that asks Nouverse again, and the page as it is after the answer. */
    const again = async (host: HTMLElement, state: StateName, words: string) => {
      const before = asked["/api/control/license"];
      answer({ "/license": ok(STATES[state]) });
      press(host, "Check again");
      await eventually(() => asked["/api/control/license"] > before, 3_000, "the license to be asked about");
      await drawn(host, words);
      await enabled(host, "Check again");
    };
    try {
      await page("unlicensedPro", async (host) => {
        await eventually(() => checks() === 1, 3_000, "the check of a page load");
        await again(host, "unlicensedPro", "This Nouride has no license.");
        expect(checks()).toBe(1);
        type(code(host), "abcd-1234");
        await enabled(host, "Use it");
        press(host, "Use it");
        await eventually(() => checks() === 2, 3_000, "a check for the license that was taken");
        await again(host, "licensed", "Move to another machine");
        await eventually(() => checks() === 3, 3_000, "a check once Nouverse has confirmed it");
        await again(host, "licensed", "Move to another machine");
        expect(checks()).toBe(3);
        await again(host, "refundedAndOff", "This license was refunded");
        await eventually(() => checks() === 4, 3_000, "a check once it was refunded");
      });
    } finally {
      restore();
      uncounted();
    }
  });

  test("and at the first look where they are not what this license brings: it changed with no page open on it", async () => {
    const UPDATE = RESPONSES["/update"] as { check: Record<string, unknown> } & Record<string, unknown>;
    const NONE = { newer: false, plan: undefined };
    const answered = { offered: {}, refused: { ...NONE, refused: "its license is suspended" }, unlicensed: { plan: { can: false, from: "0.7.9", to: "v0.7.10", reason: "it has no license", instead: [], waitsFor: "license" } } };
    const first: [StateName, keyof typeof answered, number][] = [
      ["suspended", "offered", 2],
      ["refundedAndOff", "offered", 2],
      ["licensed", "refused", 2],
      ["licensed", "unlicensed", 2],
      // They go together, or have nothing to do with each other: the one check of a page load stands.
      ["suspended", "refused", 1],
      ["licensed", "offered", 1],
      ["unlicensedPro", "unlicensed", 1],
      ["community", "offered", 1],
    ];
    for (const [state, updates, checks] of first) {
      answer({ "/update": ok({ ...UPDATE, check: { ...UPDATE.check, ...answered[updates] } }) });
      const { asked, uncounted } = counted();
      try {
        // Update first, as the tab has it from its load; then License, by its tab.
        await renderPage("/update", async (host) => {
          await eventually(() => asked["/api/control/update"] === 1, 3_000, "the check of a page load");
          answer({ "/license": ok(STATES[state]) });
          link(host, "License")!.click();
          await eventually(() => asked["/api/control/license"] === 1, 3_000, "the license to be asked about");
          await enabled(host, "Check again");
          await eventually(() => asked["/api/control/update"] >= checks, 3_000, `${state}, with updates ${updates}: ${checks} checks`);
          expect({ state, updates, checks: asked["/api/control/update"] }).toEqual({ state, updates, checks });
        });
      } finally {
        uncounted();
      }
    }
  });

  test("the daemon's refusal is said, with nothing drawn that it did not answer", async () => {
    answer({ "/license": { status: 501, body: { error: "no license service", plain: "This Nouride cannot take a license from here." } } });
    await renderPage("/license", async (host) => {
      await drawn(host, "This Nouride cannot take a license from here.");
      expect(cards(host)).toEqual([]);
      expect(button(host, "Check again")).toBeUndefined();
    });
  });

  test("someone who is not an admin is told it is an admin's, and nothing is asked", async () => {
    const me = WIRE["/auth/me"] as { user: Record<string, unknown> } & Record<string, unknown>;
    answer({ "/auth/me": ok({ ...me, role: "operator", user: { ...me.user, role: "operator" } }), "/license": ok(STATES.licensed) });
    const urls: string[] = [];
    const stub = globalThis.fetch;
    globalThis.fetch = ((input: unknown, init?: RequestInit) => {
      urls.push(String(input));
      return (stub as typeof fetch)(input as RequestInfo, init);
    }) as typeof fetch;
    try {
      await renderPage("/license", async (host) => {
        await drawn(host, "For an admin");
        expect(text(host)).not.toContain("Ana Wijaya");
      });
    } finally {
      globalThis.fetch = stub;
    }
    expect(urls.length).toBeGreaterThan(0);
    expect(urls.filter((url) => url.includes("/license"))).toEqual([]);
  });
});
