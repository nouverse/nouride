/**
 * `nouride access allow <gateway:sender>` and the other answers about one person: what is asked of the daemon, and that
 * the line printed names who the daemon took it for, not what was typed.
 */

import { expect, spyOn, test } from "bun:test";
import type { Client } from "@nouride/cli-kit";
import { access } from "../src/commands/access.ts";

async function run(args: string[], answer: Record<string, unknown>) {
  const posts: string[] = [];
  const client = { post: async (path: string) => (posts.push(path), answer) } as unknown as Client;
  const printed: string[] = [];
  const out = spyOn(console, "log").mockImplementation((line?: unknown) => void printed.push(String(line ?? "").replace(/\x1b\[[0-9;]*m/g, "")));
  try {
    await access(client, args);
  } finally {
    out.mockRestore();
  }
  return { posts, printed };
}

const sender = { gatewayId: "whatsapp:main", senderId: "6281234567890@s.whatsapp.net", senderName: null };

test("allow: a number as typed is sent whole, and the answer says who that is and what their messages are matched by", async () => {
  const { posts, printed } = await run(["allow", "whatsapp:main:+62 812-3456-7890"], { ok: true, who: "+6281234567890", sender });
  expect(posts).toEqual(["/access/allow?gateway=whatsapp%3Amain&sender=%2B62+812-3456-7890"]);
  expect(printed).toEqual([
    "✓ allowed +6281234567890 on whatsapp:main",
    "  Their messages are matched by 6281234567890@s.whatsapp.net. Approved without a code; revoke or block them like anybody else.",
  ]);
});

test("allow with a name says both; an id that is matched as it was said is not said twice", async () => {
  expect((await run(["allow", "whatsapp:main:6281234567890", "--name", "Bu Rina"], { ok: true, who: "+6281234567890", sender: { ...sender, senderName: "Bu Rina" } })).printed[0]).toBe("✓ allowed Bu Rina (+6281234567890) on whatsapp:main");
  const telegram = await run(["allow", "telegram:main:@Sam_Lee"], { ok: true, who: "@sam_lee", sender: { gatewayId: "telegram:main", senderId: "@sam_lee", senderName: null } });
  expect(telegram.printed).toEqual(["✓ allowed @sam_lee on telegram:main", "  Approved without a code; revoke or block them like anybody else."]);
});

test("a pasted link to an account is sent whole, its own colon with it", async () => {
  const allowed = await run(["allow", "telegram:main:https://t.me/Sam_Lee"], { ok: true, who: "@sam_lee", sender: { gatewayId: "telegram:main", senderId: "@sam_lee", senderName: null } });
  expect(allowed.posts).toEqual(["/access/allow?gateway=telegram%3Amain&sender=https%3A%2F%2Ft.me%2FSam_Lee"]);
  const blocked = await run(["block", "telegram:main:https://t.me/Sam_Lee"], { ok: true, who: "@sam_lee" });
  expect(blocked).toEqual({ posts: ["/access/block?gateway=telegram%3Amain&sender=https%3A%2F%2Ft.me%2FSam_Lee"], printed: ["✓ blocked @sam_lee on telegram:main"] });
  // A platform with no connection named is still said as it was typed: the daemon names the ones there are.
  expect((await run(["block", "whatsapp:+62 812 3456 7890"], { ok: true, who: "" })).posts).toEqual(["/access/block?gateway=whatsapp&sender=%2B62%20812%203456%207890"]);
});

test("block, revoke and the rest name who the daemon took it for", async () => {
  const { posts, printed } = await run(["block", "whatsapp:main:6281234567890"], { ok: true, who: "+6281234567890" });
  expect(posts).toEqual(["/access/block?gateway=whatsapp%3Amain&sender=6281234567890"]);
  expect(printed).toEqual(["✓ blocked +6281234567890 on whatsapp:main"]);
});

test("a username that an account has written under is said with the account, once", async () => {
  const kim = { gatewayId: "telegram:main", senderId: "5550001111", senderName: "Kim", knownAs: "@kim" };
  const again = await run(["allow", "telegram:main:@kim"], { ok: true, who: "@kim (5550001111)", sender: kim });
  expect(again.printed).toEqual(["✓ allowed Kim, @kim (5550001111) on telegram:main", "  Approved without a code; revoke or block them like anybody else."]);
  expect((await run(["allow", "telegram:main:@kim"], { ok: true, who: "@kim (5550001111)", sender: { ...kim, senderName: null } })).printed[0]).toBe("✓ allowed @kim (5550001111) on telegram:main");
  expect((await run(["block", "telegram:main:@kim"], { ok: true, who: "@kim (5550001111)" })).printed).toEqual(["✓ blocked @kim (5550001111) on telegram:main"]);
});

test("the list has the username or the number somebody was let in or kept out by, beside the account it is", async () => {
  const row = { gatewayId: "telegram:main", senderId: "5550001111", senderName: "Kim", knownAs: "@kim", status: "approved", code: null, told: false, chatId: null, requestedAt: 0, expiresAt: null, resolvedAt: 0, resolvedBy: "cli" };
  const lines: string[] = [];
  const log = spyOn(console, "log").mockImplementation((line?: unknown) => void lines.push(String(line ?? "").replace(/\x1b\[[0-9;]*m/g, "")));
  const senders = [row, { ...row, senderName: null }, { ...row, gatewayId: "whatsapp:main", senderId: "100000000000001@lid", senderName: "Mira", knownAs: "+6281234567890", status: "blocked" }, { ...row, senderId: "@sam", knownAs: null, senderName: null }];
  await access({ get: async () => ({ senders }) } as unknown as Client, []).finally(() => log.mockRestore());
  expect(lines.slice(0, 4)).toEqual([
    "✓ Kim (5550001111, known as @kim) · telegram:main",
    "✓ 5550001111, known as @kim · telegram:main",
    "⊘ Mira (100000000000001@lid, known as +6281234567890) · whatsapp:main · blocked",
    "✓ @sam · telegram:main",
  ]);
});

test("somebody who wrote where only who is let in is answered is listed with what happened, and how to let them in", async () => {
  const row = { gatewayId: "whatsapp:main", senderId: "100000000000001@lid", senderName: "Bude", status: "pending", code: "QQQ-777", chatId: null, requestedAt: 0, expiresAt: Date.now() + 86_400_000, resolvedAt: null, resolvedBy: null };
  const listed = async (told: boolean) => {
    const lines: string[] = [];
    const log = spyOn(console, "log").mockImplementation((line?: unknown) => void lines.push(String(line ?? "").replace(/\u001b\[[0-9;]*m/g, "")));
    await access({ get: async () => ({ senders: [{ ...row, told }] }) } as unknown as Client, ["pending"]).finally(() => log.mockRestore());
    return lines[1]?.trim();
  };
  expect(await listed(false)).toBe("wrote, and got no answer: only who is let in is · nouride access approve QQQ-777");
  expect(await listed(true)).toBe("QQQ-777 · expires in 1440m · nouride access approve QQQ-777");
});
