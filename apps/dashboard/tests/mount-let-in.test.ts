/**
 * An app that signs in by itself sent an admin's browser here: what they read of it, what they say yes to, and where the
 * answer takes them. What an app says of itself is never said as known.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { McpSignInAsked, McpTokenView } from "@nouride/wire";
import { borrowedGlobals } from "./borrowed-globals.ts";
import { at, box, choose, connection, daemonOf, flip, main, more, ok, said, says, toasts, unfold } from "./connected-apps-bench.ts";
import { buttons, dom, dropdown, press, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();
const lent = borrowedGlobals();
/** Where the browser was sent on to. */
let went: string[] = [];
beforeEach(() => {
  went = [];
  lent.stub(dom.location, { assign: (to: string) => void went.push(to) });
});
afterEach(() => lent.giveBack());

/** A daemon with one app asking to be let in. */
function asking(asked: Partial<McpSignInAsked>, tokens: McpTokenView[] = [], enabled = true) {
  const it = daemonOf(lent, tokens, enabled);
  it.now.asks = { "0f": { name: "ChatGPT", host: "chatgpt.com", before: [], ...asked } };
  return it;
}
const HERE = "/let-in?asked=0f";
const may = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>("[data-may] b, [data-may] .font-bold")].map(said);
const title = (host: HTMLElement) => said(host.querySelector("h1")!);
const answered = (it: ReturnType<typeof asking>) => it.now.asked.map(({ body }) => body);
const WAITING = { app: "chatgpt", name: "ChatGPT", signsIn: true, lastUsedAt: null } as const;

describe("an app this page knows, by the site its answer goes to", () => {
  test("is let in with what was picked for it on Connected apps", async () => {
    const it = asking({ name: "whatever it says" }, [
      connection("older", { ...WAITING, createdAt: 1, agents: ["sari"] }),
      connection("made", { ...WAITING, createdAt: 2, agents: ["kelana", "nova"], scopes: ["memory", "personas", "agents", "exec"], lastsDays: 365 }),
      connection("used", { ...WAITING, createdAt: 3, lastUsedAt: 4 }),
      connection("keyed", { ...WAITING, createdAt: 5, signsIn: false }),
    ]);
    await at(HERE, async (host) => {
      await says(host, "What it may do");
      expect(title(host)).toBe("Let ChatGPT in?");
      expect(said(host)).toContain("your answer goes back to chatgpt.com. Say yes only if you started this there.");
      expect(said(host)).not.toContain("whatever it says");
      expect(may(host)).toEqual(["Ask your agents", "Read memory", "Run commands"]);
      expect(said(host)).toContain("On this machine, as the agent it asks.");
      // What only an app trusted with all is given does not look like the rest.
      expect([...host.querySelectorAll("[data-may]")].map((one) => one.querySelector("svg")!.getAttribute("class")!.includes("text-warning"))).toEqual([false, false, true]);
      // A page of its own, with no menu to leave by: the answer is what it is for.
      expect(host.querySelectorAll("nav").length).toBe(0);
      expect(said(host)).toContain("Acts forMiraWithKelana and NovaAccess lastsA year");
      expect(main(host)).toEqual(["Let it in"]);
      expect([it.now.asked, went]).toEqual([[], []]);
      press(host, "Let it in");
      await says(host, "Going back to ChatGPT");
      expect(it.now.asked).toEqual([
        {
          method: "POST",
          path: "/mcp-server/sign-ins/0f",
          body: { allow: true, person: "mira", agents: ["kelana", "nova"], scopes: ["memory", "personas", "agents", "exec"], ttl_days: 365, app: "chatgpt", name: "ChatGPT", connection: "made" },
        },
      ]);
      expect(went).toEqual(["https://app.example/back?code=its-code"]);
      expect(buttons(host)).toEqual([]);
    });
  });

  test("told no goes back with that, and nothing is given", async () => {
    const it = asking({}, [connection("made", WAITING)]);
    await at(HERE, async (host) => {
      await says(host, "Let ChatGPT in?");
      press(host, "No");
      await says(host, "Going back to ChatGPT");
      expect([answered(it), went]).toEqual([[{ allow: false }], ["https://app.example/back?error=access_denied"]]);
    });
  });
});

describe("what waits for it, changed while the question is open", () => {
  test("is let in with what it has now, not with what somebody else has taken off it since", async () => {
    const it = asking({}, [connection("made", { ...WAITING, agents: ["nova", "kelana"], scopes: ["agents", "exec"] })]);
    await at(HERE, async (host, app) => {
      await says(host, "What it may do");
      it.now.tokens = it.now.tokens.map((one) => ({ ...one, agents: ["nova"], scopes: ["agents"] }));
      await app.queryClient.invalidateQueries({ queryKey: ["mcp-server"] });
      await eventually(() => may(host).join() === "Ask your agents", 3_000, "read again");
      press(host, "Let it in");
      await says(host, "Going back to ChatGPT");
      expect(answered(it)).toMatchObject([{ agents: ["nova"], scopes: ["agents"] }]);
    });
  });
});

describe("an app nothing is known of", () => {
  test("from a site of its own: the site is what is said of it, its name is its own word, and what waits for another is not its", async () => {
    const it = asking({ host: "chatgpt.com.app.example" }, [connection("made", { ...WAITING, scopes: ["agents", "memory", "exec"] })]);
    await at(HERE, async (host) => {
      await says(host, "What it may do");
      expect(title(host)).toBe("Let this app in?");
      expect(said(host.querySelector('[role="note"]')!)).toBe("This app calls itself “ChatGPT”. Your answer goes to chatgpt.com.app.example. Say yes only if you know that site and started this there.");
      expect(may(host)).toEqual(["Ask your agents"]);
      expect(said(host)).toContain("Acts forMiraWithNovaAccess lasts90 days");
      press(host, "Let it in");
      await says(host, "Going back to the app");
      expect(answered(it)).toEqual([{ allow: true, person: "mira", agents: ["nova"], scopes: ["agents"], ttl_days: 90, app: "other" }]);
    });
  });

  test("a program on the reader's own computer is called what it says, or an app where it says nothing", async () => {
    for (const [name, asks] of [["Claude Code", "Let Claude Code in?"], ["", "Let this app in?"]] as const) {
      const it = asking({ name, host: null });
      await at(HERE, async (host) => {
        await says(host, asks);
        expect(said(host)).toContain("your answer goes back to a program on this device. Say yes only if you started this there.");
        expect(host.querySelector('[role="note"]')).toBeNull();
        press(host, "Let it in");
        await eventually(() => went.length === 1, 2_000, "sent back");
        expect(answered(it)).toEqual([expect.objectContaining({ app: "other", scopes: ["agents"] })]);
        expect(answered(it)[0]).not.toHaveProperty("name");
      });
      went = [];
      lent.giveBack();
      lent.stub(dom.location, { assign: (to: string) => void went.push(to) });
    }
  });
});

describe("an app that was let in before", () => {
  const theirs = (id: string, person: string, more: Partial<McpTokenView> = {}) => connection(id, { app: "other", name: "Claude Code", signsIn: true, person, ...more });

  test("starts from what the reader's own had, but for an agent that is gone", async () => {
    const it = asking({ name: "Claude Code", host: null, before: ["newer", "mine", "left"] }, [
      theirs("newer", "dimas", { agents: ["sari"] }),
      theirs("mine", "mira", { agents: ["kelana", "gone"], scopes: ["agents", "memory:write"], expiresAt: null, lastsDays: null }),
    ]);
    await at(HERE, async (host) => {
      await says(host, "Let Claude Code in again?");
      expect(may(host)).toEqual(["Ask your agents", "Save conversations"]);
      expect(said(host)).toContain("Acts forMiraWithKelanaAccess lastsUntil you disconnect it");
      press(host, "Let it in");
      await eventually(() => went.length === 1, 2_000, "sent back");
      // Which connection that is, the daemon finds by the app and the person.
      expect(answered(it)).toEqual([{ allow: true, person: "mira", agents: ["kelana"], scopes: ["agents", "memory:write"], ttl_days: 0, app: "other" }]);
    });
  });

  test("goes on having its sessions saved automatically, which is the reader's to turn off; one that had not is not asked", async () => {
    const code = (scopes: McpTokenView["scopes"]) => connection("was", { app: "other", name: "Claude Code", signsIn: true, scopes, sessions: { app: "claude-code", waiting: false, usedAt: 1, savedAt: 1 } });
    const it = asking({ name: "Claude Code", host: null, before: ["was"] }, [code(["agents", "sessions"])]);
    await at(HERE, async (host) => {
      await says(host, "What it may do");
      expect(may(host)).toEqual(["Ask your agents", "Save sessions automatically"]);
      press(host, "Change");
      await says(host, "Save conversations");
      expect(box(host, "Save sessions automatically").checked).toBe(true);
      press(host, "Let it in");
      await says(host, "Going back to Claude Code");
      expect(answered(it)).toMatchObject([{ allow: true, scopes: ["agents", "sessions"] }]);
    });
    asking({ name: "Claude Code", host: null, before: ["was"] }, [code(["agents"])]);
    await at(HERE, async (host) => {
      await says(host, "What it may do");
      press(host, "Change");
      await says(host, "Save conversations");
      expect(said(host)).not.toContain("Save sessions automatically");
    });
  });

  test("whose agents are all gone opens the whole form, and is let in once one is picked", async () => {
    const it = asking({ name: "Claude Code", host: null, before: ["mine"] }, [theirs("mine", "mira", { agents: ["gone"] })]);
    await at(HERE, async (host) => {
      await says(host, "Let Claude Code in again?");
      const yes = () => [...host.querySelectorAll("button")].find((one) => one.textContent === "Let it in")!;
      expect([may(host), yes().disabled]).toEqual([[], true]);
      await dropdown(host, "Add an agent").pick("Sari");
      await eventually(() => !yes().disabled, 2_000, "it can be let in");
      press(host, "Let it in");
      await eventually(() => went.length === 1, 2_000, "sent back");
      expect(answered(it)).toEqual([expect.objectContaining({ allow: true, person: "mira", agents: ["sari"] })]);
    });
  });

  test("for somebody who cannot say yes here themselves starts from theirs; another admin's is that admin's", async () => {
    for (const [admins, asks, words] of [
      [["mira"], "Let Claude Code in again?", "Acts forDimasWithSariAccess lasts90 days"],
      [["mira", "dimas"], "Let Claude Code in?", "Acts forMiraWithNovaAccess lasts90 days"],
    ] as const) {
      const it = asking({ name: "Claude Code", host: null, before: ["b"] }, [theirs("b", "dimas", { agents: ["sari"], lastsDays: 30 })]);
      it.now.admins = [...admins];
      await at(HERE, async (host) => {
        await says(host, asks);
        expect(said(host)).toContain(words);
      });
      lent.giveBack();
    }
  });

  test("starts without what only an admin's app may do here, for somebody who is none; an admin reads what a command there is", async () => {
    for (const [person, given, words] of [
      ["dimas", ["Ask your agents"], "Acts forDimas"],
      ["mira", ["Ask your agents", "Run commands"], "On this machine, as the agent it asks. With that it can do all that an admin can."],
    ] as const) {
      const it = asking({ name: "Claude Code", host: null, before: ["b"] }, [theirs("b", person, { scopes: ["agents", "exec"] })]);
      it.now.adminScopes = ["exec", "admin", "secrets"];
      await at(HERE, async (host) => {
        await says(host, "Let Claude Code in again?");
        expect(may(host)).toEqual([...given]);
        expect(said(host)).toContain(words);
        press(host, "Let it in");
        await eventually(() => went.length === 1, 2_000, "sent back");
        expect(answered(it)).toEqual([expect.objectContaining({ person, scopes: person === "mira" ? ["agents", "exec"] : ["agents"] })]);
      });
      went = [];
      lent.giveBack();
      lent.stub(dom.location, { assign: (to: string) => void went.push(to) });
    }
  });

  test("for somebody who may only look is said to only read, beside whom it acts for", async () => {
    const it = asking({ name: "Claude Code", host: null, before: ["b"] }, [theirs("b", "dimas", { agents: ["sari"] })]);
    it.now.stands.dimas = "reads";
    await at(HERE, async (host) => {
      await says(host, "Let Claude Code in again?");
      expect(said(host)).toContain("Acts forDimasThe app only reads, since Dimas may only look here.With");
      press(host, "Change");
      await eventually(() => host.querySelectorAll("select").length === 2, 2_000, "the whole form");
      expect(host.querySelector("select")!.closest("label")!.textContent).toEndWith("The app only reads, since Dimas may only look here.");
    });
  });
});

describe("what it is given", () => {
  test("is the reader's to change, all of it, before they say yes", async () => {
    const it = asking({ name: "Claude Code", host: null });
    await at(HERE, async (host) => {
      await says(host, "Let Claude Code in?");
      press(host, "Change");
      await eventually(() => host.querySelectorAll("select").length === 2, 2_000, "the whole form");
      expect(may(host)).toEqual([]);
      // Nothing is pasted in the app from here, so nothing says what it will be told.
      expect(said(host)).not.toContain("It will be told");
      await flip(host, "Read memory");
      await unfold(host);
      await flip(host, "Change settings");
      expect(said(more(host))).toContain("1 on.");
      choose(host, "Acts for", "dimas");
      await eventually(() => box(host, "Change settings").disabled, 2_000, "not for Dimas");
      choose(host, "Access lasts", "365");
      await eventually(() => host.querySelectorAll("select")[1]!.value === "365", 2_000, "a year");
      press(host, "Let it in");
      await eventually(() => went.length === 1, 2_000, "sent back");
      expect(answered(it)).toEqual([{ allow: true, person: "dimas", agents: ["nova"], scopes: ["agents", "memory", "personas"], ttl_days: 365, app: "other" }]);
    });
  });

  test("with nobody it could act for, or no agent, it cannot be let in, and the form that says so is open", async () => {
    asking({ name: "Claude Code", host: null });
    await at(HERE, async (host) => {
      await says(host, "Nobody yet. An app acts for someone in People who has an account here.");
      const yes = [...host.querySelectorAll("button")].find((one) => one.textContent === "Let it in")!;
      const no = [...host.querySelectorAll("button")].find((one) => one.textContent === "No")!;
      expect([yes.disabled, no.disabled]).toEqual([true, false]);
    }, { "/people": ok({ people: [{ key: "tamu", name: "Tamu" }] }), "/people/me": ok({ person: null }) });
  });

  test("whom it acts for is asked, not taken for granted, where the reader is nobody in People", async () => {
    asking({ name: "Claude Code", host: null });
    await at(HERE, async (host) => {
      await says(host, "Let Claude Code in?");
      expect([...host.querySelectorAll("select")][0]!.selectedOptions[0]!.textContent).toBe("Dimas");
      expect(may(host)).toEqual([]);
    }, { "/people/me": ok({ person: null }) });
  });
});

describe("when it cannot be answered", () => {
  test("refused, the reason is read, and what was chosen is there to answer with again", async () => {
    const it = asking({}, [connection("made", { ...WAITING, scopes: ["agents", "memory", "personas"] })]);
    it.now.refuse = "This agent is not here any more.";
    await at(HERE, async (host) => {
      await says(host, "Let ChatGPT in?");
      press(host, "Let it in");
      await says(host, "This agent is not here any more.");
      expect([went, may(host), main(host)]).toEqual([[], ["Ask your agents", "Read memory"], ["Let it in"]]);
      it.now.refuse = null;
      press(host, "Let it in");
      await eventually(() => went.length === 1, 2_000, "sent back");
    });
  });

  test("one that was answered, or waited too long, says that it is over, whether it is found so at once or at the answer", async () => {
    const it = asking({});
    await at("/let-in?asked=0e", async (host) => {
      await says(host, "This is overIt was answered, or nobody answered in time. Go back to the app and start again there.");
      expect(buttons(host)).toEqual([]);
    });
    const reads = it.now.reads;
    await at("/let-in", async (host) => says(host, "It was answered, or nobody answered in time."));
    expect(it.now.reads).toBe(reads);
    await at(HERE, async (host) => {
      await says(host, "Let ChatGPT in?");
      it.now.asks = {};
      press(host, "Let it in");
      await says(host, "This is over. Go back to the app and start again there.");
      expect(went).toEqual([]);
    });
  });

  test("with all apps paused it says so, and lets them in from here", async () => {
    const it = asking({}, [connection("made", WAITING)], false);
    await at(HERE, async (host) => {
      await says(host, "All apps are paused, so it cannot get in yet.");
      press(host, "Let connected apps in");
      await eventually(() => !said(host).includes("All apps are paused"), 2_000, "let in");
      expect([it.now.enabled, toasts(host).includes("Connected apps are let in")]).toEqual([true, true]);
      expect(title(host)).toBe("Let ChatGPT in?");
    });
  });

  test("somebody who is no admin is told who can, and is shown nothing of what asks", async () => {
    const it = asking({});
    const me = WIRE["/auth/me"] as { user: object };
    await at(HERE, async (host) => {
      await says(host, "Only an admin can let an app in. Sign in here as one, then start again in the app.");
      expect([said(host).includes("ChatGPT"), buttons(host), it.now.reads]).toEqual([false, [], 0]);
    }, { "/auth/me": ok({ ...me, role: "operator", user: { ...me.user, role: "operator" } }) });
  });
});
