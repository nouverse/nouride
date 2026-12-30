/**
 * The notes dialog while its text is on the move: what is typed during a save, and Discard after the saved text changed
 * underneath.
 */

import { expect, test } from "bun:test";
import { type, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const button = (words: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === words) as HTMLButtonElement | undefined;
const box = () => document.querySelector("textarea") as HTMLTextAreaElement;

/** The dialog on "old", opened for editing; `onSave` waits for `finish`. */
async function editing() {
  const { createElement } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { flushSync } = await import("react-dom");
  const { NotesModal } = await import("@/commons/components/ui/NotesModal");
  const { ToastProvider } = await import("@/commons/components/ui/toast");
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  const sent: { text: string; opened: string }[] = [];
  let finish: () => void = () => {};
  const onSave = (text: string, opened: string) => new Promise<void>((done) => {
    sent.push({ text, opened });
    finish = done;
  });
  const draw = (content: string) => flushSync(() => root.render(createElement(ToastProvider, null, createElement(NotesModal, { title: "Notes", content, editable: true, onClose: () => {}, onSave }))));
  draw("old");
  await eventually(() => button("Edit") !== undefined, 2_000, "tabs");
  button("Edit")!.click();
  await eventually(() => box() !== null, 2_000, "box");
  return {
    draw,
    sent,
    finish: () => finish(),
    end: () => {
      root.unmount();
      host.remove();
    },
  };
}

/** Type `text`, then press Save and wait for it to be sent. */
async function saving(notes: Awaited<ReturnType<typeof editing>>, text: string): Promise<void> {
  const before = notes.sent.length;
  type(box(), text);
  await eventually(() => button("Save")?.disabled === false, 2_000, "Save on");
  button("Save")!.click();
  await eventually(() => notes.sent.length === before + 1, 2_000, "sent");
}

test("words typed while notes are being saved stay, unsaved, and the next save starts from what was written", async () => {
  const notes = await editing();
  await saving(notes, "old first");
  type(box(), "old first second");
  await eventually(() => box().value === "old first second", 2_000, "typed");
  notes.finish();
  await eventually(() => button("Save")?.disabled === false, 2_000, "saved, and still unsaved text");
  expect(box().value).toBe("old first second");
  button("Save")!.click();
  await eventually(() => notes.sent.length === 2, 2_000, "sent again");
  expect(notes.sent[1]).toEqual({ text: "old first second", opened: "old first" });
  notes.end();
});

test("text put back to the old while a save is under way is not lost when the saved text arrives", async () => {
  const notes = await editing();
  await saving(notes, "old first");
  type(box(), "old");
  await eventually(() => box().value === "old", 2_000, "put back");
  notes.draw("old first");
  notes.finish();
  await eventually(() => button("Save")?.disabled === false, 2_000, "saved, and still unsaved text");
  expect(box().value).toBe("old");
  notes.end();
});

test("Discard after the notes changed underneath shows the text saved now, not the one from before", async () => {
  const notes = await editing();
  type(box(), "old typed");
  await eventually(() => button("Discard") !== undefined, 2_000, "unsaved");
  notes.draw("old, and the agent's new line");
  expect(box().value).toBe("old typed");
  button("Discard")!.click();
  await eventually(() => button("Discard") === undefined, 2_000, "discarded");
  expect(box().value).toBe("old, and the agent's new line");
  notes.end();
});
