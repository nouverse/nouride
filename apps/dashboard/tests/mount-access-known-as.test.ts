/**
 * Somebody let in or kept out by a username or a phone number, on the Access page once their account has written under it:
 * the row is their account's, so what was typed is said beside it, found by the filter, and named in the history.
 */

import { expect, test } from "bun:test";
import { answer, renderPage, type, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const ok = (body: unknown) => ({ status: 200, body });
const at = Date.now() - 60_000;
const row = (gatewayId: string, senderId: string, senderName: string | null, knownAs: string | null, status = "approved") => ({ gatewayId, senderId, senderName, knownAs, status, code: null, told: false, chatId: null, requestedAt: at, expiresAt: null, resolvedAt: at, resolvedBy: "gading" });
const page = (senders: unknown[], allowlist: string[] = []) => ok({ mode: "pair", editable: true, allowlist, senders, approvedTotal: senders.length });
/** The rows on the page with these words in them, as read. */
const rows = (host: HTMLElement, words: string) => [...host.querySelectorAll("li")].map((one) => one.textContent?.replace(/\s+/g, " ").trim() ?? "").filter((one) => one.includes(words));

test("somebody let in by a username is shown with it beside their account, and the filter finds them by it", async () => {
  answer({ "/access": page([row("telegram:main", "5550001111", "Kim", "@kim"), row("whatsapp:main", "100000000000001@lid", null, "+6281234567890"), row("telegram:main", "@sam", "Sam", null)]) });
  let listed: string[] = [];
  let found: string[] = [];
  await renderPage("/access?tab=approved", async (host) => {
    await eventually(() => rows(host, "Approved ").length === 3, 3_000, "the rows");
    listed = rows(host, "Approved ");
    type(host.querySelector<HTMLInputElement>('input[placeholder="Filter senders"]')!, "+62812345");
    await eventually(() => rows(host, "Approved ").length === 1, 2_000, "the filter");
    found = rows(host, "Approved ");
  });
  expect(listed[0]).toMatch(/^Kimknown as @kim.*telegram:main:5550001111/);
  expect(listed[1]).toMatch(/^Unnamed senderknown as \+6281234567890/);
  expect(listed[2]).not.toContain("known as");
  expect(found).toEqual([listed[1]!]);
});

test("the first message under a username that was answered is a line of the history: whose the answer is from now on", async () => {
  const line = (now: string, sender: string, known_as: string) => ({ action: "access_taken_up", actor: "system", gatewayId: "telegram:main", details: { sender, sender_name: "Kim", known_as, now }, timestamp: at });
  answer({ "/access": page([]), "/access/history": ok({ entries: [line("approved", "5550001111", "@kim"), line("blocked", "5550002222", "@rio")] }) });
  let lines: string[] = [];
  let found = 0;
  await renderPage("/access?tab=history", async (host) => {
    await eventually(() => rows(host, "First message").length === 2, 3_000, "the lines");
    lines = rows(host, "First message");
    type(host.querySelector<HTMLInputElement>('input[placeholder="Filter senders"]')!, "@rio");
    await eventually(() => rows(host, "First message").length === 1, 2_000, "the filter");
    found = rows(host, "First message").length;
  });
  expect(lines[0]).toContain("First message as @kim: the approval is this account's from now on");
  expect(lines[1]).toContain("First message as @rio: the block is this account's from now on");
  expect(found).toBe(1);
});

test("one always allowed by a name in the settings, and blocked since under their account, says that the block wins", async () => {
  answer({ "/access": page([row("telegram:main", "5550001111", "Kim", "@kim", "blocked"), row("whatsapp:main", "100000000000001@lid", "Mira", "+6281234567890", "blocked")], ["telegram:main:@kim", "whatsapp:main:6281234567890@s.whatsapp.net", "telegram:main:@sam"]) });
  let chips: string[] = [];
  await renderPage("/access?tab=approved", async (host) => {
    await eventually(() => rows(host, "@sam").length === 1, 3_000, "the card");
    chips = rows(host, "blocked on");
  });
  expect(chips).toEqual([expect.stringMatching(/@kim.*blocked on telegram:main/), expect.stringMatching(/6281234567890@s\.whatsapp\.net.*blocked on whatsapp:main/)]);
});
