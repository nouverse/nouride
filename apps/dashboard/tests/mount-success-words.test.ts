/**
 * A success's own words, said in the page's (0.8.23). Some routes answer a success with words of their own the page
 * shows: a sender approved but not linked, the model's tag groups that failed the checks, what an install from a hub came
 * to, why web search is not working. Those are written for the command line, a file's or a setting's name among them,
 * so each route answers the page's words beside them as `plain`; the page says those, and folds the route's own under
 * Details or leaves them for whoever runs the server. In a file of its own over the shared harness (`mount-harness.ts`).
 */

import { expect, test } from "bun:test";
import { answer, buttons, press, recordPosts, renderPage, useMountHarness, WIRE } from "./mount-harness.ts";
import { eventually } from "./wait.ts";

useMountHarness();

const ok = (body: unknown) => ({ status: 200, body });

test("Access: approved but not linked says so in the page's words, not the server's reason", async () => {
  const now = Date.now();
  answer({
    "/access": ok({
      mode: "pair",
      editable: true,
      allowlist: [],
      senders: [{ gatewayId: "telegram:nouva", senderId: "814", senderName: "Sam", status: "pending", code: "ABC123", told: true, chatId: "814", requestedAt: now, expiresAt: now + 600_000, resolvedAt: null, resolvedBy: null }],
    }),
  });
  let toast = "";
  await renderPage("/access", async (host) => {
    await eventually(() => buttons(host).includes("Approve"), 2_000, "the pending sender");
    const record = recordPosts({
      "/access/approve": ok({ ok: true, warning: 'approved, but not linked: no person "ghost"', plain: "Approved, but not linked to the person you chose. Whoever runs the server can see why." }),
    });
    press(host, "Approve");
    await eventually(() => document.body.textContent?.includes("not linked to the person you chose") === true, 2_000, "the toast");
    toast = document.body.textContent ?? "";
    record.restore();
  });
  expect(toast).toContain("Approved, but not linked to the person you chose.");
  expect(toast).not.toContain('no person "ghost"');
});

test("Memory, Tidy tags: the model's groups that failed the checks are said in the page's words, not the checks'", async () => {
  answer({ "/memory/tags/tidy": ok({ changes: [], tags: 4, once: 0, last: null }) });
  let toast = "";
  await renderPage("/memories", async (host) => {
    await eventually(() => [...host.querySelectorAll("button")].some((button) => button.textContent?.includes("Tidy tags") && !button.disabled), 2_000, "Tidy tags");
    ([...host.querySelectorAll("button")].find((button) => button.textContent?.includes("Tidy tags")) as HTMLElement).click();
    // Over the page, outside it.
    await eventually(() => buttons(document.body).some((label) => label.includes("Also ask the model")), 2_000, "the review dialog");
    const record = recordPosts({
      "/memory/tags/tidy/model": ok({
        changes: [],
        dropped: [{ from: ["no-such-tag"], into: "homelab", why: "not in use: no-such-tag" }],
        readable: true,
        plain: "Some of the groups it proposed named tags that are not in use or were already grouped. Try again, or set a stronger model for the pass.",
      }),
    });
    ([...document.body.querySelectorAll("button")].find((button) => button.textContent?.includes("Also ask the model")) as HTMLElement).click();
    await eventually(() => document.body.textContent?.includes("none passed the checks") === true, 2_000, "the toast");
    toast = document.body.textContent ?? "";
    record.restore();
  });
  expect(toast).toContain("Some of the groups it proposed named tags that are not in use or were already grouped.");
  expect(toast).not.toContain("not in use: no-such-tag");
});

test("Skills, Explore: an install says what it came to in the page's words, the hub's own under a closed Details", async () => {
  answer({
    "/skills/drafts": ok({ enabled: true, pending: [], recent: [] }),
    "/skills/hub/popular": ok({ hits: [{ ref: "github:o/r", source: "github", name: "r", description: "two skills", url: "https://github.com/o/r" }] }),
  });
  let said = "";
  let folded = false;
  await renderPage("/skills", async (host) => {
    ([...host.querySelectorAll('[role="tab"]')].find((tab) => tab.textContent?.includes("Explore")) as HTMLElement).click();
    await eventually(() => buttons(host).some((label) => label.includes("Install")), 2_000, "a hit to install");
    const record = recordPosts({
      "/skills/hub/install": ok({
        ok: false,
        drafts: [],
        refused: [{ name: "notes", reason: "it has no SKILL.md" }],
        notes: ["o/r has 12 skills; the first 10 were taken. Name a path for the others."],
        plain: "Nothing was added to Pending. One was left out. Not everything there was taken. Why is under Details.",
      }),
    });
    ([...host.querySelectorAll("button")].find((button) => button.textContent?.includes("Install")) as HTMLElement).click();
    await eventually(() => (host.textContent ?? "").includes("Nothing was added to Pending."), 2_000, "the outcome");
    said = host.textContent ?? "";
    folded = [...host.querySelectorAll("details")].some((one) => one.textContent?.includes("it has no SKILL.md") && !one.hasAttribute("open"));
    record.restore();
  });
  expect(said).toContain("Nothing was added to Pending. One was left out. Not everything there was taken. Why is under Details.");
  // The hub's words, a file's name among them, folded under Details rather than said.
  expect(folded).toBe(true);
});

test("Web Search: a search that is not working says what it needs in the page's words, the settings file's under a closed Details", async () => {
  const saved = WIRE["/web-search"] as Record<string, unknown>;
  const problem = '[security.web] search_kind = "searxng" needs a search_endpoint: it has no public default.';
  answer({ "/web-search": { status: 200, body: { ...saved, mode: "searxng", endpoint: "", effective: "unavailable", problem, plain: "It needs the address of your search service." } } });
  let folded = false;
  const html = await renderPage("/web-search", async (host) => {
    const details = [...host.querySelectorAll("details")].find((one) => one.textContent?.includes("search_endpoint"));
    folded = details !== undefined && !details.hasAttribute("open");
  });
  expect(html).toContain("It needs the address of your search service.");
  // There, and folded: not what the page says.
  expect(folded).toBe(true);
});

test("Skills, Pending: a draft kept while the agents could not be loaded again says so where it stays in view, in the page's words alone", async () => {
  const draft = {
    id: "dft_1", createdAt: 1, agentId: "nouva", gatewayId: null, chatId: null, triggerKind: "error_recovery", triggerReason: "a fix that worked", name: "wake-pc",
    description: "Wake the PC", requires: "", body: "## Procedure\n1. wake it", target: null, files: [], carries: [], model: null, status: "pending", decidedAt: null, decidedBy: null, publishedPath: null,
  };
  answer({ "/skills/drafts": ok({ enabled: true, pending: [draft], recent: [] }) });
  let toast = "";
  await renderPage("/skills", async (host) => {
    ([...host.querySelectorAll('[role="tab"]')].find((tab) => tab.textContent?.includes("Pending")) as HTMLElement).click();
    await eventually(() => buttons(host).some((label) => label.includes("Keep")), 2_000, "the draft's Keep");
    const record = recordPosts({
      "/skills/drafts/dft_1/approve": ok({
        ok: true,
        skill: "wake-pc",
        path: "/pool/wake-pc/SKILL.md",
        warning: "kept, but the agents could not be loaded again: Error: EACCES: permission denied, scandir '/srv/nouride/.nouride/agents'",
        plain: "It is kept, but the agents could not be loaded again, so none of them has it yet. The log says why; once that is put right, restart Nouride.",
      }),
    });
    ([...host.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Keep") as HTMLElement).click();
    await eventually(() => document.body.textContent?.includes("could not be loaded again") === true, 2_000, "the toast");
    toast = document.body.textContent ?? "";
    record.restore();
  });
  expect(toast).toContain("It is kept, but the agents could not be loaded again, so none of them has it yet.");
  // The daemon's reason names a folder on the machine: it is the log's to say, not the page's.
  expect(toast).not.toContain("EACCES");
  expect(toast).not.toContain("/srv/");
});

/** What the page says once Sam is forgotten, the daemon answering with this. */
async function forgetSam(report: Record<string, unknown>): Promise<string> {
  answer({ "/memory/people": ok({ people: [{ key: "sam", name: "Sam", facts: 0 }] }) });
  let toast = "";
  await renderPage("/memories?tab=people", async (host) => {
    const forget = () => [...host.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Forget");
    await eventually(() => forget() !== undefined, 2_000, "Sam's row");
    (forget() as HTMLElement).click();
    const all = () => [...document.body.querySelectorAll("button")].find((button) => button.textContent?.includes("Delete everything known about Sam"));
    await eventually(() => all() !== undefined, 2_000, "the question");
    const record = recordPosts({ "/memory/forget": ok({ episodesDeleted: 1, factsRemoved: 2, summariesRewritten: 0, summariesAnonymized: 0, flagged: [], proposals: 0, ...report }) });
    (all() as HTMLElement).click();
    await eventually(() => document.body.textContent?.includes("Sam forgotten") === true, 2_000, "the toast");
    toast = document.body.textContent ?? "";
    record.restore();
  });
  return toast;
}

test("Memory, Forget: a daemon that does not count other people's facts has nothing said about them", async () => {
  const toast = await forgetSam({});
  expect(toast).toContain("1 conversation(s) deleted, 2 fact(s) removed, 0 summary(ies) changed.");
  expect(toast).not.toContain("undefined");
  expect(toast).not.toContain("small letters");
});

test("Memory, Forget: where the name was left as an ordinary word is said once, of facts and conversations together", async () => {
  const LEFT = "hold the name in small letters, which may be an ordinary word: they were left as they are.";
  expect(await forgetSam({ factsChanged: 1, factsLeft: 2, episodesLeft: 3 })).toContain(`2 fact(s) and 3 conversation(s) ${LEFT}`);
  expect(await forgetSam({ factsChanged: 1, factsLeft: 0, episodesLeft: 3 })).toContain(`summary(ies) changed. 3 conversation(s) ${LEFT}`);
});
