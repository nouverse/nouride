/**
 * What is sent in a new chat before its first message is answered (`lib/chat-beginning.ts`): it waits, goes to the
 * conversation the first one opens, and stays on the page over the change of address.
 */

import { afterEach, expect, test } from "bun:test";
import { joinBeginning, visitOf } from "@/commons/lib/chat-beginning";
import { answer, dom, renderPage, type, useMountHarness, type MountedApp } from "./mount-harness.ts";
import { eventually, sleep } from "./wait.ts";

useMountHarness();

/** Every message posted, held until the test answers it. */
let posted: { text: string; sessionId: string | null; take: (into?: string) => void; refuse: () => void }[] = [];
let real: typeof fetch | undefined;
afterEach(() => {
  if (real) globalThis.fetch = real;
  real = undefined;
  posted = [];
});

const json = (body: unknown, status: number) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
function hold() {
  answer({ "/sessions/ses_1/live": { status: 200, body: { jobs: [], turn: null } } });
  const through = (real = globalThis.fetch);
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = String(typeof input === "string" ? input : (input as Request).url);
    if (init?.method !== "POST" || !url.includes("/chat/send")) return through(input as RequestInfo, init);
    const body = JSON.parse(String(init.body)) as { text: string; sessionId?: string };
    const n = posted.length + 1;
    return new Promise<Response>((done) => {
      posted.push({
        text: body.text,
        sessionId: body.sessionId ?? null,
        take: (into = "ses_1") => done(json({ sessionId: into, chatId: "web-1", messageId: `msg_${n}`, agentId: "nouva" }, 200)),
        refuse: () => done(json({ error: `refused ${body.text}` }, 400)),
      });
    });
  }) as typeof fetch;
}

async function send(host: HTMLElement, words: string): Promise<void> {
  await eventually(() => host.querySelector("textarea:not(:disabled)") !== null, 3_000, "the box");
  type(host.querySelector("textarea")!, words);
  const button = () => host.querySelector<HTMLButtonElement>('button[aria-label="Send message"]');
  await eventually(() => button() !== null && !button()!.disabled, 3_000, "the button");
  button()!.click();
}
/** How often the words are on the page, the box left out. */
const drawn = (words: string) => {
  const count = (text: string | null) => (text ?? "").split(words).length - 1;
  return count(dom.document.body.textContent) - [...dom.document.querySelectorAll("textarea")].reduce((sum, box) => sum + count(box.textContent), 0);
};
const sent = () => posted.map((one) => [one.text, one.sessionId]);
/** Goes on in the same breath as it is so: a page that changes then is not drawn anew yet. */
async function atOnce(so: () => boolean): Promise<void> {
  for (let turn = 1; !so(); turn++) await (turn % 50 === 0 ? sleep(0) : null);
}
const answered = (app: MountedApp) => app.queryClient.getMutationCache().getAll().some((one) => one.state.status === "success");

test("messages sent before the first is answered go to its conversation in order, and stay on the page", async () => {
  hold();
  const seen = { before: [] as unknown[], after: [] as number[] };
  await renderPage("/chat?agent=nouva", async (host, app) => {
    for (const words of ["plan my trip", "to Kyoto, I mean", "in April"]) await send(host, words);
    await eventually(() => posted.length === 1, 3_000, "the first on its way");
    seen.before = sent();
    posted[0]!.take();
    await eventually(() => posted.length === 2, 3_000, "the second sent");
    await eventually(() => app.location().endsWith("/chat/ses_1") && drawn("to Kyoto, I mean") === 1, 3_000, "the new address");
    seen.after = ["plan my trip", "to Kyoto, I mean", "in April"].map(drawn);
    posted[1]!.take();
    await eventually(() => posted.length === 3, 3_000, "the third sent");
    posted[2]!.take();
  });
  expect(seen.before).toEqual([["plan my trip", null]]);
  expect(seen.after).toEqual([1, 1, 1]);
  expect(sent()).toEqual([["plan my trip", null], ["to Kyoto, I mean", "ses_1"], ["in April", "ses_1"]]);
});

// Between the answer and the page's next drawing, a few milliseconds: Send still belongs to the chat not begun.
test("one sent as the first is answered, before the page has moved, goes to its conversation too", async () => {
  const visit = visitOf("a new chat", false);
  const join = (text: string, at = visit) => joinBeginning(at, { text, answers: null });
  join("plan my trip").taken("ses_1", "msg_1", undefined);
  const quick = await join("to Kyoto, I mean").before;
  const next = await join("something else", visitOf("a new chat", false)).before;
  expect([quick, next]).toEqual(["ses_1", undefined]);
});

test("a new chat opened again is one of its own: the first one's answer leaves its words and its page, and what is sent there opens another", async () => {
  hold();
  answer({ "/sessions/ses_1/live": { status: 200, body: { jobs: [], turn: null } }, "/sessions/ses_2/live": { status: 200, body: { jobs: [], turn: null } } });
  const seen = { box: "", at: "" };
  await renderPage("/chat?agent=nouva", async (host, app) => {
    await send(host, "plan my trip");
    await eventually(() => posted.length === 1, 3_000, "the first on its way");
    const before = host.querySelector("textarea")!;
    host.querySelector<HTMLElement>('a[href="/dashboard/agents"]')!.click();
    await eventually(() => app.location().endsWith("/agents") && !before.isConnected, 3_000, "another page");
    host.querySelector<HTMLElement>('a[href="/dashboard/chat"]')!.click();
    await eventually(() => host.querySelector("textarea:not(:disabled)") !== null, 3_000, "the new chat again");
    type(host.querySelector("textarea")!, "a private subject");
    posted[0]!.take();
    await eventually(() => app.queryClient.getMutationCache().getAll().some((one) => one.state.status === "success"), 3_000, "the first answered");
    seen.box = host.querySelector("textarea")!.value;
    await send(host, "a private subject");
    await eventually(() => posted.length === 2, 3_000, "the second sent");
    posted[1]!.take("ses_2");
    await eventually(() => app.location().includes("/chat/ses_"), 3_000, "its own conversation");
    seen.at = app.location().replace(/^.*\//, "");
  });
  expect(seen).toEqual({ box: "a private subject", at: "ses_2" });
  expect(sent()).toEqual([["plan my trip", null], ["a private subject", null]]);
});

test("what a person types on with as their new chat gets its address is in its box, and the keyboard with it", async () => {
  hold();
  const seen = { box: "", keyboard: false };
  await renderPage("/chat?agent=nouva", async (host, app) => {
    await send(host, "plan my trip");
    await eventually(() => posted.length === 1, 3_000, "the first on its way");
    const before = host.querySelector("textarea")!;
    before.focus();
    type(before, "to Ky");
    posted[0]!.take();
    // The words have gone over and the page is not drawn anew yet: the next letters are typed in the box before.
    await atOnce(() => before.value === "");
    expect(before.isConnected).toBe(true);
    type(before, "oto");
    await eventually(() => app.location().endsWith("/chat/ses_1") && !before.isConnected && host.querySelector("textarea") !== null, 3_000, "the new address");
    seen.box = host.querySelector("textarea")!.value;
    seen.keyboard = (dom.document.activeElement as unknown) === host.querySelector("textarea");
  });
  expect(seen).toEqual({ box: "to Kyoto", keyboard: true });
});

// The second presses the box and has typed nothing yet.
test.each(["to Kyoto", ""])("so is what is typed right after Send was pressed with the mouse, and the keyboard with it (%p)", async (words) => {
  hold();
  const seen = { box: "", keyboard: false };
  await renderPage("/chat?agent=nouva", async (host, app) => {
    await send(host, "plan my trip");
    await eventually(() => posted.length === 1, 3_000, "the first on its way");
    const before = host.querySelector("textarea")!;
    // The mouse has taken the keyboard out of the box, and nothing is typed as the answer comes.
    before.blur();
    posted[0]!.take();
    await atOnce(() => answered(app));
    expect(before.isConnected).toBe(true);
    before.focus();
    if (words) type(before, words);
    await eventually(() => app.location().endsWith("/chat/ses_1") && !before.isConnected && host.querySelector("textarea") !== null, 3_000, "the new address");
    seen.box = host.querySelector("textarea")!.value;
    seen.keyboard = (dom.document.activeElement as unknown) === host.querySelector("textarea");
  });
  expect(seen).toEqual({ box: words, keyboard: true });
});

test("a new chat opened as the first one's answer comes keeps what is written in it when that conversation is opened", async () => {
  hold();
  const seen = { conversation: "", newChat: "" };
  await renderPage("/chat?agent=nouva", async (host, app) => {
    const go = (to: string) => host.querySelector<HTMLElement>(`a[href="/dashboard${to}"]`)!.click();
    const box = () => host.querySelector<HTMLTextAreaElement>("textarea:not(:disabled)");
    await send(host, "plan my trip");
    await eventually(() => posted.length === 1, 3_000, "the first on its way");
    const before = box()!;
    posted[0]!.take();
    await atOnce(() => answered(app));
    go("/agents");
    await eventually(() => app.location().endsWith("/agents") && !before.isConnected, 3_000, "another page");
    go("/chat");
    await eventually(() => box() !== null, 3_000, "the new chat");
    const written = box()!;
    type(written, "a private subject");
    go("/chat/ses_1");
    await eventually(() => app.location().endsWith("/chat/ses_1") && !written.isConnected && box() !== null, 3_000, "the conversation");
    const later = box()!;
    seen.conversation = later.value;
    app.back();
    await eventually(() => app.location().endsWith("/chat") && !later.isConnected && box() !== null, 3_000, "the new chat again");
    seen.newChat = box()!.value;
  });
  expect(seen).toEqual({ conversation: "", newChat: "a private subject" });
});

test("with the first refused, the next goes as a first message, and the one after it waits for that", async () => {
  hold();
  let refused = -1;
  await renderPage("/chat?agent=nouva", async (host, app) => {
    for (const words of ["first words", "second words", "third words"]) await send(host, words);
    await eventually(() => posted.length === 1, 3_000, "the first on its way");
    posted[0]!.refuse();
    await eventually(() => posted.length === 2, 3_000, "the second sent");
    posted[1]!.take();
    await eventually(() => posted.length === 3, 3_000, "the third sent");
    posted[2]!.take();
    await eventually(() => app.location().endsWith("/chat/ses_1") && drawn("third words") === 1, 3_000, "the new address");
    refused = drawn("first words");
  });
  expect(refused).toBe(0);
  expect(sent()).toEqual([["first words", null], ["second words", null], ["third words", "ses_1"]]);
});

test("a waiting one refused after the change of address is said there, its words back in that box", async () => {
  hold();
  const seen = { said: 0, box: "", bubble: -1 };
  await renderPage("/chat?agent=nouva", async (host, app) => {
    for (const words of ["open it", "and this"]) await send(host, words);
    await eventually(() => posted.length === 1, 3_000, "the first on its way");
    posted[0]!.take();
    await eventually(() => posted.length === 2 && app.location().endsWith("/chat/ses_1"), 3_000, "the new address");
    await eventually(() => drawn("and this") === 1, 3_000, "drawn there");
    posted[1]!.refuse();
    await eventually(() => drawn("refused and this") === 1 && host.querySelector("textarea")?.value === "and this", 3_000, "said there");
    seen.box = host.querySelector("textarea")!.value;
    seen.said = drawn("refused and this");
    seen.bubble = drawn("and this") - seen.said;
  });
  expect(seen).toEqual({ said: 1, box: "and this", bubble: 0 });
});
