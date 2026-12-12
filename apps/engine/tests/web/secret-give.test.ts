/**
 * A stored secret given to an agent's commands and taken from them (`settings.giveSecret`, `takeSecret`,
 * `routes/secret-give.ts`). An agent could not do it for itself: its pack is not its own to write, and neither the
 * dashboard nor the command line had a way, so an orchestrator that needed a key already in the store asked its
 * person, in a paragraph, to press a menu that did not exist.
 *
 * Each case is a way it would go wrong: a binding written for no value, for nobody, or for a "command" that is a
 * shell line; a narrowed binding widened by mistake; an answer that reads a value back; somebody who is no admin.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { parseToml, removePath } from "@nouride/runtime";
import { SecretStore } from "@nouride/secrets";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { giveSecret, secretInventory, takeSecret } from "@/modules/config/settings/secrets.ts";
import type { PackSecrets, SettingsDeps } from "@/modules/config/settings/types.ts";
import { registerSecretRoutes } from "@/modules/web/control/routes/secrets.ts";

const KEY = "q3m4XK8pX0n0m2gYk1y1Yd8rS2c0Hc3o0W0J8n5s7Vw=";
const VALUE = "sk-nou-made-up-value-4471";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "secret-give-"));
});
afterEach(() => removePath(dir));

const bound = (path: string) => parseToml<{ security?: { exec_secrets?: Record<string, string[]> } }>(readFileSync(path, "utf8")).security?.exec_secrets ?? {};

/** Two agents' packs on disk, as the daemon reads them at each use, and a store holding one secret. */
async function install(role: "admin" | "operator" = "admin") {
  const secrets = await SecretStore.open(dir, { NOURIDE_ENCRYPTION_KEY: KEY });
  await secrets.set("nougate_nix", VALUE);
  const reloaded: string[] = [];
  const pathOf = (agent: string) => join(dir, `${agent}.toml`);
  writeFileSync(pathOf("nix"), '[agent]\nname = "Nix"\n\n[security.exec_secrets]\nnougate_nix = ["*"]\n');
  writeFileSync(pathOf("nouva"), '[agent]\nname = "Nouva"\n');
  const packs = (): PackSecrets[] =>
    ["nix", "nouva"].map((agentId) => ({ agentId, configPath: pathOf(agentId), reload: async () => void reloaded.push(agentId), secrets: Object.keys(bound(pathOf(agentId))), commands: bound(pathOf(agentId)), onCli: agentId === "nix" }));
  const audited: { action: string; actor?: string; details?: unknown }[] = [];
  const deps = { secrets, config: structuredClone(DEFAULT_CONFIG), audit: { record: (row: { action: string; actor?: string; details?: unknown }) => void audited.push(row) }, packs } as unknown as SettingsDeps;
  const control = new Hono<{ Variables: { principal: unknown } }>();
  control.use("*", async (c, next) => {
    c.set("principal", { kind: "user", actor: role, role, user: { username: "gading", displayName: "Gading" } });
    await next();
  });
  const settings = { giveSecret: (params: Parameters<typeof giveSecret>[1]) => giveSecret(deps, params), takeSecret: (params: Parameters<typeof takeSecret>[1]) => takeSecret(deps, params) };
  registerSecretRoutes(control as never, { ctx: { config: deps.config }, secrets, settings } as never);
  const ask = async (method: "POST" | "DELETE", path: string, body?: unknown) => {
    const res = await control.request(path, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const text = await res.text();
    return { status: res.status, text, body: JSON.parse(text) as Record<string, unknown> };
  };
  return { deps, pathOf, reloaded, audited, ask };
}

describe("a stored secret given to an agent's commands", () => {
  test("the commands named are handed it, the agent reloads, and the answer says whose it also is; never a value", async () => {
    const h = await install();
    const given = await h.ask("POST", "/secrets/nougate_nix/give", { agent: "nouva", commands: ["curl", " gh ", "curl"] });
    expect(given.status).toBe(200);
    expect(given.body).toEqual({ ok: true, name: "nougate_nix", agent: "nouva", commands: ["curl", "gh"], variable: "NOUGATE_NIX", reaches: "command", changed: true, others: ["nix"] });
    expect(bound(h.pathOf("nouva"))).toEqual({ nougate_nix: ["curl", "gh"] });
    // The other agent's binding is its own, untouched.
    expect(bound(h.pathOf("nix"))).toEqual({ nougate_nix: ["*"] });
    expect(h.reloaded).toEqual(["nouva"]);
    expect(h.audited).toEqual([{ action: "secret_given", actor: "gading", details: { name: "nougate_nix", agent: "nouva", commands: ["curl", "gh"] } }]);
    expect(given.text).not.toContain(VALUE);
    expect(JSON.stringify(h.audited)).not.toContain(VALUE);
  });

  test("the Secrets page's list says it at once: each agent it is given to, with the commands", async () => {
    const h = await install();
    await h.ask("POST", "/secrets/nougate_nix/give", { agent: "nouva", commands: ["curl"] });
    expect(secretInventory(h.deps).find((entry) => entry.name === "nougate_nix")?.givenTo).toEqual([
      { agent: "nix", commands: ["*"] },
      { agent: "nouva", commands: ["curl"] },
    ]);
    await h.ask("DELETE", "/secrets/nougate_nix/give?agent=nix");
    expect(secretInventory(h.deps).find((entry) => entry.name === "nougate_nix")?.givenTo).toEqual([{ agent: "nouva", commands: ["curl"] }]);
  });

  test("no command named is every command; said again as it stands, nothing is written and nothing reloads", async () => {
    const h = await install();
    expect((await h.ask("POST", "/secrets/nougate_nix/give", { agent: "nouva" })).body).toMatchObject({ commands: ["*"], changed: true });
    expect(bound(h.pathOf("nouva"))).toEqual({ nougate_nix: ["*"] });
    const again = await h.ask("POST", "/secrets/nougate_nix/give", { agent: "nouva", commands: ["*"] });
    expect(again.body).toMatchObject({ commands: ["*"], changed: false });
    expect(h.reloaded).toEqual(["nouva"]);
    expect(h.audited).toHaveLength(1);
  });

  test("it says the binding whole: given to one command, one that was every command's is narrowed", async () => {
    const h = await install();
    // A coding CLI's own shell gets it when the CLI starts again: its next turn, said so.
    expect((await h.ask("POST", "/secrets/nougate_nix/give", { agent: "nix", commands: ["curl"] })).body).toMatchObject({ commands: ["curl"], reaches: "turn", changed: true, others: [] });
    expect(bound(h.pathOf("nix"))).toEqual({ nougate_nix: ["curl"] });
  });

  test("refused with nothing written: a secret that is not set, an agent that is not there, a command that is a shell line", async () => {
    const h = await install();
    const before = readFileSync(h.pathOf("nouva"), "utf8");
    const unset = await h.ask("POST", "/secrets/no_such_key/give", { agent: "nouva" });
    expect([unset.status, unset.body.error, unset.body.plain]).toEqual([400, '"no_such_key" is not saved: the person sends it in a chat and secret_save keeps it, or adds it on the Secrets page', "That secret is not set, so there is nothing to give. Add it first."]);
    const nobody = await h.ask("POST", "/secrets/nougate_nix/give", { agent: "rex" });
    expect([nobody.status, nobody.body.error]).toEqual([400, 'no agent "rex"']);
    for (const command of ["curl -s", "/usr/bin/curl", "curl;id", "$(id)", "-rf"]) {
      const bad = await h.ask("POST", "/secrets/nougate_nix/give", { agent: "nouva", commands: ["gh", command] });
      expect({ command, status: bad.status, plain: bad.body.plain }).toEqual({ command, status: 400, plain: "A command is the program's own name, such as curl: no spaces, and nothing after it." });
    }
    // A shell or an interpreter runs whatever it is handed: every command by another name, said so, never taken as narrow.
    for (const command of ["bash", "python3", "env"]) {
      const wide = await h.ask("POST", "/secrets/nougate_nix/give", { agent: "nouva", commands: ["curl", command] });
      expect({ command, status: wide.status, plain: wide.body.plain }).toEqual({ command, status: 400, plain: "That program runs whatever it is given, so it is the same as every command. Choose every command, or name the program that needs it." });
    }
    expect((await h.ask("POST", "/secrets/nougate_nix/give", { commands: ["curl"] })).status).toBe(400);
    expect((await h.ask("POST", "/secrets/nougate_nix/give", { agent: "nouva", commands: "curl" })).status).toBe(400);
    expect(readFileSync(h.pathOf("nouva"), "utf8")).toBe(before);
    expect(h.reloaded).toEqual([]);
    expect(h.audited).toEqual([]);
  });

  test("taken: the agent's pack names it no more and it reloads; one it was not handed is said so, with nothing written", async () => {
    const h = await install();
    const taken = await h.ask("DELETE", "/secrets/nougate_nix/give?agent=nix");
    expect([taken.status, taken.body]).toEqual([200, { ok: true, taken: true }]);
    expect(bound(h.pathOf("nix"))).toEqual({});
    expect(h.reloaded).toEqual(["nix"]);
    expect(h.audited).toEqual([{ action: "secret_taken", actor: "gading", details: { name: "nougate_nix", agent: "nix" } }]);
    expect((await h.ask("DELETE", "/secrets/nougate_nix/give?agent=nouva")).body).toEqual({ ok: true, taken: false });
    expect((await h.ask("DELETE", "/secrets/nougate_nix/give?agent=rex")).status).toBe(400);
    expect((await h.ask("DELETE", "/secrets/nougate_nix/give")).status).toBe(400);
    expect(h.audited).toHaveLength(1);
  });

  test("an admin's: an operator's account gives and takes nothing", async () => {
    const h = await install("operator");
    expect((await h.ask("POST", "/secrets/nougate_nix/give", { agent: "nouva" })).status).toBe(403);
    expect((await h.ask("DELETE", "/secrets/nougate_nix/give?agent=nix")).status).toBe(403);
    expect(bound(h.pathOf("nouva"))).toEqual({});
    expect(bound(h.pathOf("nix"))).toEqual({ nougate_nix: ["*"] });
  });
});
