/**
 * An app's sessions saved automatically, clicked through as a person does it: the switch and what is said beside it, the
 * one command for the computer the app is on, the wait for that computer, one computer more, and turning it off.
 */

import { afterEach, describe, expect, test } from "bun:test";
import type { McpSessions, McpTokenView } from "@nouride/wire";
import { forgetKey, sessionsOf } from "@/modules/connected-apps/lib/keys";
import { borrowedGlobals, clipboardOf } from "./borrowed-globals.ts";
import { at, box, choose, connection, daemonOf, flip, follow, main, said, says, sessionsStep, ticked, toasts, UNHEARD } from "./connected-apps-bench.ts";
import { dom, press, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();
const lent = borrowedGlobals();
afterEach(() => {
  lent.giveBack();
  for (const id of ["a", "fresh"]) for (const key of [id, sessionsOf(id)]) forgetKey(key);
});

const SWITCH = "Save sessions automatically";
const MINUTE = 60_000;
const daemon = (tokens: McpTokenView[] = [], enabled = true) => daemonOf(lent, tokens, enabled);
/** Claude Code, connected and in use; `sessions` over how their saving goes. */
const claude = ({ sessions = {}, ...more }: Omit<Partial<McpTokenView>, "sessions"> & { sessions?: Partial<McpSessions> } = {}) =>
  connection("a", { app: "claude-code", name: "Claude Code", sessions: { app: "claude-code", ...UNHEARD, ...sessions }, ...more });
const saving = (sessions: Partial<McpSessions> = {}, more: Partial<McpTokenView> = {}) => claude({ scopes: ["agents", "sessions"], ...more, sessions });
const switches = (host: HTMLElement) => [...host.querySelectorAll("label")].map((one) => said(one)).filter((one) => one.startsWith(SWITCH));
const comes = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>("[data-sessions]")].map(said);
const openRow = async (host: HTMLElement) => {
  await eventually(() => host.querySelector("[data-connection]") !== null, 3_000, "the row");
  host.querySelector<HTMLElement>("[data-connection] button")!.click();
  await says(host, "Access lasts");
};
const row = (host: HTMLElement) => said(host.querySelector<HTMLElement>("[data-connection]")!);
const asked = (it: ReturnType<typeof daemon>) => it.now.asked.map(({ method, path }) => `${method} ${path}`);

describe("the switch", () => {
  test("is there for an app whose sessions can be saved so, off, with what is sent said beside it", async () => {
    daemon([connection("a")]);
    for (const [app, name, there] of [["claude-code", "Claude Code", true], ["codex", "Codex", true], ["zed", "Zed", false], ["claude", "Claude", false], ["other", "the app", false]] as const) {
      await at(`/connected-apps/new?app=${app}`, async (host) => {
        await says(host, `What ${name} may do`);
        expect([app, switches(host).length]).toEqual([app, there ? 1 : 0]);
        if (!there) return;
        expect(box(host, SWITCH).checked).toBe(false);
        expect(switches(host)[0]).toContain("Sends what you write in it and what it answers, each time a session is over.");
        expect(comes(host)).toEqual([]);
        await flip(host, SWITCH);
        expect(comes(host)).toEqual(["One command to run on the computer where you use it. You get it in the next step."]);
      });
    }
  });

  test("is there for a connection from before by what its app calls itself, and not on a daemon that knows none", async () => {
    const it = daemon([claude({ app: "other", label: "claude_code" })]);
    await at("/connected-apps/a", async (host) => {
      await says(host, "What Claude Code may do");
      expect(switches(host)).toHaveLength(1);
    });
    // From an update until it starts anew, the daemon knows of none of this.
    Object.assign(it.now, { sessionApps: undefined, tokens: it.now.tokens.map(({ sessions: _, ...one }) => one) });
    for (const path of ["/connected-apps/a", "/connected-apps/a?step=sessions", "/connected-apps/new?app=claude-code"]) {
      await at(path, async (host) => {
        await says(host, "What Claude Code may do");
        expect([path, switches(host)]).toEqual([path, []]);
      });
    }
  });

  test("on, the app is told no more to save a session itself", async () => {
    daemon([claude()]);
    await at("/connected-apps/a", async (host) => {
      await says(host, "What Claude Code may do");
      await flip(host, "Save conversations");
      await says(host, "save the decisions and open items when a session ends.");
      await flip(host, SWITCH);
      expect(said(host)).not.toContain("save the decisions and open items when a session ends.");
    });
  });

  test("turned off, nothing more is saved and nobody has to go to the other computer", async () => {
    const it = daemon([saving({ usedAt: 1, savedAt: 1 })]);
    await at("/connected-apps/a", async (host, app) => {
      await says(host, "What Claude Code may do");
      expect([box(host, SWITCH).checked, comes(host)]).toEqual([true, []]);
      await flip(host, SWITCH);
      expect(comes(host)).toEqual(["Nothing more is saved from then on. What was put into the app takes itself out the next time you use it there."]);
      press(host, "Save");
      await eventually(() => app.location() === "/connected-apps", 3_000, "the list");
      expect(it.now.asked).toEqual([{ method: "PATCH", path: "/mcp-server/tokens/a", body: { scopes: ["agents"] } }]);
      await openRow(host);
      expect(row(host)).not.toContain("Sessions");
    });
  });
});

describe("the command", () => {
  test("comes once it is turned on: with a key of its own, copied whole, and the computer it is for is waited for", async () => {
    const it = daemon([claude()]);
    const copied = clipboardOf(lent, dom, true);
    await at("/connected-apps/a", async (host, app) => {
      await says(host, "What Claude Code may do");
      expect(main(host)).toEqual(["Save"]);
      await flip(host, SWITCH);
      press(host, "Next: set it up");
      await says(host, "Save Claude Code's sessions");
      expect(it.now.asked).toEqual([{ method: "PATCH", path: "/mcp-server/tokens/a", body: { scopes: ["agents", "sessions"] } }, { method: "POST", path: "/mcp-server/tokens/a/session-key", body: {} }]);
      expect([app.location(), app.search()]).toEqual(["/connected-apps/a", { step: "sessions" }]);
      const key = "nmcs_EXAMPLE-1-not-a-real-key";
      expect(host.innerHTML).not.toContain(key);
      expect(said(host)).toContain("Run this once in a terminal, on the computer where you use Claude Code.");
      expect(said(host)).toContain(`curl -fsSL '${dom.location.origin}/mcp?hook=claude-code' | sh -s -- nmcs_••••••-key`);
      expect(said(host)).toContain("It covers one profile of Claude Code, the one you run it for. One you leave out, such as a profile for a client's work, sends nothing.");
      expect(said(host)).toContain("What they would remember about you from it waits for your yes, under Memory.");
      expect(said(host)).not.toContain("Each session begins");
      for (const words of ["Waiting for that computer", "~/.claude, or the folder that CLAUDE_CONFIG_DIR names", "sh ~/.claude/nouride/hook.sh remove"]) expect(said(host)).toContain(words);
      // The app is connected already: how that is done is not what the person is here for.
      expect(said(host)).not.toMatch(/Connect it|first call|when to use Nouride/);
      expect([ticked(host).length, main(host)]).toEqual([0, ["Copy"]]);
      press(host, "Copy");
      await eventually(() => ticked(host).length === 1, 2_000, "copied");
      expect(copied).toEqual([`curl -fsSL '${dom.location.origin}/mcp?hook=claude-code' | sh -s -- ${key}`]);
      it.runs("a");
      await says(host, "That computer is set up, from its next session on");
      expect(main(host)).toEqual(["Done"]);
      press(host, "Done");
      await eventually(() => app.location() === "/connected-apps" && host.querySelector("[data-connection]") !== null, 3_000, "the list");
      expect(toasts(host)).toContain("Claude Code's sessions are saved from now on");
      // The page has let go of the key.
      app.back();
      await says(host, "Add a computer");
      expect(said(host)).not.toContain("nmcs_");
    });
  });

  test("is a step of setting an app up where it was on from the start, after what connects it", async () => {
    const it = daemon([connection("a")]);
    await at("/connected-apps/new?app=codex", async (host) => {
      await says(host, "What Codex may do");
      await flip(host, SWITCH);
      press(host, "Next: set it up");
      await says(host, "Set up Codex");
      expect(it.now.asked).toMatchObject([{ path: "/mcp-server/tokens", body: { app: "codex", scopes: ["agents", "sessions"] } }, { path: "/mcp-server/tokens/fresh/session-key" }]);
      const steps = () => [...host.querySelectorAll<HTMLElement>("[data-step]")].map((one) => [one.dataset.step, said(one.querySelector("h2, p")!)]);
      expect(steps()).toEqual([["1", "Connect it"], ["2", "Tell it when to use Nouride"], ["3", "Save its sessions"], ["4", "Waiting for the first call"]]);
      expect(said(sessionsStep(host))).toContain("/mcp?hook=codex' | sh -s -- nmcs_••••••-key");
      // What an app wants besides comes with it from the daemon.
      expect(said(sessionsStep(host))).toContain("Open Codex and trust them there.");
      expect(said(sessionsStep(host))).toContain("~/.codex, or the folder that CODEX_HOME names");
      // One thing at a time: connecting it comes first, then its sessions, and Done once nothing is waited for.
      expect(main(host)).toEqual(["Copy"]);
      expect(sessionsStep(host).querySelector(".btn-primary")).toBeNull();
      it.calls("fresh");
      await says(host, "Codex is connected");
      expect(sessionsStep(host).querySelector(".btn-primary")?.textContent).toBe("Copy");
      expect(main(host)).toEqual(["Copy"]);
      it.runs("fresh");
      await says(host, "That computer is set up");
      expect(main(host)).toEqual(["Done"]);
    });
  });

  test("says what a session begins with, where the app may read the memory", async () => {
    daemon([saving({}, { scopes: ["agents", "memory", "personas", "sessions"] })]);
    await at("/connected-apps/a?step=sessions", async (host) => {
      press(host, "Make a command");
      await says(host, "Each session begins with a few lines of what they remember about you.");
    });
  });

  test("is what the person is there for, whether or not the app itself was here yet", async () => {
    const it = daemon([saving({}, { lastUsedAt: null })]);
    await at("/connected-apps/a?step=sessions", async (host) => {
      await says(host, "Make a command");
      expect(main(host)).toEqual(["Make a command"]);
      press(host, "Make a command");
      await says(host, "Waiting for that computer");
      expect(main(host)).toEqual(["Copy"]);
      it.runs("a");
      await says(host, "That computer is set up");
      expect(main(host)).toEqual(["Done"]);
    });
  });

  test("goes by the address that is good from anywhere, where there is one", async () => {
    const it = daemon([saving({ waiting: true })]);
    it.now.outside = "https://nouride.example";
    await at("/connected-apps/a?step=sessions", async (host) => {
      await says(host, "The command for it is shown one time only. Make one, and run it on the computer where you use Claude Code.");
      press(host, "Make a command");
      await says(host, "curl -fsSL 'https://nouride.example/mcp?hook=claude-code'");
    });
  });

  test("that could not be made is offered on its step, and the switch is on all the same", async () => {
    const it = daemon([claude()]);
    Object.assign(it.now, { refuse: "That did not work. Try again.", refuseAt: "/session-key" });
    await at("/connected-apps/a", async (host) => {
      await says(host, "What Claude Code may do");
      await flip(host, SWITCH);
      press(host, "Next: set it up");
      await says(host, "Save Claude Code's sessions");
      press(host, "Make a command");
      await says(host, "That did not work. Try again.");
      it.now.refuse = null;
      press(host, "Make a command");
      await says(host, "Waiting for that computer");
      expect(said(host)).not.toContain("That did not work");
    });
    for (const path of ["/connected-apps/new?app=claude-code"]) {
      Object.assign(it.now, { refuse: "That did not work. Try again." });
      await at(path, async (host) => {
        await says(host, "What Claude Code may do");
        await flip(host, SWITCH);
        press(host, "Next: set it up");
        await says(host, "Make a command");
        expect(it.now.tokens.map(({ id }) => id)).toEqual(["a", "fresh"]);
      });
    }
  });

  test("a browser that will not copy it leaves it to be read", async () => {
    daemon([saving({ waiting: true })]);
    clipboardOf(lent, dom, false);
    await at("/connected-apps/a?step=sessions", async (host) => {
      await says(host, "Make a command");
      press(host, "Make a command");
      await says(host, "nmcs_••••••-key");
      press(host, "Copy");
      await says(host, "The browser did not copy it. Select it here and copy it yourself.");
      expect(said(host)).toContain("sh -s -- nmcs_EXAMPLE-1-not-a-real-key");
    });
  });

  test("is no use while all apps are paused, which is said there with the way out", async () => {
    const it = daemon([saving({ waiting: true })], false);
    await at("/connected-apps/a?step=sessions", async (host) => {
      await says(host, "All apps are paused, so Claude Code cannot get in yet.");
      expect(main(host)).toEqual(["Let connected apps in"]);
      press(host, "Let connected apps in");
      await eventually(() => !said(host).includes("All apps are paused"), 3_000, "let in");
      expect(it.now.enabled).toBe(true);
      expect(main(host)).toEqual(["Make a command"]);
    });
  });

  test("is not there for an app it was turned off for meanwhile: what it may do is", async () => {
    daemon([claude()]);
    await at("/connected-apps/a?step=sessions", async (host) => {
      await says(host, "What Claude Code may do");
      expect(box(host, SWITCH).checked).toBe(false);
    });
  });
});

describe("an app that has its sessions saved and nothing else", () => {
  test("is set up by that one command, and is in use once its computer is", async () => {
    const it = daemon([connection("z")]);
    await at("/connected-apps/new?app=claude-code", async (host, app) => {
      await says(host, "What Claude Code may do");
      await flip(host, SWITCH);
      await flip(host, "Ask your agents");
      press(host, "Next: set it up");
      await says(host, "Set up Claude Code");
      expect(host.querySelectorAll("[data-step]").length).toBe(1);
      expect([said(host).includes("nmcp_"), main(host)]).toEqual([false, ["Copy"]]);
      it.runs("fresh");
      await says(host, "That computer is set up");
      expect(main(host)).toEqual(["Done"]);
      press(host, "Done");
      await eventually(() => app.location() === "/connected-apps", 3_000, "the list");
      const its = () => [...host.querySelectorAll<HTMLElement>("[data-connection]")].find((one) => said(one).includes("Claude Code"));
      await eventually(() => its() !== undefined, 3_000, "its row");
      expect(said(its()!)).toContain("Used just now");
    });
  });
});

describe("on the list", () => {
  test("an app says when a session of it was last saved, or what is still to be done for that", async () => {
    const now = Date.now();
    for (const [sessions, words] of [
      [{}, "SessionsNo computer is set up for it yet.Set one up"],
      [{ waiting: true }, "SessionsNo computer is set up for it yet.Set one up"],
      [{ usedAt: now - 3 * MINUTE }, "SessionsNone saved yet.Add a computer"],
      [{ usedAt: now - 3 * MINUTE, savedAt: now - 120 * MINUTE }, "SessionsLast saved 2 h ago.Add a computer"],
    ] as const) {
      daemon([saving(sessions, { lastUsedAt: now - 200 * MINUTE })]);
      await at("/connected-apps", async (host) => {
        await openRow(host);
        expect(row(host)).toContain(words);
        expect(row(host)).toContain("Ask your agents, save sessions automatically");
        // Used by whichever of the two was here last.
        expect(row(host)).toContain("usedAt" in sessions ? "Used 3 min ago" : "Used 3 h ago");
      });
      lent.giveBack();
    }
  });

  test("one more computer is a press and its command; what is there already goes on", async () => {
    const it = daemon([saving({ usedAt: Date.now() - 3 * MINUTE })]);
    await at("/connected-apps", async (host, app) => {
      await openRow(host);
      it.now.refuse = "That did not work. Try again.";
      press(host, "Add a computer");
      await eventually(() => row(host).includes("That did not work. Try again."), 3_000, "why, on its row");
      it.now.refuse = null;
      press(host, "Add a computer");
      await says(host, "Waiting for that computer");
      expect([app.location(), app.search()]).toEqual(["/connected-apps/a", { step: "sessions" }]);
      expect(asked(it)).toEqual(["POST /mcp-server/tokens/a/session-key", "POST /mcp-server/tokens/a/session-key"]);
      expect(said(host)).toContain("nmcs_••••••-key");
      follow(host, "Connected apps");
      await eventually(() => app.location() === "/connected-apps", 3_000, "the list");
    });
  });

  test("set up again it is told that a computer has it, and what one more takes", async () => {
    daemon([saving({ usedAt: Date.now() - 3 * MINUTE })]);
    await at("/connected-apps", async (host) => {
      await openRow(host);
      press(host, "Set it up again");
      await says(host, "Set up Claude Code");
      expect(said(sessionsStep(host))).toContain("This is set up on a computer that was here 3 min ago. Another one takes a command of its own.");
      expect(ticked(host)).toEqual([3]);
      // What the person came for is the app's own key.
      expect(sessionsStep(host).querySelector(".btn-primary")).toBeNull();
    });
  });
});

describe("while other things change", () => {
  test("made somebody else's, it takes a command for their computer: those of its person until now save no more", async () => {
    const it = daemon([saving({ usedAt: 1, savedAt: 1 })]);
    await at("/connected-apps/a", async (host, app) => {
      await says(host, "What Claude Code may do");
      expect([main(host), comes(host)]).toEqual([["Save"], []]);
      choose(host, "Acts for", "dimas");
      await says(host, "One command to run on the computer where you use it.");
      press(host, "Next: set it up");
      await says(host, "Save Claude Code's sessions");
      expect(app.search()).toEqual({ step: "sessions" });
      expect(it.now.asked).toEqual([{ method: "PATCH", path: "/mcp-server/tokens/a", body: { person: "dimas" } }, { method: "POST", path: "/mcp-server/tokens/a/session-key", body: {} }]);
    });
  });

  test("what else it may do is changed with it on, and no command is made for that", async () => {
    const it = daemon([saving({ usedAt: 1 })]);
    await at("/connected-apps/a", async (host, app) => {
      await says(host, "What Claude Code may do");
      await flip(host, "Read memory");
      press(host, "Save");
      await eventually(() => app.location() === "/connected-apps", 3_000, "the list");
      expect(asked(it)).toEqual(["PATCH /mcp-server/tokens/a"]);
    });
  });
});
