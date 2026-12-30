/**
 * Somebody who wrote where only who is let in is answered, on the Access page: listed with the answers a request has,
 * said to have heard nothing, and with no code, which they were never given. Not counted as somebody who waits for the
 * reader: a locked bot that strangers find would keep a badge nobody can clear.
 */

import { expect, test } from "bun:test";
import { answer, buttons, press, recordPosts, renderPage, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const ok = (body: unknown) => ({ status: 200, body });
const HIDDEN = "100000000000001@lid";
const sender = (over: Record<string, unknown> = {}) => ({
  gatewayId: "whatsapp:main", senderId: HIDDEN, senderName: "Bude", status: "pending", code: "QQQ-777", told: false, chatId: HIDDEN,
  requestedAt: Date.now() - 180_000, expiresAt: Date.now() + 6 * 86_400_000, resolvedAt: null, resolvedBy: null, ...over,
});
const page = (mode: string, senders: unknown[]) => ({ "/access": ok({ mode, editable: true, allowlist: [], senders, approvedTotal: 0, approvedOn: {} }) });
const said = (host: HTMLElement) => host.textContent?.replace(/\s+/g, " ") ?? "";

test("is listed with what happened and no code, and let in by the same answer", async () => {
  answer(page("allowlist", [sender()]));
  const seen = { text: "", asked: [] as string[] };
  await renderPage("/access", async (host) => {
    await eventually(() => buttons(host).includes("Approve"), 3_000, "the row");
    seen.text = said(host);
    // The code goes in the address, which the recorder does not keep: read here on its way there.
    const record = recordPosts({ "/access/approve": ok({ ok: true, sender: sender({ status: "approved" }), person: null }) });
    const recorded = globalThis.fetch;
    globalThis.fetch = ((input: unknown, init?: RequestInit) => {
      if (init?.method === "POST") seen.asked.push(String(input));
      return recorded(input as RequestInfo, init);
    }) as typeof fetch;
    press(host, "Approve");
    await eventually(() => record.posts.length > 0, 2_000, "the answer");
    record.restore();
  });
  expect(seen.text).toContain("Someone new messaged an agent that answers only who is let in. They got no answer, and stay listed for a week.");
  expect(seen.text).toContain("Wrote 3 min ago · got no answer");
  expect(seen.text).not.toContain("QQQ-777");
  expect(seen.text).not.toContain("the code expires");
  expect(seen.asked).toEqual([expect.stringContaining("/access/approve?code=QQQ-777")]);
});

test("one who was given a code keeps it, and the list says how long codes last", async () => {
  answer(page("allowlist", [sender(), sender({ senderId: "2@lid", senderName: "Sam", code: "ABC-234", told: true, expiresAt: Date.now() + 600_000 })]));
  let text = "";
  await renderPage("/access", async (host) => {
    await eventually(() => buttons(host).includes("Approve"), 3_000, "the rows");
    text = said(host);
  });
  expect(text).toContain("Codes expire 15 minutes after they were given.");
  expect(text).toContain("ABC-234");
  expect(text).not.toContain("QQQ-777");
});

test("Home counts who asked, never who only wrote", async () => {
  const asks = async (senders: unknown[]) => {
    answer(page("allowlist", senders));
    let text = "";
    await renderPage("/", async (host) => {
      await eventually(() => said(host).includes("Waiting for you") || said(host).includes("Nothing waits"), 3_000, "Home");
      await eventually(() => /asks? to talk to your agents/.test(said(host)), 1_000, "a request").catch(() => {});
      text = said(host);
    });
    return /(\d+) (?:person asks|people ask) to talk to your agents/.exec(text)?.[1] ?? "none";
  };
  expect(await asks([sender()])).toBe("none");
  expect(await asks([sender(), sender({ senderId: "2@lid", code: "ABC-234", told: true })])).toBe("1");
});
