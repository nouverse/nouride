/**
 * A message with a credential in it, sent from the dashboard's chat (`use-conversation.ts`). The daemon keeps it with a
 * handle in the credential's place, so no turn's prompt is ever the words typed: matched by its words, the bubble kept
 * showing the value until a reload, and half a minute on the page said no agent had started on a message an agent was
 * answering. The bubble now shows the words the send's answer carries, as kept, and goes when the turn of that
 * message's id comes.
 */

import { afterEach, beforeAll, describe, expect, test } from "bun:test";
import { Window } from "happy-dom";
import type { ChatTurn, LiveTurn } from "@nouride/wire";
import type { Conversation } from "@/commons/hooks/use-conversation";
import { eventually } from "./wait.ts";
import { useBorrowedGlobals } from "./borrowed-globals.ts";

let dom: Window;
let realFetch: typeof fetch;
const borrow = useBorrowedGlobals();

beforeAll(() => {
  dom = new Window({ url: "http://localhost/dashboard/" });
  borrow(dom, ["window", "document", "navigator", "localStorage", "HTMLElement", "Element", "Node"] as const);
  realFetch = globalThis.fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

/** Not a real token's shape: the page never looks at what a credential is, only at what the daemon answers. */
const TYPED = "deploy pakai token hunter2-kept-out ya";
const KEPT = "deploy pakai token $TMP_SECRET_6474EDF740A0 ya";

function turnOf(id: string, prompt: string, messageId: string, status: ChatTurn["status"] = "running"): ChatTurn {
  return { id, agentId: "ren", chatId: "dev-1", sessionId: "s1", messageId, status, prompt, reply: "", toolCalls: 0, startedAt: 1_000, steps: [] };
}

/** The daemon's three routes: the send answers with the message's id and its words as kept. Counts the polls. */
function serve(daemon: { live: () => ChatTurn | null; recorded: () => ChatTurn[]; polls?: number }): void {
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(String(input), "http://localhost");
    if (url.pathname.endsWith("/chat/send")) return json({ sessionId: "s1", chatId: "dev-1", messageId: "msg_7", agentId: "ren", text: KEPT });
    if (url.pathname.endsWith("/sessions/s1/live")) {
      daemon.polls = (daemon.polls ?? 0) + 1;
      const turn = daemon.live();
      return json({ turn: turn ? ({ ...turn, cursor: 0 } satisfies LiveTurn) : null, jobs: [] });
    }
    if (url.pathname.endsWith("/sessions/s1/turns")) {
      const session = { id: "s1", agentId: "ren", chatId: "dev-1", gatewayId: "local:dev", updatedAt: 1, writable: true };
      return json({ session, earlier: [], turns: daemon.recorded(), events: [], messages: [] });
    }
    return json({});
  }) as typeof fetch;
}

async function mount(): Promise<{ latest: () => Conversation | null; unmount: () => void }> {
  const React = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
  const { useConversation } = await import("@/commons/hooks/use-conversation");
  let latest: Conversation | null = null;
  const Probe = (): null => {
    latest = useConversation({ sessionId: "s1", agentId: "ren", onSession: () => {} });
    return null;
  };
  const host = dom.document.createElement("div");
  dom.document.body.appendChild(host);
  const root = createRoot(host as unknown as HTMLElement);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  root.render(React.createElement(QueryClientProvider, { client }, React.createElement(Probe)));
  return {
    latest: () => latest,
    unmount: () => {
      root.unmount();
      host.remove();
      client.clear();
    },
  };
}

describe("a message with a credential, sent from the dashboard", () => {
  test("its bubble shows the words as the daemon kept them, then goes when the turn of its id comes, with no error", async () => {
    let newest: ChatTurn | null = { ...turnOf("turn_1", "an earlier question", "msg_1", "done"), reply: "An earlier answer." };
    let recorded: ChatTurn[] = [newest];
    serve({ live: () => newest, recorded: () => recorded });
    const view = await mount();
    try {
      await eventually(() => Boolean(view.latest()?.turns.some((turn) => turn.id === "turn_1")), 2_000, "the conversation as it was");
      view.latest()!.send(TYPED);
      // The send's answer is the bubble's words from then on: the handle, never what was typed.
      await eventually(() => view.latest()?.pending === KEPT, 1_000, "the bubble as kept");

      // Its turn, as the daemon records it: the handle in the prompt, and the message's id.
      newest = turnOf("turn_2", KEPT, "msg_7");
      await eventually(() => view.latest()?.pending === null, 2_000, "the placeholder gone once its turn came");
      expect(view.latest()!.error).toBeNull();

      // Done: one bubble, its turn's, with the handle, and no placeholder beside it.
      newest = { ...turnOf("turn_2", KEPT, "msg_7", "done"), reply: "Deployed." };
      recorded = [recorded[0]!, newest];
      await eventually(() => view.latest()?.liveTurns[0]?.status === "done", 2_000, "the turn done");
      const shown = () => [...view.latest()!.turns, ...view.latest()!.liveTurns].map((turn) => turn.prompt);
      expect(shown().filter((prompt) => prompt === KEPT)).toHaveLength(1);
      expect(view.latest()!.pending).toBeNull();
      expect(JSON.stringify(view.latest())).not.toContain("hunter2-kept-out");
    } finally {
      view.unmount();
    }
  });

  test("a turn of another message, with the same words, is not its turn", async () => {
    let newest: ChatTurn | null = null;
    const daemon = { live: () => newest, recorded: () => [], polls: 0 };
    serve(daemon);
    const view = await mount();
    try {
      await eventually(() => view.latest() !== null, 1_000, "the hook drawn");
      view.latest()!.send(TYPED);
      await eventually(() => view.latest()?.pending === KEPT, 1_000, "the bubble as kept");
      newest = turnOf("turn_9", KEPT, "msg_other");
      const polls = daemon.polls;
      await eventually(() => daemon.polls > polls + 1, 2_000, "two more polls");
      expect(view.latest()!.pending).toBe(KEPT);
    } finally {
      view.unmount();
    }
  });
});
