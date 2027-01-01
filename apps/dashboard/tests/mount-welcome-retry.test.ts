/**
 * The first sign-in's one form, pressed again after a step behind the new password failed.
 */

import { expect, test } from "bun:test";
import { answer, press, recordPosts, renderPage, type, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();
const LABEL = "Save Account & Continue";

test("the password already set is not asked again, and one changed since is sent with it as the current one", async () => {
  const user = { id: "u1", username: "admin", displayName: "", role: "admin", lastLoginAt: null, mustChangePassword: true };
  answer({
    "/auth/me": { status: 200, body: { actor: "admin", role: "admin", user } },
    "/people/me": { status: 200, body: { person: null } },
  });
  const ok = { status: 200, body: { ok: true, user } };
  const record = recordPosts({ "/auth/password": ok, "/auth/profile": ok, "/people/me": { status: 500, body: { error: "boom", plain: "That did not work." } } });
  const sent = (path: string) => record.posts.filter((post) => post.path === path).map((post) => post.body);
  try {
    await renderPage("/welcome", async (h) => {
      const inputs = () => [...h.querySelectorAll<HTMLInputElement>('input[autocomplete="new-password"]')];
      const button = () => [...h.querySelectorAll("button")].find((b) => b.textContent?.trim() === LABEL);
      const pressed = async (times: number) => {
        await eventually(() => button()?.disabled === false, 3000, "the button");
        press(h, LABEL);
        await eventually(() => sent("/people/me").length === times && button()?.disabled === false, 3000, "the failed step");
      };
      await eventually(() => inputs().length === 2, 3000, "the form");
      type(h.querySelector<HTMLInputElement>('input[autocomplete="name"]')!, "Gale");
      for (const input of inputs()) type(input, "first password 1");
      await pressed(1);
      await pressed(2);
      expect(sent("/auth/password")).toEqual([{ current: "", next: "first password 1" }]);

      for (const input of inputs()) type(input, "second password 2");
      await pressed(3);
      expect(sent("/auth/password")[1]).toEqual({ current: "first password 1", next: "second password 2" });
    });
  } finally {
    record.restore();
  }
});
