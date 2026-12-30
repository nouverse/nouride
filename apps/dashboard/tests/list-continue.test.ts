/**
 * A new line in a Markdown list in the message box (`commons/lib/list-continue.ts`): the list goes on with the next
 * number or the same bullet, an empty item ends it, and a line in a code fence is left alone.
 */

import { describe, expect, test } from "bun:test";
import type { ComposerProps } from "@/commons/components/chat/Composer";
import { listEdit } from "@/commons/lib/list-continue";
import { dom, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

/** The text after the edit, with `|` where the caret was. */
function after(marked: string): string | null {
  const at = marked.indexOf("|");
  const text = marked.replace("|", "");
  const edit = listEdit(text, at, at);
  if (!edit) return null;
  return text.slice(0, edit.from) + edit.insert + "|" + text.slice(edit.to);
}

describe("a new line in a list", () => {
  test("a numbered item is followed by the next number, its delimiter and indent kept", () => {
    expect(after("1. asda|")).toBe("1. asda\n2. |");
    expect(after("intro\n  9) sdawd|")).toBe("intro\n  9) sdawd\n  10) |");
  });

  test("a bullet is followed by the same bullet, and a task by an unticked task", () => {
    expect(after("- one|")).toBe("- one\n- |");
    expect(after("* one|")).toBe("* one\n* |");
    expect(after("- [x] done|")).toBe("- [x] done\n- [ ] |");
  });

  test("in the middle of an item the rest of it moves to the new item", () => {
    expect(after("- one| two")).toBe("- one\n- | two");
  });

  test("an item with nothing after its marker ends the list, leaving its line empty", () => {
    expect(after("1. asda\n2. |")).toBe("1. asda\n|");
    expect(after("- one\n- [ ] |")).toBe("- one\n|");
  });

  test("text that is not a list item, a rule, a caret before the marker and a line in a code fence are left alone", () => {
    expect(after("hello|")).toBeNull();
    expect(after("---|")).toBeNull();
    expect(after("|- one")).toBeNull();
    expect(after("```\n- one|")).toBeNull();
    expect(after("```\ncode\n```\n- one|")).toBe("```\ncode\n```\n- one\n- |");
  });

  test("a selection is typed over as usual", () => {
    expect(listEdit("- one", 2, 5)).toBeNull();
  });
});

describe("the message box", () => {
  const menu = { matches: [], active: 0, setActive: () => {}, pick: () => {}, close: () => {}, onTyped: () => {} };

  async function pressEnter(input: string, coarse: boolean): Promise<{ sent: number; prevented: boolean; typed: unknown[][] }> {
    const was = dom.window.matchMedia;
    (dom.window as unknown as { matchMedia: (query: string) => { matches: boolean } }).matchMedia = (query) => ({ ...was.call(dom.window, query), matches: query === "(pointer: coarse)" ? coarse : false });
    const typed: unknown[][] = [];
    const document = dom.document as unknown as { execCommand: (...args: unknown[]) => boolean };
    const execCommand = document.execCommand;
    document.execCommand = (...args) => (typed.push(args), true);
    let sent = 0;
    const { createElement, createRef } = await import("react");
    const { createRoot } = await import("react-dom/client");
    const { Composer } = await import("@/commons/components/chat/Composer");
    const host = dom.document.createElement("div") as unknown as HTMLElement;
    dom.document.body.appendChild(host as never);
    const root = createRoot(host);
    root.render(
      createElement(Composer, {
        input,
        setInput: () => {},
        submit: () => void (sent += 1),
        canSend: true,
        writable: true,
        busy: false,
        textareaRef: createRef<HTMLTextAreaElement>(),
        room: null,
        agentName: "Nova",
        slash: { ...menu, open: false, toggle: () => {} },
        mention: { ...menu, index: 0 },
        attachments: { files: [], add: () => {}, remove: () => {}, uploading: false, unsent: false },
        conversation: { error: null, session: undefined, stop: () => {} } as unknown as ComposerProps["conversation"],
      }),
    );
    try {
      await eventually(() => host.querySelector("textarea") !== null, 2_000, "the message box");
      const box = host.querySelector("textarea")!;
      box.setSelectionRange(input.length, input.length);
      const key = new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
      box.dispatchEvent(key as never);
      return { sent, prevented: key.defaultPrevented, typed };
    } finally {
      root.unmount();
      host.remove();
      document.execCommand = execCommand;
      (dom.window as unknown as { matchMedia: typeof was }).matchMedia = was;
    }
  }

  test("on a phone, Enter at the end of an item types the next one, as typing would", async () => {
    expect(await pressEnter("1. asda", true)).toEqual({ sent: 0, prevented: true, typed: [["insertText", false, "\n2. "]] });
  });

  test("with a keyboard, Enter on a list item still sends", async () => {
    expect(await pressEnter("1. asda", false)).toEqual({ sent: 1, prevented: true, typed: [] });
  });

  test("on a phone, Enter outside a list is left to the box", async () => {
    expect(await pressEnter("baris satu", true)).toEqual({ sent: 0, prevented: false, typed: [] });
  });
});
