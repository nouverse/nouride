/**
 * A pending approval its chat has not been asked yet (0.8.7). A chat is put one question at a time, and the dashboard
 * lists every pending one — so the ones still waiting their turn there read as prompts lost on the way to the chat.
 * The card says which they are. In a file of its own over the shared harness (`mount-harness.ts`).
 */

import { expect, test } from "bun:test";
import { answer, recordPosts, renderPage, useMountHarness } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const request = (id: string, command: string, queued?: true) => ({
  id,
  agentId: "nix",
  chatId: "8142",
  tool: "exec",
  params: { command },
  grantable: false,
  requestedAt: 0,
  timeoutMs: 60_000,
  ...(queued ? { queued } : {}),
});

test("Work marks the pending approval the chat has not been asked yet, and only that one", async () => {
  // Tool calls alone wait here: no step of an automation, which the engine's own fixture has one of.
  answer({ "/approvals": { status: 200, body: { pending: [request("apr_1", "git push"), request("apr_2", "ls /tmp", true)] } }, "/automations/waiting": { status: 200, body: { waiting: [] } } });
  let cards: { command: string; marked: boolean }[] = [];
  await renderPage("/work", async (host) => {
    await eventually(() => host.textContent?.includes("ls /tmp") === true, 2_000, "the approvals");
    // Each card, by the tag every one of them carries.
    cards = [...host.querySelectorAll("[data-tag]")]
      .filter((tag) => tag.textContent === "Needs you")
      .map((tag) => tag.closest(".rounded-\\[22px\\]")!)
      .map((card) => ({
        command: card.textContent?.includes("ls /tmp") ? "ls /tmp" : "git push",
        marked: [...card.querySelectorAll("[data-tag]")].some((tag) => tag.textContent === "Not in the chat yet"),
      }));
  });
  expect(cards).toEqual([
    { command: "git push", marked: false },
    { command: "ls /tmp", marked: true },
  ]);
});

test("an agent's ask for a folder is its own question, said once, not a tool's use with the question under it", async () => {
  const folder = { ...request("apr_3", "unused"), tool: "write", params: { path: "/home/peb/projects/notes.md" }, hardlineClass: "folder", reason: "Nix asks to read and write /home/peb/projects." };
  answer({ "/approvals": { status: 200, body: { pending: [folder] } }, "/automations/waiting": { status: 200, body: { waiting: [] } } });
  let text = "";
  await renderPage("/work", async (host) => {
    await eventually(() => host.textContent?.includes("/home/peb/projects.") === true, 2_000, "the folder question");
    text = host.textContent ?? "";
  });
  expect(text.split("Nix asks to read and write /home/peb/projects.").length - 1).toBe(1);
  expect(text).not.toContain("asks to use");
});

test("a folder that was given is not said to be allowed once: it stays the agent's", async () => {
  const folder = { ...request("apr_3", "unused"), tool: "glob", params: { path: "/home/peb/projects" }, hardlineClass: "folder", reason: "Nix asks to read /home/peb/projects." };
  const said: Record<string, string> = {};
  for (const [name, one] of Object.entries({ folder, command: request("apr_3", "git push") })) {
    answer({ "/approvals": { status: 200, body: { pending: [one] } }, "/automations/waiting": { status: 200, body: { waiting: [] } } });
    await renderPage("/work", async (host) => {
      const press = () => [...host.querySelectorAll("button")].find((button) => /^Allow/.test(button.textContent?.trim() ?? ""));
      await eventually(() => press() !== undefined, 2_000, "the question");
      const record = recordPosts({ "/approvals/apr_3/allow-once": { status: 200, body: { ok: true, id: "apr_3", decision: "allow-once" } } });
      press()!.click();
      const told = () => /Allowed( once)?/.exec(document.body.textContent ?? "")?.[0];
      await eventually(() => told() !== undefined, 2_000, "what became of it");
      said[name] = told()!;
      record.restore();
    });
  }
  expect(said).toEqual({ folder: "Allowed", command: "Allowed once" });
});
