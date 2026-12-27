/**
 * A turn the daemon started is headed by why it did (`systemHeading`, `commons/lib/turn-display.ts`). It was headed by matching
 * the wake-up message's wording, so rewording one sentence in the engine changed what the chat said had happened.
 */

import { describe, expect, test } from "bun:test";
import { systemHeading, systemOutcome } from "@/commons/lib/turn-display";

describe("a turn the daemon started", () => {
  test("is headed by how the job that woke it ended", () => {
    expect(systemHeading({ via: "job completion", job: "job_1", outcome: "finished" })).toBe("a background job finished");
    expect(systemHeading({ via: "job completion", job: "job_1", outcome: "failed" })).toBe("a background job failed");
    expect(systemHeading({ via: "job completion", job: "job_1", outcome: "stopped" })).toBe("a background job was stopped");
    expect(systemHeading({ via: "job completion", job: "job_1", outcome: "interrupted" })).toBe("a background job was interrupted");
    expect(systemHeading({ via: "job quiet", job: "job_1" })).toBe("a background job is still running");
  });

  test("its own word on a mission is headed by how the mission stands: ended, or waiting on its person", () => {
    const heading = (outcome: "finished" | "failed" | "stopped" | "waiting") => systemHeading({ via: "mission word", mission: "msn_1", outcome });
    expect(heading("finished")).toBe("a mission finished");
    expect(heading("failed")).toBe("a mission failed");
    expect(heading("stopped")).toBe("a mission was stopped");
    expect(heading("waiting")).toBe("a mission needs you");
    expect(systemOutcome({ via: "mission word", mission: "msn_1", outcome: "waiting" })).toBe("Woke the agent · what it was told");
  });

  test("one its coding CLI's own words woke says so (0.8.6)", () => {
    expect(systemHeading({ via: "cli own words" })).toBe("its coding CLI went on by itself");
    expect(systemHeading({ via: "cli stopped" })).toBe("a restart stopped a command its coding CLI had left running");
  });

  test("a window a person signs in on, closed: not that anybody signed in, which nobody has looked at yet", () => {
    expect(systemHeading({ via: "sign-in window closed" })).toBe("a sign-in window was closed");
  });

  test("a scheduled job's own run says so (0.7.11)", () => {
    expect(systemHeading({ via: "schedule", job: "job_1" })).toBe("a scheduled job ran");
  });

  test("its answer to another agent's ask, said in the room it was asked in, is headed by whose question it was", () => {
    expect(systemHeading({ via: "shown answer", asked: "nouva", parent: "turn_1" })).toBe("a question from nouva");
    expect(systemHeading({ via: "shown answer" })).toBe("a question from another agent");
  });

  test("what the agent sent here from another chat says so, and that nobody asked here: no agent was woken", () => {
    expect(systemHeading({ via: "sent message" })).toBe("sent from another chat");
    expect(systemOutcome({ via: "sent message" })).toBe("Nobody asked here · what it was told");
    expect(systemOutcome({ via: "schedule", job: "job_1" })).toBe("Woke the agent · what it was told");
    expect(systemOutcome(undefined)).toBe("Woke the agent · what it was told");
  });

  test("work that was cut off and is taken up says so, whatever cut it off, and an approval answered late says that", () => {
    for (const via of ["restart resumed", "provider resumed", "held resumed", "ended resumed", "silent resumed", "cli resumed"]) {
      expect(systemHeading({ via })).toBe("it picked up work that was cut off");
    }
    expect(systemHeading({ via: "approval resumed" })).toBe("an approval was answered");
  });

  test("and one that gives no reason — from before 0.7.8, or a reason this page does not know — claims none", () => {
    expect(systemHeading(undefined)).toBe("Nouride started this turn");
    expect(systemHeading({ via: "something newer" })).toBe("Nouride started this turn");
  });
});
