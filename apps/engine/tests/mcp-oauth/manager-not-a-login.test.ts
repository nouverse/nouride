/**
 * Issue #43: a server with no credential that answered 401 was "needs login: nouride mcp login --server <name>",
 * whatever the 401 was — a key or a header the config did not produce included, where `mcp login` does not apply and
 * the server's own code (`sender_required`) was hidden. Only a 401 with a Bearer challenge, an OAuth server's, waits
 * for a login now; any other failure is said in `status()` with what the server answered or what is missing.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { serveHttp, type HttpServer } from "@nouride/runtime";
import type { McpServerConfig } from "@nouride/shared";
import { McpManager } from "@/modules/tools/mcp.ts";
import { fakeAgent } from "../helpers.ts";
import { loginBench, type LoginBench } from "./fixture.ts";

const benches: LoginBench[] = [];
const managers: McpManager[] = [];
const servers: HttpServer[] = [];
afterEach(async () => {
  await Promise.all(managers.splice(0).map((manager) => manager.close()));
  await Promise.all(benches.splice(0).map((bench) => bench.close()));
  await Promise.all(servers.splice(0).map((server) => server.stop(true)));
});

/** A server that refuses every request with 401, its own code in the body, and `challenge` when given. */
function refusing(challenge?: string): string {
  const server = serveHttp({
    port: 0,
    hostname: "127.0.0.1",
    fetch: () => Response.json({ error: "sender_required" }, { status: 401, headers: challenge ? { "www-authenticate": challenge } : {} }),
  });
  servers.push(server);
  return `http://127.0.0.1:${server.port}/mcp`;
}

async function statusOf(config: McpServerConfig, secrets: Record<string, string> = {}) {
  const b = await loginBench();
  benches.push(b);
  const manager = new McpManager({
    connectWaitMs: 10_000,
    timeoutMs: 5_000,
    logins: b.logins,
    secrets: {
      require: (name: string, usedBy: string) => {
        const value = secrets[name];
        if (value === undefined) throw new Error(`${usedBy} needs the secret "${name}", which is not set`);
        return value;
      },
    } as never,
  });
  managers.push(manager);
  await manager.connectAgent(fakeAgent({ config: { id: "nouva", mcpServers: [config] } as never }));
  return { status: manager.status(), waiting: b.logins.waiting() };
}

/** The bench's library server, so a login it waits for is seen through `waiting()`. */
const crm = (url: string): McpServerConfig => ({ name: "fake", transport: "streamable-http", url });

describe("a 401 that is not an OAuth server asking for a login", () => {
  test("no challenge: the server's own answer, with its code, and no login waits", async () => {
    const { status, waiting } = await statusOf(crm(refusing()));
    expect(waiting).toEqual([]);
    expect(status).toEqual([{ agentId: "nouva", server: "fake", connected: false, tools: 0, schemaBytes: 0, error: expect.stringContaining("HTTP 401 (the server rejected the credential): sender_required") }]);
  });

  test("a header secret the server refuses: its answer, not a login (the server has a key of its own)", async () => {
    const { status, waiting } = await statusOf({ ...crm(refusing('Bearer realm="crm"')), headerSecrets: { authorization: "crm_token" } }, { crm_token: "Bearer wrong" });
    expect(waiting).toEqual([]);
    expect(status[0]).toMatchObject({ connected: false, error: expect.stringContaining("sender_required") });
    expect(status[0]).not.toHaveProperty("needsLogin");
  });

  test("a secret not in the store, or a key header with no key: what is missing, named", async () => {
    const unset = await statusOf({ ...crm(refusing()), headerSecrets: { "x-app-key": "crm_key" } });
    expect(unset.status[0]).toMatchObject({ connected: false, error: expect.stringContaining('header x-app-key needs the secret "crm_key", which is not set') });
    const keyless = await statusOf({ ...crm(refusing()), authHeader: "x-api-key" });
    expect(keyless.status[0]).toMatchObject({ connected: false, error: expect.stringContaining('auth_header "x-api-key" names where its key is sent, and no key is stored for it') });
    expect(keyless.waiting).toEqual([]);
  });
});

describe("a 401 with a Bearer challenge, from a server with no credential", () => {
  test("waits for a login, as before, with no error beside it", async () => {
    const { status, waiting } = await statusOf(crm(refusing('Bearer resource_metadata="http://127.0.0.1:9/.well-known/oauth-protected-resource"')));
    expect(waiting).toEqual([{ agentId: "nouva", server: "fake" }]);
    expect(status).toEqual([{ agentId: "nouva", server: "fake", connected: false, tools: 0, schemaBytes: 0, needsLogin: true }]);
  });
});
