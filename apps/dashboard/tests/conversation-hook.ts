/**
 * The conversation hook (`use-conversation.ts`) run as the page runs it, with nothing drawn of it: what the tests of its
 * polls and its sends share. Each brings the daemon's routes itself, as a `fetch` that is put back after it.
 */

import { afterEach, beforeAll } from "bun:test";
import { Window } from "happy-dom";
import type { Conversation, useConversation } from "@/commons/hooks/use-conversation";
import { useBorrowedGlobals } from "./borrowed-globals.ts";

export interface View {
  latest: () => Conversation | null;
  /** What each draw of the page was given, in order. */
  drawn: readonly Conversation[];
  /** The messages drawn as they were sent, by their words. */
  waits: () => string[];
  unmount: () => void;
}

/** `first`: done the moment the hook is on the page, before anything it does a moment later. */
export type Mount = (options?: Partial<Parameters<typeof useConversation>[0]>, first?: (page: Conversation) => void) => Promise<View>;

export const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** For a test file's top: a page to run the hook in, `s1` with the agent `ren` where the test names no other. */
export function useConversationHook(): Mount {
  let dom: Window;
  let realFetch: typeof fetch;
  const borrow = useBorrowedGlobals();
  beforeAll(() => {
    dom = new Window({ url: "http://localhost/dashboard/" });
    borrow(dom, ["window", "document", "navigator", "localStorage", "HTMLElement", "Element", "Node"]);
    realFetch = globalThis.fetch;
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  return async (options = { sessionId: "s1" }, first) => {
    const React = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
    const { useConversation } = await import("@/commons/hooks/use-conversation");
    const drawn: Conversation[] = [];
    const Probe = (): null => {
      const page = useConversation({ agentId: "ren", onSession: () => {}, ...options });
      drawn.push(page);
      React.useLayoutEffect(() => first?.(page), []);
      return null;
    };
    const host = dom.document.createElement("div");
    dom.document.body.appendChild(host);
    const root = createRoot(host as unknown as HTMLElement);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    root.render(React.createElement(QueryClientProvider, { client }, React.createElement(Probe)));
    const latest = () => drawn.at(-1) ?? null;
    return {
      latest,
      drawn,
      waits: () => (latest()?.pending ?? []).map((one) => one.text),
      unmount: () => {
        root.unmount();
        host.remove();
        client.clear();
      },
    };
  };
}
