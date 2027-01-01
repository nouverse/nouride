/**
 * What the tests of a chat's messages share: how a message, its row and the sheet of what it can do are found, a finger
 * held on one, and a message on its way that the daemon has not answered yet.
 */

import { dom } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

export const phone = () => dom.happyDOM.setViewport({ width: 390, height: 844 });
export const MORE = "More for this message";

export const body = () => dom.document.body as unknown as HTMLElement;
export const framed = (host: HTMLElement, id: string) => host.querySelector<HTMLElement>(`[data-message="${id}"]`);
/** What a button is called, by its words or its label. */
export const called = (button: Element) => button.textContent?.trim() || button.getAttribute("aria-label") || "";
/** A message's own row, not that of a message drawn inside it. */
export const rowOf = (host: HTMLElement, id: string) => [...(framed(host, id)?.querySelectorAll<HTMLElement>("[data-message-row]") ?? [])].find((row) => row.closest("[data-message]") === framed(host, id));
/** A button of a message's own row, which is an icon alone, by the name it is given. */
export const pressAct = (host: HTMLElement, id: string, name: string) => [...rowOf(host, id)!.querySelectorAll<HTMLElement>("button")].find((button) => called(button) === name)!.click();
export const shows = (host: HTMLElement, ...ids: string[]) => eventually(() => ids.every((id) => framed(host, id) !== null), 4_000, `the messages ${ids.join(", ")}`);

export const sheet = () => body().querySelector<HTMLElement>('[data-sheet][data-open][aria-label="This message"]');
export const offered = () => [...(sheet()?.querySelectorAll("button") ?? [])].map(called).filter((name) => name !== "Close This message");
const touch = (at: Element, type: string, pointerType = "touch") => at.dispatchEvent(new dom.PointerEvent(type, { bubbles: true, cancelable: true, pointerType, pointerId: 1, isPrimary: true, clientX: 50, clientY: 50 }) as never);
export const mouseDown = (at: Element) => touch(at, "pointerdown", "mouse");
export const tap = (at: HTMLElement) => (touch(at, "pointerdown"), touch(at, "pointerup"), at.click());
export const pressIn = (name: string) => tap([...sheet()!.querySelectorAll<HTMLElement>("button")].find((button) => called(button) === name)!);
export const isUp = () => eventually(() => offered().length > 0, 3_000, "the message's sheet");
/**
 * A finger held on a message until its sheet is up, and lifted, with the click a lifted finger may send. The page waits
 * a moment for that one, to let it go by: a hold that sent none left it waiting, and the next press was taken for it.
 */
export async function hold(at: Element): Promise<void> {
  touch(at, "pointerdown");
  await isUp();
  touch(at, "pointerup");
  (at as HTMLElement).click();
}

/** POSTs to `path` held until the test answers them, as on a slow line: each with what it carried, a form by the names of its files. */
export function heldPosts(path: string) {
  const waiting: { sent: unknown; answer: (answer: { status: number; body: unknown }) => void }[] = [];
  const under = globalThis.fetch;
  globalThis.fetch = ((input: unknown, init?: RequestInit) => {
    const url = new URL(String(typeof input === "string" ? input : (input as Request).url), "http://localhost");
    if (init?.method !== "POST" || url.pathname !== `/api/control${path}`) return (under as typeof fetch)(input as RequestInfo, init);
    const sent = init.body instanceof FormData ? init.body.getAll("files").map((file) => (file as File).name) : typeof init.body === "string" ? JSON.parse(init.body) : null;
    return new Promise<Response>((resolve) => waiting.push({ sent, answer: ({ status, body: answered }) => resolve(new Response(JSON.stringify(answered), { status, headers: { "content-type": "application/json" } })) }));
  }) as typeof fetch;
  return { waiting, restore: () => void (globalThis.fetch = under) };
}
