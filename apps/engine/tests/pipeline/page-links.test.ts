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
import type { Tool } from "@nouride/shared";
import { pageLinks } from "@/modules/pipeline/page-links.ts";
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

describe("the links themselves", () => {
  const linkFor = linksFor({ dashboard: () => ({ publicUrl: PUBLIC }), hasAccount: () => true });
  const reader = { gatewayId: "telegram:main", chatId: "814", senderId: "8142", chatType: "dm" };

  test("one page is \"Open page\"; several are each named by their folder, three at most, in the order they were made", () => {
    const pages = ["a", "b", "c", "d"].map((name) => pagePath({ kind: "artifact", agentId: "nouva", path: `artifacts/${name}/index.html` }));
    expect(pageLinks(pages.slice(0, 1), linkFor, reader, "ses_1").map((link) => link.label)).toEqual(["Open page"]);
    expect(pageLinks(pages, linkFor, reader, "ses_1").map((link) => link.label)).toEqual(["Open a", "Open b", "Open c"]);
    expect(pageLinks(pages, undefined, reader, "ses_1")).toEqual([]);
  });

  test("an artifact's page read back from the path a step carries, its names decoded; any other page is none", () => {
    const odd = pagePath({ kind: "artifact", agentId: "nouva", path: "artifacts/kopi senja/index.html" });
    expect(artifactOfPage(odd)).toEqual({ agentId: "nouva", path: "artifacts/kopi senja/index.html" });
    expect(artifactOfPage(pagePath({ kind: "mission", id: "msn_1" }))).toBeNull();
    expect(artifactOfPage("/artifacts/nouva")).toBeNull();
  });
});
