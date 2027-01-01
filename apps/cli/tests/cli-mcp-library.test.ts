/**
 * `nouride mcp` over the library (0.7.19): `add` saves to the library and switches it on for each `--agent`; `enable`
 * and `disable` are one agent's switch, carrying its own credential when one is given; `rm` takes a server out of the
 * library, or with `--agent` only switches it off there.
 */

import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { dispatchedArgv, type Client } from "@nouride/cli-kit";
import { mcp } from "../src/commands/mcp.ts";
import { refuseUnread } from "../src/grammar.ts";

interface Sent {
  method: string;
  path: string;
  body?: unknown;
}

function recording(answer: Record<string, unknown> = {}): { client: Client; sent: Sent[] } {
  const sent: Sent[] = [];
  const ack = { ok: true, restartRequired: false, ...answer };
  const client = {
    baseUrl: "http://127.0.0.1:9",
    post: async (path: string, body: unknown) => (sent.push({ method: "POST", path, body }), ack),
    put: async (path: string, body: unknown) => (sent.push({ method: "PUT", path, body }), ack),
    del: async (path: string) => (sent.push({ method: "DELETE", path }), ack),
    get: async () => ({ servers: [] }),
  } as unknown as Client;
  return { client, sent };
}

let printed: string[] = [];
let log: ReturnType<typeof spyOn>;
beforeEach(() => {
  printed = [];
  log = spyOn(console, "log").mockImplementation((line: unknown) => void printed.push(String(line)));
});
afterEach(() => log.mockRestore());

describe("nouride mcp add", () => {
  test("keeps each --arg as it was written, one that looks like a flag of this command among them", async () => {
    const given = ["--port=3000", "--port", "3000", "--json", "--sse", "--env", "A=b", "--per-agent"];
    const typed = ["mcp", "add", "--name", "db", "--command", "server", ...given.flatMap((one) => ["--arg", one])];
    const [command, ...args] = dispatchedArgv(typed).argv;
    refuseUnread(command!, args, null);
    const { client, sent } = recording();
    await mcp(client, args);
    expect(sent[0]!.body).toEqual({ name: "db", transport: "stdio", command: "server", args: given });
    expect(dispatchedArgv(typed).json).toBe(false);
  });

  test("into the library, switched on for each --agent", async () => {
    const { client, sent } = recording();
    await mcp(client, ["add", "--name", "files", "--command", "mcp-files", "--agent", "nouva", "--agent", "nox", "--per-agent"]);
    expect(sent).toEqual([{ method: "POST", path: "/mcp/library", body: { name: "files", transport: "stdio", command: "mcp-files", perAgent: true, enable: ["nouva", "nox"] } }]);
  });

  test("a change to a server agents already use says it is on for them, not how to switch it on", async () => {
    const { client } = recording({ on: ["nouva"] });
    await mcp(client, ["add", "--name", "files", "--command", "mcp-files", "--arg", "-v"]);
    expect(printed.join("\n")).toContain("on for nouva");
    expect(printed.join("\n")).not.toContain("switch it on");
  });

  test("without --agent it is in the library and on for nobody — and says how to switch it on", async () => {
    const { client, sent } = recording();
    await mcp(client, ["add", "--name", "notion", "--url", "https://mcp.notion.com/mcp"]);
    expect(sent[0]!.body).not.toHaveProperty("enable");
    expect(printed.join("\n")).toContain("nouride mcp enable notion --agent <id>");
  });
});

describe("nouride mcp add --from", () => {
  const draft = { name: "gh", source: "registry", runsVia: "remote", transport: "streamable-http", url: "https://mcp.example.com/mcp", notes: [] };
  const catalog = (sent: Sent[]) => ({ ...recording().client, get: async () => ({ result: { draft } }), post: async (path: string, body: unknown) => (sent.push({ method: "POST", path, body }), { ok: true, restartRequired: false }) }) as unknown as Client;

  test("takes --token and --per-agent with it", async () => {
    const sent: Sent[] = [];
    await mcp(catalog(sent), ["add", "--from", "gh", "--token", "t0k", "--per-agent"]);
    expect(sent[0]!.body).toMatchObject({ name: "gh", token: "t0k", perAgent: true });
  });

  test("refuses what the entry already says, by name, and adds nothing", async () => {
    const exit = spyOn(process, "exit").mockImplementation((() => {
      throw new Error("exit");
    }) as never);
    const errors: string[] = [];
    const err = spyOn(console, "error").mockImplementation((line: unknown) => void errors.push(String(line)));
    const sent: Sent[] = [];
    try {
      await expect(mcp(catalog(sent), ["add", "--from", "gh", "--header", "X-Key", "--cwd", "/tmp", "--arg", "-v", "--sse"])).rejects.toThrow();
    } finally {
      exit.mockRestore();
      err.mockRestore();
    }
    expect([...errors, ...printed].join("\n")).toContain("leave out --header, --cwd, --arg, --sse");
    expect(sent).toEqual([]);
  });
});

describe("nouride mcp enable / disable", () => {
  test("one agent's switch — with the library's credential unless it is given its own", async () => {
    const { client, sent } = recording();
    await mcp(client, ["enable", "gh", "--agent", "nox"]);
    await mcp(client, ["enable", "gh", "--agent", "nox", "--env-secret", "GITHUB_TOKEN=gh_nox"]);
    await mcp(client, ["enable", "notion", "--agent", "nox", "--own-login"]);
    await mcp(client, ["enable", "gh", "--agent", "nox", "--library-credential"]);
    await mcp(client, ["disable", "gh", "--agent", "nox"]);
    expect(sent.map((entry) => [entry.method, entry.path, entry.body])).toEqual([
      ["PUT", "/agents/nox/mcp/gh", { on: true }],
      ["PUT", "/agents/nox/mcp/gh", { on: true, credential: { envSecrets: { GITHUB_TOKEN: { secret: "gh_nox" } } } }],
      ["PUT", "/agents/nox/mcp/notion", { on: true, credential: { login: true } }],
      ["PUT", "/agents/nox/mcp/gh", { on: true, credential: "library" }],
      ["PUT", "/agents/nox/mcp/gh", { on: false }],
    ]);
    expect(printed.join("\n")).toContain("nouride mcp login --server notion --agent nox");
  });

  test("without --agent is a usage error, exit 2, and nothing is sent", async () => {
    const { client, sent } = recording();
    const exit = spyOn(process, "exit").mockImplementation(((code?: number) => {
      throw new Error(`exit ${code}`);
    }) as never);
    const error = spyOn(console, "error").mockImplementation(() => {});
    try {
      await expect(mcp(client, ["enable", "gh"])).rejects.toThrow("exit 2");
    } finally {
      exit.mockRestore();
      error.mockRestore();
    }
    expect(sent).toEqual([]);
  });
});

describe("nouride mcp rm", () => {
  test("out of the library and every agent — or with --agent, only off for that one", async () => {
    const { client, sent } = recording();
    await mcp(client, ["rm", "gh", "--agent", "nox"]);
    await mcp(client, ["rm", "gh"]);
    expect(sent).toEqual([
      { method: "PUT", path: "/agents/nox/mcp/gh", body: { on: false } },
      { method: "DELETE", path: "/mcp/library/gh" },
    ]);
  });
});

describe("nouride mcp tools", () => {
  /** A client whose GETs answer per path: the server's tools for an agent, and the rest as `answers` says. */
  function serving(answers: Record<string, unknown>) {
    const { client, sent } = recording();
    const reads = client as unknown as { get: unknown; softGet: unknown };
    reads.get = async (path: string) => answers[path] ?? { servers: [] };
    reads.softGet = async (path: string) => {
      if (!(path in answers)) throw new Error("409");
      return answers[path];
    };
    return { client, sent };
  }
  const TOOLS = {
    all: true,
    tools: [
      { name: "notion-search", description: "Search", bytes: 2048, whole: true, on: true },
      { name: "notion-fetch", description: "Fetch", bytes: 1024, whole: false, on: true },
    ],
  };

  test("--only gives the agent just those, --all every one again — checked against what the server offers", async () => {
    const { client, sent } = serving({ "/agents/nox/mcp/notion/tools": TOOLS });
    await mcp(client, ["tools", "notion", "--agent", "nox", "--only", "notion-search, notion-fetch"]);
    await mcp(client, ["tools", "notion", "--agent", "nox", "--all"]);
    expect(sent).toEqual([
      { method: "PUT", path: "/agents/nox/mcp/notion", body: { tools: ["notion-search", "notion-fetch"] } },
      { method: "PUT", path: "/agents/nox/mcp/notion", body: { tools: null } },
    ]);
  });

  test("a name the server does not offer is refused before anything is written", async () => {
    const { client, sent } = serving({ "/agents/nox/mcp/notion/tools": TOOLS });
    const exit = spyOn(process, "exit").mockImplementation(((code?: number) => {
      throw new Error(`exit ${code}`);
    }) as never);
    const error = spyOn(console, "error").mockImplementation(() => {});
    try {
      await expect(mcp(client, ["tools", "notion", "--agent", "nox", "--only", "notion-serch"])).rejects.toThrow("exit 1");
    } finally {
      exit.mockRestore();
      error.mockRestore();
    }
    expect(sent).toEqual([]);
  });

  test("with neither, lists the server's tools with their size, saying what is sent whole and what is behind use_tool", async () => {
    const { client } = serving({ "/agents/nox/mcp/notion/tools": TOOLS });
    await mcp(client, ["tools", "notion", "--agent", "nox"]);
    const out = printed.join("\n");
    expect(out).toContain("notion-search");
    expect(out).toContain("2KB");
    expect(out).toContain("all tools · 1 sent whole, 2KB per request · 1 behind `use_tool`, 1KB of schema");
    expect(out).not.toContain("3KB");
  });

  test("with none sent whole, says no size per request", async () => {
    const tools = { all: true, tools: TOOLS.tools.map((tool) => ({ ...tool, whole: false })) };
    const { client } = serving({ "/agents/nox/mcp/notion/tools": tools });
    await mcp(client, ["tools", "notion", "--agent", "nox"]);
    const out = printed.join("\n");
    expect(out).toContain("2 behind `use_tool`, 3KB of schema");
    expect(out).not.toContain("per request");
  });
});

describe("nouride mcp (the listing)", () => {
  const listed = (live: Record<string, unknown>[]): Client =>
    ({
      get: async (path: string) =>
        path === "/mcp/library"
          ? { servers: [{ name: "notion", transport: "streamable-http", url: "https://mcp.notion.com/mcp", agents: [{ id: "nox", on: true, own: false }] }] }
          : { servers: live },
      softGet: async () => ({ orchestrator: null }),
    }) as unknown as Client;

  test("a server's tools behind use_tool are said as behind it, with no size per request", async () => {
    await mcp(listed([{ agentId: "nox", server: "notion", connected: true, tools: 5, schemaBytes: 250_000 }]), []);
    const line = printed.find((entry) => entry.includes("nox"))!;
    expect(line).toContain("5 tools · 5 behind `use_tool`");
    expect(line).not.toContain("per request");
    expect(line).not.toContain("large");
  });

  test("tools sent whole are said with their size per request, beside the ones behind use_tool, and a large mark past 16KB", async () => {
    await mcp(listed([{ agentId: "nox", server: "notion", connected: true, tools: 5, schemaBytes: 250_000, wholeTools: 2, wholeBytes: 20_000 }]), []);
    const line = printed.find((entry) => entry.includes("nox"))!;
    expect(line).toContain("2 sent whole, 20KB per request · 3 behind `use_tool`");
    await mcp(listed([{ agentId: "one", server: "notion", connected: true, tools: 1, schemaBytes: 900 }, { agentId: "nox", server: "notion", connected: true, tools: 1, toolsTotal: 1, schemaBytes: 900 }]), []);
    expect(printed.at(-2)).toContain("· 1 of 1 tool · 1 behind `use_tool`");
    expect(line).toContain("large, see nouride doctor");
  });

  test("puts the orchestrator first in a server's agents, as the dashboard does", async () => {
    const library = { servers: [{ name: "notion", transport: "streamable-http", url: "https://mcp.notion.com/mcp", agents: [{ id: "alpha", on: true, own: false }, { id: "nouva", on: true, own: false }] }] };
    const client = {
      get: async (path: string) => (path === "/mcp/library" ? library : { servers: [] }),
      softGet: async () => ({ orchestrator: "nouva" }),
    } as unknown as Client;
    await mcp(client, []);
    const agents = printed.filter((line) => /alpha|nouva/.test(line));
    expect(agents[0]).toContain("nouva");
    expect(agents[1]).toContain("alpha");
  });
});

describe("an http server's headers (issue #43)", () => {
  test("`--header name=value` repeats, `=secret:<name>` names a stored secret, and a bare name is still where the token goes", async () => {
    const { client, sent } = recording();
    await mcp(client, ["add", "--name", "crm", "--url", "https://crm.example/mcp", "--header", "authorization=secret:crm_token", "--header", "x-client-version=2", "--header", "x-app-tenant=acme"]);
    expect(sent[0]!.body).toMatchObject({ headers: { "x-client-version": "2", "x-app-tenant": "acme" }, headerSecrets: { authorization: "crm_token" } });
    expect(sent[0]!.body).not.toHaveProperty("authHeader");
    const legacy = recording();
    await mcp(legacy.client, ["add", "--name", "crm", "--url", "https://crm.example/mcp", "--header", "X-Api-Key", "--token", "t"]);
    expect(legacy.sent[0]!.body).toMatchObject({ authHeader: "X-Api-Key", token: "t" });
    expect(legacy.sent[0]!.body).not.toHaveProperty("headers");
  });

  test("`mcp header add|rm` changes one header, of the library's server or, with --agent, of one agent's switch", async () => {
    const { client, sent } = recording();
    await mcp(client, ["header", "add", "crm", "x-app-tenant=acme"]);
    await mcp(client, ["header", "add", "crm", "x-app-key=secret:nox_key", "--agent", "nox"]);
    await mcp(client, ["header", "rm", "crm", "x-app-tenant"]);
    expect(sent).toEqual([
      { method: "PUT", path: "/mcp/library/crm/headers/x-app-tenant", body: { value: "acme" } },
      { method: "PUT", path: "/mcp/library/crm/headers/x-app-key?agent=nox", body: { secret: "nox_key" } },
      { method: "DELETE", path: "/mcp/library/crm/headers/x-app-tenant" },
    ]);
  });
});

