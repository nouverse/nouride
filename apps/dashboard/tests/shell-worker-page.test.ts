/**
 * What a page does when the shell's worker says a new build is kept (`commons/lib/shell-worker.ts`): reload into it
 * while nobody is typing, and show a bar instead while something is being written, so a reload never takes it.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { Window } from "happy-dom";
import { forgetNewBuild, newBuildWaiting, onBuildMessage, onFileGone, onNewBuildWaiting, pageBuild, typing, watchForNewBuild } from "@/commons/lib/shell-worker";
import { watchTyping } from "@/commons/lib/unsaved";

// The bar is the whole page's state: put up here, it stood over every page another test file drew after this one.
afterEach(forgetNewBuild);

const memory = () => {
  const values = new Map<string, string>();
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => void values.set(key, value) } as Storage;
};

function pageWith(body: string) {
  const window = new Window({ url: "https://nouride.example/dashboard/" });
  window.document.write(`<!doctype html><html><head><meta charset="UTF-8" /><meta name="nouride-build" content="0.8.50-own" /></head><body>${body}</body></html>`);
  return window.document as unknown as Document;
}

describe("the worker's word on a new build", () => {
  test("is nothing for the page's own build", () => {
    const doc = pageWith("");
    let reloads = 0;
    expect(onBuildMessage(pageBuild(doc), pageBuild(doc), doc, () => void (reloads += 1), memory())).toBe("same");
    expect(reloads).toBe(0);
  });

  test("reloads into another build while nobody is typing, and when the worker took itself out", () => {
    let reloads = 0;
    expect(onBuildMessage("0.8.50-new", "0.8.50-own", pageWith('<input type="text" />'), () => void (reloads += 1), memory())).toBe("reloaded");
    expect(onBuildMessage(null, "0.8.50-own", pageWith(""), () => void (reloads += 1), memory())).toBe("reloaded");
    expect(reloads).toBe(2);
  });

  test("shows the bar instead while the field in focus holds text", () => {
    const doc = pageWith('<textarea id="note"></textarea>');
    const field = doc.getElementById("note") as HTMLTextAreaElement;
    field.value = "half a sentence";
    field.focus();
    let reloads = 0;
    let told = 0;
    const stop = onNewBuildWaiting(() => void (told += 1));
    expect(onBuildMessage("0.8.50-new", "0.8.50-own", doc, () => void (reloads += 1), memory())).toBe("bar");
    stop();
    expect(reloads).toBe(0);
    expect(told).toBe(1);
    expect(newBuildWaiting()).toBe(true);
  });

  test("shows the bar while a chat's composer holds a message, focused or not", () => {
    const doc = pageWith('<textarea data-composer></textarea><input id="search" type="search" />');
    (doc.querySelector("textarea") as HTMLTextAreaElement).value = "a message";
    (doc.getElementById("search") as HTMLInputElement).focus();
    expect(typing(doc)).toBe(true);
    let reloads = 0;
    expect(onBuildMessage("0.8.50-new", "0.8.50-own", doc, () => void (reloads += 1), memory())).toBe("bar");
    expect(reloads).toBe(0);
  });

  test("shows the bar while a form holds what somebody typed, wherever they pressed last, and reloads once it is gone", () => {
    const doc = pageWith('<form><textarea id="brief"></textarea><input id="search" type="search" /><input id="seen" type="text" value="as saved" /></form><button id="b">Pick</button>');
    const stop = watchTyping(doc);
    const typed = (id: string, words: string) => {
      const field = doc.getElementById(id) as HTMLInputElement;
      field.value = words;
      field.dispatchEvent(new (doc.defaultView as unknown as typeof globalThis).Event("input", { bubbles: true }));
      (doc.getElementById("b") as HTMLButtonElement).focus();
    };
    let reloads = 0;
    const word = () => onBuildMessage("0.8.50-new", "0.8.50-own", doc, () => void (reloads += 1), memory());
    // Neither a search nor a field nobody typed in is something being written.
    typed("search", "rex");
    expect(word()).toBe("reloaded");
    typed("brief", "Move the shop to the new API, and");
    expect(word()).toBe("bar");
    // A file of the old build that is gone waits for them as well.
    const gone = () => {
      let taken = false;
      onFileGone({ preventDefault: () => void (taken = true) }, doc, () => void (reloads += 1), memory());
      return taken;
    };
    expect({ taken: gone(), reloads }).toEqual({ taken: false, reloads: 1 });
    typed("brief", "");
    expect(word()).toBe("reloaded");
    typed("brief", "Move the shop");
    doc.querySelector("form")!.remove();
    expect(word()).toBe("reloaded");
    expect({ taken: gone(), reloads }).toEqual({ taken: true, reloads: 4 });
    stop();
  });

  test("an empty field, a checkbox or a focused button is not typing", () => {
    const doc = pageWith('<textarea data-composer></textarea><input id="box" type="checkbox" value="on" /><button id="b">Go</button>');
    (doc.getElementById("box") as HTMLInputElement).focus();
    expect(typing(doc)).toBe(false);
    (doc.getElementById("b") as HTMLButtonElement).focus();
    expect(typing(doc)).toBe(false);
  });

  test("shows the bar, not a second reload, when this tab reloaded for a new build a moment ago", () => {
    const storage = memory();
    let reloads = 0;
    expect(onBuildMessage("0.8.50-new", "0.8.50-own", pageWith(""), () => void (reloads += 1), storage)).toBe("reloaded");
    expect(onBuildMessage("0.8.50-newer", "0.8.50-own", pageWith(""), () => void (reloads += 1), storage)).toBe("bar");
    expect(reloads).toBe(1);
  });
});

test("a tab left open asks for the worker again when it comes back to the screen, and every few minutes on it", () => {
  // The worker checks the build at each opening, and an open tab opens nothing: without this it would hear of an update
  // only when somebody reloaded it.
  let asked = 0;
  const registration = { update: async () => void (asked += 1) } as unknown as ServiceWorkerRegistration;
  const listeners: Record<string, () => void> = {};
  const doc = { visibilityState: "hidden" as DocumentVisibilityState, addEventListener: (type: string, fn: () => void) => void (listeners[type] = fn) };
  let tick: (() => void) | null = null;
  let every = 0;
  watchForNewBuild(registration, doc as unknown as Document, (fn, ms) => {
    tick = fn;
    every = ms;
  });
  listeners.visibilitychange?.();
  tick!();
  expect(asked).toBe(0);
  doc.visibilityState = "visible";
  listeners.visibilitychange?.();
  tick!();
  expect(asked).toBe(2);
  expect(every).toBe(5 * 60_000);
});

test("a page from the dev server names no build, and registers no worker for it", () => {
  const window = new Window();
  window.document.write("<!doctype html><html><head></head><body></body></html>");
  expect(pageBuild(window.document as unknown as Document)).toBeNull();
});
