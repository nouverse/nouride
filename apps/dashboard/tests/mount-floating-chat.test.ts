/**
 * The chat that floats over every page: a button with an agent's face on it, and the panel it opens, so a person asks
 * an agent about what they are looking at without leaving the page. Through the whole app, as a person meets it.
 *
 * Each case is a way it would let somebody down: a panel that does not open or does not go, the wrong agent, a message
 * into a conversation Chats does not have, an agent not told which page is open, a page moved from under the person, a
 * button where there must be none, a card where a phone needs a sheet, or a tab that holds a connection and asks the
 * daemon for a conversation nobody is looking at.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { agentAtOpen, agentOfPage } from "@/commons/lib/floating-chat";
import { sectionTitle } from "@/commons/components/floating-chat/page-open";
import { DAILY, OCCASIONAL, SETTINGS } from "@/commons/components/layout/nav";
import { conversationOf } from "@/commons/components/floating-chat/FloatingPanel";
import { sectionTabs } from "@/commons/components/layout/SectionTabs";
import { answer, dom, recordPosts, renderPage, type, useMountHarness, WIRE } from "./mount-harness.ts";
import { FakeEventSource } from "./fake-event-source.ts";
import { AT_REST, boxIn, card, floatButton, LAST_AGENT_KEY, pressKey, recordRequests, sendIn, sheet } from "./floating-chat-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const globals = globalThis as unknown as Record<string, unknown>;
const phone = () => dom.happyDOM.setViewport({ width: 390, height: 844 });

afterEach(() => {
  dom.localStorage.removeItem(LAST_AGENT_KEY);
  dom.happyDOM.setViewport({ width: 1024, height: 768 });
  delete globals.EventSource;
  FakeEventSource.opened = [];
});

/** What the menu calls a section's tab and a menu item, read from the menu: a renamed one is not this test's to know. */
const tabLabel = (to: string) => sectionTabs(to)!.find((one) => one.to === to)!.label;
const itemLabel = (to: string) => [...DAILY, ...OCCASIONAL, ...SETTINGS.flatMap((group) => group.items)].find((one) => one.to === to)!.label;

const focused = () => dom.document.activeElement as unknown as HTMLElement | null;
/**
 * Whether the card is open to stay: drawn, and not on its way out. A card that was just closed is still drawn for the
 * moment it takes to leave (`Leaving`), so "still there" alone would be true of one that a key wrongly closed.
 */
const staying = () => card() !== null && card()!.parentElement?.hasAttribute("data-leaving") === false;
/** What a key or a press just changed, drawn now: React draws a store's change a moment after the event that made it. */
async function drawn(): Promise<void> {
  const { flushSync } = await import("react-dom");
  flushSync(() => {});
}
/** The panel open, with the conversation drawn in it: the box is there to write in. */
async function open(host: HTMLElement, panel: () => HTMLElement | null = card): Promise<void> {
  await eventually(() => floatButton(host) !== null, 3_000, "the button");
  floatButton(host)!.click();
  await eventually(() => boxIn(panel()) !== null, 3_000, "the conversation in the panel");
}
const link = () => card()?.querySelector('a[aria-label="Open this conversation in Chats"]') as HTMLAnchorElement | null;
const newChat = () => card()?.querySelector('button[aria-label^="Start a new conversation with "]') as HTMLButtonElement | null;
const sent = (posts: { path: string; body: unknown }[]) => posts.filter((post) => post.path === "/chat/send").map((post) => post.body);
const reply = (id: string, prompt: string, words: string) => ({
  status: 200,
  body: { jobs: [], turn: { id, agentId: "nouva", chatId: "web-1", sessionId: "ses_1", status: "done", prompt, reply: words, toolCalls: 0, startedAt: 1_760_000_001_000, endedAt: 1_760_000_002_000, durationMs: 1_000, steps: [], cursor: 0 } },
});

describe("opening and closing", () => {
  test("the button opens the panel over the page; pressing it again, Escape or the panel's own close puts it away", async () => {
    answer(AT_REST);
    await renderPage("/skills", async (host) => {
      await eventually(() => floatButton(host) !== null, 3_000, "the button");
      const button = floatButton(host)!;
      expect(button.getAttribute("aria-label")).toBe("Chat with Nouva");
      expect(button.getAttribute("aria-expanded")).toBe("false");
      expect(card()).toBeNull();

      // Pressed as a browser presses it: the button has the focus, and the box takes it from there.
      button.focus();
      button.click();
      await eventually(() => card() !== null, 2_000, "the panel");
      expect(card()!.getAttribute("role")).toBe("dialog");
      expect(card()!.getAttribute("aria-label")).toBe("Chat with Nouva");
      expect(button.getAttribute("aria-expanded")).toBe("true");
      expect(button.getAttribute("aria-label")).toBe("Minimize the chat with Nouva");
      // The box to write in takes the focus once the conversation is drawn.
      await eventually(() => boxIn(card()) !== null && focused() === boxIn(card()), 3_000, "the box focused");
      // The page under it is still there: nothing is drawn in its place.
      expect(host.querySelector("h1")?.textContent).toBe("Skills Workshop");

      button.click();
      await eventually(() => card() === null, 2_000, "put away by the button");
      expect(button.getAttribute("aria-expanded")).toBe("false");

      button.click();
      await eventually(() => boxIn(card()) !== null && focused() === boxIn(card()), 3_000, "open again");
      pressKey("Escape");
      await eventually(() => card() === null, 2_000, "put away by Escape");
      // And the focus is back on the button.
      expect(focused()).toBe(button);

      button.click();
      await eventually(() => card() !== null, 2_000, "open a third time");
      // Its own button says what it does: it minimizes, with a line and not a cross, since it ends nothing.
      const minimize = card()!.querySelector('button[aria-label="Minimize the chat"]') as HTMLElement;
      expect(minimize.getAttribute("title")).toBe("Minimize");
      expect(minimize.querySelector("svg")?.getAttribute("class")).toContain("lucide-minus");
      expect(card()!.querySelector('button[aria-label*="Close"]')).toBeNull();
      minimize.click();
      await eventually(() => card() === null, 2_000, "put away by its own button");
    });
  });

  test("what is written and not sent is still in the box when the panel is opened again", async () => {
    answer(AT_REST);
    await renderPage("/skills", async (host) => {
      await open(host);
      type(boxIn(card())!, "half a thought");
      await eventually(() => sendIn(card())?.disabled === false, 2_000, "typed");
      floatButton(host)!.click();
      await eventually(() => card() === null, 2_000, "closed");
      await open(host);
      expect(boxIn(card())!.value).toBe("half a thought");
    });
  });

  test("Escape puts the list of agents away first, and the panel with the next", async () => {
    answer(AT_REST);
    await renderPage("/skills", async (host) => {
      await open(host);
      const picker = () => card()?.querySelector('button[aria-label^="Chatting with "]') as HTMLElement | null;
      const listed = () => [...(card()?.querySelectorAll("li button") ?? [])].map((row) => row.textContent?.replace(/\s+/g, " ").trim());
      picker()!.click();
      await eventually(() => listed().length === 2, 2_000, "the agents");
      // The orchestrator first and marked, as every list of agents has it; each with what it is for.
      expect(listed()).toEqual(["NouvaOrchestrator", "Nixengineer"]);
      pressKey("Escape");
      await eventually(() => listed().length === 0, 2_000, "the list put away");
      expect(staying()).toBe(true);
      pressKey("Escape");
      await eventually(() => card() === null, 2_000, "the panel put away");
    });
  });

  test("an Escape that is somebody else's leaves it open: one pressed in the page under it, one the box's own menu took, one for a picture open over it", async () => {
    answer(AT_REST);
    await renderPage("/skills", async (host) => {
      await open(host);
      // The page under it is in reach, and an Escape pressed there is the page's.
      (host.querySelector('nav[aria-label="Menu"] a') as HTMLElement).focus();
      expect(card()!.contains(focused())).toBe(false);
      pressKey("Escape");
      await drawn();
      expect(staying()).toBe(true);
      boxIn(card())!.focus();
      boxIn(card())!.addEventListener("keydown", (event) => event.preventDefault(), { once: true });
      pressKey("Escape");
      await drawn();
      expect(staying()).toBe(true);
      // A picture opened from the conversation lies over the page as a dialog of its own, and closes by its own Escape.
      const picture = dom.document.createElement("div");
      picture.setAttribute("role", "dialog");
      dom.document.body.appendChild(picture);
      // Gone by its own hand before the chat is told of the key: it was the picture's all the same.
      dom.document.body.addEventListener("keydown", () => picture.remove(), { once: true });
      pressKey("Escape");
      await drawn();
      expect(picture.isConnected).toBe(false);
      expect(staying()).toBe(true);
      // Still drawn while it goes, a picture takes no key any more.
      const going = dom.document.createElement("div");
      going.setAttribute("inert", "");
      going.appendChild(picture);
      dom.document.body.appendChild(going);
      pressKey("Escape");
      await eventually(() => card() === null, 2_000, "its own Escape puts it away");
      going.remove();
    });
  });
});

describe("which agent it opens on", () => {
  const agents = [{ id: "nouva" }, { id: "nix" }];

  test("the page's own agent, else the one it was last on in this browser, else the orchestrator", () => {
    expect(agentAtOpen({ page: undefined, last: "", orchestrator: "nouva", agents })).toBe("nouva");
    expect(agentAtOpen({ page: undefined, last: "nix", orchestrator: "nouva", agents })).toBe("nix");
    expect(agentAtOpen({ page: "nix", last: "nouva", orchestrator: "nouva", agents })).toBe("nix");
  });

  test("an agent the daemon no longer has is passed over, and a box with no orchestrator opens on its first agent", () => {
    expect(agentAtOpen({ page: "ghost", last: "gone", orchestrator: "nouva", agents })).toBe("nouva");
    expect(agentAtOpen({ page: undefined, last: "gone", orchestrator: null, agents })).toBe("nouva");
    expect(agentAtOpen({ page: undefined, last: "", orchestrator: null, agents: [] })).toBe("");
  });

  test("a page is an agent's by its address: its own pages, not the list and not every agent's settings", () => {
    expect(["/agents/nix", "/agents/nix/brain", "/agents", "/agents/settings", "/missions/msn_1", "/agentsmith/nix"].map(agentOfPage)).toEqual(["nix", "nix", undefined, undefined, undefined, undefined]);
  });

  test("as the app draws it: the orchestrator at first, the last one used after that, and an agent's page its own agent", async () => {
    answer(AT_REST);
    const face = async (path: string) => {
      let label = "";
      await renderPage(path, async (host) => {
        await eventually(() => floatButton(host) !== null, 3_000, "the button");
        label = floatButton(host)!.getAttribute("aria-label") ?? "";
        // Its face is the agent's own cat, not a mark alone.
        expect(floatButton(host)!.querySelector("canvas, img, svg")).not.toBeNull();
      });
      return label;
    };
    expect(await face("/skills")).toBe("Chat with Nouva");
    dom.localStorage.setItem(LAST_AGENT_KEY, JSON.stringify("nix"));
    expect(await face("/skills")).toBe("Chat with Nix");
    dom.localStorage.setItem(LAST_AGENT_KEY, JSON.stringify("nouva"));
    expect(await face("/agents/nix/brain")).toBe("Chat with Nix");
  });

  test("the person picks another in the panel's bar: the conversation is that agent's, and it is the one it opens on next", async () => {
    answer(AT_REST);
    await renderPage("/skills", async (host) => {
      await open(host);
      expect(boxIn(card())!.getAttribute("placeholder")).toBe("Message Nouva…");
      (card()!.querySelector('button[aria-label^="Chatting with Nouva"]') as HTMLElement).click();
      await eventually(() => card()!.querySelectorAll("li button").length === 2, 2_000, "the agents");
      // The one it is on is marked.
      expect([...card()!.querySelectorAll('li button[aria-current="true"]')].map((row) => row.textContent)).toEqual(["NouvaOrchestrator"]);
      ([...card()!.querySelectorAll("li button")].find((row) => row.textContent?.startsWith("Nix")) as HTMLElement).click();
      await eventually(() => boxIn(card())?.getAttribute("placeholder") === "Message Nix…", 3_000, "Nix's conversation");
      expect(card()!.getAttribute("aria-label")).toBe("Chat with Nix");
      // Nix has no conversation yet: none of Nouva's is drawn under its name.
      expect(card()!.textContent).not.toContain("is the disk full?");
      expect(dom.localStorage.getItem(LAST_AGENT_KEY)).toBe(JSON.stringify("nix"));
    });
    let next = "";
    await renderPage("/skills", async (host) => {
      await eventually(() => floatButton(host) !== null, 3_000, "the button");
      next = floatButton(host)!.getAttribute("aria-label") ?? "";
    });
    expect(next).toBe("Chat with Nix");
  });
});

describe("the conversation in it", () => {
  test("is the one Chats has: a message goes into it with the page that is open, and its answer is drawn in the panel", async () => {
    answer(AT_REST);
    const posted = recordPosts({ "/chat/send": { status: 200, body: { sessionId: "ses_1", chatId: "web-1", messageId: "msg_9", agentId: "nouva" } } });
    try {
      await renderPage("/missions/msn_1", async (host, app) => {
        await open(host);
        // What was said before is here, as Chats draws it.
        await eventually(() => card()!.textContent?.includes("is the disk full?") === true, 3_000, "the transcript");
        expect(card()!.textContent).toContain("40% used");
        type(boxIn(card())!, "what is this one about?");
        await eventually(() => sendIn(card())?.disabled === false, 2_000, "send enabled");
        answer({ ...AT_REST, "/sessions/ses_1/live": reply("turn_9", "what is this one about?", "A report on the build box's disk.") });
        sendIn(card())!.click();
        await eventually(() => card()?.textContent?.includes("A report on the build box's disk.") === true, 4_000, "the answer in the panel");
        expect(boxIn(card())!.value).toBe("");
        // The page under it stays where it was.
        expect(app.location()).toEndWith("/missions/msn_1");
      });
      expect(sent(posted.posts)).toEqual([
        // Into the conversation by its id: whose it is, the daemon knows. And with the page, what it is called and about.
        {
          text: "what is this one about?",
          sessionId: "ses_1",
          page: { path: "/dashboard/missions/msn_1", title: tabLabel("/missions"), subject: "Write a report on the disk usage of the build box" },
        },
      ]);
    } finally {
      posted.restore();
    }
  });

  test("a choice pressed under a question there goes with the page that is open, as a typed answer does", async () => {
    const transcript = WIRE["/sessions/ses_1/turns"] as { turns: Record<string, unknown>[] } & Record<string, unknown>;
    const asking = { ...transcript.turns[0], id: "turn_q", question: { text: "Which?", choices: ["Blue", "Green"] } };
    answer({ ...AT_REST, "/sessions/ses_1/turns": { status: 200, body: { ...transcript, turns: [asking] } } });
    const posted = recordPosts({ "/chat/send": { status: 200, body: { sessionId: "ses_1", chatId: "web-1", messageId: "msg_9", agentId: "nouva" } } });
    const choice = () => card()?.querySelector<HTMLButtonElement>("button[data-choice]");
    try {
      await renderPage("/agents", async (host) => {
        await eventually(() => floatButton(host) !== null, 3_000, "the button");
        floatButton(host)!.click();
        await eventually(() => Boolean(choice() && !choice()!.disabled), 3_000, "the choices");
        choice()!.click();
        await eventually(() => posted.posts.some((post) => post.path === "/chat/send"), 3_000, "the choice sent");
      });
      expect(posted.posts.find((post) => post.path === "/chat/send")!.body).toMatchObject({ text: "Blue", page: { path: "/dashboard/agents" } });
    } finally {
      posted.restore();
    }
  });

  test("a turn at work is there as on Chats: its steps, its plan, the approval it waits on answered there, and Stop", async () => {
    const approval = { id: "ap_1", agentId: "nouva", chatId: "web-1", gateway: "web:dashboard", tool: "exec", params: { command: "rm -rf build/cache" }, grantable: false, requestedAt: Date.now(), timeoutMs: 60_000 };
    // The conversation as the daemon's own fixture has it: a turn at work, a step of it waiting on an approval.
    answer({ "/status": AT_REST["/status"], "/approvals": { status: 200, body: { pending: [approval] } } });
    const posted = recordPosts({ "/approvals/ap_1/deny": { status: 200, body: { ok: true, id: "ap_1", decision: "deny" } }, "/stop": { status: 200, body: { stopped: 1 } } });
    const posts = (path: string) => posted.posts.filter((post) => post.path === path).map((post) => post.body);
    try {
      await renderPage("/skills", async (host) => {
        await open(host);
        // What was asked, that it is at work and on what, and its steps a press away.
        await eventually(() => card()!.textContent?.includes("clean the build") === true, 3_000, "the turn at work");
        expect(card()!.textContent).toContain("waiting for approval: exec");
        expect(card()!.textContent).toContain("3 steps");
        // Its bar says so too, and the plan it keeps is over the box.
        expect(card()!.querySelector('button[aria-label^="Chatting with Nouva"]')?.textContent).toContain("Working");
        // Said with the pill every place draws an agent's state with, a size down for this bar.
        expect([...card()!.querySelectorAll<HTMLElement>('button[aria-label^="Chatting with Nouva"] [data-agent-state]')].map((pill) => [pill.dataset.agentState, pill.className.includes("h-5")])).toEqual([["working", true]]);
        expect(card()!.textContent).toContain("2 of 4");
        // The approval it waits on, with what it would run, answered here.
        await eventually(() => card()!.textContent?.includes("rm -rf build/cache") === true, 3_000, "the approval");
        ([...card()!.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Deny") as HTMLElement).click();
        await eventually(() => posts("/approvals/ap_1/deny").length === 1, 3_000, "the answer");
        // And Stop, beside Send.
        (card()!.querySelector('button[aria-label="Stop what is running"]') as HTMLElement).click();
        await eventually(() => posts("/stop").length === 1, 3_000, "the stop");
      });
      expect(posts("/stop")).toEqual([{ chatId: "web-1" }]);
      expect(posts("/chat/send")).toEqual([]);
    } finally {
      posted.restore();
    }
  });

  test("nothing can be written before the person's conversations are read: a message must not start a second one", async () => {
    answer({ ...AT_REST, "/chat-list": { status: 200, body: {}, hold: true } });
    await renderPage("/skills", async (host) => {
      await eventually(() => floatButton(host) !== null, 3_000, "the button");
      floatButton(host)!.click();
      // Its bar and the shape of a conversation on its way, and no box to write in.
      await eventually(() => card()?.querySelector('[aria-busy="true"]') != null, 2_000, "the conversation on its way");
      expect(card()!.querySelector('button[aria-label^="Chatting with Nouva"]')).not.toBeNull();
      expect(boxIn(card())).toBeNull();
    });
  });

  test("a read that fails says so and can be tried again; nothing is drawn as a new chat meanwhile", async () => {
    answer({ ...AT_REST, "/chat-list": { status: 500, body: { error: "the list is not readable" } } });
    await renderPage("/skills", async (host) => {
      await eventually(() => floatButton(host) !== null, 3_000, "the button");
      floatButton(host)!.click();
      await eventually(() => card()?.querySelector('[role="alert"]') != null, 3_000, "what failed");
      expect(card()!.textContent).toContain("the list is not readable");
      expect(boxIn(card())).toBeNull();
      answer(AT_REST);
      ([...card()!.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Try again") as HTMLElement).click();
      await eventually(() => boxIn(card()) !== null, 3_000, "the conversation, once the list is read");
      expect(link()!.getAttribute("href")).toBe("/dashboard/chat/ses_1");
    });
  });

  test("opened again, what it read last is drawn at once: the panel does not wait on a slow line to show a conversation it knows", async () => {
    answer(AT_REST);
    await renderPage("/skills", async (host) => {
      await open(host);
      floatButton(host)!.click();
      await eventually(() => card() === null, 2_000, "closed");
      // This opening's read is on its way and does not answer.
      answer({ ...AT_REST, "/chat-list": { status: 200, body: {}, hold: true } });
      await open(host);
      expect(link()!.getAttribute("href")).toBe("/dashboard/chat/ses_1");
    });
  });

  test("the list is read again at each opening: a conversation started elsewhere since is the one it shows", async () => {
    answer(AT_REST);
    const list = WIRE["/chat-list"] as { agents: Record<string, unknown>[] } & Record<string, unknown>;
    await renderPage("/skills", async (host) => {
      await open(host);
      expect(link()!.getAttribute("href")).toBe("/dashboard/chat/ses_1");
      floatButton(host)!.click();
      await eventually(() => card() === null, 2_000, "closed");
      // A new chat with Nouva, started on the Chats page of another tab.
      answer({ ...AT_REST, "/chat-list": { status: 200, body: { ...list, agents: [{ ...list.agents[0], sessionId: "ses_2" }] } } });
      floatButton(host)!.click();
      await eventually(() => link()?.getAttribute("href") === "/dashboard/chat/ses_2", 3_000, "the conversation started since");
    });
  });

  test("its bar's link opens the same conversation on the Chats page, where there is no floating chat", async () => {
    answer(AT_REST);
    await renderPage("/skills", async (host, app) => {
      await open(host);
      expect(link()!.getAttribute("href")).toBe("/dashboard/chat/ses_1");
      link()!.click();
      await eventually(() => app.location().endsWith("/chat/ses_1"), 3_000, "the Chats page");
      await eventually(() => card() === null && floatButton(host) === null, 2_000, "no floating chat on Chats");
      await eventually(() => host.querySelector('[aria-label="Conversation"]')?.textContent?.includes("is the disk full?") === true, 3_000, "the same transcript");
    });
  });

  test("a first message to an agent starts its conversation without leaving the page, and the next goes into it", async () => {
    answer(AT_REST);
    dom.localStorage.setItem(LAST_AGENT_KEY, JSON.stringify("nix"));
    const posted = recordPosts({ "/chat/send": { status: 200, body: { sessionId: "ses_nix", chatId: "web-2", messageId: "msg_1", agentId: "nix" } } });
    try {
      await renderPage("/skills", async (host, app) => {
        await open(host);
        expect(boxIn(card())!.getAttribute("placeholder")).toBe("Message Nix…");
        // A new chat with it, until something is said.
        expect(link()!.getAttribute("href")).toBe("/dashboard/chat?agent=nix");
        // Its openers in one column, each whole: the panel is a phone's width in a wide window.
        const openers = card()!.querySelector("div.grid") as HTMLElement;
        expect(openers.textContent).toContain("Hi Nix, introduce yourself");
        expect(openers.className).not.toContain("sm:grid-cols-2");
        type(boxIn(card())!, "hello");
        await eventually(() => sendIn(card())?.disabled === false, 2_000, "send enabled");
        sendIn(card())!.click();
        await eventually(() => link()?.getAttribute("href") === "/dashboard/chat/ses_nix", 3_000, "the conversation it started, kept by the panel");
        expect(app.location()).toEndWith("/skills");
        type(boxIn(card())!, "and again");
        await eventually(() => sendIn(card())?.disabled === false, 2_000, "send enabled again");
        sendIn(card())!.click();
        await eventually(() => sent(posted.posts).length === 2, 3_000, "the second message");
        // Closed and opened before the list knows the conversation (here it never does): still that one, not a new chat.
        floatButton(host)!.click();
        await eventually(() => card() === null, 2_000, "closed");
        await open(host);
        expect(link()!.getAttribute("href")).toBe("/dashboard/chat/ses_nix");
      });
      // The page says its own title (`PageHeader`), and nothing it is about: it is a list.
      const page = { path: "/dashboard/skills", title: "Skills Workshop" };
      expect(sent(posted.posts)).toEqual([
        { text: "hello", agent: "nix", page },
        { text: "and again", sessionId: "ses_nix", page },
      ]);
    } finally {
      posted.restore();
    }
  });

  test("New chat in its bar leaves the newest conversation for a new one with the same agent, and the panel stays on the one a message then starts", async () => {
    answer(AT_REST);
    const posted = recordPosts({ "/chat/send": { status: 200, body: { sessionId: "ses_new", chatId: "web-9", messageId: "msg_1", agentId: "nouva" } } });
    try {
      await renderPage("/skills", async (host) => {
        await open(host);
        // On the person's newest conversation with Nouva, as ever.
        await eventually(() => card()!.textContent?.includes("is the disk full?") === true, 3_000, "the transcript");
        expect(link()!.getAttribute("href")).toBe("/dashboard/chat/ses_1");
        expect(newChat()!.getAttribute("aria-label")).toBe("Start a new conversation with Nouva");
        newChat()!.click();
        // A new one: nothing of the old is drawn, and there is no second one to ask for.
        await eventually(() => card()!.textContent?.includes("is the disk full?") === false && boxIn(card()) !== null, 3_000, "an empty conversation");
        expect(link()!.getAttribute("href")).toBe("/dashboard/chat?agent=nouva");
        expect(newChat()!.disabled).toBe(true);
        type(boxIn(card())!, "something else");
        await eventually(() => sendIn(card())?.disabled === false, 2_000, "send enabled");
        sendIn(card())!.click();
        // The list still names the old one (here it never catches up): the panel is on the one it started.
        await eventually(() => link()?.getAttribute("href") === "/dashboard/chat/ses_new", 3_000, "the conversation it started");
        expect(newChat()!.disabled).toBe(false);
        floatButton(host)!.click();
        await eventually(() => card() === null, 2_000, "closed");
        await open(host);
        expect(link()!.getAttribute("href")).toBe("/dashboard/chat/ses_new");
      });
      // To the agent, and not into the conversation it left.
      expect(sent(posted.posts)).toEqual([{ text: "something else", agent: "nouva", page: { path: "/dashboard/skills", title: "Skills Workshop" } }]);
    } finally {
      posted.restore();
    }
  });

  test("a new chat asked for and left unwritten is forgotten: opened again, or back from another agent, the panel is on the newest one", async () => {
    answer(AT_REST);
    await renderPage("/skills", async (host) => {
      await open(host);
      newChat()!.click();
      await eventually(() => link()?.getAttribute("href") === "/dashboard/chat?agent=nouva", 3_000, "a new chat");
      floatButton(host)!.click();
      await eventually(() => card() === null, 2_000, "closed");
      await open(host);
      expect(link()!.getAttribute("href")).toBe("/dashboard/chat/ses_1");
      // Asked for again, then another agent picked and Nouva picked back.
      newChat()!.click();
      await eventually(() => link()?.getAttribute("href") === "/dashboard/chat?agent=nouva", 3_000, "a new chat again");
      for (const agent of ["Nix", "Nouva"]) {
        (card()!.querySelector('button[aria-label$="Pick another agent"]') as HTMLButtonElement).click();
        await drawn();
        ([...card()!.querySelectorAll("li button")].find((row) => row.textContent?.startsWith(agent)) as HTMLButtonElement).click();
        await eventually(() => boxIn(card())?.getAttribute("placeholder") === `Message ${agent}…`, 3_000, `the conversation with ${agent}`);
      }
      expect(link()!.getAttribute("href")).toBe("/dashboard/chat/ses_1");
    });
  });

  test("which conversation it is on: the list's, and one a message here just started while the list has not caught up", () => {
    expect(conversationOf(undefined, undefined)).toBeUndefined();
    expect(conversationOf("ses_1", undefined)).toBe("ses_1");
    // Started where the agent had none, and the list does not know it yet.
    expect(conversationOf(undefined, { id: "ses_new" })).toBe("ses_new");
    // Started over an older one, which the list still names.
    expect(conversationOf("ses_1", { id: "ses_new", over: "ses_1" })).toBe("ses_new");
    // The list caught up, or names a newer one started elsewhere since: the list's.
    expect(conversationOf("ses_new", { id: "ses_new", over: "ses_1" })).toBe("ses_new");
    expect(conversationOf("ses_later", { id: "ses_new", over: "ses_1" })).toBe("ses_later");
    // The one it started is gone and the agent has none again: not a conversation that no longer exists.
    expect(conversationOf(undefined, { id: "ses_new", over: "ses_1" })).toBeUndefined();
  });

  test("the page a message names is the one on screen as it is sent: a page that is gone takes what it was about with it", async () => {
    answer(AT_REST);
    const posted = recordPosts({ "/chat/send": { status: 200, body: { sessionId: "ses_1", chatId: "web-1", messageId: "msg_9", agentId: "nouva" } } });
    try {
      await renderPage("/missions/msn_1", async (host, app) => {
        await open(host);
        (host.querySelector('nav[aria-label="Menu"] a[href="/dashboard/skills"]') as HTMLElement).click();
        await eventually(() => app.location().endsWith("/skills") && host.querySelector("h1")?.textContent === "Skills Workshop", 3_000, "the Skills page");
        // From a tablet's width up the card stays over the page it is taken to.
        await drawn();
        expect(staying()).toBe(true);
        type(boxIn(card())!, "and this page?");
        await eventually(() => sendIn(card())?.disabled === false, 2_000, "send enabled");
        sendIn(card())!.click();
        await eventually(() => sent(posted.posts).length === 1, 3_000, "sent");
      });
      expect(sent(posted.posts)).toEqual([{ text: "and this page?", sessionId: "ses_1", page: { path: "/dashboard/skills", title: "Skills Workshop" } }]);
    } finally {
      posted.restore();
    }
  });

  test("a page with no title of its own is named by where the menu puts it: its section's tab, else its menu item", () => {
    // One mission's page is in Missions and one agent's pages are in Agents: the nearest tab at or over the address.
    expect(["/missions/msn_1", "/missions/msn_1/", "/agents/nix/brain"].map(sectionTitle)).toEqual([tabLabel("/missions"), tabLabel("/missions"), tabLabel("/agents")]);
    // The pages an agent's tools name for what they made or changed: an agent's own, Skills and People.
    expect(["/agents/helper", "/agents/nox/brain", "/agents/nouva/skills", "/skills", "/people"].map(sectionTitle)).toEqual([tabLabel("/agents"), tabLabel("/agents"), tabLabel("/agents"), itemLabel("/skills"), tabLabel("/people")]);
    // Connectors too, which an agent's search hands a link to: every item of the menu has its name here.
    expect(["/skills", "/mcp"].map(sectionTitle)).toEqual(["Skills", "Connectors"]);
    // A page of no section is its menu item, or the one that holds it (Nougate's, in Models); Settings is its own; an
    // address the menu does not know is nothing.
    expect(["/", "/llm-gateway/keys", "/settings", "/nowhere"].map(sectionTitle)).toEqual([itemLabel("/"), itemLabel("/models"), "Settings", ""]);
    // And the menu says something for each: the names above are not all empty.
    expect([tabLabel("/missions"), tabLabel("/agents"), itemLabel("/"), itemLabel("/models")].every((label) => label.length > 0)).toBe(true);
  });
});

describe("the model and effort its conversation is answered with", () => {
  // Its bar had none: it sent a person to Chats to pick. The same picker, as its mark alone.
  const CHOICES = { model: { own: "gemini-3.8-flash" }, effort: { own: "low" }, efforts: ["low", "medium", "high"] };
  const PICKER = { ...AT_REST, "/chat/choices": { status: 200, body: CHOICES }, "/chat/models": { status: 200, body: { models: ["gemini-3.8-flash", "claude-sonnet-5-5"] } } };
  const picker = (panel: () => HTMLElement | null = card) => panel()?.querySelector('header button[aria-label^="Model and effort for this conversation"]') as HTMLButtonElement | null;
  const pickerPanel = () => dom.document.querySelector('[role="dialog"][aria-label="Model and effort for this conversation"]') as unknown as HTMLElement | null;
  const level = (name: string) => [...(pickerPanel()?.querySelectorAll('[role="radio"]') ?? [])].find((one) => one.textContent?.trim() === name) as HTMLButtonElement | undefined;
  const chosen = (posts: { path: string; body: unknown }[]) => posts.filter((post) => post.path === "/chat/choices").map((post) => post.body);

  test("its bar has the picker Chats has, as a mark alone, and a pick is kept on the conversation it is on", async () => {
    answer(PICKER);
    const posted = recordPosts({ "/chat/choices": { status: 200, body: { ...CHOICES, effort: { own: "low", chosen: "high" } } } });
    try {
      await renderPage("/skills", async (host) => {
        await open(host);
        await eventually(() => picker() !== null, 3_000, "the picker in the bar");
        // What the conversation is on is its name, read by a screen reader and shown on a hover; no words in the bar.
        expect(picker()!.getAttribute("aria-label")).toBe("Model and effort for this conversation: gemini-3.8-flash · low");
        expect(picker()!.getAttribute("title")).toBe("Model and effort: gemini-3.8-flash · low");
        expect(picker()!.textContent?.trim()).toBe("");
        expect(picker()!.hasAttribute("data-picked")).toBe(false);
        // Between the agent and New chat: the bar's other buttons are where they were.
        const bar = [...card()!.querySelectorAll("header > *")].map((one) => one.getAttribute("aria-label") ?? "");
        expect(bar.map((label) => label.split(/[:.]| with /)[0])).toEqual(["Move the chat sideways", "Chatting", "Model and effort for this conversation", "Start a new conversation", "Open this conversation in Chats", "Minimize the chat"]);

        picker()!.click();
        await eventually(() => level("high") !== undefined, 3_000, "the panel's levels");
        expect(pickerPanel()!.textContent).toContain("For this conversation only, from your next message.");
        level("high")!.click();
        await eventually(() => picker()?.hasAttribute("data-picked") === true, 3_000, "the pick, marked on the button");
        expect(picker()!.getAttribute("aria-label")).toBe("Model and effort for this conversation: gemini-3.8-flash · high");
        // The chat is still open under it.
        expect(staying()).toBe(true);
      });
      // On the conversation the panel is on, by its id: the one Chats shows the same pick for.
      expect(chosen(posted.posts)).toEqual([{ sessionId: "ses_1", effort: "high" }]);
    } finally {
      posted.restore();
    }
  });

  test("a pick for a conversation not begun goes with its first message, and asks the daemon nothing before it", async () => {
    answer(PICKER);
    dom.localStorage.setItem(LAST_AGENT_KEY, JSON.stringify("nix"));
    const posted = recordPosts({ "/chat/send": { status: 200, body: { sessionId: "ses_nix", chatId: "web-2", messageId: "msg_1", agentId: "nix" } } });
    try {
      await renderPage("/skills", async (host) => {
        await open(host);
        await eventually(() => picker() !== null, 3_000, "the picker in the bar");
        picker()!.click();
        await eventually(() => level("medium") !== undefined, 3_000, "the panel's levels");
        level("medium")!.click();
        await eventually(() => picker()?.hasAttribute("data-picked") === true, 3_000, "the pick, marked on the button");
        pressKey("Escape");
        await eventually(() => pickerPanel() === null, 3_000, "the picker put away");
        type(boxIn(card())!, "hello");
        await eventually(() => sendIn(card())?.disabled === false, 2_000, "send enabled");
        sendIn(card())!.click();
        await eventually(() => sent(posted.posts).length === 1, 3_000, "the first message");
      });
      expect(chosen(posted.posts)).toEqual([]);
      expect(sent(posted.posts)).toEqual([{ text: "hello", agent: "nix", effort: "medium", page: { path: "/dashboard/skills", title: "Skills Workshop" } }]);
    } finally {
      posted.restore();
    }
  });

  test("a pick not sent is one conversation's: another agent picked in the bar starts from nothing picked", async () => {
    // Neither agent has a conversation yet: a pick kept past its agent would be the next one's, and go with its first message.
    answer({ ...PICKER, "/chat-list": { status: 200, body: { agents: [], gone: [], rooms: [], groups: [] } } });
    dom.localStorage.setItem(LAST_AGENT_KEY, JSON.stringify("nix"));
    const posted = recordPosts({ "/chat/send": { status: 200, body: { sessionId: "ses_new", chatId: "web-3", messageId: "msg_1", agentId: "nouva" } } });
    try {
      await renderPage("/skills", async (host) => {
        await open(host);
        await eventually(() => picker() !== null, 3_000, "the picker in the bar");
        picker()!.click();
        await eventually(() => level("medium") !== undefined, 3_000, "the panel's levels");
        level("medium")!.click();
        await eventually(() => picker()?.hasAttribute("data-picked") === true, 3_000, "the pick, marked on the button");
        pressKey("Escape");
        await eventually(() => pickerPanel() === null, 3_000, "the picker put away");
        (card()!.querySelector('button[aria-label^="Chatting with "]') as HTMLButtonElement).click();
        await eventually(() => card()!.textContent?.includes("Chat with") === true, 2_000, "the list of agents");
        ([...card()!.querySelectorAll("li button")].find((one) => one.textContent?.includes("Nouva")) as HTMLButtonElement).click();
        await eventually(() => boxIn(card())?.getAttribute("placeholder") === "Message Nouva…", 3_000, "the other agent's new conversation");
        await eventually(() => picker() !== null, 3_000, "its picker");
        expect(picker()!.hasAttribute("data-picked")).toBe(false);
        type(boxIn(card())!, "hello");
        await eventually(() => sendIn(card())?.disabled === false, 2_000, "send enabled");
        sendIn(card())!.click();
        await eventually(() => sent(posted.posts).length === 1, 3_000, "the first message");
      });
      expect(sent(posted.posts)).toEqual([{ text: "hello", agent: "nouva", page: { path: "/dashboard/skills", title: "Skills Workshop" } }]);
    } finally {
      posted.restore();
    }
  });

  test("Escape puts the picker away first and leaves the chat open; the next one closes the chat", async () => {
    answer(PICKER);
    await renderPage("/skills", async (host) => {
      await open(host);
      await eventually(() => picker() !== null, 3_000, "the picker in the bar");
      picker()!.click();
      await eventually(() => pickerPanel() !== null, 3_000, "the picker's panel");
      pressKey("Escape");
      await eventually(() => pickerPanel() === null, 3_000, "the picker put away");
      await drawn();
      expect(staying()).toBe(true);
      // The focus is back on the picker's button, in the card: the next Escape is the chat's. Given back as the panel
      // is taken off the page, a moment after it is gone from it: waited for, not read at once.
      await eventually(() => focused() === picker(), 2_000, "the focus back on the picker's button");
      pressKey("Escape");
      await eventually(() => card() === null, 2_000, "the chat closed");
    });
  });

  test("a daemon that answers nothing for the picker: no dead button, and the bar as it was", async () => {
    answer({ ...AT_REST, "/chat/choices": { status: 404, body: { error: "not found" } } });
    await renderPage("/skills", async (host) => {
      await open(host);
      await eventually(() => newChat() !== null, 3_000, "the bar");
      expect(picker()).toBeNull();
      expect([...card()!.querySelectorAll("header > *")]).toHaveLength(5);
    });
  });

  test("on a phone the picker is a sheet over the chat's sheet, and putting it away leaves the chat up: by its close, and by Escape", async () => {
    answer(PICKER);
    phone();
    await renderPage("/skills", async (host) => {
      await open(host, sheet);
      await eventually(() => picker(sheet) !== null, 3_000, "the picker in the sheet's bar");
      picker(sheet)!.click();
      const pickerSheet = () => dom.document.querySelector('[data-sheet][data-open][aria-label="Model and effort for this conversation"]') as unknown as HTMLElement | null;
      await eventually(() => pickerSheet() !== null, 3_000, "the picker's sheet");
      expect([...pickerSheet()!.querySelectorAll('[role="radio"]')].map((one) => one.textContent?.trim())).toContain("high");
      (pickerSheet()!.querySelector('button[aria-label^="Close"]') as HTMLButtonElement).click();
      await eventually(() => pickerSheet() === null, 3_000, "the picker's sheet put away");
      expect(sheet()).not.toBeNull();
      picker(sheet)!.click();
      await eventually(() => pickerSheet() !== null, 3_000, "the picker's sheet again");
      pressKey("Escape");
      await eventually(() => pickerSheet() === null, 3_000, "the picker's sheet put away by Escape");
      await drawn();
      expect(sheet()).not.toBeNull();
      pressKey("Escape");
      await eventually(() => sheet() === null, 3_000, "the chat's sheet put away by the next");
    });
  });
});

describe("where it is not", () => {
  const status = WIRE["/status"] as Record<string, unknown>;
  const me = WIRE["/auth/me"] as { user: Record<string, unknown> };

  test("on Chats, where the conversation is the page; and on a page without the menu", async () => {
    answer(AT_REST);
    // Where it is, the test finds it: so not finding it below means it is not there.
    await renderPage("/agents", async (host) => {
      await eventually(() => floatButton(host) !== null, 3_000, "the button on a page with the menu");
    });
    for (const path of ["/chat", "/chat/ses_1"]) {
      await renderPage(path, async (host) => {
        await eventually(() => host.querySelector("textarea")?.getAttribute("placeholder") === "Message Nouva…", 3_000, `${path}, with its agents known`);
        expect(floatButton(host)).toBeNull();
      });
    }
    await renderPage("/welcome", async (host) => {
      await eventually(() => host.querySelector('input[type="password"]') !== null, 3_000, "the first password's page");
      expect(host.querySelector('nav[aria-label="Menu"]')).toBeNull();
      expect(floatButton(host)).toBeNull();
    });
    answer({ "/auth/me": { status: 401, body: { error: "not signed in" } } });
    await renderPage("/login", async (host) => {
      await eventually(() => host.querySelector('input[type="password"]') !== null, 3_000, "the sign-in page");
      expect(floatButton(host)).toBeNull();
    });
  });

  test("for an account that may only read, which sends nothing; and on a box with no agent to talk to", async () => {
    answer({ ...AT_REST, "/auth/me": { status: 200, body: { ...me, role: "viewer", user: { ...me.user, role: "viewer" } } } });
    await renderPage("/agents", async (host) => {
      // The agents are on the page: the button would have been drawn with them.
      await eventually(() => host.querySelector("main")?.textContent?.includes("Nix") === true, 3_000, "the agents listed");
      expect(floatButton(host)).toBeNull();
    });
    answer({ "/status": { status: 200, body: { ...status, agents: [] } } });
    await renderPage("/skills", async (host) => {
      await eventually(() => host.querySelector("h1")?.textContent === "Skills Workshop", 3_000, "the page");
      expect(floatButton(host)).toBeNull();
    });
  });
});

describe("on a phone", () => {
  test("it is a sheet from the foot of the screen, which keeps the focus so the keyboard stays down", async () => {
    phone();
    answer(AT_REST);
    await renderPage("/skills", async (host) => {
      await open(host, sheet);
      expect(card()).toBeNull();
      expect(sheet()!.getAttribute("role")).toBe("dialog");
      expect(sheet()!.getAttribute("aria-label")).toBe("Chat with Nouva");
      // Its own head, with the line to minimize, is where a swipe down starts, as on every sheet's head (`Sheet`).
      expect(sheet()!.querySelector('header[data-sheet-grab] button[aria-label="Minimize the chat"]')).not.toBeNull();
      await eventually(() => sheet()!.textContent?.includes("is the disk full?") === true, 3_000, "the transcript");
      expect(focused()).not.toBe(boxIn(sheet()));
      (sheet()!.querySelector('button[aria-label="Minimize the chat"]') as HTMLElement).click();
      await eventually(() => sheet() === null, 2_000, "the sheet put away");
      // And what was in it is let go a moment after: closed, no conversation is drawn.
      await eventually(() => dom.document.querySelector('[data-sheet][aria-label^="Chat with "] textarea') === null, 2_000, "the conversation gone");
    });
  });

  test("a page opened while it is up puts the sheet away, where a card would stay", async () => {
    phone();
    answer(AT_REST);
    await renderPage("/skills", async (host, app) => {
      await open(host, sheet);
      (host.querySelector('nav[aria-label="Tabs"] a[href="/dashboard/agents"]') as HTMLElement).click();
      await eventually(() => app.location().endsWith("/agents"), 3_000, "the Agents page");
      await eventually(() => sheet() === null, 2_000, "the sheet put away");
    });
  });
});

describe("light on the browser", () => {
  test("closed, it asks the daemon for no conversation and holds no stream; open, one stream, closed with the panel", async () => {
    globals.EventSource = FakeEventSource;
    answer(AT_REST);
    const asked = recordRequests();
    const conversation = () => asked.paths.filter((path) => path === "/chat-list" || path.startsWith("/sessions/"));
    try {
      await renderPage("/skills", async (host) => {
        await eventually(() => floatButton(host) !== null, 3_000, "the button");
        expect(conversation()).toEqual([]);
        expect(FakeEventSource.opened).toEqual([]);

        floatButton(host)!.click();
        await eventually(() => FakeEventSource.opened.length === 1, 3_000, "its stream");
        expect(FakeEventSource.opened[0]!.url).toContain("chat=web-1");
        expect(conversation()).toEqual(expect.arrayContaining(["/chat-list", "/sessions/ses_1/turns", "/sessions/ses_1/live"]));

        floatButton(host)!.click();
        await eventually(() => card() === null && FakeEventSource.opened.every((stream) => stream.closed), 2_000, "the stream closed with the panel");
        expect(FakeEventSource.opened).toHaveLength(1);
      });
    } finally {
      asked.restore();
    }
  });
});
