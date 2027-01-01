/**
 * Connected apps, clicked through as a person does it: the list, connecting one in its three steps, changing what one
 * may do, setting it up again and disconnecting it.
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { McpTokenView } from "@nouride/wire";
import { forgetKey } from "@/modules/connected-apps/lib/keys";
import { borrowedGlobals, clipboardOf } from "./borrowed-globals.ts";
import { at, box, choose, connection, daemonOf, DAY, flip, follow, main, more, ok, said, says, step, ticked, toasts, unfold } from "./connected-apps-bench.ts";
import { buttons, dom, dropdown, press, useMountHarness, WIRE, type MountedApp } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();
const lent = borrowedGlobals();
afterEach(() => {
  lent.giveBack();
  // The page keeps the keys it made until it is loaded again, which no test does.
  for (const id of ["a", "fresh"]) forgetKey(id);
});

const daemon = (tokens: McpTokenView[] = [], enabled = true) => daemonOf(lent, tokens, enabled);
const clipboard = (works = true) => clipboardOf(lent, dom, works);

/** The apps drawn as in use now: a green dot, which no app has while they are all paused. */
const inUse = (host: HTMLElement) => rows(host).filter((one) => one.querySelector(".bg-success") !== null).length;
/** How often the page asks for the connections again, in milliseconds; none while nothing is waited for. */
const looksAgain = (app: MountedApp) => app.queryClient.getQueryCache().find({ queryKey: ["mcp-server"] })!.observers.map((one) => one.options.refetchInterval);
const rows = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>("[data-connection]")];
const row = (host: HTMLElement, name: string) => rows(host).find((one) => said(one).includes(name))!;
const open = async (host: HTMLElement, name: string) => {
  await eventually(() => row(host, name) !== undefined, 3_000, name);
  row(host, name).querySelector("button")!.click();
  await eventually(() => said(row(host, name)).includes("Access lasts"), 2_000, `${name} opened`);
};

describe("the list", () => {
  test("each app with whom it acts for, its agents and its last use; one opened at a time, with what it may do", async () => {
    daemon([
      connection("a", { agents: ["nova", "kelana"], scopes: ["memory", "personas", "agents"] }),
      connection("b", { app: "other", name: null, person: "dimas", agents: ["sari"], lastUsedAt: null, expiresAt: null, lastsDays: null }),
      connection("c", { app: "hermes", name: "Hermes", expiresAt: Date.now() - DAY }),
    ]);
    await at("/connected-apps", async (host) => {
      await eventually(() => rows(host).length === 3, 3_000, "three apps");
      const [first, second, third] = rows(host).map(said);
      expect(first).toMatch(/^ZZedFor Mira, with Nova and KelanaUsed 5 min ago$/);
      expect(second).toBe("+New appFor Dimas, with SariNot used yet");
      expect(third).toMatch(/^HeHermesFor Mira, with NovaEnded \w{3} \d+/);
      await open(host, "Zed");
      expect(said(row(host, "Zed"))).toContain("May doAsk your agents, read memory");
      expect(said(row(host, "Zed"))).toMatch(/Access lasts90 days, until \w{3} \d+/);
      await open(host, "New app");
      expect(said(row(host, "New app"))).toContain("Access lastsUntil you disconnect it");
      expect(host.querySelectorAll('[data-connection] [aria-expanded="true"]').length).toBe(1);
      row(host, "New app").querySelector("button")!.click();
      await eventually(() => host.querySelectorAll('[aria-expanded="true"]').length === 0, 2_000, "closed again");
    });
  });

  test("with none connected there is no list and no switch: what it is for, and the one way on", async () => {
    daemon([], false);
    await at("/connected-apps", async (host) => {
      await says(host, "No app is connected");
      expect(said(host)).not.toContain("Let connected apps in");
      expect([...host.querySelectorAll("a")].filter((one) => one.textContent === "Connect an app").length).toBe(1);
      expect(main(host)).toEqual(["Connect an app"]);
    });
  });

  test("one switch pauses them all and lets them in again, and says which it is", async () => {
    const it = daemon([connection("a")]);
    await at("/connected-apps", async (host) => {
      await says(host, "Turn it off to pause them all. Nothing is deleted.");
      await eventually(() => inUse(host) === 1, 2_000, "Zed drawn as in use");
      box(host, "Let connected apps in").click();
      await says(host, "All apps are paused. They get in again when you turn this on.");
      expect(toasts(host)).toContain("AppliedConnected apps are paused");
      expect([rows(host).length, inUse(host)]).toEqual([1, 0]);
      expect(it.now.asked).toEqual([{ method: "PUT", path: "/mcp-server", body: { enabled: false } }]);
      it.now.refuse = "Only an admin can change this.";
      box(host, "Let connected apps in").click();
      await says(host, "Only an admin can change this.");
      expect(it.now.enabled).toBe(false);
    });
  });

  test("disconnecting asks first: kept, nothing is asked of the daemon; said yes, it is gone", async () => {
    const it = daemon([connection("a"), connection("c", { app: "hermes", name: "Hermes" })]);
    await at("/connected-apps", async (host) => {
      await open(host, "Hermes");
      press(host, "Disconnect");
      await says(host, "Disconnect Hermes?It loses access at once. What it saved stays in your memory.");
      press(host, "Keep it");
      await eventually(() => !said(host).includes("Disconnect Hermes?"), 2_000, "the question gone");
      expect(it.now.asked).toEqual([]);
      press(host, "Disconnect");
      await says(host, "Disconnect Hermes?");
      it.now.refuse = "That did not work. Try again.";
      press(host, "Disconnect");
      // Refused, it is read where the person is, on that app.
      await eventually(() => said(row(host, "Hermes")).includes("That did not work. Try again."), 3_000, "why");
      it.now.refuse = null;
      press(host, "Disconnect");
      await eventually(() => rows(host).length === 1, 3_000, "one left");
      expect(said(host)).toContain("Zed");
      expect(it.now.asked.at(-1)).toEqual({ method: "DELETE", path: "/mcp-server/tokens/c" });
    });
  });

  test("somebody who is no admin is told whose page it is, and nothing is asked for them", async () => {
    const it = daemon([connection("a")]);
    const me = WIRE["/auth/me"] as { user: object };
    const reader = { "/auth/me": ok({ ...me, role: "operator", user: { ...me.user, role: "operator" } }) };
    for (const path of ["/connected-apps", "/connected-apps/new", "/connected-apps/new?app=zed", "/connected-apps/a", "/connected-apps/a?step=setup"]) {
      await at(path, async (host) => {
        await says(host, "Admins only");
        expect(main(host)).toEqual([]);
      }, reader);
    }
    expect([it.now.reads, it.now.asked]).toEqual([0, []]);
  });
});

describe("connecting one", () => {
  test("picked, given little, set up: its key is shown by its ends and copied whole, and its first call is seen", async () => {
    const it = daemon([connection("a")]);
    const copied = clipboard();
    await at("/connected-apps", async (host, app) => {
      await says(host, "Let connected apps in");
      follow(host, "Connect an app");
      await says(host, "Which app do you want to connect?");
      host.querySelector<HTMLElement>('a[href*="app=openclaw"]')!.click();
      await says(host, "What OpenClaw may do");
      // Narrow until somebody says more: one agent to ask, for whoever reads the page, and nothing that is kept.
      expect(["Ask your agents", "Read memory", "Save conversations"].map((label) => box(host, label).checked)).toEqual([true, false, false]);
      expect(host.querySelectorAll("[data-told]").length).toBe(1);
      expect([...host.querySelectorAll("select")].map((one) => one.selectedOptions[0]!.textContent)).toEqual(["Mira", "90 days"]);
      // Tamu has no account: nobody an agent could be told it speaks for.
      expect([...host.querySelectorAll("select")][0]!.textContent).toBe("MiraDimas");
      expect([...host.querySelectorAll<HTMLElement>("[data-agent-chip]")].map((one) => one.dataset.agentChip)).toEqual(["nova"]);
      press(host, "Next: set it up");
      await says(host, "Set up OpenClaw");
      expect(it.now.asked).toEqual([{ method: "POST", path: "/mcp-server/tokens", body: { person: "mira", agents: ["nova"], scopes: ["agents"], ttl_days: 90, app: "openclaw", name: "OpenClaw" } }]);
      expect([app.location(), app.search()]).toEqual(["/connected-apps/fresh", { step: "setup" }]);

      const key = "nmcp_EXAMPLE-1-not-a-real-key";
      expect(host.innerHTML).not.toContain(key);
      expect(said(step(host, 1))).toContain("nmcp_••••••-key");
      expect(said(step(host, 1))).toContain("Your key is in it. It is shown this one time.");
      expect(said(step(host, 3))).toContain("Waiting for the first call");
      expect(said(step(host, 3))).toContain("“Ask Nova in Nouride what it is working on.”");
      expect([ticked(host), main(host), looksAgain(app)]).toEqual([[], ["Copy"], [2_000]]);
      step(host, 1).querySelector("button")!.click();
      await eventually(() => ticked(host).length === 1, 2_000, "its first step done");
      expect(copied).toEqual([`openclaw mcp add nouride --url ${dom.location.origin}/mcp \\\n  --transport streamable-http --no-probe \\\n  --header "Authorization=Bearer ${key}"`]);
      step(host, 2).querySelector("button")!.click();
      await eventually(() => ticked(host).length === 2, 2_000, "its second step done");
      expect(copied[1]).toStartWith("When I ask for one of my agents");
      expect(copied[1]).not.toContain("memory");

      it.calls("fresh");
      await says(host, "OpenClaw is connected");
      expect([ticked(host), main(host)]).toEqual([[1, 2, 3], ["Done"]]);
      await eventually(() => looksAgain(app)[0] === false, 2_000, "nothing asked again and again any more");
      // Its first key: there is no older one to speak of.
      expect(said(step(host, 1))).not.toContain("The old one");
      const reads = it.now.reads;
      press(host, "Done");
      await eventually(() => app.location() === "/connected-apps", 2_000, "the list");
      await eventually(() => rows(host).length === 2, 2_000, "both");
      expect(it.now.reads - reads).toBeLessThanOrEqual(1);
      // The page has let go of the key: its set-up now offers a new one.
      await open(host, "OpenClaw");
      app.back();
      await says(host, "Make a new key");
    });
  });

  test("everything a person turns on, picks or adds is what the connection is made with", async () => {
    const it = daemon([connection("a")]);
    await at("/connected-apps/new?app=other", async (host) => {
      await says(host, "What the app may do");
      for (const label of ["Read memory", "Save conversations", "Ask your agents"]) await flip(host, label);
      choose(host, "Acts for", "dimas");
      await eventually(() => host.querySelectorAll("select")[0]!.value === "dimas", 2_000, "for Dimas");
      choose(host, "Access lasts", "0");
      await eventually(() => host.querySelectorAll("select")[1]!.value === "0", 2_000, "with no end");
      await dropdown(host, "Add an agent").pick("Sari");
      await eventually(() => host.querySelectorAll("[data-agent-chip]").length === 2, 2_000, "two agents");
      expect(host.querySelectorAll("[data-told]").length).toBe(2);
      press(host, "Next: set it up");
      await says(host, "Set up the app");
      // It has no name of its own until it says one at its first call.
      expect(it.now.asked[0]!.body).toEqual({ person: "dimas", agents: ["nova", "sari"], scopes: ["memory", "personas", "memory:write"], ttl_days: 0, app: "other" });
      expect(said(step(host, 2))).toContain("search my Nouride memory");
      expect(said(step(host, 2))).not.toContain("When I ask for one of my agents");
      expect(said(step(host, 3))).toContain("“What do you know about me from Nouride?”");
    });
  });

  test("what only a trusted app is given is folded, all off; how much is on is read without opening it, and whose key it is", async () => {
    const it = daemon([connection("a")]);
    await at("/connected-apps/new?app=zed", async (host) => {
      await says(host, "What Zed may do");
      expect(box(host, "Missions and automations").checked).toBe(false);
      expect(said(more(host))).toBe("More accessAll off. For an app you trust with your whole Nouride.");
      await unfold(host);
      const labels = ["Start missions", "Answer approvals", "Run commands", "Change settings", "Use saved secrets"];
      expect(labels.map((label) => [box(host, label).checked, box(host, label).disabled])).toEqual(labels.map(() => [false, false]));
      expect(said(host)).not.toContain("Whoever gets hold of this app");
      // Starting them is no use to an app that cannot see them.
      await flip(host, "Start missions");
      await eventually(() => box(host, "Missions and automations").checked, 2_000, "missions seen with it");
      expect(said(more(host))).toContain("1 on. For an app you trust with your whole Nouride.");
      expect(said(more(host))).toEndWith("Whoever gets hold of this app, or its key, can do this too.");
      await flip(host, "Run commands");
      await flip(host, "Use saved secrets");
      more(host).querySelector("button")!.click();
      await eventually(() => said(more(host)) === "More access3 on. For an app you trust with your whole Nouride.", 2_000, "folded, with how many are on");
      // The app is told of nothing new: these are done when somebody asks it to.
      expect(host.querySelectorAll("[data-told]").length).toBe(1);
      press(host, "Next: set it up");
      await says(host, "Set up Zed");
      expect((it.now.asked[0]!.body as { scopes: string[] }).scopes).toEqual(["agents", "missions", "schedules", "missions:start", "exec", "secrets"]);
    });
  });

  test("changing settings and using saved secrets is off, and says why, for an app of somebody who is no admin", async () => {
    const it = daemon([connection("a")]);
    await at("/connected-apps/new?app=zed", async (host) => {
      await says(host, "What Zed may do");
      await unfold(host);
      for (const label of ["Run commands", "Change settings", "Use saved secrets"]) await flip(host, label);
      choose(host, "Acts for", "dimas");
      await eventually(() => box(host, "Change settings").disabled, 2_000, "not for Dimas");
      expect(["Run commands", "Change settings", "Use saved secrets"].map((label) => [box(host, label).checked, box(host, label).disabled])).toEqual([[true, false], [false, true], [false, true]]);
      expect(said(more(host)).split("Only for an app that acts for an admin.").length - 1).toBe(2);
      expect(said(more(host))).toContain("1 on.");
      press(host, "Next: set it up");
      await says(host, "Set up Zed");
      // What the page does not show as on is not asked for: the daemon would refuse all of it.
      expect(it.now.asked[0]!.body).toMatchObject({ person: "dimas", scopes: ["agents", "exec"] });
    });
  });

  test("where a command runs as Nouride itself, running one is an admin's app's too, and says how much it is", async () => {
    const it = daemon([connection("a", { person: "dimas", scopes: ["agents", "exec"] })]);
    it.now.adminScopes = ["exec", "admin", "secrets"];
    await at("/connected-apps/new?app=zed", async (host) => {
      await says(host, "What Zed may do");
      await unfold(host);
      expect(said(more(host))).toContain("Run commandsOn this machine, as the agent it asks. With that it can do all that an admin can.");
      await flip(host, "Run commands");
      choose(host, "Acts for", "dimas");
      await eventually(() => box(host, "Run commands").disabled, 2_000, "not for Dimas");
      expect([box(host, "Run commands").checked, box(host, "Answer approvals").disabled]).toEqual([false, false]);
      expect(said(more(host)).split("Only for an app that acts for an admin.").length - 1).toBe(3);
      expect(said(more(host))).toContain("All off.");
      press(host, "Next: set it up");
      await says(host, "Set up Zed");
      expect(it.now.asked[0]!.body).toMatchObject({ person: "dimas", scopes: ["agents"] });
    });
    // One that was given it before may not do it either, and is listed as that.
    await at("/connected-apps", async (host) => {
      await open(host, "Zed");
      expect(said(row(host, "Zed"))).toContain("May doAsk your agentsAccess lasts");
    });
  });

  test("an app that may answer approvals is said to, where asking the agents is switched on", async () => {
    daemon([connection("a")]);
    await at("/connected-apps/new?app=zed", async (host) => {
      await says(host, "What needs your yes still asks you.");
      await unfold(host);
      await flip(host, "Answer approvals");
      await says(host, "What needs your yes, it can answer for you.");
      expect(said(host)).not.toContain("still asks you");
      await flip(host, "Answer approvals");
      await says(host, "What needs your yes still asks you.");
    });
  });

  test("an app that may do nothing, or has no agent, cannot be made", async () => {
    const it = daemon([connection("a")]);
    const next = (host: HTMLElement) => [...host.querySelectorAll("button")].find((one) => one.textContent === "Next: set it up")!;
    await at("/connected-apps/new?app=zed", async (host) => {
      await says(host, "What Zed may do");
      expect(next(host).disabled).toBe(false);
      box(host, "Ask your agents").click();
      await eventually(() => next(host).disabled, 2_000, "nothing it may do");
      box(host, "Ask your agents").click();
      await eventually(() => !next(host).disabled, 2_000, "something again");
      (host.querySelector('[aria-label="Take Nova off"]') as HTMLElement).click();
      await says(host, "None yet. Add at least one.");
      expect(next(host).disabled).toBe(true);
    });
    await at("/connected-apps/new?app=zed", async (host) => {
      await says(host, "Nobody yet. An app acts for someone in People who has an account here.");
      expect(next(host).disabled).toBe(true);
    }, { "/people": ok({ people: [{ key: "tamu", name: "Tamu" }] }), "/people/me": ok({ person: null }) });
    expect(it.now.asked).toEqual([]);
  });

  test("the first app lets connected apps in; where others are paused, that stays, and its set-up offers it", async () => {
    const first = daemon([], false);
    await at("/connected-apps/new?app=zed", async (host) => {
      await says(host, "What Zed may do");
      press(host, "Next: set it up");
      await says(host, "Waiting for the first call");
      expect(first.now.asked.map(({ method, path }) => `${method} ${path}`)).toEqual(["POST /mcp-server/tokens", "PUT /mcp-server"]);
      expect(first.now.enabled).toBe(true);
    });
    lent.giveBack();
    const paused = daemon([connection("a")], false);
    await at("/connected-apps/new?app=zed", async (host) => {
      await says(host, "What Zed may do");
      press(host, "Next: set it up");
      await says(host, "All apps are paused, so Zed cannot get in yet.");
      expect([paused.now.enabled, main(host)]).toEqual([false, ["Let connected apps in"]]);
      press(host, "Let connected apps in");
      await says(host, "Waiting for the first call");
      expect(toasts(host)).toContain("AppliedConnected apps are let in");
      expect(paused.now.enabled).toBe(true);
    });
  });

  test("refused, the reason is read on the step, with what was chosen still there", async () => {
    const it = daemon([connection("a")]);
    it.now.refuse = "This agent is not here any more.";
    await at("/connected-apps/new?app=zed", async (host, app) => {
      await says(host, "What Zed may do");
      box(host, "Read memory").click();
      press(host, "Next: set it up");
      await says(host, "This agent is not here any more.");
      expect([app.location(), box(host, "Read memory").checked]).toEqual(["/connected-apps/new", true]);
    });
  });

  test("a step back changes that connection and goes on with it, and never makes a second", async () => {
    const it = daemon([connection("a")]);
    await at("/connected-apps/new?app=zed", async (host, app) => {
      await says(host, "What Zed may do");
      press(host, "Next: set it up");
      await says(host, "Set up Zed");
      follow(host, "Access");
      await says(host, "What Zed may do");
      expect(host.querySelector('[aria-current="step"]')?.textContent).toBe("2. Access");
      box(host, "Read memory").click();
      press(host, "Next: set it up");
      await says(host, "Set up Zed");
      expect(it.now.asked.map(({ method, path }) => `${method} ${path}`)).toEqual(["POST /mcp-server/tokens", "PATCH /mcp-server/tokens/fresh"]);
      expect(it.now.asked[1]!.body).toEqual({ scopes: ["agents", "memory", "personas"] });
      // The key is the page's still: nothing was lost by going back.
      expect(said(step(host, 1))).toContain("nmcp_••••••-key");
      expect(said(step(host, 2))).toContain("search my Nouride memory");
      expect(app.search()).toEqual({ step: "setup" });
    });
  });

  test("the browser's own way back from the set-up is which app it is, so nothing is made twice by it", async () => {
    const it = daemon([connection("a")]);
    await at("/connected-apps/new", async (host, app) => {
      await says(host, "Which app do you want to connect?");
      follow(host, "Zededitor");
      await says(host, "What Zed may do");
      press(host, "Next: set it up");
      await says(host, "Set up Zed");
      app.back();
      await says(host, "Which app do you want to connect?");
      expect(app.search()).toEqual({});
      expect(it.now.asked.map(({ method, path }) => `${method} ${path}`)).toEqual(["POST /mcp-server/tokens"]);
    });
  });

  test("an app that takes its parts apart is connected once each was copied", async () => {
    daemon([connection("fresh", { app: "t3-code", name: "T3 Code", lastUsedAt: null })]);
    const copied = clipboard();
    await at("/connected-apps/fresh?step=setup", async (host) => {
      await says(host, "Set up T3 Code");
      press(host, "Make a new key");
      await says(host, "The key is shown this one time.");
      const copies = () => [...step(host, 1).querySelectorAll("button")];
      expect(copies().map((one) => one.getAttribute("aria-label"))).toEqual(["Copy: Address", "Copy: Header", "Copy: Its value"]);
      copies()[0]!.click();
      copies()[2]!.click();
      await eventually(() => copied.length === 2, 2_000, "two copied");
      expect(ticked(host)).toEqual([]);
      copies()[1]!.click();
      await eventually(() => ticked(host).length === 1, 2_000, "all three");
      expect(copied).toEqual([`${dom.location.origin}/mcp`, "Bearer nmcp_EXAMPLE-1-not-a-real-key", "Authorization"]);
    });
  });

  test("a browser that will not copy leaves the key to be read", async () => {
    daemon([connection("fresh", { lastUsedAt: null })]);
    clipboard(false);
    await at("/connected-apps/fresh?step=setup", async (host) => {
      await says(host, "Make a new key");
      press(host, "Make a new key");
      await says(host, "nmcp_••••••-key");
      expect(host.innerHTML).not.toContain("nmcp_EXAMPLE-1-not-a-real-key");
      step(host, 1).querySelector("button")!.click();
      await says(host, "The browser did not copy it. Select it here and copy it yourself.");
      expect(said(step(host, 1))).toContain("Bearer nmcp_EXAMPLE-1-not-a-real-key");
      expect(ticked(host)).toEqual([]);
    });
  });
});

describe("an app that signs in by itself", () => {
  /** Whether this page was opened over https, at `origin`. */
  const openedAt = (origin: string) => lent.stub(dom.location, { get origin() { return origin; }, get protocol() { return new URL(origin).protocol; } });

  test("is given this Nouride's address alone, and its yes is asked for when it comes back", async () => {
    const it = daemon([connection("a")]);
    it.now.outside = "https://nouride.example";
    const copied = clipboard();
    await at("/connected-apps/new", async (host) => {
      await says(host, "Which app do you want to connect?");
      host.querySelector<HTMLElement>('a[href*="app=chatgpt"]')!.click();
      await says(host, "What ChatGPT may do");
      press(host, "Next: set it up");
      await says(host, "Set up ChatGPT");
      expect(it.now.asked).toEqual([{ method: "POST", path: "/mcp-server/tokens", body: { person: "mira", agents: ["nova"], scopes: ["agents"], ttl_days: 90, app: "chatgpt", name: "ChatGPT", signs_in: true } }]);
      expect(said(step(host, 1))).toContain("https://nouride.example/mcp");
      expect(said(step(host, 1))).toContain("No key to paste: ChatGPT brings you back here to say yes.");
      expect(said(host)).not.toMatch(/nmcp_|Make a new key|shown this one time/);
      expect([ticked(host), main(host)]).toEqual([[], ["Copy"]]);
      step(host, 1).querySelector("button")!.click();
      await eventually(() => ticked(host).length === 1, 2_000, "its first step done");
      expect(copied).toEqual(["https://nouride.example/mcp"]);
      expect(said(step(host, 3))).toContain("Waiting for the first call");
      it.calls("fresh");
      await says(host, "ChatGPT is connected");
    });
  });

  test("is told of no address where the internet has none for this server, and of the one it gets by itself", async () => {
    const it = daemon([connection("fresh", { app: "claude", name: "Claude", signsIn: true, lastUsedAt: null })]);
    clipboard();
    await at("/connected-apps/fresh?step=setup", async (host) => {
      await says(host, "Claude comes in from the internet, and this server has no public address yet.");
      expect(step(host, 1).querySelector("a")!.getAttribute("href")).toStartWith("https://nouride.com/docs/");
      expect([step(host, 1).querySelectorAll("button").length, said(step(host, 1)).includes("/mcp")]).toEqual([0, false]);
      it.now.outside = "https://nouride.example";
      await says(host, "https://nouride.example/mcp");
    });
  });

  test("comes by this page's own address where that is one it can sign in to, and by the internet's where there is one", async () => {
    const it = daemon([connection("fresh", { app: "claude", name: "Claude", signsIn: true, lastUsedAt: null })]);
    openedAt("https://agents.example");
    await at("/connected-apps/fresh?step=setup", async (host) => {
      await says(host, "https://agents.example/mcp");
      it.now.outside = "https://nouride.example";
      await says(host, "https://nouride.example/mcp");
      expect(said(step(host, 1))).not.toContain("https://agents.example");
    });
  });

  test("set up again it gets no key: it goes on as it is until it has signed in again", async () => {
    const it = daemon([connection("a", { app: "chatgpt", name: "ChatGPT", signsIn: true }), connection("b", { app: "other", name: "Claude Code", signsIn: true })]);
    clipboard();
    await at("/connected-apps", async (host, app) => {
      // One on the reader's own computer comes to this device's own address; one that lives on the internet cannot.
      for (const [id, name, words] of [["b", "Claude Code", `In the app, add Nouride by this address and sign in from there.${dom.location.origin}/mcp`], ["a", "ChatGPT", "ChatGPT comes in from the internet"]] as const) {
        await open(host, name);
        press(host, "Set it up again");
        await says(host, `Set up ${name}`);
        expect(it.now.asked.at(-1)).toEqual({ method: "POST", path: `/mcp-server/tokens/${id}/key`, body: {} });
        expect(said(step(host, 1))).toContain(words);
        expect(said(host)).not.toMatch(/nmcp_|null|Make a new key/);
        expect(said(step(host, 3))).toContain("Waiting for the first call");
        it.calls(id);
        await says(host, `${name} is connected`);
        press(host, "Done");
        await eventually(() => app.location() === "/connected-apps", 2_000, "the list");
      }
    });
  });
});

describe("one that is connected", () => {
  test("changing its access sends what was changed, and nothing when nothing was", async () => {
    const it = daemon([connection("a", { agents: ["nova", "kelana"], scopes: ["personas", "memory", "agents"] })]);
    await at("/connected-apps", async (host, app) => {
      await open(host, "Zed");
      follow(host, "Change access");
      await says(host, "What Zed may do");
      expect(host.querySelector('[aria-label="Steps"]')).toBeNull();
      // The end it has is what stands there: opening the page and saving gives it no more time.
      expect([...host.querySelectorAll("select")][1]!.selectedOptions[0]!.textContent).toMatch(/^Until \w{3} \d+/);
      // One turned off and on again is as it was, in whatever order the page now has them.
      for (const on of [false, true]) {
        box(host, "Read memory").click();
        await eventually(() => box(host, "Read memory").checked === on, 2_000, `reading memory ${on ? "on" : "off"}`);
      }
      press(host, "Save");
      await eventually(() => app.location() === "/connected-apps", 3_000, "the list");
      expect(it.now.asked).toEqual([]);
      await open(host, "Zed");
      follow(host, "Change access");
      await says(host, "What Zed may do");
      box(host, "Ask your agents").click();
      await eventually(() => !box(host, "Ask your agents").checked, 2_000, "asking off");
      (host.querySelector('[aria-label="Take Kelana off"]') as HTMLElement).click();
      await eventually(() => host.querySelectorAll("[data-agent-chip]").length === 1, 2_000, "one agent");
      choose(host, "Access lasts", "365");
      await eventually(() => host.querySelectorAll("select")[1]!.value === "365", 2_000, "a year");
      press(host, "Save");
      await eventually(() => app.location() === "/connected-apps", 3_000, "the list again");
      expect(it.now.asked).toEqual([{ method: "PATCH", path: "/mcp-server/tokens/a", body: { agents: ["nova"], scopes: ["personas", "memory"], ttl_days: 365 } }]);
      expect(dom.document.body.textContent).toContain("Access changed");
    });
  });

  test("one for somebody who may only look is said to only read, in the list and where it is changed", async () => {
    const it = daemon([connection("a", { person: "dimas", scopes: ["agents", "exec"], standing: "reads" })]);
    it.now.stands.dimas = "reads";
    const words = "The app only reads, since Dimas may only look here.";
    await at("/connected-apps", async (host) => {
      await open(host, "Zed");
      expect(said(row(host, "Zed"))).toContain(`May do${words}Access lasts`);
      follow(host, "Change access");
      await says(host, "What Zed may do");
      expect(host.querySelector("select")!.closest("label")!.textContent).toEndWith(words);
      // Somebody else's app does what it is given.
      choose(host, "Acts for", "mira");
      await eventually(() => !said(host).includes("only reads"), 2_000, "the note is gone");
      choose(host, "Acts for", "dimas");
      await says(host, words);
    });
    // And before one is made.
    await at("/connected-apps/new?app=zed", async (host) => {
      await says(host, "What Zed may do");
      expect(said(host)).not.toContain("only reads");
      choose(host, "Acts for", "dimas");
      await says(host, words);
    });
  });

  test("one that does nothing now is stopped in the list, and says why: its person is kept out, or has that account no more", async () => {
    const lit = (host: HTMLElement, name: string) => row(host, name).querySelector(".rounded-full")!.className.includes("bg-success");
    const it = daemon([connection("a", { person: "dimas", standing: "out" }), connection("b", { name: "Codex", app: "other", standing: "gone" }), connection("c", { name: "Hermes", app: "hermes" })]);
    it.now.stands.dimas = "out";
    await at("/connected-apps", async (host, app) => {
      await says(host, "Hermes");
      expect(["Zed", "Codex", "Hermes"].map((name) => [said(row(host, name)).includes("Stopped"), lit(host, name)])).toEqual([[true, false], [true, false], [false, true]]);
      await open(host, "Zed");
      expect(said(row(host, "Zed"))).toContain("May doThe app does nothing while Dimas can't sign in here.Access lasts");
      await open(host, "Codex");
      expect(said(row(host, "Codex"))).toContain("May doThe app does nothing, since the account it used is no longer Mira's. Set it up again.Access lasts");
      follow(host, "Change access");
      await says(host, "What Codex may do");
      // It is hers from here on by the account she has now, and nothing holds that one back.
      expect(said(host)).not.toContain("The app does nothing");
      press(host, "Save");
      await eventually(() => app.location() === "/connected-apps", 3_000, "the list");
      expect(it.now.asked).toEqual([{ method: "PATCH", path: "/mcp-server/tokens/b", body: { person: "mira" } }]);
    });
    await at("/connected-apps/new?app=zed", async (host) => {
      await says(host, "What Zed may do");
      choose(host, "Acts for", "dimas");
      await says(host, "The app does nothing while Dimas can't sign in here.");
    });
  });

  test("one that acts for an admin who is none any more may do less, and is read and saved as that", async () => {
    const it = daemon([connection("a", { person: "dimas", scopes: ["agents", "exec", "admin", "secrets"] })]);
    await at("/connected-apps", async (host, app) => {
      await open(host, "Zed");
      expect(said(row(host, "Zed"))).toContain("May doAsk your agents, run commandsAccess lasts");
      follow(host, "Change access");
      await says(host, "What Zed may do");
      expect(said(more(host))).toContain("1 on.");
      press(host, "Save");
      await eventually(() => app.location() === "/connected-apps", 3_000, "the list");
      expect(it.now.asked).toEqual([{ method: "PATCH", path: "/mcp-server/tokens/a", body: { scopes: ["agents", "exec"] } }]);
    });
    // The same for somebody who is one: all of it, and nothing to save.
    it.now.asked.length = 0;
    it.now.admins.push("dimas");
    it.now.tokens = [connection("a", { person: "dimas", scopes: ["agents", "exec", "admin", "secrets"] })];
    await at("/connected-apps", async (host, app) => {
      await open(host, "Zed");
      expect(said(row(host, "Zed"))).toContain("May doAsk your agents, run commands, change settings, use saved secretsAccess lasts");
      follow(host, "Change access");
      await says(host, "What Zed may do");
      expect(said(more(host))).toContain("3 on.");
      press(host, "Save");
      await eventually(() => app.location() === "/connected-apps", 3_000, "the list");
      expect(it.now.asked).toEqual([]);
    });
  });

  test("set up again it gets a new key; the one it has works until the app uses the new one", async () => {
    const it = daemon([connection("a")]);
    await at("/connected-apps", async (host, app) => {
      await open(host, "Zed");
      press(host, "Set it up again");
      await says(host, "Set up Zed");
      expect([it.now.asked, app.search()]).toEqual([[{ method: "POST", path: "/mcp-server/tokens/a/key", body: {} }], { step: "setup" }]);
      await says(host, "The old one works until the app uses this one.");
      // It was used before, with the other key: that is not the call waited for.
      expect(said(step(host, 3))).toContain("Waiting for the first call");
      it.calls("a");
      await says(host, "Zed is connected");
      expect(said(step(host, 1))).not.toContain("The old one");
    });
  });

  test("one whose access has ended says so where its key would be, and how long a new one lasts", async () => {
    daemon([connection("a", { expiresAt: Date.now() - DAY })]);
    await at("/connected-apps/a?step=setup", async (host) => {
      await says(host, "Its access has ended. A new key starts it again, for as long as before.");
    });
  });

  test("one that acts for somebody with no account any more still shows whom", async () => {
    // Tamu is still in People, by name; the other is gone from it, and only the key is left.
    for (const [person, name] of [["tamu", "Tamu"], ["lama", "lama"]] as const) {
      daemon([connection("a", { person })]);
      await at("/connected-apps/a", async (host) => {
        await says(host, "What Zed may do");
        await eventually(() => host.querySelectorAll("select")[0]?.options.length === 3, 3_000, "everybody");
        expect(host.querySelectorAll("select")[0]!.selectedOptions[0]!.textContent).toBe(name);
      });
      lent.giveBack();
    }
  });

  test("an address of one that is gone says so, with the way to the others", async () => {
    daemon([connection("a")]);
    await at("/connected-apps/zzz", async (host) => {
      await says(host, "This app is not connected");
      expect(buttons(host)).not.toContain("Save");
      expect(main(host)).toEqual(["Connected apps"]);
    });
  });
});

describe("changed by somebody else while its page is open", () => {
  test("saving gives back nothing they took away, and keeps what this person changed", async () => {
    const it = daemonOf(lent, [connection("a", { agents: ["nova", "kelana"], scopes: ["agents", "memory", "exec"] })]);
    await at("/connected-apps/a", async (host, app) => {
      await says(host, "What Zed may do");
      await flip(host, "Read memory");
      // Another admin takes "Run commands" and an agent away; the page reads the connections again.
      it.now.tokens = it.now.tokens.map((one) => ({ ...one, agents: ["nova"], scopes: ["agents", "memory"] }));
      await app.queryClient.invalidateQueries({ queryKey: ["mcp-server"] });
      await eventually(() => said(more(host)).includes("All off"), 3_000, "read again");
      choose(host, "Access lasts", "365");
      press(host, "Save");
      await eventually(() => app.location() === "/connected-apps", 3_000, "saved");
      expect(it.now.asked.at(-1)!.body).toEqual({ scopes: ["agents"], ttl_days: 365 });
    });
  });
});

describe("from an update until the daemon is started anew", () => {
  const LATER = "Nouride is finishing an updateIt restarts by itself once nothing is running. You can connect an app, or change one, after that.";
  const before = (enabled = true) => {
    const it = daemon([connection("a", { label: "claude_code", scopes: ["memory", "personas"] }), connection("b", { label: "zed", scopes: ["memory:write"], expiresAt: null })], enabled);
    it.now.older = true;
    return it;
  };

  test("the keys of before are listed by the name they were made under, paused and taken back", async () => {
    const it = before();
    await at("/connected-apps", async (host) => {
      await open(host, "claude_code");
      expect(said(row(host, "claude_code"))).toMatch(/^CCclaude_codeFor Mira, with NovaUsed 5 min agoMay doRead memoryAccess lastsUntil \w{3} \d+/);
      await open(host, "zed");
      expect(said(row(host, "zed"))).toContain("May doSave conversationsAccess lastsUntil you disconnect it");
      press(host, "Disconnect");
      await says(host, "Disconnect zed?");
      press(host, "Disconnect");
      await eventually(() => rows(host).length === 1, 3_000, "one left");
      box(host, "Let connected apps in").click();
      await says(host, "All apps are paused.");
      expect(it.now.asked).toEqual([{ method: "DELETE", path: "/mcp-server/tokens/b" }, { method: "PUT", path: "/mcp-server", body: { enabled: false } }]);
    });
  });

  test("connecting one, changing what one may do and setting it up again wait for the restart, and are asked of nobody", async () => {
    const it = before();
    await at("/connected-apps", async (host) => {
      await says(host, "Connect an app");
      follow(host, "Connect an app");
      await says(host, "Which app do you want to connect?");
      follow(host, "Zededitor");
      await says(host, LATER);
      expect(main(host)).toEqual([]);
    });
    for (const pressed of [(host: HTMLElement) => follow(host, "Change access"), (host: HTMLElement) => press(host, "Set it up again")]) {
      await at("/connected-apps", async (host) => {
        await open(host, "claude_code");
        pressed(host);
        await says(host, LATER);
        expect(main(host)).toEqual([]);
      });
    }
    expect(it.now.asked).toEqual([]);
  });
});
