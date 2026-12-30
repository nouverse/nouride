/**
 * My Account's profile, saved in a form the daemon writes differently from what was typed.
 */

import { expect, test } from "bun:test";
import { answer, press, recordPosts, renderPage, type, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const user = { id: "u1", username: "gale", displayName: "G", role: "admin", lastLoginAt: null };
const me = (username: string, displayName: string) => ({
  "/auth/me": { status: 200, body: { actor: username, role: "admin", user: { ...user, username, displayName } } },
  "/people/me": { status: 200, body: { person: null } },
});

test("a username and a name the daemon stores in its own form read as saved, with nothing left to save", async () => {
  answer(me("gale", "G"));
  const { restore } = recordPosts({ "/auth/profile": { status: 200, body: { ok: true, user: { ...user, username: "gale.n", displayName: "Gale" } } } });
  try {
    await renderPage("/account", async (h) => {
      const username = () => h.querySelector<HTMLInputElement>('input[autocomplete="username"]')!;
      const name = () => h.querySelector<HTMLInputElement>('input[placeholder="Your name"]')!;
      const button = () => [...h.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Save Profile")!;
      await eventually(() => username() !== null, 3000, "the form");
      type(username(), "Gale.N");
      type(name(), "Gale ");
      await eventually(() => !button().disabled, 3000, "Save on");
      answer(me("gale.n", "Gale"));
      press(h, "Save Profile");
      await eventually(() => (h.textContent ?? "").includes("Profile updated"), 3000, "said saved");
      expect([username().value, name().value, button().disabled]).toEqual(["gale.n", "Gale", true]);
    });
  } finally {
    restore();
  }
});
