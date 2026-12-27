/**
 * The setup's third way to a first agent, mounted: a coding CLI on a subscription the person already pays for, under
 * the API key and Nougate. Some people have no API key, and the setup had no step they could finish. In a file of its
 * own over the shared harness (`mount-harness.ts`), the server's answers as it gives them.
 */

import { describe, expect, test } from "bun:test";
import type { CliAccountsView } from "@nouride/wire";
import { accountOf, offeredClis } from "../src/commons/components/agents/CliWay.tsx";
import { keptCli, setupStep } from "../src/modules/setup/index.page.tsx";
import { answer, dom, press, recordPosts, renderPage, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const ok = (body: unknown) => ({ status: 200, body });
const NEW = ok({ complete: false, hasAdmin: true, hasUser: true, hasProvider: false, hasAgent: false });
const cli = (id: string, name: string, more: Partial<CliAccountsView> = {}): CliAccountsView => ({ id, name, asks: true, installed: true, install: `nouride agents install ${id}`, shared: false, canLogin: true, installs: true, accounts: [], ...more });
const CLAUDE = cli("claude-code", "Claude Code", { maker: "Anthropic", version: "2.1.331", loginNote: "Signs in with a Claude subscription.", accounts: [{ name: "default", signedIn: true, agents: [] }] });
const CODEX = cli("codex", "Codex", { maker: "OpenAI", installed: false, loginNote: "Signs in with ChatGPT." });
const GROK = cli("grok", "Grok Build", { experimental: true });
const NO_JOB = ok({ job: null });
const jobs = { "/external-clis/claude-code/job": NO_JOB, "/external-clis/codex/job": NO_JOB };
const text = (host: HTMLElement) => (host.textContent ?? "").replace(/\s+/g, " ");
const choices = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>("[data-cli-choice]")].map((choice) => [choice.dataset.cliChoice, choice.querySelector("input")!.checked, text(choice)]);

describe("which coding CLIs the setup offers, and on which account", () => {
  test("the tried ones the server has or can install itself, that have a sign-in it can run: never one marked Experimental", () => {
    const hand = cli("mine", "Mine", { installed: false, installs: undefined });
    const noSignIn = cli("quiet", "Quiet", { canLogin: false });
    expect(offeredClis([CLAUDE, CODEX, GROK, hand, noSignIn]).map((one) => one.id)).toEqual(["claude-code", "codex"]);
  });

  test("an account signed in already, else its first, else a new one named as a pack means when it names none", () => {
    expect(accountOf(CLAUDE)).toEqual({ name: "default", signedIn: true, there: true });
    expect(accountOf(cli("codex", "Codex", { accounts: [{ name: "work", signedIn: false, agents: [] }, { name: "home", signedIn: true, agents: [] }] }))).toEqual({ name: "home", signedIn: true, there: true });
    expect(accountOf(cli("codex", "Codex", { accounts: [{ name: "work", signedIn: null, agents: [] }] }))).toEqual({ name: "work", signedIn: false, there: true });
    expect(accountOf(CODEX)).toEqual({ name: "default", signedIn: false, there: false });
  });
});

describe("which step the setup is at", () => {
  const at = (hasProvider: boolean, hasAgent: boolean, complete: boolean, chosen = false) => setupStep({ hasProvider, hasAgent, complete }, chosen ? { cli: "claude-code", name: "Claude Code", account: "default" } : null);

  test("a provider, then the agent, then memory, as it was", () => {
    expect([at(false, false, false), at(true, false, false), at(true, true, true), setupStep(undefined, null)]).toEqual([1, 2, 3, 1]);
  });

  test("held at the provider while the subscription step is open, though the server says a provider is there: Nougate turned on, no account in yet", () => {
    expect(setupStep({ hasProvider: true, hasAgent: false, complete: false }, null, true)).toBe(1);
    expect(setupStep({ hasProvider: true, hasAgent: false, complete: false }, null, false)).toBe(2);
    // Never past an agent that is there: the hold is the provider step's alone.
    expect(setupStep({ hasProvider: true, hasAgent: true, complete: true }, null, true)).toBe(3);
  });

  test("a coding CLI chosen stands in for the provider; an install set up on one alone is at memory, and one whose provider lost its key is back at the first", () => {
    expect([at(false, false, false, true), at(false, true, true, true), at(false, true, true), at(false, true, false)]).toEqual([2, 3, 3, 1]);
  });
});

describe("the setup with no API key", () => {
  test("under the key form a card offers a subscription, naming the CLIs; it leads to a step that says where each stands, the furthest along picked", async () => {
    answer({ "/setup/state": NEW, "/cli-accounts": ok({ clis: [CODEX, CLAUDE, GROK] }), ...jobs });
    await renderPage("/setup", async (host) => {
      await eventually(() => host.querySelector("[data-subscription-offer]") !== null, 3_000, "the card under the key form");
      const card = host.querySelector<HTMLButtonElement>("[data-subscription-offer] button")!;
      expect([...card.querySelectorAll("span > span")].map((line) => line.textContent)).toEqual(["Use a subscription you already have", "No API key: your agent runs on an AI subscription you already pay for."]);
      // A spark, not a tick: a tick read as something already done.
      expect([...card.querySelectorAll("svg")].map((icon) => icon.getAttribute("class")?.split(" ").find((name) => name.startsWith("lucide-") && name !== "lucide-icon"))).toEqual(["lucide-sparkles", "lucide-arrow-right"]);
      card.click();
      await eventually(() => host.querySelector("[data-cli-step]") !== null, 3_000, "the step");
      await eventually(() => choices(host).some((choice) => choice[1] === true), 3_000, "one picked");
      expect(choices(host).map((choice) => [choice[0], choice[1]])).toEqual([["codex", false], ["claude-code", true]]);
      // Each row's parts, as its spans hold them: its name, who makes it, where it stands, and what it signs in with.
      const parts = (id: string) => [...host.querySelectorAll<HTMLElement>(`[data-cli-choice="${id}"] span`)].filter((span) => span.children.length === 0).map((span) => span.textContent?.trim());
      expect(parts("codex")).toEqual(["Codex", "by OpenAI", "Not on this server yet", "Signs in with ChatGPT."]);
      expect(parts("claude-code")).toEqual(["Claude Code", "by Anthropic", "Signed in", "Signs in with a Claude subscription."]);
      // No version beside it: the one this list carries is its connector's, and the person setting up needs neither.
      expect(text(host.querySelector<HTMLElement>("[data-cli-install]")!)).toContain("Claude Code is here.");
      expect(text(host.querySelector<HTMLElement>("[data-cli-install]")!)).not.toContain("2.1.331");
      // Nothing to install, and nothing to sign in: neither button is drawn for it.
      expect([...host.querySelectorAll("[data-cli-step] button")].map((button) => button.textContent?.trim()).filter((label) => label === "Install" || label === "Sign in")).toEqual([]);
      expect(text(host.querySelector<HTMLElement>("[data-cli-sign-in]")!)).toContain("Signed in.");
      // What a coding app takes to run, said before one is picked.
      expect(host.querySelector("[data-cli-step] [data-cli-memory-hint]")?.textContent).toBe("A coding app runs as a program of its own on this server and needs memory of its own, on top of Nouride's. Not recommended where the server has little to spare, for example a box with 512 MB of RAM.");
      // The key form is one press back.
      press(host, "Use an API key instead");
      await eventually(() => host.querySelector("[data-cli-step]") === null && host.querySelector("[data-subscription-offer]") !== null, 3_000, "back at the key form");
    });
  });

  test("signed in, Continue goes to the agent, which has no model to pick and is made on that CLI", async () => {
    answer({ "/setup/state": NEW, "/cli-accounts": ok({ clis: [CLAUDE] }), ...jobs });
    const record = recordPosts({ "/setup/agent": ok({ ok: true, id: "nourider", provider: "" }) });
    try {
      await renderPage("/setup", async (host) => {
        await eventually(() => host.querySelector("[data-subscription-offer] button") !== null, 3_000, "the card");
        host.querySelector<HTMLButtonElement>("[data-subscription-offer] button")!.click();
        await eventually(() => [...host.querySelectorAll("button")].some((button) => button.textContent?.trim() === "Continue" && !button.disabled), 3_000, "Continue");
        press(host, "Continue");
        await eventually(() => host.querySelector("[data-setup-cli-model]") !== null, 3_000, "the agent step");
        expect(text(host)).toContain("Claude Code is signed in. Now customize your agent.");
        expect(text(host.querySelector<HTMLElement>("[data-setup-cli-model]")!)).toBe("It answers through Claude Code, on the model Claude Code picks. You can choose another on its Brain tab once it has answered.");
        expect(host.querySelector("#setup-model") === null).toBe(true);
        press(host, "Complete Setup & Enter Dashboard");
        await eventually(() => record.posts.some((post) => post.path === "/setup/agent"), 3_000, "the agent sent");
      });
      // On the account a pack means when it names none: no profile is written.
      expect(record.posts.find((post) => post.path === "/setup/agent")?.body).toMatchObject({ id: "nourider", model: "", preset: "nourider", external: { cli: "claude-code" } });
      expect((record.posts.find((post) => post.path === "/setup/agent")?.body as { external: Record<string, unknown> }).external).toEqual({ cli: "claude-code" });
    } finally {
      record.restore();
    }
  });

  test("an account under another name is the one the agent is put on", async () => {
    const work = { ...CLAUDE, accounts: [{ name: "work", signedIn: true, agents: [] }] };
    answer({ "/setup/state": NEW, "/cli-accounts": ok({ clis: [work] }), ...jobs });
    const record = recordPosts({ "/setup/agent": ok({ ok: true, id: "nourider", provider: "" }) });
    try {
      await renderPage("/setup", async (host) => {
        await eventually(() => host.querySelector("[data-subscription-offer] button") !== null, 3_000, "the card");
        host.querySelector<HTMLButtonElement>("[data-subscription-offer] button")!.click();
        await eventually(() => [...host.querySelectorAll("button")].some((button) => button.textContent?.trim() === "Continue" && !button.disabled), 3_000, "Continue");
        press(host, "Continue");
        await eventually(() => host.querySelector("[data-setup-cli-model]") !== null, 3_000, "the agent step");
        press(host, "Complete Setup & Enter Dashboard");
        await eventually(() => record.posts.some((post) => post.path === "/setup/agent"), 3_000, "the agent sent");
      });
      expect((record.posts.find((post) => post.path === "/setup/agent")?.body as { external: Record<string, unknown> }).external).toEqual({ cli: "claude-code", profile: "work" });
    } finally {
      record.restore();
    }
  });

  test("not on the server: Install is offered, Sign in waits for it, and Continue for both", async () => {
    answer({ "/setup/state": NEW, "/cli-accounts": ok({ clis: [CODEX] }), ...jobs });
    await renderPage("/setup", async (host) => {
      await eventually(() => host.querySelector("[data-subscription-offer] button") !== null, 3_000, "the card");
      host.querySelector<HTMLButtonElement>("[data-subscription-offer] button")!.click();
      await eventually(() => host.querySelector("[data-cli-install]") !== null, 3_000, "the step");
      const button = (label: string) => [...host.querySelectorAll("button")].find((one) => one.textContent?.trim() === label) as HTMLButtonElement | undefined;
      await eventually(() => button("Install") !== undefined, 3_000, "Install");
      expect([button("Install")?.disabled, button("Sign in")?.disabled, button("Install and sign in to continue")?.disabled]).toEqual([false, true, true]);
      expect(text(host.querySelector<HTMLElement>("[data-cli-install]")!)).toContain("It is not here yet. The server downloads and installs it; this takes a minute or two.");
      // Nothing was installed yet: no Details with nothing in it.
      expect(host.querySelector("[data-cli-install] details") === null).toBe(true);
    });
  });

  test("installed and signed in, the step says it is here and signed in, and nothing of the install that put it there", async () => {
    // Seen on a first run: the finished job's last line, "Sign in to it to use it", stood beside "Signed in."
    const done = { cli: "claude-code", action: "install", phase: "done", changed: true, output: ["added 3 packages"], lines: 1, startedAt: 1, endedAt: 2 };
    answer({ "/setup/state": NEW, "/cli-accounts": ok({ clis: [CLAUDE] }), "/external-clis/claude-code/job": ok({ job: done }) });
    await renderPage("/setup", async (host) => {
      await eventually(() => host.querySelector("[data-subscription-offer] button") !== null, 3_000, "the card");
      host.querySelector<HTMLButtonElement>("[data-subscription-offer] button")!.click();
      await eventually(() => text(host).includes("Signed in."), 3_000, "the step, signed in");
      const install = host.querySelector<HTMLElement>("[data-cli-install]")!;
      expect(text(install).trim()).toBe("1. Claude Code on this server Claude Code is here.");
      expect(install.querySelector("details") === null).toBe(true);
    });
  });

  test("an install that did not finish says why in plain words, with what the installer printed under a Details opened by itself", async () => {
    const failed = { cli: "codex", action: "install", phase: "failed", changed: true, output: ["nice: npm: No such file or directory"], lines: 1, startedAt: 1, plain: "Nouride could not find npm, which Codex is installed with.", todo: "It comes with Node.js. Install Node.js for the whole server, then press Install again. Node.js from nvm is found by your own terminal only.", problem: "Codex's installer did not finish (exit 127)" };
    answer({ "/setup/state": NEW, "/cli-accounts": ok({ clis: [CODEX] }), "/external-clis/codex/job": ok({ job: failed }), "/external-clis/claude-code/job": NO_JOB });
    await renderPage("/setup", async (host) => {
      await eventually(() => host.querySelector("[data-subscription-offer] button") !== null, 3_000, "the card");
      host.querySelector<HTMLButtonElement>("[data-subscription-offer] button")!.click();
      await eventually(() => host.querySelector("[data-cli-install] details") !== null, 3_000, "the Details");
      const install = host.querySelector<HTMLElement>("[data-cli-install]")!;
      const box = install.querySelector<HTMLElement>('[data-cli-failed="install"]')!;
      expect(box.className.split(" ")).toContain("alert-error");
      expect([...box.querySelectorAll('[role="alert"] p')].map((line) => line.textContent)).toEqual([
        "Nouride could not find npm, which Codex is installed with.",
        "It comes with Node.js. Install Node.js for the whole server, then press Install again. Node.js from nvm is found by your own terminal only.",
      ]);
      expect(install.querySelector("details")!.hasAttribute("open")).toBe(true);
      expect(text(install.querySelector<HTMLElement>("details")!)).toContain("nice: npm: No such file or directory");
      // Install is there in the box, and nowhere else, to press once Node.js is.
      expect([install, box].map((part) => [...part.querySelectorAll("button")].filter((button) => button.closest("dialog") === null).map((button) => button.textContent?.trim()))).toEqual([["Install"], ["Install"]]);
    });
  });

  test("on the server and not signed in: Sign in adds the account where there is none and starts the CLI's own sign-in", async () => {
    answer({ "/setup/state": NEW, "/cli-accounts": ok({ clis: [{ ...CODEX, installed: true, version: "0.172.0" }] }), ...jobs });
    const record = recordPosts({
      "/cli-accounts": ok({ ok: true }),
      "/cli-accounts/codex/default/login": ok({ login: { running: true, output: "Open https://example.test/device and enter ABCD-1234", links: ["https://example.test/device"], exitCode: null } }),
    });
    try {
      await renderPage("/setup", async (host) => {
        await eventually(() => host.querySelector("[data-subscription-offer] button") !== null, 3_000, "the card");
        host.querySelector<HTMLButtonElement>("[data-subscription-offer] button")!.click();
        const button = (label: string) => [...host.querySelectorAll("button")].find((one) => one.textContent?.trim() === label) as HTMLButtonElement | undefined;
        await eventually(() => button("Sign in") !== undefined && !button("Sign in")!.disabled, 3_000, "Sign in");
        // On the server already: the last button asks only for what is left.
        expect([button("Sign in to continue")?.disabled, button("Install and sign in to continue") === undefined]).toEqual([true, true]);
        button("Sign in")!.click();
        await eventually(() => record.posts.some((post) => post.path === "/cli-accounts/codex/default/login"), 3_000, "the sign-in started");
      });
      expect(record.posts.map((post) => [post.path, post.body])).toEqual([["/cli-accounts", { cli: "codex", name: "default" }], ["/cli-accounts/codex/default/login", {}]]);
    } finally {
      record.restore();
    }
  });

  test("Sign in pressed the instant it is drawn signs in the app that is shown, not the one from the render before", async () => {
    // The button is drawn by the render that first has an app picked, and what a press ran was still the render
    // before's for a moment, with no app: the press sent nothing and the step said it was signing in. A person is not
    // that fast; a test that presses as soon as it sees the button was, twice in a whole run of this folder.
    answer({ "/setup/state": NEW, "/cli-accounts": ok({ clis: [{ ...CODEX, installed: true, accounts: [{ name: "work", signedIn: false, agents: [] }] }] }), ...jobs });
    const record = recordPosts({ "/cli-accounts/codex/work/login": ok({ login: { running: true, output: "Open https://example.test/device", links: ["https://example.test/device"], exitCode: null } }) });
    try {
      await renderPage("/setup", async (host) => {
        await eventually(() => host.querySelector("[data-subscription-offer] button") !== null, 3_000, "the card");
        let pressed = false;
        // Told of the button as its render is committed, before anything that render scheduled has run.
        const drawn = new dom.MutationObserver(() => {
          const button = [...host.querySelectorAll<HTMLButtonElement>("button")].find((one) => one.textContent?.trim() === "Sign in");
          if (pressed || !button || button.disabled) return;
          pressed = true;
          button.click();
        });
        drawn.observe(host as never, { childList: true, subtree: true, attributes: true });
        host.querySelector<HTMLButtonElement>("[data-subscription-offer] button")!.click();
        await eventually(() => pressed, 3_000, "Sign in pressed as it was drawn");
        drawn.disconnect();
        await eventually(() => record.posts.length > 0, 3_000, "the sign-in started");
      });
      expect(record.posts.map((post) => post.path)).toEqual(["/cli-accounts/codex/work/login"]);
    } finally {
      record.restore();
    }
  });

  test("an account that is there and not signed in is signed in as it is: none is added beside it", async () => {
    answer({ "/setup/state": NEW, "/cli-accounts": ok({ clis: [{ ...CODEX, installed: true, accounts: [{ name: "work", signedIn: false, agents: [] }] }] }), ...jobs });
    const record = recordPosts({ "/cli-accounts/codex/work/login": ok({ login: { running: true, output: "Open https://example.test/device", links: ["https://example.test/device"], exitCode: null } }) });
    try {
      await renderPage("/setup", async (host) => {
        await eventually(() => host.querySelector("[data-subscription-offer] button") !== null, 3_000, "the card");
        host.querySelector<HTMLButtonElement>("[data-subscription-offer] button")!.click();
        const button = (label: string) => [...host.querySelectorAll("button")].find((one) => one.textContent?.trim() === label) as HTMLButtonElement | undefined;
        await eventually(() => button("Sign in") !== undefined && !button("Sign in")!.disabled, 3_000, "Sign in");
        button("Sign in")!.click();
        await eventually(() => record.posts.length > 0, 3_000, "the sign-in started");
      });
      expect(record.posts.map((post) => post.path)).toEqual(["/cli-accounts/codex/work/login"]);
    } finally {
      record.restore();
    }
  });

  test("no card where the server has no CLI the setup can set up", async () => {
    answer({ "/setup/state": NEW, "/cli-accounts": ok({ clis: [GROK] }), ...jobs });
    await renderPage("/setup", async (host) => {
      await eventually(() => text(host).includes("Connect an AI provider"), 3_000, "the key form");
      expect(host.querySelector("[data-subscription-offer]") === null).toBe(true);
    });
  });

  test("the memory step says what the nightly look uses: the coding app on its subscription, where there is no provider", async () => {
    answer({ "/setup/state": ok({ complete: true, hasAdmin: true, hasUser: true, hasProvider: false, hasAgent: true }) });
    await renderPage("/setup", async (host) => {
      await eventually(() => host.querySelector("[data-memory-cost]") !== null, 3_000, "the memory step");
      expect(text(host.querySelector<HTMLElement>("[data-memory-cost]")!)).toBe("Uses your coding app once a night, on your subscription. You can change this any time in Dashboard → Memory.");
    });
    answer({ "/setup/state": ok({ complete: true, hasAdmin: true, hasUser: true, hasProvider: true, hasAgent: true }) });
    await renderPage("/setup", async (host) => {
      await eventually(() => host.querySelector("[data-memory-cost]") !== null, 3_000, "the memory step");
      expect(text(host.querySelector<HTMLElement>("[data-memory-cost]")!)).toBe("Uses your model once a night. You can change this any time in Dashboard → Memory.");
    });
    // The hosted gateway on with no account in it reads as a provider, and the one agent is on a coding app: the
    // server says what the nightly look is asked of, and the step said "Uses your model" there.
    answer({ "/setup/state": ok({ complete: true, hasAdmin: true, hasUser: true, hasProvider: true, hasAgent: true, nightlyOnCli: true }) });
    await renderPage("/setup", async (host) => {
      await eventually(() => host.querySelector("[data-memory-cost]") !== null, 3_000, "the memory step");
      expect(text(host.querySelector<HTMLElement>("[data-memory-cost]")!)).toBe("Uses your coding app once a night, on your subscription. You can change this any time in Dashboard → Memory.");
    });
  });
});

describe("the setup keeps its place over a reload", () => {
  const SIGNED = cli("codex", "Codex", { maker: "OpenAI", accounts: [{ name: "default", signedIn: true, agents: [] }] });

  test("the coding app the address names is gone on with where the server has it and that account is signed in", () => {
    expect(keptCli({ app: "codex" }, [SIGNED])).toEqual({ cli: "codex", name: "Codex", account: "default" });
    expect(keptCli({ app: "codex", account: "work" }, [{ ...SIGNED, accounts: [{ name: "work", signedIn: true, agents: [] }] }])).toEqual({ cli: "codex", name: "Codex", account: "work" });
    // Signed out, another account, not on the server, not read yet, or no app named: none.
    const signedOut = { ...SIGNED, accounts: [{ name: "default", signedIn: false, agents: [] }] };
    expect([keptCli({ app: "codex" }, [signedOut]), keptCli({ app: "codex", account: "work" }, [SIGNED]), keptCli({ app: "codex" }, [{ ...SIGNED, installed: false }]), keptCli({ app: "codex" }, undefined), keptCli({}, [SIGNED])]).toEqual([null, null, null, null, null]);
  });

  test("a reload on the agent step comes back to it, the coding app still chosen: never the key form", async () => {
    // A person had installed Codex and signed it in, reloaded on the agent step, and was shown the key form again
    // with nothing saying Codex was there.
    answer({ "/setup/state": NEW, "/cli-accounts": ok({ clis: [SIGNED, CLAUDE] }), ...jobs });
    const record = recordPosts({ "/setup/agent": ok({ ok: true, id: "nourider", provider: "" }) });
    try {
      await renderPage("/setup?app=codex", async (host) => {
        await eventually(() => host.querySelector("[data-setup-cli-model]") !== null, 3_000, "the agent step");
        expect(text(host)).toContain("Codex is signed in. Now customize your agent.");
        expect(host.querySelector("[data-subscription-offer]")).toBeNull();
        press(host, "Complete Setup & Enter Dashboard");
        await eventually(() => record.posts.some((post) => post.path === "/setup/agent"), 3_000, "the agent sent");
      });
      expect((record.posts.find((post) => post.path === "/setup/agent")?.body as { external: Record<string, unknown> }).external).toEqual({ cli: "codex" });
    } finally {
      record.restore();
    }
  });

  test("going on with a coding app writes it in the address, and Change leads back to where it was picked", async () => {
    answer({ "/setup/state": NEW, "/cli-accounts": ok({ clis: [SIGNED] }), ...jobs });
    await renderPage("/setup", async (host, app) => {
      await eventually(() => host.querySelector("[data-subscription-offer] button") !== null, 3_000, "the card");
      host.querySelector<HTMLButtonElement>("[data-subscription-offer] button")!.click();
      await eventually(() => host.querySelector("[data-subscription-step]") !== null, 3_000, "the step");
      expect(app.search()).toEqual({ via: "subscription" });
      await eventually(() => [...host.querySelectorAll("button")].some((button) => button.textContent?.trim() === "Continue" && !button.disabled), 3_000, "Continue");
      press(host, "Continue");
      await eventually(() => host.querySelector("[data-setup-cli-model]") !== null, 3_000, "the agent step");
      expect(app.search()).toEqual({ app: "codex" });
      press(host, "Change");
      await eventually(() => host.querySelector("[data-subscription-step]") !== null, 3_000, "the step again");
      expect(app.search()).toEqual({ via: "subscription", way: "cli" });
      expect(host.querySelector("[data-setup-cli-model]")).toBeNull();
    });
  });

  test("an app the address names that is signed out is not gone on with: its step, to sign it in again", async () => {
    answer({ "/setup/state": NEW, "/cli-accounts": ok({ clis: [CODEX, CLAUDE] }), ...jobs });
    await renderPage("/setup?app=codex", async (host, app) => {
      await eventually(() => host.querySelector("[data-subscription-step]") !== null, 3_000, "the subscription step");
      expect(app.search()).toEqual({ via: "subscription", way: "cli" });
      expect(host.querySelector("[data-setup-cli-model]")).toBeNull();
    });
  });

  test("a reload on the subscription step comes back to it, with the way that was picked", async () => {
    const ON = { available: true, carried: true, mount: "/llm-gateway", baseUrl: "http://127.0.0.1:18256" };
    answer({ "/setup/state": { status: 200, body: { complete: false, hasAdmin: true, hasUser: true, hasProvider: false, hasAgent: false, bundledGateway: ON } }, "/cli-accounts": ok({ clis: [CODEX, CLAUDE] }), ...jobs });
    await renderPage("/setup?via=subscription&way=gateway", async (host) => {
      await eventually(() => host.querySelector("[data-subscription-step]") !== null, 3_000, "the step");
      expect([...host.querySelectorAll<HTMLElement>("[data-subscription-way]")].map((row) => [row.dataset.subscriptionWay, row.querySelector("input")!.checked])).toEqual([["cli", false], ["gateway", true]]);
    });
  });
});

describe("the two ways a subscription is used, on a build that carries Nougate", () => {
  const OFF = { available: false, carried: true, mount: "/llm-gateway" };
  const ON = { available: true, carried: true, mount: "/llm-gateway", baseUrl: "http://127.0.0.1:18256" };
  const state = (bundledGateway: unknown) => ({ status: 200, body: { complete: false, hasAdmin: true, hasUser: true, hasProvider: false, hasAgent: false, bundledGateway } });
  const ways = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>("[data-subscription-way]")].map((row) => [row.dataset.subscriptionWay, row.querySelector("input")!.checked]);
  const open = async (host: HTMLElement) => {
    await eventually(() => host.querySelector("[data-subscription-offer] button") !== null, 3_000, "the card");
    // One card for a subscription, whichever ways there are, and not under Nougate's mark: that is on its own row.
    expect(host.querySelectorAll("[data-subscription-offer]").length).toBe(1);
    expect(host.querySelectorAll('[data-subscription-offer] svg[aria-label="Nougate"]').length).toBe(0);
    host.querySelector<HTMLButtonElement>("[data-subscription-offer] button")!.click();
    await eventually(() => host.querySelector("[data-subscription-step]") !== null, 3_000, "the step");
  };

  test("both are drawn, a coding app first and picked, each saying what runs and what it takes; its steps are under them", async () => {
    answer({ "/setup/state": state(OFF), "/cli-accounts": ok({ clis: [CODEX, CLAUDE] }), ...jobs });
    await renderPage("/setup", async (host) => {
      await open(host);
      await eventually(() => host.querySelector("[data-cli-install]") !== null, 3_000, "the coding app's steps");
      expect(ways(host)).toEqual([["cli", true], ["gateway", false]]);
      expect(text(host.querySelector<HTMLElement>("[data-subscription-step]")!)).toContain("There are two ways to use it. Pick one.");
      expect(text(host.querySelector<HTMLElement>('[data-subscription-way="cli"]')!).trim()).toBe(
        "Through a coding appIts maker's own app (Codex or Claude Code) runs on this server, and your agent works inside it. Needs more memory. Best for coding work.",
      );
      expect(text(host.querySelector<HTMLElement>('[data-subscription-way="gateway"]')!).trim()).toBe(
        "Through NougateNouride signs in to your subscription itself, and your agent uses it as a model. Lighter on the server, with nothing to install.",
      );
      // Nougate's row names no kind of work it is for: an agent on a model codes too.
      expect(text(host.querySelector<HTMLElement>('[data-subscription-way="gateway"]')!)).not.toContain("Best for");
      // Nougate's mark on its own row, and nowhere else on the step.
      expect(host.querySelectorAll('[data-subscription-way="gateway"] svg[aria-label="Nougate"]').length).toBe(1);
      expect(host.querySelectorAll('[data-subscription-step] svg[aria-label="Nougate"]').length).toBe(1);
      expect(host.querySelector("[data-gateway-off]") === null && host.querySelector("[data-gateway-sign-in]") === null).toBe(true);
    });
  });

  test("picking Nougate draws its part under the same two rows, and picking the coding app again brings its steps back: nothing is turned on by picking", async () => {
    answer({ "/setup/state": state(OFF), "/cli-accounts": ok({ clis: [CLAUDE] }), ...jobs });
    const record = recordPosts({});
    try {
      await renderPage("/setup", async (host) => {
        await open(host);
        host.querySelector<HTMLInputElement>('[data-subscription-way="gateway"] input')!.click();
        await eventually(() => host.querySelector("[data-gateway-off]") !== null, 3_000, "Nougate's part, off");
        expect(ways(host)).toEqual([["cli", false], ["gateway", true]]);
        expect(host.querySelector("[data-cli-step]") === null).toBe(true);
        expect(text(host.querySelector<HTMLElement>("[data-gateway-off]")!)).toContain("Turn on Nougate");
        host.querySelector<HTMLInputElement>('[data-subscription-way="cli"] input')!.click();
        await eventually(() => host.querySelector("[data-cli-step]") !== null, 3_000, "the coding app's steps again");
        expect(host.querySelector("[data-gateway-off]") === null).toBe(true);
      });
      expect(record.posts).toEqual([]);
    } finally {
      record.restore();
    }
  });

  test("picking Nougate says which providers keep their subscription for their own apps, a coding app as the proper way, and the risk; picking the coding app takes it away", async () => {
    answer({ "/setup/state": state(OFF), "/cli-accounts": ok({ clis: [CLAUDE] }), ...jobs });
    await renderPage("/setup", async (host) => {
      await open(host);
      await eventually(() => host.querySelector("[data-cli-step]") !== null, 3_000, "the coding app's steps");
      expect(host.querySelector("[data-gateway-caution]") === null).toBe(true);
      host.querySelector<HTMLInputElement>('[data-subscription-way="gateway"] input')!.click();
      await eventually(() => host.querySelector("[data-gateway-caution]") !== null, 3_000, "the caution");
      expect(text(host.querySelector<HTMLElement>("[data-gateway-caution]")!).trim()).toBe(
        "Some providers (Antigravity, Claude Code and Codex) do not allow their subscription in third-party apps, and an account used through Nougate may be limited or closed. Where this server has the memory for it, a coding app is the proper way to use them. Or go on with Nougate and accept that risk.",
      );
      // Above Nougate's own part, so it is read before anything is turned on or signed in.
      const caution = host.querySelector("[data-gateway-caution]")!;
      expect(Boolean(caution.compareDocumentPosition(host.querySelector("[data-gateway-off]")!) & 4)).toBe(true);
      host.querySelector<HTMLInputElement>('[data-subscription-way="cli"] input')!.click();
      await eventually(() => host.querySelector("[data-cli-step]") !== null, 3_000, "the coding app's steps again");
      expect(host.querySelector("[data-gateway-caution]") === null).toBe(true);
    });
  });

  test("where the server offers no coding app, the caution names the risk and suggests no app that is not there", async () => {
    answer({ "/setup/state": state(OFF), "/cli-accounts": ok({ clis: [GROK] }), ...jobs });
    await renderPage("/setup", async (host) => {
      await open(host);
      await eventually(() => host.querySelector("[data-gateway-caution]") !== null, 3_000, "the caution");
      expect(text(host.querySelector<HTMLElement>("[data-gateway-caution]")!).trim()).toBe(
        "Some providers (Antigravity, Claude Code and Codex) do not allow their subscription in third-party apps, and an account used through Nougate may be limited or closed. Going on with Nougate means accepting that risk.",
      );
    });
  });

  test("a provider's row says the provider's own caution once it is opened to sign in, and a provider that gave none says nothing", async () => {
    const provider = (id: string, order: number, caution?: string) => ({ id, displayName: id, accountCount: 0, accountLimit: null, isCustom: false, accountFlow: "oauth-token", accountCopy: { label: id, hint: "Sign in", order, ...(caution ? { caution } : {}) } });
    const spy = globalThis.fetch;
    globalThis.fetch = ((input: unknown, init?: RequestInit) => {
      const url = String(typeof input === "string" ? input : (input as Request).url);
      if (new URL(url, "http://localhost").pathname === "/llm-gateway/api/providers") {
        return Promise.resolve(new Response(JSON.stringify([provider("kept", 1, "Kept does not allow its subscription in third-party apps."), provider("free", 2)]), { status: 200, headers: { "content-type": "application/json" } }));
      }
      return (spy as typeof fetch)(input as RequestInfo, init);
    }) as typeof fetch;
    try {
      answer({ "/setup/state": state(ON), "/cli-accounts": ok({ clis: [CLAUDE] }), ...jobs });
      await renderPage("/setup?via=subscription&way=gateway", async (host) => {
        await eventually(() => host.querySelectorAll("[data-gateway-sign-in] button").length >= 2, 3_000, "the two rows");
        const signIn = () => [...host.querySelectorAll<HTMLButtonElement>("[data-gateway-sign-in] button")].filter((button) => (button.textContent ?? "").includes("Sign in"));
        // Closed rows say nothing: the caution is for the one being signed in.
        expect(host.querySelector("[data-account-caution]") === null).toBe(true);
        signIn()[0]!.click();
        await eventually(() => host.querySelector("[data-account-caution]") !== null, 3_000, "the first row's caution");
        expect(text(host.querySelector<HTMLElement>("[data-account-caution]")!).trim()).toBe("Kept does not allow its subscription in third-party apps.");
        // The other row, opened in its place: no caution of its own, and not the first one's.
        signIn()[0]!.click();
        await eventually(() => host.querySelector("[data-account-caution]") === null, 3_000, "no caution on the second row");
        expect([...host.querySelectorAll<HTMLButtonElement>("[data-gateway-sign-in] button")].some((button) => button.textContent === "Cancel")).toBe(true);
      });
    } finally {
      globalThis.fetch = spy;
    }
  });

  test("a gateway already running goes straight to its sign-in when picked", async () => {
    answer({ "/setup/state": state(ON), "/cli-accounts": ok({ clis: [CLAUDE] }), ...jobs });
    await renderPage("/setup", async (host) => {
      await open(host);
      host.querySelector<HTMLInputElement>('[data-subscription-way="gateway"] input')!.click();
      await eventually(() => host.querySelector("[data-gateway-sign-in]") !== null, 3_000, "Nougate's sign-in");
      expect(host.querySelector("[data-gateway-off]") === null).toBe(true);
    });
  });

  test("one way only draws no choice: a build without Nougate is the coding app's steps, and a server with no coding app is Nougate's", async () => {
    answer({ "/setup/state": NEW, "/cli-accounts": ok({ clis: [CLAUDE] }), ...jobs });
    await renderPage("/setup", async (host) => {
      await open(host);
      await eventually(() => host.querySelector("[data-cli-step]") !== null, 3_000, "the coding app's steps");
      expect(ways(host)).toEqual([]);
      expect(text(host.querySelector<HTMLElement>("[data-subscription-step]")!)).toContain("Your agent answers through a coding app that runs on this server, signed in with your own account.");
    });
    answer({ "/setup/state": state(OFF), "/cli-accounts": ok({ clis: [GROK] }), ...jobs });
    await renderPage("/setup", async (host) => {
      await open(host);
      await eventually(() => host.querySelector("[data-gateway-off]") !== null, 3_000, "Nougate's part");
      expect(ways(host)).toEqual([]);
      expect(host.querySelector("[data-cli-step]") === null).toBe(true);
    });
  });
});
