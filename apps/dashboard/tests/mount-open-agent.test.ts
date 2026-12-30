/**
 * An agent's Access page, mounted: who can write to it is one card of four answers, and open to everyone is the fourth.
 *
 * Each case is a way the card would let an agent be opened that should not be, or say something else than what
 * opening means: the answer offered to the main agent or one on a coding tool, numbers filled in for the admin, an
 * agent with notes opened with no second yes, an operator offered the answers, an agent opened by a press alone, or an
 * open agent with no way to close it.
 * In a file of its own over the shared harness (`mount-harness.ts`).
 */

import { describe, expect, test } from "bun:test";
import type { AgentOpen, AgentSummary, PublicConversation } from "@nouride/wire";
import { answersFrom, limitTyped, OPEN_MEANS } from "../src/modules/agents/components/OpenToEveryone.tsx";
import { reachedOn, todaySaid } from "../src/commons/lib/open-agent.ts";
import { writerName } from "../src/modules/access/people-who-wrote.tsx";
import { answer, buttons, enabled, press, recordPosts, renderPage, type, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const ok = (body: unknown) => ({ status: 200, body });
const STATUS = WIRE["/status"] as { agents: AgentSummary[] };
const ME = WIRE["/auth/me"] as { role: string; user: { role: string } };
const CAN: AgentOpen = { never: null, notes: false, connections: ["telegram:nora", "whatsapp:shop"], limits: null };
/** Nora beside the install's first agent, with what her page is told of being open. */
const withNora = (open: AgentOpen, access: AgentSummary["access"] = "follow") => ({
  "/status": ok({ ...STATUS, orchestrator: "nouva", agents: [STATUS.agents[0]!, { ...STATUS.agents[0]!, id: "nora", displayName: "Nora", access, open }] }),
  // Nobody has written to it, unless a test says who did.
  "/agents/nora/public": ok({ conversations: [], total: 0 }),
});
const card = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>("section")].find((one) => one.querySelector("h2, h3")?.textContent?.trim() === "Who can write to this agent") ?? host;
const drawn = (host: HTMLElement) => eventually(() => host.querySelector('[data-access-answer="open"]') !== null, 3_000, "the card");
/** One of the four answers: its radio, and what the card shows of each as `label: chosen|not, disabled|free`. */
const answerOf = (host: HTMLElement, value: string) => host.querySelector<HTMLInputElement>(`[data-access-answer="${value}"] input`)!;
const answers = (host: HTMLElement) =>
  [...host.querySelectorAll<HTMLElement>("[data-access-answer]")].map((one) => {
    const radio = one.querySelector<HTMLInputElement>("input")!;
    return `${one.querySelector("span span")?.textContent?.trim()}: ${radio.checked ? "chosen" : "not"}, ${radio.disabled ? "disabled" : "free"}`;
  });
/** The fourth answer picked: its form is under the answers. */
const pickOpen = async (host: HTMLElement) => {
  answerOf(host, "open").click();
  await eventually(() => host.querySelector("[data-open-form]") !== null, 2_000, "the form");
};
const field = (host: HTMLElement, label: string) => [...host.querySelectorAll("label")].find((one) => one.textContent?.includes(label))!.querySelector<HTMLInputElement | HTMLTextAreaElement>("input, textarea")!;

describe("the words", () => {
  test("where strangers would reach it, by the app's name; and nowhere, said as what to do first", () => {
    expect(reachedOn(["telegram:nora", "whatsapp:shop"])).toBe("Anyone who finds it can write to it on Telegram (nora), WhatsApp (shop), with no code for you to approve.");
    expect(reachedOn([])).toBe("It has no connection of its own yet, so nobody can reach it. Give it one on its Connections tab first.");
  });

  test("what it would answer strangers from under Knowledge, by name; nothing yet said as such; a daemon that does not say, not said", () => {
    expect(answersFrom(["Shop"])).toBe("It answers strangers from this collection under Knowledge, opened to everyone: Shop.");
    expect(answersFrom(["Shop", "Menu"])).toBe("It answers strangers from these collections under Knowledge, opened to everyone: Shop, Menu.");
    expect(answersFrom([])).toBe("Nothing under Knowledge is opened to everyone for it yet, so it answers from its persona files and its notes alone.");
    expect(answersFrom(undefined)).toBeNull();
  });

  test("a limit is a whole number of 1 or more: nothing typed, a zero, a fraction or a word is none", () => {
    expect(["200000", " 30 ", "1"].map(limitTyped)).toEqual([200_000, 30, 1]);
    expect(["", "  ", "0", "-5", "1.5", "many"].map(limitTyped)).toEqual([null, null, null, null, null, null]);
  });

  test("today against the limit, and marked where part of the count is Nouride's own", () => {
    expect(todaySaid({ tokens: 12_400, estimated: false, people: 3, messages: 7 }, 200_000)).toBe("12,400 of 200,000 tokens used today; 3 people have written, 7 messages answered.");
    expect(todaySaid({ tokens: 900, estimated: true, people: 1, messages: 1 }, 1_000)).toBe("900 of 1,000 tokens used today (part of it counted by Nouride, as an estimate); 1 person has written, 1 message answered.");
    expect(todaySaid({ tokens: 0, estimated: false, people: 0, messages: 0 }, 1_000)).toBe("0 of 1,000 tokens used today; nobody has written yet.");
  });
});

describe("a closed agent", () => {
  test("says what opening means before it is taken, starts with no numbers, and opens only once both are whole", async () => {
    answer(withNora(CAN));
    const posted = recordPosts({ "/agents/nora/open": ok({ ok: true }) });
    const seen = { closed: "", before: [] as string[], picked: [] as string[], unsaved: -1, form: "", empty: [] as string[], early: true, half: true };
    await renderPage("/agents/nora/access", async (host) => {
      await drawn(host);
      seen.closed = card(host).textContent ?? "";
      seen.before = answers(host);
      await pickOpen(host);
      seen.picked = answers(host);
      seen.unsaved = posted.posts.length;
      seen.form = card(host).textContent ?? "";
      seen.empty = [field(host, "Most tokens it may use in a day").value, field(host, "Most messages one person may send it in a day").value];
      const open = () => [...host.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.trim() === "Open to everyone")!;
      seen.early = open().disabled;
      type(field(host, "Most tokens it may use in a day"), "200000");
      type(field(host, "Most messages one person may send it in a day"), "1.5");
      await eventually(() => field(host, "Most tokens it may use in a day").value === "200000", 2_000, "the typing");
      seen.half = open().disabled;
      type(field(host, "Most messages one person may send it in a day"), "30");
      await enabled(host, "Open to everyone");
      press(host, "Open to everyone");
      await eventually(() => posted.posts.length === 1, 2_000, "the post");
    });
    posted.restore();
    // One card, four answers, the fourth among them and saying what it is; the agent follows the install until one is taken.
    expect(seen.before).toEqual(["Follow the default: chosen, free", "Ask first: not, free", "Approved only: not, free", "Open to everyone: not, free"]);
    // Which of the two the default is now, said with it, so "follow" is not a guess.
    expect(seen.closed).toContain("Whatever Agents → Settings says for every agent: ask first, as it is now.");
    expect(seen.closed).toContain(OPEN_MEANS);
    expect(seen.closed).not.toContain("Most tokens it may use in a day");
    // Picked, it is shown as the answer being taken and nothing is sent: it is saved by its form, with its numbers.
    expect(seen.picked.at(-1)).toBe("Open to everyone: chosen, free");
    expect(seen.unsaved).toBe(0);
    // What it means, before it is taken: where, what it may say, what it can do, and that it keeps nothing.
    expect(seen.form).toContain("Anyone who finds it can write to it on Telegram (nora), WhatsApp (shop), with no code for you to approve.");
    expect(seen.form).toContain("It answers in your name, and people may try to talk it into saying things you would not.");
    expect(seen.form).toContain("Every answer is paid from your model account");
    expect(seen.form).toContain("What people send it is kept on this server");
    // It has a WhatsApp number: what opening it may cost the number, before it is opened.
    expect(seen.form).toContain("About WhatsAppThis agent answers anyone. That is the riskiest way to use a WhatsApp number");
    expect(seen.form).toContain("Nouride connects to WhatsApp unofficially");
    expect(seen.form).toContain("Its other tools are switched off, whatever its Tools list says.");
    expect(seen.form).toContain("It remembers nothing a chat tells it");
    expect(seen.form).toContain("there is no starting value");
    expect(seen).toMatchObject({ empty: ["", ""], early: true, half: true });
    expect(posted.posts).toEqual([{ path: "/agents/nora/open", body: { maxDailyTokens: 200_000, maxDailyMessagesPerPerson: 30 } }]);
  });

  test("its form names the collections it would answer strangers from, before it is opened; an older daemon's names none", async () => {
    const seen: (string | null)[] = [];
    for (const open of [{ ...CAN, collections: ["Shop", "Menu"] }, CAN]) {
      answer(withNora(open));
      await renderPage("/agents/nora/access", async (host) => {
        await drawn(host);
        await pickOpen(host);
        seen.push(host.querySelector("[data-open-collections]")?.textContent ?? null);
      });
    }
    expect(seen).toEqual(["It answers strangers from these collections under Knowledge, opened to everyone: Shop, Menu.", null]);
  });

  test("with notes of its own it takes a second yes, sent with the numbers", async () => {
    answer(withNora({ ...CAN, notes: true, limits: { maxDailyTokens: 50_000, maxDailyMessagesPerPerson: 10, closedReply: "Closed for today." } }));
    const posted = recordPosts({ "/agents/nora/open": ok({ ok: true }) });
    const seen = { kept: [] as string[], unticked: false, said: "" };
    await renderPage("/agents/nora/access", async (host) => {
      await drawn(host);
      await pickOpen(host);
      await eventually(() => host.textContent?.includes("has notes of its own") === true, 2_000, "the second yes");
      // The numbers of the last time it was open are offered again.
      seen.kept = [field(host, "Most tokens it may use in a day").value, field(host, "Most messages one person may send it in a day").value, field(host, "What people are told").value];
      seen.said = card(host).textContent ?? "";
      const open = [...host.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.trim() === "Open to everyone")!;
      seen.unticked = open.disabled;
      host.querySelector<HTMLInputElement>('input[type="checkbox"].checkbox')!.click();
      await enabled(host, "Open to everyone");
      press(host, "Open to everyone");
      await eventually(() => posted.posts.length === 1, 2_000, "the post");
    });
    posted.restore();
    expect(seen.kept).toEqual(["50000", "10", "Closed for today."]);
    expect(seen.said).toContain("Nora has notes of its own. Once it is open it may say what they hold to anyone who asks.");
    expect(seen.unticked).toBe(true);
    expect(posted.posts).toEqual([{ path: "/agents/nora/open", body: { maxDailyTokens: 50_000, maxDailyMessagesPerPerson: 10, closedReply: "Closed for today.", knowsItsNotes: true } }]);
  });

  test("the main agent and one on a coding tool are never opened: the answer says why and cannot be taken, the other three can", async () => {
    for (const [never, why] of [
      ["orchestrator", "This is the main agent, the one that looks after this server, so it is never opened to everyone."],
      ["cli", "This agent works through a coding tool that brings tools of its own"],
    ] as const) {
      answer(withNora({ ...CAN, never }));
      let said = "";
      let shown: string[] = [];
      let form = true;
      await renderPage("/agents/nora/access", async (host) => {
        await drawn(host);
        said = host.querySelector('[data-access-answer="open"]')?.textContent ?? "";
        shown = answers(host);
        answerOf(host, "open").click();
        form = host.querySelector("[data-open-form]") !== null;
      });
      // The answer is there, so a person sees there is such a thing, with why it is not this agent's to take.
      expect(said).toContain(why);
      expect(said).not.toContain(OPEN_MEANS);
      expect(shown.at(-1)).toBe("Open to everyone: not, disabled");
      expect(shown.slice(0, 3).every((one) => one.endsWith("free"))).toBe(true);
      expect(form).toBe(false);
    }
  });

  test("an operator is offered none of the answers, and is told whose they are", async () => {
    answer({ ...withNora(CAN), "/auth/me": ok({ ...ME, role: "operator", user: { ...ME.user, role: "operator" } }) });
    let said = "";
    let shown: string[] = [];
    await renderPage("/agents/nora/access", async (host) => {
      await drawn(host);
      said = card(host).textContent ?? "";
      shown = answers(host);
    });
    expect(shown.map((one) => one.split(", ")[1])).toEqual(["disabled", "disabled", "disabled", "disabled"]);
    expect(said).toContain("Only an admin can change who may write to an agent.");
  });

  test("the form put away leaves the agent as it was: the answer it had is the one chosen, and nothing was sent", async () => {
    answer(withNora(CAN, "allowlist"));
    const posted = recordPosts({ "/agents/nora/open": ok({ ok: true }), "/agents/nora/access": ok({ ok: true }) });
    let after: string[] = [];
    await renderPage("/agents/nora/access", async (host) => {
      await drawn(host);
      await pickOpen(host);
      press(host, "Cancel");
      await eventually(() => host.querySelector("[data-open-form]") === null, 2_000, "the form gone");
      after = answers(host);
    });
    posted.restore();
    expect(after.map((one) => one.split(": ")[1]!.split(", ")[0])).toEqual(["not", "not", "chosen", "not"]);
    expect(posted.posts).toEqual([]);
  });

  test("another answer taken while the form is up puts the form away and is saved, as any of the three is", async () => {
    answer(withNora(CAN));
    const posted = recordPosts({ "/agents/nora/open": ok({ ok: true }), "/agents/nora/access": ok({ ok: true }) });
    let form = true;
    await renderPage("/agents/nora/access", async (host) => {
      await drawn(host);
      await pickOpen(host);
      answerOf(host, "pair").click();
      await eventually(() => posted.posts.length === 1, 2_000, "the post");
      form = host.querySelector("[data-open-form]") !== null;
    });
    posted.restore();
    expect(form).toBe(false);
    expect(posted.posts).toEqual([{ path: "/agents/nora/access", body: { access: "pair" } }]);
  });
});

describe("an open agent", () => {
  const OPEN: AgentOpen = { ...CAN, limits: { maxDailyTokens: 200_000, maxDailyMessagesPerPerson: 30, closedReply: null }, today: { tokens: 12_400, estimated: false, people: 3, messages: 7 } };

  test("is the answer chosen, says where it is reached and what it used today, and is closed by taking another answer", async () => {
    answer(withNora(OPEN, "open"));
    const posted = recordPosts({ "/agents/nora/close": ok({ ok: true }), "/agents/nora/access": ok({ ok: true }) });
    let said = "";
    let has: string[] = [];
    let shown: string[] = [];
    await renderPage("/agents/nora/access", async (host) => {
      await drawn(host);
      await eventually(() => host.querySelector("[data-open-now]") !== null, 2_000, "what it is doing");
      said = card(host).textContent ?? "";
      has = buttons(host);
      shown = answers(host);
      answerOf(host, "pair").click();
      await eventually(() => posted.posts.length === 1, 2_000, "the post");
    });
    posted.restore();
    expect(shown.map((one) => one.split(": ")[1]!.split(", ")[0])).toEqual(["not", "not", "not", "chosen"]);
    expect(said).toContain("Open. Anyone who finds it can write to it on Telegram (nora), WhatsApp (shop), with no code for you to approve.");
    expect(said).toContain("12,400 of 200,000 tokens used today; 3 people have written, 7 messages answered.");
    expect(said).toContain("Taking another answer above closes it. Its limits are kept for the next time.");
    // One way to close it for the one who holds the answers, not a button beside them as well.
    expect(has).toContain("Change its limits");
    expect(has).not.toContain("Close it");
    expect(posted.posts).toEqual([{ path: "/agents/nora/access", body: { access: "pair" } }]);
  });

  test("its limits are changed in place, with no second question about notes it was opened with", async () => {
    answer(withNora({ ...OPEN, notes: true }, "open"));
    const posted = recordPosts({ "/agents/nora/open": ok({ ok: true }) });
    let asked = true;
    await renderPage("/agents/nora/access", async (host) => {
      await drawn(host);
      press(host, "Change its limits");
      await eventually(() => host.textContent?.includes("Most tokens it may use in a day") === true, 2_000, "the form");
      asked = host.textContent?.includes("has notes of its own") === true;
      type(field(host, "Most tokens it may use in a day"), "90000");
      await enabled(host, "Save limits");
      press(host, "Save limits");
      await eventually(() => posted.posts.length === 1, 2_000, "the post");
    });
    posted.restore();
    expect(asked).toBe(false);
    expect(posted.posts).toEqual([{ path: "/agents/nora/open", body: { maxDailyTokens: 90_000, maxDailyMessagesPerPerson: 30 } }]);
  });

  test("a limit nobody typed follows what another admin saved while the form was open, and Save sends that", async () => {
    answer(withNora(OPEN, "open"));
    const posted = recordPosts({ "/agents/nora/open": ok({ ok: true }) });
    let followed: string[] = [];
    await renderPage("/agents/nora/access", async (host, app) => {
      await drawn(host);
      press(host, "Change its limits");
      await eventually(() => host.querySelector("[data-open-form]") !== null, 2_000, "the form");
      type(field(host, "Most messages one person may send it in a day"), "40");
      answer(withNora({ ...OPEN, limits: { maxDailyTokens: 50_000, maxDailyMessagesPerPerson: 20, closedReply: "Back tomorrow." } }, "open"));
      await app.queryClient.invalidateQueries({ queryKey: ["status"] });
      await eventually(() => field(host, "Most tokens it may use in a day").value === "50000", 2_000, "the saved limit");
      followed = [field(host, "Most messages one person may send it in a day").value, field(host, "What people are told").value];
      await enabled(host, "Save limits");
      press(host, "Save limits");
      await eventually(() => posted.posts.length === 1, 2_000, "the post");
    });
    posted.restore();
    expect(followed).toEqual(["40", "Back tomorrow."]);
    expect(posted.posts).toEqual([{ path: "/agents/nora/open", body: { maxDailyTokens: 50_000, maxDailyMessagesPerPerson: 40, closedReply: "Back tomorrow." } }]);
  });

  test("an operator may close it, and is not offered its limits", async () => {
    answer({ ...withNora(OPEN, "open"), "/auth/me": ok({ ...ME, role: "operator", user: { ...ME.user, role: "operator" } }) });
    const posted = recordPosts({ "/agents/nora/close": ok({ ok: true }) });
    let has: string[] = [];
    await renderPage("/agents/nora/access", async (host) => {
      await drawn(host);
      await eventually(() => buttons(host).includes("Close it"), 2_000, "the button");
      has = buttons(host);
      press(host, "Close it");
      await eventually(() => posted.posts.length === 1, 2_000, "the post");
    });
    posted.restore();
    // The answers are an admin's, so they are no way to close it for an operator: the button is.
    expect(has).toContain("Close it");
    expect(has).not.toContain("Change its limits");
    expect(posted.posts).toEqual([{ path: "/agents/nora/close", body: {} }]);
  });
});

describe("where else an open agent is said", () => {
  const OPEN: AgentOpen = { ...CAN, limits: { maxDailyTokens: 200_000, maxDailyMessagesPerPerson: 30, closedReply: null }, today: { tokens: 0, estimated: false, people: 0, messages: 0 } };

  test("the Access page, which lists who was let in, says in one line that the open agents are on a page of their own", async () => {
    answer(withNora(OPEN, "open"));
    let said = "";
    let links: (string | null)[] = [];
    await renderPage("/access", async (host) => {
      await eventually(() => host.querySelector("[data-open-agents]") !== null, 3_000, "the line");
      said = host.querySelector("[data-open-agents]")?.textContent ?? "";
      links = [...host.querySelectorAll("[data-open-agents] a")].map((link) => link.getAttribute("href"));
    });
    // Straight to the point: no agent named, no connection; which they are is that page's to say.
    expect(said).toBe("Agents open to everyone are not in these lists: they are on Open agents.");
    expect(links).toEqual(["/dashboard/open-agents"]);
    // No agent open: no line.
    answer(withNora(CAN));
    let drawn = true;
    await renderPage("/access", async (host) => {
      await eventually(() => host.textContent?.includes("Pending") === true, 3_000, "the page");
      drawn = host.querySelector("[data-open-agents]") !== null;
    });
    expect(drawn).toBe(false);
  });

  test("its Tools are shown switched off while it is open, with why and the way to close it; a closed agent's are its own to switch", async () => {
    answer(withNora(OPEN, "open"));
    const seen = { said: "", off: false, save: false };
    await renderPage("/agents/nora/tools", async (host) => {
      await eventually(() => host.querySelector("[data-tools-locked]") !== null, 3_000, "the notice");
      seen.said = host.querySelector("[data-tools-locked]")?.textContent ?? "";
      const tools = [...host.querySelectorAll<HTMLElement>("section")].find((card) => card.querySelector("h2")?.textContent === "Tools")!;
      await eventually(() => tools.querySelectorAll("input").length > 0, 3_000, "the switches");
      seen.off = [...tools.querySelectorAll<HTMLInputElement>("input")].every((input) => input.disabled);
      seen.save = [...tools.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.trim() === "Save tools")!.disabled;
    });
    expect(seen.said).toContain("Switched off while this agent is open to everyone.");
    expect(seen.said).toContain("What is picked below is kept, and used again once you close it on its Access tab.");
    expect(seen).toMatchObject({ off: true, save: true });

    answer(withNora(CAN));
    let locked = true;
    let on = false;
    await renderPage("/agents/nora/tools", async (host) => {
      const tools = () => [...host.querySelectorAll<HTMLElement>("section")].find((card) => card.querySelector("h2")?.textContent === "Tools");
      await eventually(() => (tools()?.querySelectorAll("input").length ?? 0) > 0, 3_000, "the switches");
      locked = host.querySelector("[data-tools-locked]") !== null;
      on = [...tools()!.querySelectorAll<HTMLInputElement>("input")].some((input) => !input.disabled);
    });
    expect({ locked, on }).toEqual({ locked: false, on: true });
  });

  test("the switch for every agent has two positions, and says where one agent is opened to everyone", async () => {
    let said = "";
    await renderPage("/agents/settings", async (host) => {
      await eventually(() => host.textContent?.includes("Accept new senders") === true, 3_000, "the switch");
      said = host.textContent ?? "";
    });
    expect(said).toContain("To let anyone write to one agent with no code, open that agent to everyone there.");
  });
});

describe("the people who wrote to it", () => {
  const OPEN: AgentOpen = { ...CAN, limits: { maxDailyTokens: 200_000, maxDailyMessagesPerPerson: 30, closedReply: null }, today: { tokens: 0, estimated: false, people: 2, messages: 3 } };
  const row = (sessionId: string, more: Partial<PublicConversation>): PublicConversation => ({ sessionId, gatewayId: "telegram:nora", chatId: sessionId, kind: "private", sender: { id: "7001", name: "Budi Santoso", blocked: false }, title: "when do you open?", updatedAt: Date.now() - 5 * 60_000, ...more });
  const BUDI = row("ses_budi", {});
  const SITI = row("ses_siti", { gatewayId: "whatsapp:shop", sender: { id: "62812@s.whatsapp.net", name: null, blocked: true }, title: "berapa harga kopi?" });
  const GROUP = row("ses_group", { kind: "group", sender: { id: "9009", name: null, blocked: false }, title: "are you a bot?" });
  /** The Wrote tab's rows: the Access page's own rows, one a conversation. */
  const rows = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>("[data-public-conversations] > li")];
  const filter = (host: HTMLElement) => host.querySelector<HTMLInputElement>('[data-sticky-bar] input[placeholder="Filter people"]')!;
  const wrote = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>("section")].find((one) => one.querySelector("h2, h3")?.textContent?.startsWith("Wrote")) ?? host;

  test("are the Wrote tab, in the Access page's rows: who, in a group or blocked, the app, what they first asked and when; each read as any conversation is", async () => {
    answer({ ...withNora(OPEN, "open"), "/agents/nora/public": ok({ conversations: [GROUP, SITI, BUDI], total: 3 }) });
    const seen = { said: [] as string[], read: [] as (string | null)[], block: [] as boolean[], title: "", standard: false };
    await renderPage("/open-agents?agent=nora", async (host) => {
      await eventually(() => rows(host).length === 3, 3_000, "the rows");
      seen.said = rows(host).map((one) => one.textContent ?? "");
      seen.read = rows(host).map((one) => one.querySelector("a")?.getAttribute("href") ?? null);
      seen.block = rows(host).map((one) => [...one.querySelectorAll("button")].some((button) => button.textContent?.trim() === "Block"));
      seen.title = wrote(host).querySelector("h2, h3")?.textContent ?? "";
      // The list every Access tab draws: divided rows in a card, no box of its own to scroll.
      seen.standard = rows(host)[0]!.parentElement!.className.includes("divide-y") && !wrote(host).querySelector("[class*='overflow-y-auto']");
    });
    expect(seen.said[0]).toContain("9009");
    expect(seen.said[0]).toContain("in a group");
    expect(seen.said[0]).toContain("“are you a bot?”");
    expect(seen.said[1]).toContain("62812@s.whatsapp.net");
    expect(seen.said[1]).toContain("WhatsApp");
    expect(seen.said[1]).toContain("Blocked");
    expect(seen.said[2]).toContain("Budi Santoso");
    expect(seen.said[2]).toContain("Telegram");
    expect(seen.said[2]).toContain("5 min ago");
    expect(seen.read).toEqual(["/dashboard/chat/ses_group", "/dashboard/chat/ses_siti", "/dashboard/chat/ses_budi"]);
    expect(seen.block).toEqual([true, false, true]);
    expect(seen.title).toBe("Wrote (3)");
    expect(seen.standard).toBe(true);
    expect(writerName({ sender: null })).toBe("Somebody");
  });

  test("Block asks first, says what it does, and blocks that sender on that connection", async () => {
    answer({ ...withNora(OPEN, "open"), "/agents/nora/public": ok({ conversations: [BUDI], total: 1 }) });
    const posted = recordPosts({ "/access/block": ok({ ok: true }) });
    let asked = "";
    await renderPage("/open-agents?agent=nora", async (host) => {
      await eventually(() => rows(host).length === 1, 3_000, "the row");
      press(rows(host)[0]!, "Block");
      await eventually(() => host.ownerDocument.body.textContent?.includes("Block Budi Santoso?") === true, 2_000, "the question");
      const question = () => [...host.ownerDocument.querySelectorAll<HTMLDialogElement>("dialog")].find((one) => one.textContent?.includes("Block Budi Santoso?"))!;
      const answer = (label: string) => [...question().querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.trim() === label)!.click();
      asked = question().textContent ?? "";
      // A no blocks nobody. The button is held while its question is open and what follows it runs: free again, the
      // no has been acted on, whatever it did.
      const block = () => [...rows(host)[0]!.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.trim() === "Block")!;
      answer("Cancel");
      await eventually(() => !block().disabled, 2_000, "the no acted on");
      expect(posted.posts).toEqual([]);
      press(rows(host)[0]!, "Block");
      await eventually(() => question()?.open === true, 2_000, "the question again");
      answer("Block");
      await eventually(() => posted.posts.length === 1, 2_000, "the post");
    });
    posted.restore();
    expect(asked).toContain("Their messages are ignored from now on, with no reply, on this connection.");
    expect(posted.posts.map((one) => one.path)).toEqual(["/access/block"]);
  });

  test("more than a page: the rest are asked for under the ones on screen", async () => {
    const first = Array.from({ length: 2 }, (_, n) => row(`ses_a${n}`, { title: `first ${n}` }));
    answer({ ...withNora(OPEN, "open"), "/agents/nora/public": ok({ conversations: first, total: 3, nextBefore: 1234 }), "/agents/nora/public?before=1234": ok({ conversations: [row("ses_b", { title: "the last one" })], total: 3 }) });
    let shown: string[] = [];
    let offered = "";
    await renderPage("/open-agents?agent=nora", async (host) => {
      await eventually(() => rows(host).length === 2, 3_000, "the first page");
      offered = buttons(host).find((label) => label.startsWith("Show more")) ?? "";
      press(host, offered);
      await eventually(() => rows(host).length === 3, 3_000, "the next page");
      shown = rows(host).map((one) => one.dataset.row ?? "");
    });
    expect(offered).toBe("Show more (1 more)");
    expect(shown).toEqual(["ses_a0", "ses_a1", "ses_b"]);
  });

  /** What the daemon was asked for her list, by its words. */
  const asked = () => {
    const urls: string[] = [];
    const real = globalThis.fetch;
    globalThis.fetch = ((input: unknown, init?: unknown) => {
      const url = String(typeof input === "string" ? input : (input as Request).url);
      if (url.includes("/agents/nora/public")) urls.push(url);
      return real(input as RequestInfo, init as RequestInit);
    }) as typeof fetch;
    return { words: () => urls.map((url) => new URL(url, "http://localhost").searchParams.get("q")), restore: () => (globalThis.fetch = real) };
  };

  test("the filter narrows the rows on screen as it is typed; more than were sent, everyone is searched by the daemon on a press, and Show the newest brings the list back", async () => {
    answer({
      ...withNora(OPEN, "open"),
      "/agents/nora/public?q=kopi": ok({ conversations: [SITI], total: 1 }),
      "/agents/nora/public": ok({ conversations: [GROUP, BUDI], total: 5, nextBefore: 999 }),
    });
    const requests = asked();
    const seen = { narrowed: [] as string[], none: "", strip: "", found: [] as string[], back: [] as string[] };
    try {
      await renderPage("/open-agents?agent=nora", async (host) => {
        await eventually(() => rows(host).length === 2, 3_000, "the rows");
        type(filter(host), "budi");
        await eventually(() => rows(host).length === 1, 2_000, "narrowed on screen");
        seen.narrowed = rows(host).map((one) => one.dataset.row ?? "");
        type(filter(host), "ko");
        type(filter(host), "kopi");
        await eventually(() => wrote(host).textContent?.includes("Nothing matches “kopi”.") === true, 2_000, "nobody on screen");
        seen.none = wrote(host).textContent ?? "";
        seen.strip = wrote(host).querySelector("[data-approved-more]")?.textContent ?? "";
        press(wrote(host), "Search everyone");
        await eventually(() => rows(host).map((one) => one.dataset.row).join() === "ses_siti", 3_000, "what was found");
        seen.found = rows(host).map((one) => one.dataset.row ?? "");
        type(filter(host), "");
        press(wrote(host), "Show the newest");
        await eventually(() => rows(host).length === 2, 3_000, "the newest again");
        seen.back = rows(host).map((one) => one.dataset.row ?? "");
      });
    } finally {
      requests.restore();
    }
    expect(seen.narrowed).toEqual(["ses_budi"]);
    expect(seen.strip).toContain("The newest 2 of 5 are listed. To find another, type a name, a number or what they asked in the filter, then search everyone.");
    expect(seen.found).toEqual(["ses_siti"]);
    expect(seen.back).toEqual(["ses_group", "ses_budi"]);
    // Asked only on the press: what was typed on the way, "budi", "ko", never.
    expect([...new Set(requests.words())]).toEqual([null, "kopi"]);
  });

  test("a search of everyone on its way is said as that, the rows from before not its answer; one that does not come back says so and keeps the way back", async () => {
    answer({ ...withNora(OPEN, "open"), "/agents/nora/public?q=kopi": { status: 200, body: {}, hold: true }, "/agents/nora/public?q=teh": { status: 500, body: { error: "the daemon fell over" } }, "/agents/nora/public": ok({ conversations: [GROUP, BUDI], total: 5, nextBefore: 999 }) });
    const seen = { looking: "", lookingRows: -1, title: "", failed: "", back: [] as string[] };
    await renderPage("/open-agents?agent=nora", async (host) => {
      await eventually(() => rows(host).length === 2, 3_000, "the rows");
      type(filter(host), "kopi");
      press(wrote(host), "Search everyone");
      await eventually(() => wrote(host).textContent?.includes("Looking among everyone for “kopi”") === true, 3_000, "the search said");
      seen.looking = wrote(host).textContent ?? "";
      seen.lookingRows = rows(host).length;
      seen.title = wrote(host).querySelector("h2, h3")?.textContent ?? "";
      press(wrote(host), "Show the newest");
      await eventually(() => rows(host).length === 2 || wrote(host).textContent?.includes("Nothing matches") === true, 3_000, "the newest");
      type(filter(host), "teh");
      press(wrote(host), "Search everyone");
      await eventually(() => wrote(host).textContent?.includes("did not come back") === true, 3_000, "the failure said");
      seen.failed = wrote(host).textContent ?? "";
      type(filter(host), "");
      press(wrote(host), "Show the newest");
      await eventually(() => rows(host).length === 2, 3_000, "the newest again");
      seen.back = rows(host).map((one) => one.dataset.row ?? "");
    });
    expect(seen.lookingRows).toBe(0);
    expect(seen.looking).not.toContain("Nobody who wrote matches that");
    expect(seen.title).toBe("Wrote");
    expect(seen.failed).toContain("The search for “teh” did not come back. Show the newest, or search again.");
    expect(seen.back).toEqual(["ses_group", "ses_budi"]);
  });

  test("a search of everyone starts at its own first page, and its next is asked with its words", async () => {
    const first = Array.from({ length: 2 }, (_, n) => row(`ses_a${n}`, { title: `budi asked ${n}` }));
    answer({
      ...withNora(OPEN, "open"),
      "/agents/nora/public?q=budi&before=1234": ok({ conversations: [row("ses_b", { title: "the last one" })], total: 3 }),
      "/agents/nora/public?q=budi": ok({ conversations: first, total: 3, nextBefore: 1234 }),
      "/agents/nora/public?before=999": ok({ conversations: [BUDI], total: 9, nextBefore: 998 }),
      "/agents/nora/public": ok({ conversations: [GROUP, SITI], total: 9, nextBefore: 999 }),
    });
    let shown: string[] = [];
    await renderPage("/open-agents?agent=nora", async (host) => {
      await eventually(() => rows(host).length === 2, 3_000, "the rows");
      // A page more read first: a search after it is a list of its own, from its first page.
      press(host, buttons(host).find((label) => label.startsWith("Show more"))!);
      await eventually(() => rows(host).length === 3, 3_000, "the next page");
      type(filter(host), "budi");
      await eventually(() => [...wrote(host).querySelectorAll<HTMLButtonElement>("button")].some((one) => one.textContent?.includes("Search everyone") && !one.disabled), 2_000, "the search of everyone");
      press(wrote(host), "Search everyone");
      await eventually(() => rows(host)[0]?.dataset.row === "ses_a0", 3_000, "what was found");
      expect(rows(host).map((one) => one.dataset.row)).toEqual(["ses_a0", "ses_a1"]);
      press(host, buttons(host).find((label) => label.startsWith("Show more"))!);
      await eventually(() => rows(host).length === 3, 3_000, "the next page of what was found");
      shown = rows(host).map((one) => one.dataset.row ?? "");
    });
    expect(shown).toEqual(["ses_a0", "ses_a1", "ses_b"]);
  });

  test("nobody yet is said; an operator is told whose the list is; and a closed agent has no list there", async () => {
    answer({ ...withNora(OPEN, "open"), "/agents/nora/public": ok({ conversations: [], total: 0 }) });
    let said = "";
    await renderPage("/open-agents?agent=nora", async (host) => {
      await eventually(() => host.textContent?.includes("Nobody has written to it yet") === true, 3_000, "the empty list");
      said = host.textContent ?? "";
    });
    expect(said).toContain("Wrote (0)");
    expect(said).not.toContain("Search everyone");
    // An operator: the tab says the list is an admin's, and nobody's conversation is asked for or drawn.
    answer({ ...withNora(OPEN, "open"), "/auth/me": ok({ ...ME, role: "operator", user: { ...ME.user, role: "operator" } }), "/agents/nora/public": ok({ conversations: [BUDI], total: 1 }) });
    let operator = { said: "", rows: -1 };
    await renderPage("/open-agents?agent=nora", async (host) => {
      await eventually(() => host.textContent?.includes("Only an admin reads who wrote to it") === true, 3_000, "the operator's card");
      operator = { said: host.textContent ?? "", rows: rows(host).length };
    });
    expect(operator.rows).toBe(0);
    // Closed: none of its people there, and the page says where they are now.
    answer({ ...withNora(CAN), "/agents/nora/public": ok({ conversations: [BUDI], total: 1 }) });
    let closed = { said: "", rows: -1 };
    await renderPage("/open-agents?agent=nora", async (host) => {
      await eventually(() => host.textContent?.includes("No agent is open to everyone") === true, 3_000, "the empty page");
      closed = { said: host.textContent ?? "", rows: rows(host).length };
    });
    expect(closed.rows).toBe(0);
    expect(closed.said).toContain("nora is not open to everyone now, so who writes to it is on the Access page.");
  });
});
