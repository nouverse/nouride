/**
 * A file of credentials imported into the secret store (`routes/secret-import.ts`, `secret-import.ts`): a `.env` as one
 * secret a key, a key file as one whole. Names only reach a person: no value, its length or a piece of one in any
 * answer, in the audit or in the daemon's log. A name the store has is replaced only on Replace. A file changed
 * between the read and the import is refused. An admin's; an agent is refused before anyone is asked.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import type { ToolContext } from "@nouride/shared";
import { removePath } from "@nouride/runtime";
import { SecretStore } from "@nouride/secrets";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { importSecrets } from "@/modules/config/settings/secrets.ts";
import type { SettingsDeps } from "@/modules/config/settings/types.ts";
import { createExecTool } from "@/modules/tools/builtins/exec.ts";
import { createNourideCliTool } from "@/modules/tools/builtins/nouride-cli.ts";
import { readImport, secretNameOf } from "@/modules/web/control/secret-import.ts";
import { registerSecretRoutes } from "@/modules/web/control/routes/secrets.ts";

const KEY = "q3m4XK8pX0n0m2gYk1y1Yd8rS2c0Hc3o0W0J8n5s7Vw=";
/** Five keys: an `export`, a comment and a blank line around them, single- and double-quoted values, a trailing comment. */
const ENV = [
  "# the project's keys",
  "",
  "export API_TOKEN=tok-alpha-91f3",
  "SINGLE='single quoted # not a comment'",
  'DOUBLE="double \\"quoted\\"\\nsecond line"',
  "PLAIN=plain-value-55 # a trailing comment",
  "DATABASE_URL=postgres://user:pw-77@db/app",
].join("\n");
const VALUES = ["tok-alpha-91f3", "single quoted # not a comment", 'double "quoted"\nsecond line', "plain-value-55", "postgres://user:pw-77@db/app"];
const PIECES = ["tok-alpha", "91f3", "single quoted", "not a comment", "second line", "plain-value", "pw-77"];
/** A made-up key in PEM's shape, a line of it ending `==` as base64 does: never a real one. */
const PEM = ["-----BEGIN PRIVATE KEY-----", "MIIEvQIBADANBgkqhkiG9w0BAQEFAASC", "k3Jx0b7Q9pZr1cW2Yv4uT8nLm5sA0e/x", "QwErTyUiOpAsDfGhJkLzXcVbNm==", "-----END PRIVATE KEY-----"];
const b64 = (text: string) => btoa(Array.from(new TextEncoder().encode(text), (byte) => String.fromCharCode(byte)).join(""));

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "secret-import-"));
});
afterEach(() => removePath(dir));

async function app(role: "admin" | "operator" | "token" = "admin") {
  const secrets = await SecretStore.open(dir, { NOURIDE_ENCRYPTION_KEY: KEY });
  const audited: { action: string; actor?: string; details?: unknown }[] = [];
  const config = structuredClone(DEFAULT_CONFIG);
  const deps = { secrets, config, audit: { record: (row: { action: string; actor?: string; details?: unknown }) => void audited.push(row) }, packs: () => [] } as unknown as SettingsDeps;
  const control = new Hono<{ Variables: { principal: unknown } }>();
  control.use("*", async (c, next) => {
    c.set("principal", role === "token" ? { kind: "token", actor: "cli", role: "admin" } : { kind: "user", actor: role, role, user: { username: "gading", displayName: "Gading" } });
    await next();
  });
  registerSecretRoutes(control as never, { ctx: { config }, secrets, settings: { importSecrets: (params: Parameters<typeof importSecrets>[1]) => importSecrets(deps, params) } } as never);
  /** Every answer's text, every log line written while asking: where a value must never be. */
  const said: string[] = [];
  const post = async (path: string, body: unknown) => {
    const write = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: string | Uint8Array) => (said.push(String(chunk)), true)) as typeof process.stdout.write;
    try {
      const res = await control.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const text = await res.text();
      said.push(text);
      return { status: res.status, body: JSON.parse(text) as Record<string, unknown> };
    } finally {
      process.stdout.write = write;
    }
  };
  return { secrets, audited, said, post };
}

describe("a .env, read and imported", () => {
  test("five keys make five names, with their lines; then four kept are stored with where they came from, and no value is anywhere", async () => {
    const { secrets, audited, said, post } = await app();
    const read = await post("/secrets/import/read", { fileName: ".env", content: b64(ENV) });
    expect(read.status).toBe(200);
    expect(read.body).toEqual({
      kind: "env",
      items: [
        { key: "API_TOKEN", line: 3, name: "api_token", exists: false },
        { key: "SINGLE", line: 4, name: "single", exists: false },
        { key: "DOUBLE", line: 5, name: "double", exists: false },
        { key: "PLAIN", line: 6, name: "plain", exists: false },
        { key: "DATABASE_URL", line: 7, name: "database_url", exists: false },
      ],
      refused: [],
      notes: [],
    });
    const keys = ["API_TOKEN", "SINGLE", "DOUBLE", "PLAIN", "DATABASE_URL"];
    // DATABASE_URL left out on purpose: its value must not land anywhere either.
    const keep = keys.slice(0, 4).map((key) => ({ key, name: `app_${key.toLowerCase()}` }));
    const done = await post("/secrets/import", { fileName: "/home/me/project/.env", content: b64(ENV), keys, keep });
    expect(done.body).toMatchObject({ ok: true, imported: ["app_api_token", "app_single", "app_double", "app_plain"], replaced: [], skipped: [] });
    expect(VALUES.slice(0, 4).map((_, at) => secrets.resolve(keep[at]!.name))).toEqual(VALUES.slice(0, 4));
    expect(secrets.has("app_database_url")).toBe(false);
    const fields = secrets.describe("app_api_token")!.fields;
    expect(fields.source).toBe("imported from .env");
    expect(fields.imported).toMatch(/^\d{4}-\d{2}-\d{2} by Gading$/);
    expect(audited).toEqual([{ action: "secret_imported", actor: "Gading", details: { names: ["app_api_token", "app_single", "app_double", "app_plain"], source: ".env", replaced: [] } }]);
    // No value, no piece of one, no length of one, in an answer, the audit or a log line.
    const everywhere = [...said, JSON.stringify(audited)].join("\n");
    for (const piece of [...VALUES, ...PIECES]) expect({ piece, found: everywhere.includes(piece) }).toEqual({ piece, found: false });
    expect(everywhere).not.toMatch(/"(chars|length)":\s*\d/);
  });

  test("refused lines are named by their number and why, never what they held; the rest is read", () => {
    const read = readImport(".env", new TextEncoder().encode(["GOOD=fine-1", 'SHUT="closed" and more', "not a line at all", "1BAD=x", "EMPTY=", "LAST=${OTHER}", "GOOD=fine-2"].join("\n")));
    if ("notRead" in read) throw new Error(read.notRead);
    expect(read.items.map((item) => [item.key, item.line])).toEqual([["GOOD", 7], ["LAST", 6]]);
    expect(read.refused).toEqual([
      { line: 2, why: "something after the closing quote" },
      { line: 3, why: "not KEY=VALUE" },
      { line: 4, why: "a key that is not a variable's name" },
      { line: 5, why: "an empty value (the store keeps none)" },
    ]);
    expect(read.notes).toEqual(["A value with ${...} in it is kept as written, not expanded.", "GOOD is given more than once: the last one is kept."]);
    expect(read.values.get("good")).toBe("fine-2");
    expect(JSON.stringify(read.refused)).not.toContain("and more");
  });

  test("a quoted value over several lines, a PEM key, is one secret with its line breaks, and the keys after it read as before", async () => {
    // Refused before: a `.env` holding a key whole could not be imported at all.
    const { secrets, said, post } = await app();
    const text = ["API_TOKEN=tok-alpha-91f3", `SIGNING_KEY="${PEM.join("\n")}"`, `OTHER_KEY='${PEM.join("\r\n")}' # the second`, "PLAIN=plain-value-55"].join("\r\n");
    const read = await post("/secrets/import/read", { fileName: ".env", content: b64(text) });
    expect(read.body).toEqual({
      kind: "env",
      items: [
        { key: "API_TOKEN", line: 1, name: "api_token", exists: false },
        { key: "SIGNING_KEY", line: 2, name: "signing_key", exists: false },
        { key: "OTHER_KEY", line: 7, name: "other_key", exists: false },
        { key: "PLAIN", line: 12, name: "plain", exists: false },
      ],
      refused: [],
      notes: [],
    });
    const keys = ["API_TOKEN", "SIGNING_KEY", "OTHER_KEY", "PLAIN"];
    const done = await post("/secrets/import", { fileName: ".env", content: b64(text), keys, keep: keys.map((key) => ({ key, name: key.toLowerCase() })) });
    expect(done.body).toMatchObject({ ok: true, imported: ["api_token", "signing_key", "other_key", "plain"] });
    // Byte for byte, its line breaks a newline each, a file written with CRLF as one written with LF.
    expect([secrets.resolve("signing_key"), secrets.resolve("other_key")]).toEqual([PEM.join("\n"), PEM.join("\n")]);
    expect([secrets.resolve("api_token"), secrets.resolve("plain")]).toEqual(["tok-alpha-91f3", "plain-value-55"]);
    const everywhere = said.join("\n");
    for (const piece of PEM.slice(1, -1)) expect({ piece, found: everywhere.includes(piece) }).toEqual({ piece, found: false });
  });

  test("a quote never closed refuses the rest of the file from its line, and no line of the key becomes a name", () => {
    // `QwErTy...==` reads as KEY=VALUE: a key's line made a secret's name, shown to a person, had the rest been read.
    const read = readImport(".env", new TextEncoder().encode(["BEFORE=fine-1", `SIGNING_KEY="${PEM.join("\n")}`, "AFTER=fine-2"].join("\n")));
    if ("notRead" in read) throw new Error(read.notRead);
    expect(read.items.map((item) => [item.key, item.line])).toEqual([["BEFORE", 1]]);
    expect(read.refused).toEqual([{ line: 2, why: "a quoted value whose quote is never closed: nothing after it is read" }]);
    expect([...read.values.keys()]).toEqual(["before"]);
  });

  test("a name the store has: replaced only on Replace, kept on Skip and on no answer", async () => {
    const { secrets, post } = await app();
    await secrets.set("api_token", "the-old-one");
    await secrets.set("plain", "the-old-plain");
    await secrets.set("double", "the-old-double");
    const read = await post("/secrets/import/read", { fileName: ".env", content: b64(ENV) });
    expect((read.body.items as { name: string; exists: boolean }[]).filter((item) => item.exists).map((item) => item.name)).toEqual(["api_token", "double", "plain"]);
    const keys = ["API_TOKEN", "SINGLE", "DOUBLE", "PLAIN", "DATABASE_URL"];
    const done = await post("/secrets/import", { fileName: ".env", content: b64(ENV), keys, keep: [{ key: "API_TOKEN", name: "api_token", replace: true }, { key: "PLAIN", name: "plain", replace: false }, { key: "DOUBLE", name: "double" }, { key: "SINGLE", name: "single" }] });
    expect(done.body).toMatchObject({ imported: ["api_token", "single"], replaced: ["api_token"], skipped: ["plain", "double"] });
    // No answer keeps it, as Skip does.
    expect(secrets.resolve("double")).toBe("the-old-double");
    expect(secrets.resolve("api_token")).toBe("tok-alpha-91f3");
    expect(secrets.resolve("plain")).toBe("the-old-plain");
  });

  test("two keys given one name are refused by that name, nothing stored: it holds one value, and both were said to be imported", async () => {
    const { secrets, post } = await app();
    const keys = ["STAGING_TOKEN", "PROD_TOKEN"];
    const both = { fileName: ".env", content: b64("STAGING_TOKEN=first-value-1234\nPROD_TOKEN=second-value-5678\n"), keys };
    const refused = await post("/secrets/import", { ...both, keep: [{ key: "STAGING_TOKEN", name: "token" }, { key: "PROD_TOKEN", name: "token " }] });
    expect(refused).toMatchObject({ status: 400, body: { plain: "Two of them are named token, and a name holds one value. Give one another name, and import again." } });
    expect(secrets.has("token")).toBe(false);
    expect((await post("/secrets/import", { ...both, keep: [{ key: "STAGING_TOKEN", name: "staging" }, { key: "PROD_TOKEN", name: "token" }] })).status).toBe(200);
    expect([secrets.resolve("staging"), secrets.resolve("token")]).toEqual(["first-value-1234", "second-value-5678"]);
  });

  test("a file whose keys changed between the read and the import is refused, nothing stored", async () => {
    const { secrets, post } = await app();
    const done = await post("/secrets/import", { fileName: ".env", content: b64(`${ENV}\nNEW_ONE=x-1`), keys: ["API_TOKEN", "SINGLE", "DOUBLE", "PLAIN", "DATABASE_URL"], keep: [{ key: "API_TOKEN", name: "api_token" }] });
    expect(done.status).toBe(409);
    expect(secrets.has("api_token")).toBe(false);
  });
});

describe("a key file, and what is no file to import", () => {
  test("stored whole, byte for byte, under its name without the dot", async () => {
    const { secrets, post } = await app();
    const key = "-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAA\nline two\n-----END OPENSSH PRIVATE KEY-----\n";
    const read = await post("/secrets/import/read", { fileName: "id_rsa", content: b64(key) });
    expect(read.body).toEqual({ kind: "file", items: [{ key: "id_rsa", line: null, name: "id_rsa", exists: false }], refused: [], notes: [] });
    await post("/secrets/import", { fileName: "id_rsa", content: b64(key), keys: ["id_rsa"], keep: [{ key: "id_rsa", name: "deploy_key" }] });
    expect(secrets.resolve("deploy_key")).toBe(key);
    expect(secretNameOf(".npmrc")).toBe("npmrc");
    expect(secretNameOf("deploy.pem", "ops_")).toBe("ops_deploy_pem");
  });

  test("a .p12, a template, a file of no credentials and one that is not text are refused, in a person's words", async () => {
    const { post } = await app();
    const refused = async (fileName: string, content: string) => ((await post("/secrets/import/read", { fileName, content })).body as { reason?: string; plain?: string });
    expect(await refused("cert.p12", b64("x"))).toMatchObject({ reason: "key-store" });
    expect(await refused(".env.example", b64("A=1"))).toMatchObject({ reason: "template" });
    expect(await refused("notes.md", b64("A=1"))).toMatchObject({ reason: "not-credentials" });
    expect(await refused("server.pem", btoa("ÿþ\u0000"))).toMatchObject({ reason: "not-text" });
  });

  test("nothing is written to a temp or data folder along the way", async () => {
    const { post } = await app();
    // A temp folder of this request's own. The machine's is every process's: counted before and after, the count
    // moved with whatever else made or removed a file there meanwhile, and the test failed for it.
    const temp = mkdtempSync(join(tmpdir(), "secret-import-temp-"));
    const machines = process.env.TMPDIR;
    const store = readdirSync(dir).sort();
    process.env.TMPDIR = temp;
    try {
      expect(tmpdir()).toBe(temp);
      await post("/secrets/import/read", { fileName: ".env", content: b64(ENV) });
      expect(readdirSync(temp)).toEqual([]);
    } finally {
      if (machines === undefined) delete process.env.TMPDIR;
      else process.env.TMPDIR = machines;
      rmSync(temp, { recursive: true, force: true });
    }
    expect(readdirSync(dir).sort()).toEqual(store);
  });
});

describe("who may", () => {
  test("not an operator, on either route", async () => {
    const { post } = await app("operator");
    expect((await post("/secrets/import/read", { fileName: ".env", content: b64(ENV) })).status).toBe(403);
    expect((await post("/secrets/import", { fileName: ".env", content: b64(ENV), keys: [], keep: [] })).status).toBe(403);
  });

  test("the command line's import says the operator made it, not its token", async () => {
    const { secrets, post } = await app("token");
    const keys = ["API_TOKEN", "SINGLE", "DOUBLE", "PLAIN", "DATABASE_URL"];
    expect((await post("/secrets/import", { fileName: ".env", content: b64(ENV), keys, keep: [{ key: "PLAIN", name: "plain" }] })).status).toBe(200);
    expect(secrets.describe("plain")!.fields.imported).toMatch(/^\d{4}-\d{2}-\d{2} by the operator$/);
  });

  test("not an agent: its `nouride` tool refuses `secret import` before anyone is asked", () => {
    const install = mkdtempSync(join(tmpdir(), "nouride-install-"));
    const binary = join(install, "nouride");
    writeFileSync(binary, '#!/bin/sh\necho "argv: $*"\n');
    chmodSync(binary, 0o755);
    const tool = createNourideCliTool({ exec: createExecTool({ timeoutMs: 15_000, maxOutputBytes: 200_000, blocked: [], policy: { blocked: [] } }), installDir: install, command: binary });
    const ctx = { agentId: "nouva", sessionId: "s", chatId: "c", gateway: "web", gatewayId: "web:dashboard", senderId: "dev", workspaceDir: install, workspaceRoots: [install], signal: new AbortController().signal } as ToolContext;
    for (const args of [["secret", "import", ".env"], ["secrets", "import", "--stdin", "--as", "env"], ["--json", "secret", "import", "id_rsa"]]) {
      expect({ args, gate: tool.gate!({ args }, ctx) }).toMatchObject({ args, gate: { action: "refuse", reason: "Importing secrets is a person's: the Secrets page, or `nouride secret import` in a terminal." } });
    }
    removePath(install);
  });
});
