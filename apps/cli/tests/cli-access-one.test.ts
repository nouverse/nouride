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

test("block, revoke and the rest name who the daemon took it for", async () => {
  const { posts, printed } = await run(["block", "whatsapp:main:6281234567890"], { ok: true, who: "+6281234567890" });
  expect(posts).toEqual(["/access/block?gateway=whatsapp%3Amain&sender=6281234567890"]);
  expect(printed).toEqual(["✓ blocked +6281234567890 on whatsapp:main"]);
});
