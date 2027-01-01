/**
 * Which open approvals a conversation's step line waits on (`lib/asked-here.ts`): one asked in its chat on its own
 * connection, whichever agent asks it, and not another bot's in a chat of the same id.
 */

import { expect, test } from "bun:test";
import { rendersSettled } from "./borrowed-globals.ts";
import { answer, dom, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const ok = (body: unknown) => ({ status: 200, body });
const live = WIRE["/sessions/ses_1/live"] as { turn: Record<string, unknown> } & Record<string, unknown>;
const call = { at: Date.now(), callId: "c1", name: "exec", ms: 0 };
const steps = [{ ...call, seq: 1, kind: "tool", text: "exec make site" }, { ...call, seq: 2, kind: "waiting", text: "waiting for approval: exec" }];
const request = { id: "apr_1", agentId: "nix", chatId: "web-1", tool: "exec", params: { command: "make site" }, grantable: false, requestedAt: Date.now(), timeoutMs: 600_000 };

/** The conversation with a turn at work behind a yes, as far as its record says, and `gateway` the one request open. */
async function stepLine(gateway: string): Promise<string> {
  answer({ "/approvals": ok({ pending: [{ ...request, gateway }] }), "/sessions/ses_1/live": ok({ ...live, turn: { ...live.turn, status: "running", startedAt: Date.now(), steps } }) });
  const work = () => dom.document.querySelector('[role="region"][aria-label="Conversation"]')?.textContent ?? "";
  let seen = "";
  await renderPage("/chat/ses_1", async (_host, app) => {
    await eventually(() => (work().includes("make site") || work().includes("waiting for approval")) && app.queryClient.getQueryState(["approvals"])?.status === "success", 3_000, "the call");
    // What was just read is drawn a moment later.
    await rendersSettled();
    seen = work();
  });
  return seen;
}

test("the step at work says it waits for a yes asked on this connection, and not one asked on another", async () => {
  expect(await stepLine("web:dashboard")).toContain("waiting for approval");
  expect(await stepLine("telegram:nix")).not.toContain("waiting for approval");
});
