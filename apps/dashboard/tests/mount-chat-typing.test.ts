/**
 * Typing in the chat box must not re-render the conversation around it (`Conversation.tsx`).
 *
 * The text state used to live in `Conversation` itself (and as `useState` in `FloatingChat`),
 * so every keystroke re-ran `interleave`, `useMotionList`, `useStreamMarks` and re-rendered the
 * header, drawers and every message in the transcript. Moving input and completion-menu state
 * into a dedicated composer keeps keystrokes local to the box.
 */

import { describe, expect, test } from "bun:test";
import { createElement, type RefObject } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { answer, dom, recordPosts, type, useMountHarness } from "./mount-harness.ts";
import { AT_REST } from "./floating-chat-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const CHAT_AGENTS = {
  agents: [{ id: "nouva", displayName: "Nouva", headline: "orchestrator", status: "online" as const }],
  orchestrator: "nouva",
  looks: new Map(),
  nameOf: (id: string) => (id === "nouva" ? "Nouva" : id),
};

describe("typing in the chat composer", () => {
  test("does not re-render the conversation or its header on keystrokes", async () => {
    answer({
      ...AT_REST,
      "/commands": { status: 200, body: { commands: [{ command: "/status", description: "Status" }] } },
    });
    const { posts, restore } = recordPosts();
    const { createRoot } = await import("react-dom/client");
    const { flushSync } = await import("react-dom");
    const { ToastProvider } = await import("@/commons/components/ui/toast");
    const { Conversation } = await import("@/commons/components/chat/Conversation");
    const host = dom.document.createElement("div");
    dom.document.body.appendChild(host);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    let headerRenders = 0;

    function Harness() {
      return createElement(
        QueryClientProvider,
        { client },
        createElement(
          ToastProvider,
          null,
          createElement(Conversation, {
            sessionId: "ses_1",
            agent: "nouva",
            agents: CHAT_AGENTS as never,
            onSession: () => {},
            header: (now) => {
              headerRenders += 1;
              return createElement("header", null, now.agentName);
            },
          }),
        ),
      );
    }

    const root = createRoot(host as unknown as Element);
    try {
      flushSync(() => root.render(createElement(Harness)));
      await eventually(() => host.querySelector("textarea[data-composer]") !== null, 3_000, "the composer");
      await eventually(() => host.textContent?.includes("is the disk full?") === true, 3_000, "the transcript");
      const box = host.querySelector("textarea[data-composer]") as unknown as HTMLTextAreaElement;
      const send = host.querySelector('button[aria-label="Send message"]') as unknown as HTMLButtonElement;
      const before = headerRenders;

      for (const value of ["h", "he", "hel", "hell", "hello"]) {
        type(box, value);
        await eventually(() => box.value === value && !send.disabled, 2_000, `typed ${value}`);
      }

      expect(headerRenders).toBe(before);

      send.click();
      await eventually(() => posts.some((p) => p.path === "/chat/send" && (p.body as { text?: string }).text === "hello"), 3_000, "the sent message");
      await eventually(() => box.value === "", 2_000, "cleared box");
    } finally {
      restore();
      flushSync(() => root.unmount());
      host.remove();
    }
  });

  test("keeps unsent text in the caller's box ref without re-rendering the conversation", async () => {
    answer({
      ...AT_REST,
      "/commands": { status: 200, body: { commands: [] } },
    });
    const { createRoot } = await import("react-dom/client");
    const { flushSync } = await import("react-dom");
    const { ToastProvider } = await import("@/commons/components/ui/toast");
    const { Conversation } = await import("@/commons/components/chat/Conversation");
    const host = dom.document.createElement("div");
    dom.document.body.appendChild(host);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const draftRef: RefObject<string> = { current: "kept draft" };
    let headerRenders = 0;

    function Harness() {
      return createElement(
        QueryClientProvider,
        { client },
        createElement(
          ToastProvider,
          null,
          createElement(Conversation, {
            sessionId: "ses_1",
            agent: "nouva",
            agents: CHAT_AGENTS as never,
            box: draftRef,
            onSession: () => {},
            header: (now) => {
              headerRenders += 1;
              return createElement("header", null, now.agentName);
            },
          }),
        ),
      );
    }

    const root = createRoot(host as unknown as Element);
    try {
      flushSync(() => root.render(createElement(Harness)));
      await eventually(() => host.querySelector("textarea[data-composer]") !== null, 3_000, "the composer");
      await eventually(() => host.textContent?.includes("is the disk full?") === true, 3_000, "the transcript");
      const box = host.querySelector("textarea[data-composer]") as unknown as HTMLTextAreaElement;
      expect(box.value).toBe("kept draft");
      const before = headerRenders;

      type(box, "kept draft updated");
      await eventually(() => box.value === "kept draft updated", 2_000, "updated draft");

      expect(draftRef.current).toBe("kept draft updated");
      expect(headerRenders).toBe(before);
    } finally {
      flushSync(() => root.unmount());
      host.remove();
    }
  });
});
