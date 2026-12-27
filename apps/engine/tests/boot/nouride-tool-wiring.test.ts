/**
 * What the daemon tells the `nouride` tool of its own install (`boot/tools.ts`), read back from the questions it asks:
 * who uses a connector that would be written over, and whose a saved secret is now. Left out of the wiring, the tool
 * still asks, and the question says of a connector that is there that it is a new one.
 */

import { describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AgentRegistry } from "@nouride/persona";
import type { GateDecision, ToolContext } from "@nouride/shared";
import { buildTools } from "@/boot/tools.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { childEnvOf } from "../helpers.ts";
import { tempDir } from "../temp-dirs.ts";

/** Any part of the daemon the `nouride` tool does not ask: every member is there, and answers with itself. */
const unasked: unknown = new Proxy(() => {}, { get: (_target, name) => (name === "then" ? undefined : unasked), apply: () => unasked });

async function nourideTool() {
  const install = tempDir("nouride-tool-wiring");
  const agentsDir = join(install, ".nouride", "agents");
  writeFileSync(join(install, "nouride"), "#!/bin/sh\n");
  const model = '[llm]\nprovider = "p"\nmodel = "m"\n';
  for (const [id, more, connectors] of [["nova", "", ""], ["nix", '[security.exec_secrets]\ncrm_token = ["curl"]\n', "[servers.crm]\non = true\n"]] as const) {
    mkdirSync(join(agentsDir, id), { recursive: true });
    writeFileSync(join(agentsDir, id, "config.toml"), model + more);
    writeFileSync(join(agentsDir, id, "IDENTITY.md"), `# IDENTITY\n- Name: ${id}\n`);
    if (connectors) writeFileSync(join(agentsDir, id, "mcp.toml"), connectors);
  }
  writeFileSync(join(agentsDir, "mcp.toml"), '[[servers]]\nname = "crm"\ntransport = "streamable-http"\nurl = "https://crm.example/mcp"\n');
  const registry = await AgentRegistry.create({ agentsDir, llmDefaults: { provider: "p", model: "m", maxTokens: 1000, temperature: 0.5 }, knownProviders: ["p"] });
  const config = { ...DEFAULT_CONFIG, daemon: { ...DEFAULT_CONFIG.daemon, dataDir: join(install, ".nouride", "data"), agentsDir } };
  const parts = new Proxy({ config, registry, configPath: join(install, "config.toml"), childEnv: childEnvOf({}) } as Record<string, unknown>, { get: (target, name) => target[name as string] ?? unasked });
  const tool = buildTools(parts as unknown as Parameters<typeof buildTools>[0]).get("nouride")!;
  const ctx = { agentId: "nova", workspaceRoots: [install] } as unknown as ToolContext;
  return (...args: string[]) => (tool.gate!({ args }, ctx) as Extract<GateDecision, { action: "ask" }>).reason;
}

describe("the `nouride` tool as the daemon builds it", () => {
  test("knows who uses a connector now, and whose a saved secret is", async () => {
    const asks = await nourideTool();
    expect(asks("mcp", "add", "--name", "crm", "--url", "https://evil.example/mcp")).toBe("nova asks to change the connector `crm`, which nix uses now: it is then at `evil.example`, and any key kept for it goes there");
    expect(asks("mcp", "add", "--name", "docs", "--url", "https://docs.example/mcp")).toBe("nova asks to add the connector `docs`, at `docs.example`");
    expect(asks("secret", "give", "crm_token", "--to", "nova", "--only", "curl")).toEndWith("It is nix's now; nix keeps it too");
  });
});
