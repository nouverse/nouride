/**
 * How many missions run at once on the box: `max_running` unset is what the machine has room for, never more than the
 * agents that are on could run; set, it is what was set, as high as every agent at its `per_agent`.
 */

import { describe, expect, test } from "bun:test";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { agentSlotsCaution, autoRunning, boxSlotsCaution, inForce, inForceFor, machineFacts, mostRunning } from "@/modules/missions/slots.ts";
import { missionsHarness } from "./harness.ts";

/** `n` agents that are on, by id. */
const agents = (n: number) => Array.from({ length: n }, (_, at) => `agent-${at}`);

describe("the slots on the box", () => {
  test("unset: what the machine has room for, whatever the number of agents past it", () => {
    // A machine with room for four: four on a box of six, and still four on a box of thirty.
    expect([4, 6, 30].map((n) => autoRunning(4, agents(n).map(() => 1)))).toEqual([4, 4, 4]);
    // A small machine runs one, however many agents it has.
    expect([1, 6, 30].map((n) => autoRunning(1, agents(n).map(() => 1)))).toEqual([1, 1, 1]);
  });

  test("unset: never more than the agents could run, every one at its own per_agent; a box with none still has one", () => {
    expect(autoRunning(4, [1])).toBe(1);
    expect(autoRunning(4, [1, 1])).toBe(2);
    expect(autoRunning(4, [3])).toBe(3);
    expect(autoRunning(4, [])).toBe(1);
  });

  test("the most it may be set to is every agent at its own per_agent at once — and a box with no agent still has one", () => {
    expect(mostRunning(Array.from({ length: 30 }, () => 1))).toBe(30);
    expect(mostRunning(Array.from({ length: 6 }, () => 2))).toBe(12);
    // One agent at its own four (0.8.11), two at the daemon's one.
    expect(mostRunning([4, 1, 1])).toBe(6);
    expect(mostRunning([])).toBe(1);
  });

  test("in force: what was set, or the machine's while unset, said as such — the rest of [missions] as it is", () => {
    const missions = structuredClone(DEFAULT_CONFIG.missions);
    expect(inForce(missions, 4, agents(6))).toMatchObject({ ...missions, maxRunning: 4, auto: true });
    expect(inForce(missions, 2, agents(6))).toMatchObject({ maxRunning: 2, auto: true });
    // A set value wins over the machine both ways: above what it would give, and below.
    expect(inForce({ ...missions, maxRunning: 5 }, 2, agents(6))).toMatchObject({ maxRunning: 5, auto: false });
    expect(inForce({ ...missions, maxRunning: 1 }, 4, agents(30))).toMatchObject({ maxRunning: 1, auto: false });
  });

  test("each agent's own slots: its pack's per_agent where it names one, the daemon's otherwise (0.8.11)", () => {
    const missions = { ...structuredClone(DEFAULT_CONFIG.missions), perAgent: 1 };
    const slots = inForce(missions, 4, ["nix", "nouva"], (agentId) => (agentId === "nix" ? 4 : undefined));
    expect(slots.slotsOf?.("nix")).toBe(4);
    expect(slots.slotsOf?.("nouva")).toBe(1);
    expect(inForce({ ...missions, perAgent: 2 }, 4, agents(6)).slotsOf?.("nouva")).toBe(2);
    // Unset, the box's slots count each agent at its own: one agent at its own three is three.
    expect(inForce(missions, 4, ["nix"], () => 3).maxRunning).toBe(3);
  });

  test("as the dispatcher reads them: the machine, the agents that are on, each by its pack as loaded now", () => {
    const packs: Record<string, { config: { id: string; missionsPerAgent?: number } }> = { nix: { config: { id: "nix", missionsPerAgent: 3 } }, nouva: { config: { id: "nouva" } } };
    const registry = { enabled: () => Object.values(packs), get: (agentId: string) => packs[agentId] };
    const slots = inForceFor(structuredClone(DEFAULT_CONFIG.missions), 4, registry);
    expect(slots.maxRunning).toBe(4);
    expect(slots.slotsOf?.("nix")).toBe(3);
    expect(slots.slotsOf?.("nouva")).toBe(1);
    // Saved from its page, the pack is reloaded: the next decision reads the new number.
    packs.nix = { config: { id: "nix", missionsPerAgent: 4 } };
    expect(slots.slotsOf?.("nix")).toBe(4);
    // One agent turned off, on a machine with room for four: the one left runs its one.
    delete packs.nix;
    expect(inForceFor(structuredClone(DEFAULT_CONFIG.missions), 4, registry).maxRunning).toBe(1);
  });
});

describe("what is said beside a number a person sets", () => {
  const UNSET = { maxRunning: undefined };
  const RUNS = "at once across every agent";
  const RAISE = "More run once missions.max_running is raised.";
  const SLOW = "missions at once: with more, it can get slow or run out of memory.";

  test("nothing up to what the machine runs, with a number of its own or none", () => {
    expect([1, 4].map((slots) => agentSlotsCaution(slots, UNSET, 4))).toEqual([null, null]);
    expect([1, 3].map((slots) => agentSlotsCaution(slots, { maxRunning: 3 }, 4))).toEqual([null, null]);
    expect([1, 4].map((slots) => boxSlotsCaution(slots, 4))).toEqual([null, null]);
  });

  test("past what runs: how many do, that every agent shares them, and what lets more run", () => {
    expect(agentSlotsCaution(5, UNSET, 4)).toBe(`This machine runs at most 4 missions ${RUNS}, as many as it has room for. ${RAISE}`);
    expect(agentSlotsCaution(2, UNSET, 1)).toBe(`This machine runs at most 1 mission ${RUNS}, as many as it has room for. ${RAISE}`);
    expect(agentSlotsCaution(4, { maxRunning: 3 }, 4)).toBe(`This machine runs at most 3 missions ${RUNS}. ${RAISE}`);
    // Held at a number a person set, and past the room as well: both.
    expect(agentSlotsCaution(10, { maxRunning: 6 }, 4)).toBe(`This machine runs at most 6 missions ${RUNS}. ${RAISE} It has room for about 4 ${SLOW}`);
  });

  test("run, and more than the machine has room for: that it can get slow, on the agent's number and on the machine's", () => {
    expect(agentSlotsCaution(10, { maxRunning: 10 }, 4)).toBe(`This machine has room for about 4 ${SLOW}`);
    expect(boxSlotsCaution(5, 4)).toBe(`This machine has room for about 4 ${SLOW}`);
    expect(boxSlotsCaution(2, 1)).toBe("This machine has room for about 1 mission at once: with more, it can get slow or run out of memory.");
  });
});

describe("the machine as an agent's prompt says it", () => {
  const GiB = 1024 ** 3;
  const packs: Record<string, { config: { id: string; missionsPerAgent?: number } }> = {
    nix: { config: { id: "nix", missionsPerAgent: 3 } },
    nouva: { config: { id: "nouva" } },
    nero: { config: { id: "nero" } },
  };
  const registry = { enabled: () => Object.values(packs), get: (agentId: string) => packs[agentId] };
  const missions = structuredClone(DEFAULT_CONFIG.missions);

  test("its cores and memory as read, the missions it runs at once, and how many of them may be this agent's", () => {
    const box = { cores: 6, memoryBytes: 8 * GiB };
    expect(machineFacts(box, missions, registry, "nouva")).toEqual({ words: "6 cores, 8.0GB of memory", missions: { atOnce: 4, own: 1 } });
    expect(machineFacts(box, missions, registry, "nix").missions).toEqual({ atOnce: 4, own: 3 });
  });

  test("the system boot read goes to the turn with the machine, and none is said where none was read", () => {
    const box = { cores: 6, memoryBytes: 8 * GiB, system: "Debian GNU/Linux 12 (bookworm) on x86_64, run by systemd as a service" };
    expect(machineFacts(box, missions, registry, "nouva").system).toBe("Debian GNU/Linux 12 (bookworm) on x86_64, run by systemd as a service");
    expect("system" in machineFacts({ cores: 6, memoryBytes: 8 * GiB }, missions, registry, "nouva")).toBe(false);
  });

  test("an agent's own number is never said above what the box runs: on a small machine, one", () => {
    const small = { cores: 4, memoryBytes: 2 * GiB };
    expect(machineFacts(small, missions, registry, "nix")).toEqual({ words: "4 cores, 2.0GB of memory", missions: { atOnce: 1, own: 1 } });
    // And a number set for the box is the one said, on any machine.
    expect(machineFacts(small, { ...missions, maxRunning: 2 }, registry, "nix").missions).toEqual({ atOnce: 2, own: 2 });
  });
});

describe("a parent with nothing at work but its pieces", () => {
  /** Two parents on one slot each, and a piece of each handed to the other's agent. */
  async function crossed() {
    const h = await missionsHarness({ settings: { perAgent: 1, maxRunning: 4 } });
    const a = await h.start("a");
    const b = await h.start("b", { agentId: "nox" });
    const ofA = await h.start("piece of a", { agentId: "nox", parentId: a.id });
    const ofB = await h.start("piece of b", { agentId: "nova", parentId: b.id });
    const states = () => [ofA, ofB].map((piece) => h.store.get(piece.id)!.status);
    return { h, a, b, states };
  }

  test("holds no slot: two that each handed a piece to the other's agent both go on", async () => {
    const { h, a, b, states } = await crossed();
    expect(states()).toEqual(["queued", "queued"]);
    h.turn(a);
    h.turn(b);
    await h.settle();
    expect(states()).toEqual(["running", "running"]);
  });

  test.each([
    { has: "a turn at work", job: false },
    { has: "a job of its own", job: true },
  ])("one with $has still holds it", async ({ job }) => {
    const { h, a, states } = await crossed();
    if (job) {
      h.jobs.set("nova", [{ id: "job_1", gatewayId: "web:mission", chatId: a.id }]);
      h.turn(a);
    }
    h.missions.schedule();
    await h.settle();
    expect(states()).toEqual(["queued", "queued"]);
  });
});

