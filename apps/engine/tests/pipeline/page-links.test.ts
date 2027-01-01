/**
 * "Open page" under an answer whose turn made a page (`pipeline/page-links.ts`): the daemon's way to it in a chat app,
 * from the turn's own steps (`tool_done.page`), whatever the agent's words said. Asked in Telegram for a page, an agent
 * that forgot its link, or could not make one, left the person a page they had no way to; on the dashboard the card
 * under the reply is that way, and a chat app draws none.
 *
 * Each case is a way it would let the person down: no way to the page, a way to a page that is no artifact, a link
 * that reaches nobody (no public address), a link to a person who has no account, a page the agent only read.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Tool } from "@nouride/shared";
import { pageLinks, pageNames } from "@/modules/pipeline/page-links.ts";
import { SYSTEM_SENDER } from "@/modules/pipeline/deps.ts";
import { pageOfJobWake, PagesOwed } from "@/modules/pipeline/pages-owed.ts";
import { stepsInto, TurnRecorder } from "@/modules/turns/recorder.ts";
import { beginDelegated } from "@/modules/pipeline/delegated-turn.ts";
import { artifactOfPage, linksFor, pagePath } from "@/modules/web/links.ts";
import { envelope, eventually, FakeGateway } from "../helpers.ts";
import { pipelineBench, type Bench } from "../pipeline-bench.ts";

const PAGE = pagePath({ kind: "artifact", agentId: "nouva", path: "artifacts/kopi-senja/index.html" });
const PUBLIC = "https://agents.example.com";

/** A tool whose result carries a page, as `write` does for a file under the agent's `artifacts/` (`ToolResult.page`). */
function maker(page: string | null): Tool {
  return {
    requiresApproval: false,
    definition: { name: "make_page", description: "writes a page", parameters: { type: "object", properties: {} } },
    execute: async () => ({ content: "written", isError: false, ...(page ? { page } : {}) }),
  };
}

let bench: Bench | null = null;
afterEach(() => {
  bench?.dispose();
  bench = null;
});

/** One turn in a chat app that draws buttons: the page made (or not), then the answer, and what was sent. */
async function turnIn(o: { page?: string | null; publicUrl?: string; chatType?: "dm" | "group"; account?: boolean } = {}) {
  const gateway = new FakeGateway("telegram:main");
  gateway.buttons = true;
  bench = await pipelineBench({
    gateways: [gateway],
    turns: [{ toolCalls: [{ id: "c1", name: "make_page", args: {} }] }, { text: "Done: the landing page for Kopi Senja." }],
    agentToml: '[llm]\nprovider = "test"\n\n[tools]\nenabled = ["make_page"]\n',
    config: { dashboard: { public_url: o.publicUrl ?? PUBLIC } },
    deps: ({ config }) => ({ linkFor: linksFor({ dashboard: () => config.dashboard, hasAccount: () => o.account ?? true }) }),
  });
  bench.pipeline.setTools(new Map([["make_page", maker(o.page === undefined ? PAGE : o.page)]]));
  bench.pipeline.attach();
  const group = o.chatType === "group";
  gateway.receive(envelope({ id: `m-${Date.now()}`, timestamp: Date.now(), gatewayId: "telegram:main", chatId: "814", chatType: o.chatType ?? "dm", senderId: "8142", text: "make me a landing page", ...(group ? { mentions: ["nouva"] } : {}) }));
  await eventually(() => gateway.sent.some((msg) => msg.text.includes("Done: the landing page")), 5_000, "the answer");
  const answer = gateway.sent.find((msg) => msg.text.includes("Done: the landing page"))!;
  const session = bench.sessions.list().find((one) => one.chatId === "814")!;
  return { answer, session };
}

describe("a turn that made a page, answered in a chat app", () => {
  test("carries a link that opens the page full screen with its conversation, under the agent's own words", async () => {
    const { answer, session } = await turnIn();
    expect(answer.links).toEqual([{ label: "Open page", url: `${PUBLIC}/dashboard/artifacts/nouva/artifacts/kopi-senja/index.html?from=${encodeURIComponent(session.id)}` }]);
    expect(answer.text).toBe("Done: the landing page for Kopi Senja.");
  });

  test("none without a public dashboard address: a link that reaches nobody from a phone is no way to it", async () => {
    const { answer } = await turnIn({ publicUrl: "" });
    expect(answer.links).toBeUndefined();
  });

  test("none to a person in a DM who holds no dashboard account; in a group, whoever is there", async () => {
    expect((await turnIn({ account: false })).answer.links).toBeUndefined();
    bench!.dispose();
    bench = null;
    expect((await turnIn({ account: false, chatType: "group" })).answer.links).toHaveLength(1);
  });

  test("none where its steps made no page, or a page that is no artifact", async () => {
    expect((await turnIn({ page: null })).answer.links).toBeUndefined();
    bench!.dispose();
    bench = null;
    expect((await turnIn({ page: pagePath({ kind: "mission", id: "msn_1" }) })).answer.links).toBeUndefined();
  });
});

/**
 * A page is not always made by the turn that answers. Asked for a diagram in a Telegram group and in a direct chat, an
 * agent wrote the page in a turn that then failed on its provider, or with a command left in the background, and the
 * turn that sent the picture carried no way to the page.
 */
describe("a page made by work the answering turn did not do", () => {
  /** Three messages in one chat: the first turn makes the page and then loses its provider, the next two answer. */
  async function failedThenAnswered(tool = "make_page", result: Awaited<ReturnType<Tool["execute"]>> = { content: "written", isError: false, page: PAGE }) {
    const gateway = new FakeGateway("telegram:main");
    gateway.buttons = true;
    let requests = 0;
    bench = await pipelineBench({
      gateways: [gateway],
      maxAttempts: 1,
      turns: [{ toolCalls: [{ id: "c1", name: tool, args: {} }] }, { text: "Here is the picture of it." }, { text: "Anything else?" }],
      // The second request of the first turn, the one after its call, is answered by a provider that is down.
      fetch: (scripted) => (async (url: string | URL | Request, init?: RequestInit) => (++requests === 2 ? new Response("down", { status: 503 }) : await scripted(url, init))) as typeof fetch,
      agentToml: `[llm]\nprovider = "test"\n\n[tools]\nenabled = ["${tool}"]\napproval_required = []\n`,
      config: { dashboard: { public_url: PUBLIC } },
      deps: ({ config }) => ({ linkFor: linksFor({ dashboard: () => config.dashboard, hasAccount: () => true }) }),
    });
    bench.pipeline.setTools(new Map([[tool, { requiresApproval: false, definition: { name: tool, description: "", parameters: { type: "object", properties: {} } }, execute: async () => result }]]));
    bench.pipeline.attach();
    const say = async (text: string) => {
      const before = gateway.sent.length;
      gateway.receive(envelope({ id: `m-${text}`, timestamp: Date.now(), gatewayId: "telegram:main", chatId: "814", chatType: "dm", senderId: "8142", text }));
      await bench!.pipeline.idle();
      return gateway.sent.slice(before);
    };
    const first = await say("draw me the flow");
    const second = await say("continue");
    const third = await say("thanks");
    return { first, second, third };
  }
  const linked = (sent: { links?: unknown }[]) => sent.flatMap((msg) => (msg.links ? [msg.links] : []));

  test("a turn that made the page and then failed leaves it owed: the next answer in the chat carries it, once", async () => {
    const { first, second, third } = await failedThenAnswered();
    // The failed turn's own words (the daemon's notice of the failure) carry no link: there was no answer.
    expect(linked(first)).toEqual([]);
    expect(second.find((msg) => msg.text.includes("Here is the picture"))!.links).toEqual([{ label: "Open page", url: expect.stringContaining("/dashboard/artifacts/nouva/artifacts/kopi-senja/index.html?from=") }]);
    expect(linked(third)).toEqual([]);
  });

  test("a turn that ends with no words still gives the way to a page it is owed: the page's name, with Open page under it", async () => {
    // The turn a background command's end woke sent the diagram's picture and said nothing: the picture stood alone.
    const gateway = new FakeGateway("telegram:main");
    gateway.buttons = true;
    let requests = 0;
    bench = await pipelineBench({
      gateways: [gateway],
      maxAttempts: 1,
      turns: [{ toolCalls: [{ id: "c1", name: "make_page", args: {} }] }, { text: "." }, { text: "." }],
      fetch: (scripted) => (async (url: string | URL | Request, init?: RequestInit) => (++requests === 2 ? new Response("down", { status: 503 }) : await scripted(url, init))) as typeof fetch,
      agentToml: '[llm]\nprovider = "test"\n\n[tools]\nenabled = ["make_page"]\n',
      config: { dashboard: { public_url: PUBLIC } },
      deps: ({ config }) => ({ linkFor: linksFor({ dashboard: () => config.dashboard, hasAccount: () => true }) }),
    });
    bench.pipeline.setTools(new Map([["make_page", maker(PAGE)]]));
    bench.pipeline.attach();
    const person = { gatewayId: "telegram:main", chatId: "-100814", chatType: "group" as const };
    gateway.receive(envelope({ id: "m-1", timestamp: Date.now(), ...person, senderId: "8142", text: "draw me the flow", mentions: ["nouva"] }));
    await bench.pipeline.idle();
    const before = gateway.sent.length;
    const wake = (id: string) => bench!.pipeline.queueTurn(envelope({ id, timestamp: Date.now(), ...person, senderId: SYSTEM_SENDER, text: "[system] Background job job_1 finished.", mentions: ["nouva"] }));
    wake("wake-1");
    await bench.pipeline.idle();
    const sent = gateway.sent.slice(before);
    expect(sent.map((msg) => [msg.text, msg.links])).toEqual([["kopi-senja", [{ label: "Open page", url: expect.stringContaining("/dashboard/artifacts/nouva/artifacts/kopi-senja/index.html?from=") }]]]);
    // Owed no more: the next silent turn sends nothing at all.
    wake("wake-2");
    await bench.pipeline.idle();
    expect(gateway.sent.length).toBe(before + 1);
  });

  /** A chat where a turn answers, then the end of a background command that wrote the page wakes a turn that says nothing. */
  async function answeredThenWoken(firstMakes: boolean) {
    const gateway = new FakeGateway("telegram:main");
    gateway.buttons = true;
    bench = await pipelineBench({
      gateways: [gateway],
      turns: [{ toolCalls: [{ id: "c1", name: "make_page", args: {} }] }, { text: "It is being drawn in the background." }, { text: "." }],
      agentToml: '[llm]\nprovider = "test"\n\n[tools]\nenabled = ["make_page"]\n',
      config: { dashboard: { public_url: PUBLIC } },
      deps: ({ config }) => {
        // The page the command wrote, on disk in the agent's own folder, where it is looked for.
        const folder = join(config.daemon.workspaceDir, "private/nouva/artifacts/kopi-senja");
        mkdirSync(folder, { recursive: true });
        writeFileSync(join(folder, "index.html"), "<!doctype html><title>Kopi Senja</title><h1>Kopi Senja</h1>");
        return {
          linkFor: linksFor({ dashboard: () => config.dashboard, hasAccount: () => true }),
          // The job store as the turn reads it: this one command's record, and nothing running or owed otherwise.
          jobs: new Proxy({}, { get: (_target, name) => (name === "get" ? (id: string) => (id === "job_1" ? { kind: "command", agentId: "nouva", startedAt: Date.now() - 60_000, endedAt: null, command: "API_KEY=sk-live-0123456789abcdefghij python3 make_dashboard.py" } : null) : () => (name === "logDirFor" ? folder : [])) }) as never,
        };
      },
    });
    bench.pipeline.setTools(new Map([["make_page", maker(firstMakes ? PAGE : null)]]));
    bench.pipeline.attach();
    const chat = { gatewayId: "telegram:main", chatId: "-100814", chatType: "group" as const };
    gateway.receive(envelope({ id: "m-1", timestamp: Date.now(), ...chat, senderId: "8142", text: "draw me the flow", mentions: ["nouva"] }));
    await bench.pipeline.idle();
    const before = gateway.sent.length;
    bench.pipeline.queueTurn(envelope({ id: "wake-1", timestamp: Date.now(), ...chat, senderId: SYSTEM_SENDER, text: "[system] Background job job_1 finished.", mentions: ["nouva"], raw: { via: "job completion", job: "job_1", outcome: "finished" } }));
    await bench.pipeline.idle();
    const wokenTurn = bench.turns.forChat("telegram:main", "-100814").find((turn) => turn.messageId === "wake-1");
    return { first: gateway.sent.slice(0, before), woken: gateway.sent.slice(before), steps: wokenTurn?.steps ?? [] };
  }

  test("the turn a background command's end woke gives the way to the page that command wrote, though it says nothing", async () => {
    const { first, woken } = await answeredThenWoken(false);
    expect(linked(first)).toEqual([]);
    expect(woken.map((msg) => [msg.text, msg.links])).toEqual([["kopi-senja", [{ label: "Open page", url: expect.stringContaining("/dashboard/artifacts/nouva/artifacts/kopi-senja/index.html?from=") }]]]);
  });

  test("the page a background command wrote is a step of the turn its end woke, so the dashboard draws its card", async () => {
    // A sales dashboard a backgrounded one-second script wrote had no card on the dashboard: cards are drawn from a
    // turn's own steps (`tool_done.page`), and the job's run was no step of any turn.
    const { steps } = await answeredThenWoken(false);
    expect(steps.map((step) => [step.kind, step.name, step.page ?? null])).toEqual([
      ["tool", "exec", null],
      ["tool_done", "exec", PAGE],
    ]);
    // The command said as any call is: its line, with a credential's shape taken out.
    expect(steps[0]!.text).toContain("python3 make_dashboard.py");
    expect(steps[0]!.text).not.toContain("sk-live-0123456789abcdefghij");
  });

  test("not a second time where the turn that started the command wrote the page and answered with its link", async () => {
    const { first, woken, steps } = await answeredThenWoken(true);
    expect(linked(first)).toHaveLength(1);
    expect(woken).toEqual([]);
    // Nor a second card: the turn that wrote it carries it.
    expect(steps.filter((step) => step.page)).toEqual([]);
  });

  test("a command that failed after it wrote its page: its step's page counts as any other", async () => {
    // `exec` is the one call whose failed step still carries a page, the one found on disk (`tool-page.test.ts`).
    const { second } = await failedThenAnswered("exec", { content: "render: no browser here", isError: true, page: PAGE });
    expect(second.find((msg) => msg.text.includes("Here is the picture"))!.links).toHaveLength(1);
  });

  test("owed pages: kept in the order made, each once, the newest three, and taken with the turn's own", () => {
    const owed = new PagesOwed();
    owed.keep("a", ["/p1", "/p2"]);
    owed.keep("a", ["/p2", "/p3", "/p4"]);
    owed.keep("b", []);
    expect(owed.take("b", ["/q"])).toEqual(["/q"]);
    expect(owed.take("a", ["/p4", "/p5"])).toEqual(["/p2", "/p3", "/p4", "/p5"]);
    expect(owed.take("a", [])).toEqual([]);
  });

  test("a page the conversation was given a way to lately is known as given, there and nowhere else", () => {
    // The turn that started a background command wrote the page and answered with its link; the turn the command's
    // end woke found the same page on disk, and sent it a second time under its name.
    const owed = new PagesOwed();
    expect(owed.isGiven("a", "/p1")).toBe(false);
    owed.given("a", ["/p1"]);
    owed.given("a", []);
    expect([owed.isGiven("a", "/p1"), owed.isGiven("b", "/p1"), owed.isGiven("a", "/p2")]).toEqual([true, false, false]);
    // The newest three are remembered.
    owed.given("a", ["/p2", "/p3", "/p4"]);
    expect([owed.isGiven("a", "/p1"), owed.isGiven("a", "/p4")]).toEqual([false, true]);
  });

  test("the turn a background command's end woke is looked for the page that command wrote, from when it began", () => {
    const jobs = new Map([["job_cmd", { kind: "command" as const, agentId: "nouva", startedAt: 4_000 }], ["job_helper", { kind: "helper" as const, agentId: "nouva", startedAt: 5_000 }], ["job_ask", { kind: "ask" as const, agentId: "nouva", startedAt: 6_000 }], ["job_rex", { kind: "command" as const, agentId: "rex", startedAt: 7_000 }]]);
    const asked: number[] = [];
    const look = (raw: unknown) => pageOfJobWake({ raw }, "nouva", (id) => jobs.get(id) ?? null, (job) => (asked.push(job.startedAt), PAGE));
    expect(look({ via: "job", job: "job_cmd" })).toBe(PAGE);
    expect(asked).toEqual([4_000]);
    // A helper's and an asked agent's work is theirs; a person's message and a job no longer kept name none.
    expect([look({ job: "job_helper" }), look({ job: "job_ask" }), look({ job: "job_gone" }), look({}), look(null)]).toEqual([null, null, null, null, null]);
    // Another agent's command, its end reported to this one: its page is not looked for among this agent's.
    expect(look({ job: "job_rex" })).toBeNull();
    expect(asked).toEqual([4_000]);
  });

  test("a page a step of another conversation's turn carried is that conversation's, with no answer's link yet", () => {
    // No link goes out on an install with no public address, to a person with no account, or before the answer: the
    // page a DM's turn wrote while a group's job ran was the group's card.
    const owed = new PagesOwed();
    const before = Date.now();
    const record = TurnRecorder.begin({ begin: () => "turn-1" } as never, {} as never)!;
    record.onPage = (page) => owed.carried("dm", page);
    record.step("tool_done", "write ok", { callId: "c1", name: "write", page: "/p9" });
    record.step("tool_done", "write ok", { callId: "c2", name: "write", page: "/p9" });
    expect([owed.givenElsewhere("/p9", "group", before), owed.givenElsewhere("/p9", "dm", before)]).toEqual([true, false]);
  });

  test("so is a page a step of a background ask's turn carried, as a turn begun by a message's", () => {
    // Only turns begun by a message told whose a page was: a page an agent wrote in a helper's or an asked turn while
    // its background command ran could still be that command's card.
    const owed = new PagesOwed();
    const before = Date.now();
    const turn = beginDelegated({ begin: () => "turn-2" } as never, { sessionId: "helper-chat", by: "nouva", gatewayId: "web:dashboard", chatId: "c1", job: { log: () => {} } } as never, owed)!;
    turn.step("tool_done", "write ok", { callId: "c3", name: "write", page: "/p10" });
    expect(owed.givenElsewhere("/p10", "group", before)).toBe(true);
  });

  test("and a page an asked agent's step carried in the foreground, written into the asking turn", () => {
    const owed = new PagesOwed();
    const before = Date.now();
    const steps = stepsInto({ step: () => {} } as never, "turn-3", { via: "ask_agent", by: "rex", onPage: (page) => owed.carried("asking-chat", page) })!;
    steps("tool_done", "write ok", { callId: "c4", name: "write", page: "/p11" });
    expect(owed.givenElsewhere("/p11", "rex-chat", before)).toBe(true);
  });

  test("a page another conversation's answer carried since a time is that conversation's", () => {
    const owed = new PagesOwed();
    const before = Date.now();
    owed.given("dm", ["/p1"]);
    expect(owed.givenElsewhere("/p1", "group", before)).toBe(true);
    // Its own, or given before the time asked about: not another's.
    expect(owed.givenElsewhere("/p1", "dm", before)).toBe(false);
    expect(owed.givenElsewhere("/p1", "group", Date.now() + 1_000)).toBe(false);
    expect(owed.givenElsewhere("/p2", "group", before)).toBe(false);
  });
});

test("the pages' names for a message with no words of the agent's: each artifact's folder once, three at most, no other page", () => {
  const page = (path: string) => pagePath({ kind: "artifact", agentId: "nouva", path });
  expect(pageNames([page("artifacts/kopi-senja/index.html")])).toBe("kopi-senja");
  expect(pageNames([page("artifacts/a/index.html"), page("artifacts/a/order.html"), pagePath({ kind: "mission", id: "msn_1" }), page("artifacts/b/index.html"), page("artifacts/c/index.html"), page("artifacts/d/index.html")])).toBe("a, b, c");
  expect(pageNames([])).toBe("");
});

describe("the links themselves", () => {
  const linkFor = linksFor({ dashboard: () => ({ publicUrl: PUBLIC }), hasAccount: () => true });
  const reader = { gatewayId: "telegram:main", chatId: "814", senderId: "8142", chatType: "dm" };

  test("one page is \"Open page\"; several are each named by their folder, three at most, in the order they were made", () => {
    const pages = ["a", "b", "c", "d"].map((name) => pagePath({ kind: "artifact", agentId: "nouva", path: `artifacts/${name}/index.html` }));
    expect(pageLinks(pages.slice(0, 1), linkFor, reader, "ses_1").map((link) => link.label)).toEqual(["Open page"]);
    expect(pageLinks(pages, linkFor, reader, "ses_1").map((link) => link.label)).toEqual(["Open a", "Open b", "Open c"]);
    expect(pageLinks(pages, undefined, reader, "ses_1")).toEqual([]);
  });

  test("two screens of one folder are one page: one link, to its index.html, named as one page", () => {
    const page = (path: string, agentId = "nix") => pagePath({ kind: "artifact", agentId, path });
    const twoScreens = [page("artifacts/pdf-full-screen/full.html"), page("artifacts/pdf-full-screen/index.html")];
    const links = pageLinks(twoScreens, linkFor, reader, "ses_1");
    expect(links).toHaveLength(1);
    expect(links[0]!.label).toBe("Open page");
    expect(links[0]!.url).toContain("/artifacts/pdf-full-screen/index.html?");
    const withAnother = pageLinks([...twoScreens, page("artifacts/cli-limit-ring/states.html")], linkFor, reader, "ses_1");
    expect(withAnother.map((link) => link.label)).toEqual(["Open pdf-full-screen", "Open cli-limit-ring"]);
    expect(withAnother[1]!.url).toContain("/artifacts/cli-limit-ring/states.html?");
    expect(pageLinks([page("artifacts/a/index.html"), page("artifacts/a/index.html", "nouva")], linkFor, reader, "ses_1")).toHaveLength(2);
  });

  test("an artifact with no index.html: its way in is its index.md, else the first page the turn wrote", () => {
    const page = (path: string) => pagePath({ kind: "artifact", agentId: "nouva", path });
    const note = pageLinks([page("artifacts/ujian/soal.pdf"), page("artifacts/ujian/index.md")], linkFor, reader, "ses_1");
    expect(note).toHaveLength(1);
    expect(note[0]!.url).toContain("/artifacts/ujian/index.md?");
    const paper = pageLinks([page("artifacts/ujian/soal.pdf"), page("artifacts/ujian/kunci.pdf")], linkFor, reader, "ses_1");
    expect(paper).toHaveLength(1);
    expect(paper[0]!.url).toContain("/artifacts/ujian/soal.pdf?");
    // Its index.html wins over both, wherever in the turn it was written.
    const all = pageLinks([page("artifacts/ujian/soal.pdf"), page("artifacts/ujian/index.md"), page("artifacts/ujian/index.html")], linkFor, reader, "ses_1");
    expect(all[0]!.url).toContain("/artifacts/ujian/index.html?");
  });

  test("an artifact's page read back from the path a step carries, its names decoded; any other page is none", () => {
    const odd = pagePath({ kind: "artifact", agentId: "nouva", path: "artifacts/kopi senja/index.html" });
    expect(artifactOfPage(odd)).toEqual({ agentId: "nouva", path: "artifacts/kopi senja/index.html" });
    expect(artifactOfPage(pagePath({ kind: "mission", id: "msn_1" }))).toBeNull();
    expect(artifactOfPage("/artifacts/nouva")).toBeNull();
  });
});
