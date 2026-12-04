/**
 * The missions over a chat's composer (`PlanStrip`): their state says once that one needs you, and its line what for.
 * A draft an agent proposed read "needs you needs you: proposed by nix, not started", naming no mission at all.
 */

import { describe, expect, test } from "bun:test";
import type { MissionView } from "@nouride/wire";
import { answer, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const ok = (body: unknown) => ({ status: 200, body });
/** A line's words, part by part. */
const parts = (element: Element | null | undefined) => [...(element?.querySelectorAll("span") ?? [])].map((part) => part.textContent ?? "");
const BASE = (WIRE["/missions"] as { missions: MissionView[] }).missions[0]!;
/** In the conversation `/chat/ses_1` holds. */
const here = { gatewayId: "web:dashboard", chatId: "web-1", checklist: undefined };

describe("the missions over a chat's composer", () => {
  test("a draft reads as one, by its name; a question says what it asks, its state saying once that it needs you", async () => {
    const draft = { ...BASE, ...here, id: "msn_d", title: "Renumber ai-engine LXC 106 to 105", status: "waiting", waitKind: "accept", reason: "proposed by nix, not started", startedAt: null, byAgent: "nix" };
    const asks = { ...BASE, ...here, id: "msn_q", title: "Tidy the logs", status: "waiting", waitKind: "input", reason: "Which folder?" };
    answer({ "/missions": ok({ missions: [draft, asks] }) });
    await renderPage("/chat/ses_1", async (host) => {
      const line = (id: string) => host.querySelector(`a[href="/dashboard/missions/${id}"]`);
      await eventually(() => line("msn_d") !== null && line("msn_q") !== null, 3_000, "the missions' lines");
      expect(parts(line("msn_d"))).toEqual(["Mission", "draft", "Renumber ai-engine LXC 106 to 105"]);
      expect(parts(line("msn_q"))).toEqual(["Mission", "needs you", "Which folder?"]);
    });
  });
});
