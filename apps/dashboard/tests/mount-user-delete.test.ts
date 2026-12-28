/** What an admin reads before an account is deleted on Users: everything that ends with it, and what stays. */

import { describe, expect, test } from "bun:test";
import type { Principal } from "@nouride/wire";
import { answer, dom, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

describe("an account to be deleted", () => {
  test("takes its sessions and its connected apps with it, and leaves its person in People", async () => {
    const me = (WIRE["/auth/me"] as Principal).user!;
    answer({ "/users": { status: 200, body: { users: [me, { ...me, id: "usr_2", username: "dimas", displayName: "Dimas", role: "operator" }], multiUser: true } } });
    await renderPage("/users", async (host) => {
      const bin = () => host.querySelector<HTMLElement>('[aria-label="Delete user dimas"]');
      await eventually(() => bin() !== null, 3_000, "the account");
      bin()!.click();
      const asked = () => dom.document.body.querySelector("dialog[open]")?.textContent ?? "";
      await eventually(() => asked().includes("Delete user dimas?"), 2_000, "the question");
      expect(asked()).toContain("They can no longer sign in to the dashboard, their sessions end and their connected apps are disconnected. The person they are linked to in People stays.");
    });
  });
});
