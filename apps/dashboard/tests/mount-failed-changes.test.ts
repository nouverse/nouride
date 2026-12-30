/**
 * A change the daemon refused is said where it was pressed. These pages drew the refusal nowhere: the button stopped
 * spinning and the page looked as before, which reads as a press that did not take.
 */

import { beforeEach, describe, expect, test } from "bun:test";
import type { BoxState, CatalogSkill, TransferState } from "@nouride/wire";
import { answer, dom, press, renderPage, RESPONSES, type, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();
beforeEach(() => void (dom.document.body.innerHTML = ""));

const SAID = "The daemon said no.";
const body = () => dom.document.body as unknown as HTMLElement;
const button = (name: string) =>
  [...body().querySelectorAll<HTMLButtonElement>("button")].find((one) => one.textContent?.trim() === name || one.getAttribute("aria-label") === name);

/** Every change to a path that matches is refused, while `work` runs. */
async function refusing(path: RegExp, work: () => Promise<void>): Promise<void> {
  const before = globalThis.fetch;
  globalThis.fetch = ((input: unknown, init?: RequestInit) => {
    const url = String(typeof input === "string" ? input : (input as Request).url);
    // The list of models is a read, and a press asks for it again.
    const read = !init?.method || init.method === "GET";
    if (!path.test(url) || (read && !url.endsWith("/models"))) return (before as typeof fetch)(input as RequestInfo, init);
    return Promise.resolve(Response.json({ error: "boom", plain: SAID }, { status: 500 }));
  }) as typeof fetch;
  try {
    await work();
  } finally {
    globalThis.fetch = before;
  }
}

/** The page at `at`, `name` pressed, and the refusal waited for. */
async function refused(at: string, path: RegExp, name: string, then?: () => Promise<void>): Promise<void> {
  await renderPage(at, async () => {
    await eventually(() => button(name) !== undefined && !button(name)!.disabled, 3_000, `the ${name} button`);
    await refusing(path, async () => {
      button(name)!.click();
      await then?.();
      await eventually(() => body().textContent!.includes(SAID), 2_000, "the refusal said");
    });
  });
}

const BOX: BoxState = {
  deviceId: "box-1", edition: "pro", claimed: true, license: "valid", features: [], owner: { email: "a@b.test", name: "Ada" }, claimedAt: null,
  fingerprintQuality: "strong", lastSyncAt: null, lastSync: "active", network: { lanIp: null, dashboardUrl: null }, setup: { ssid: "n", wifiQr: "" },
  claimLink: null, appUrl: "https://app.example", setupLogin: { username: "a", cardDefault: false }, localNames: [], setupHotspot: { open: false, ssid: "n" }, updates: { automatic: true },
};
const SKILL: CatalogSkill = {
  name: "pdf-tools", description: "Reads PDFs", scope: "shared", path: "/srv/skills/pdf-tools/SKILL.md", requires: [], missing: [], needsTools: [],
  offGlobally: false, agents: [{ id: "nouva", displayName: "Nouva", enabled: true, decided: true, missingTools: [], offered: true }], lastUsedAt: null, reads: 0, readsSinceChange: 0,
};

describe("a change that was refused", () => {
  test("Check now on My Box", async () => {
    answer({ "/appliance/state": { status: 200, body: BOX } });
    await refused("/box", /appliance\/refresh/, "Check now");
  });

  test("a skill switched off for every agent", async () => {
    answer({
      "/skills/catalog": { status: 200, body: { skills: [SKILL], software: {}, poolDir: "/srv/skills", editable: true } },
      "/skills/drafts": { status: 200, body: { enabled: true, pending: [], recent: [] } },
    });
    await refused("/skills", /pdf-tools\/global/, "Switch off pdf-tools for every agent", async () => {
      await eventually(() => button("Switch off") !== undefined, 2_000, "the question");
      button("Switch off")!.click();
    });
  });

  test("Retry of a conversation that could not be filed", async () => {
    answer({});
    await refused("/memories?tab=timeline", /memory\/retry/, "Retry");
  });

  test("Remove of the file made for another machine", async () => {
    const state = RESPONSES["/transfer"] as TransferState;
    answer({ "/transfer": { status: 200, body: { ...state, export: { state: "ready", name: "x.tar.gz", bytes: 1, madeAt: 1, secrets: true, folders: false } } } });
    await refused("/transfer", /transfer\/export/, "Remove it from here");
  });

  test("Take it back of a file brought in", async () => {
    const state = RESPONSES["/transfer"] as TransferState;
    answer({ "/transfer": { status: 200, body: { ...state, staged: true } } });
    await refused("/transfer", /transfer\/import/, "Take it back");
  });

  test("Test Connection that the daemon could not run", async () => {
    answer({});
    await renderPage("/models", async (host) => {
      await eventually(() => button("Add Provider") !== undefined, 3_000, "the Models page");
      button("Add Provider")!.click();
      const field = (label: string) => [...host.querySelectorAll("label")].find((one) => one.textContent?.trim().startsWith(label))?.querySelector<HTMLInputElement>("input") ?? null;
      await eventually(() => field("API Key") !== null, 3_000, "the form");
      type(field("Base URL")!, "https://gateway.example/v1");
      type(field("API Key")!, "typed-key");
      await eventually(() => !button("Test Connection")!.disabled, 2_000, "enabled");
      await refusing(/providers\/probe/, async () => {
        press(host, "Test Connection");
        await eventually(() => host.textContent!.includes(SAID), 2_000, "the refusal said");
      });
      // It was about what was sent: an address changed since has not been tried.
      type(field("Base URL")!, "https://other.example/v1");
      await eventually(() => !host.textContent!.includes(SAID), 2_000, "the old refusal gone");
    });
  });

  test("Fetch Models on an agent's Brain", async () => {
    answer({});
    await refused("/agents/nouva/brain", /providers\/[^/]+\/models/, "Fetch Models");
  });

  test("Stop on a turn that is running", async () => {
    answer({ "/sessions/ses_1/live": { status: 200, body: { turn: (WIRE["/sessions/ses_1/live"] as { turn: object }).turn, jobs: [] } } });
    await refused("/chat/ses_1", /control\/stop$/, "Stop what is running");
  });

  test("…and is said of no turn after it, which nobody tried to stop", async () => {
    const running = (WIRE["/sessions/ses_1/live"] as { turn: object }).turn;
    const live = (turn: object | null) => answer({ "/sessions/ses_1/live": { status: 200, body: { turn, jobs: [] } } });
    live(running);
    await renderPage("/chat/ses_1", async () => {
      await eventually(() => button("Stop what is running") !== undefined, 3_000, "the Stop button");
      await refusing(/control\/stop$/, async () => {
        button("Stop what is running")!.click();
        await eventually(() => body().textContent!.includes(SAID), 2_000, "the refusal said");
      });
      live({ ...running, id: "turn_next", reply: "The next one.", cursor: 0 });
      await eventually(() => body().textContent!.includes("The next one."), 6_000, "the next turn");
      expect(button("Stop what is running")).toBeDefined();
      expect(body().textContent).not.toContain(SAID);
    });
  });

  test("Stop on a job the conversation waits on", async () => {
    const job = { id: "job_1", kind: "command", command: "bun run build", startedAt: Date.now() };
    answer({ "/sessions/ses_1/live": { status: 200, body: { turn: (WIRE["/sessions/ses_1/live"] as { turn: object }).turn, jobs: [job] } } });
    await renderPage("/chat/ses_1", async (host) => {
      await eventually(() => host.querySelector("[data-waiting-strip] > button") !== null, 3_000, "the strip");
      const fold = host.querySelector<HTMLButtonElement>("[data-waiting-strip] > button")!;
      if (fold.getAttribute("aria-expanded") === "false") fold.click();
      await eventually(() => button("Stop this job") !== undefined, 2_000, "the row");
      await refusing(/jobs\/job_1\/kill/, async () => {
        button("Stop this job")!.click();
        await eventually(() => button("Stop it") !== undefined, 2_000, "the question");
        button("Stop it")!.click();
        await eventually(() => body().textContent!.includes(SAID), 2_000, "the refusal said");
        // Ended by itself since: there is nothing left to stop, and nothing left to say.
        answer({ "/sessions/ses_1/live": { status: 200, body: { turn: (WIRE["/sessions/ses_1/live"] as { turn: object }).turn, jobs: [] } } });
        await eventually(() => !body().textContent!.includes(SAID), 6_000, "the old refusal gone");
      });
    });
  });

  test("Undo of a memory document's last change", async () => {
    answer({ "/memory/documents/shared": { status: 200, body: { path: "shared.md", content: "- one\n", exists: true, versions: ["2026-01-01T00-00-00-000Z"] } } });
    await renderPage("/memories?tab=shared", async () => {
      await eventually(() => button("Edit") !== undefined, 3_000, "the card");
      button("Edit")!.click();
      await eventually(() => button("Undo last change") !== undefined, 3_000, "the editor");
      await refusing(/documents\/shared\/undo/, async () => {
        button("Undo last change")!.click();
        await eventually(() => body().textContent!.includes(SAID), 2_000, "the refusal said");
      });
    });
  });
});
