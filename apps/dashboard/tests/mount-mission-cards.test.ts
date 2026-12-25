/**
 * What a mission told its chat, drawn: a card in its agent's own column, with a mark for how it stands, its name, that
 * in words, what it says under it and Open. Open brings its page beside the chat where the page gives a way to, else it
 * is a link to it. A card something newer was said over loses its colour, and every other event stays the line it was.
 */

import { describe, expect, test } from "bun:test";
import type { ChatEvent, MissionCard, MissionMark } from "@nouride/wire";
import { dom, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const page = () => dom.document as unknown as Document;
const card = () => page().querySelector("[data-mission-card]") as HTMLElement | null;
const AGENT = (WIRE["/status"] as { agents: { id: string; displayName: string }[] }).agents[0]!;
const CARD: MissionCard = { mark: "needs_you", title: "Backup check", state: "Needs you: a question", words: "Which week is it for?\n\n- This week\n- **Next** week" };
const event = (over: Partial<ChatEvent> = {}): ChatEvent => ({ id: "e1", gatewayId: "web:dashboard", chatId: "c1", kind: "note", audience: "ui", text: "the words a chat app is sent", at: 1, agentId: AGENT.id, details: { mission: "msn_1", card: CARD }, ...over });

/** One event of a conversation as its stream draws it, in a page with a pane beside it (`beside`) or none. */
async function drawn(of: ChatEvent, at: { inForce?: boolean; beside?: boolean }, look: (opened: unknown[]) => Promise<void> | void): Promise<void> {
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
  const { RouterContextProvider, createMemoryHistory, createRootRoute, createRoute, createRouter } = await import("@tanstack/react-router");
  const { StreamEntry } = await import("@/commons/components/chat/StreamEntry");
  const { OpenPaneContext } = await import("@/commons/components/pane/open");
  const top = createRootRoute();
  const router = createRouter({ routeTree: top.addChildren([createRoute({ getParentRoute: () => top, path: "/missions/$missionId" })]), history: createMemoryHistory({ initialEntries: ["/"] }) });
  const opened: unknown[] = [];
  const context = { elsewhere: undefined, transcriptId: "ses_1", viewer: undefined, nameOf: (id: string) => id, prompted: () => true, cardsInForce: new Set(at.inForce === false ? [] : [of.id]), onStop: () => {}, onRevealing: () => {} };
  const entry = React.createElement(StreamEntry, { entry: { kind: "event", at: of.at, event: of }, motion: "", at: context, onChoose: undefined } as never);
  const host = page().createElement("div");
  page().body.appendChild(host);
  const root = createRoot(host);
  root.render(
    React.createElement(
      QueryClientProvider,
      { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
      React.createElement(RouterContextProvider, { router: router as never } as never, React.createElement(OpenPaneContext.Provider, { value: at.beside === false ? null : (open) => opened.push(open) }, entry)),
    ),
  );
  try {
    await eventually(() => host.textContent !== "", 2_000, "the event");
    await look(opened);
  } finally {
    root.unmount();
    host.remove();
  }
}

describe("a mission's notice in the chat", () => {
  test("is a card in its agent's column: its name, how it stands and what it says, never the words a chat app is sent", async () => {
    await drawn(event(), {}, async () => {
      await eventually(() => page().querySelector(`[data-agent="${AGENT.id}"]`)?.textContent?.includes(AGENT.displayName) === true, 2_000, "whose it is");
      expect(card()!.closest("[data-agent]")!.getAttribute("data-agent")).toBe(AGENT.id);
      expect(card()!.getAttribute("data-mission-card")).toBe("msn_1");
      expect(card()!.textContent).toContain("Backup check");
      expect(card()!.textContent).toContain("Needs you: a question");
      // Its words as they are written: a list is a list, bold is bold.
      expect(card()!.querySelectorAll("li").length).toBe(2);
      expect(card()!.querySelector("strong")?.textContent).toBe("Next");
      expect(page().body.textContent).not.toContain("the words a chat app is sent");
    });
  });

  test("Open brings its page beside the chat", async () => {
    await drawn(event(), {}, (opened) => {
      const open = card()!.querySelector("button[data-mission-open]") as HTMLButtonElement;
      expect(open.getAttribute("aria-label")).toBe("Open Backup check");
      open.click();
      expect(opened).toEqual([{ kind: "mission", id: "msn_1" }]);
    });
  });

  test("and where nothing opens beside it, it is a link to its page", async () => {
    await drawn(event(), { beside: false }, () => {
      expect(card()!.querySelector("a[data-mission-open]")!.getAttribute("href")).toBe("/missions/msn_1");
      expect(card()!.querySelector("button[data-mission-open]")).toBeNull();
    });
  });

  test("each way a mission stands has its own mark, and a card something newer was said over has none of its colour", async () => {
    const marks: MissionMark[] = ["draft", "working", "needs_you", "held", "done", "failed", "stopped"];
    const seen: Record<string, string> = {};
    for (const mark of marks) {
      await drawn(event({ details: { mission: "msn_1", card: { ...CARD, mark } } }), {}, () => {
        seen[mark] = /lucide-([a-z-]+)/.exec(card()!.innerHTML)![1]!;
        expect(card()!.getAttribute("data-mark")).toBe(mark);
        expect(card()!.hasAttribute("data-in-force")).toBe(true);
      });
    }
    expect(new Set(Object.values(seen)).size).toBe(marks.length);
    const colour = () => card()!.querySelector("[aria-hidden]")!.getAttribute("class")!;
    await drawn(event(), {}, () => void expect(colour()).toContain("text-warning"));
    await drawn(event(), { inForce: false }, () => {
      expect(colour()).not.toContain("text-warning");
      expect(card()!.hasAttribute("data-in-force")).toBe(false);
      // It still opens the mission: what it said stays true of then.
      expect(card()!.querySelector("[data-mission-open]")).not.toBeNull();
    });
  });

  test("one with nothing more to say is its name and how it stands", async () => {
    const { words: _, ...bare } = CARD;
    await drawn(event({ details: { mission: "msn_1", card: bare } }), {}, () => {
      expect(card()!.children.length).toBe(1);
    });
  });

  test("every other event stays a line of its own", async () => {
    await drawn(event({ details: undefined as never, text: "Nero joined the room." }), {}, () => {
      expect(card()).toBeNull();
      expect(page().body.textContent).toContain("Nero joined the room.");
    });
  });
});
