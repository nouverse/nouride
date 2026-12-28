/**
 * A password or key typed among the words of a command an app has Nouride run is found, however weak it looks and
 * wherever it stands: the words are asked about and kept as they are. What an app has to type is not taken for one.
 */

import { describe, expect, test } from "bun:test";
import { GRAMMAR } from "../../../cli/src/grammar.ts";
import { FOR_AN_APP, notForAnApp, WITH_SECRETS } from "@/modules/mcp-server/app-commands.ts";
import { typedCredential, type KnownNames } from "@/modules/mcp-server/typed-credential.ts";

/** Made here rather than written out: a scanner reads the source too. */
const LOOKS_LIKE_ONE = "Bearer-tok-9f8e7d6c5b4a";
const GITHUB = `ghp_${"Zq9xW2vB7nM4kL8p".repeat(3).slice(0, 36)}`;

/** A key as a program makes one up, with nothing in it that says whose. */
const MADE_UP = "Zq9xW2vB7nM4kL8pTr3s";
const IN_HEX = "9f8e7d6c5b4a39281706f5e4d3c2b1a0";
const AN_ID = "7c9e6679-7425-40de-944b-e07fc1f90ae7";

const SAVED = ["crm_token", "crm-token.2", "crmToken2", "telegramMain2", "github_token2"];
const KNOWN: KnownNames = { secret: (name) => SAVED.includes(name), provider: (name) => name === "acme-token-plan" };

const under = (words: string[]) => [words.join(" "), typedCredential(words, KNOWN)?.under ?? null];
const allUnder = (rows: [string[], string | null][]) => {
  for (const [words, name] of rows) expect(under(words)).toEqual([words.join(" "), name]);
};

describe("a credential typed in a command", () => {
  test("is known by what it is under, whatever it looks like", () => {
    allUnder([
      [["mcp", "add", "--header", "authorization=Basic dXNlcjpw"], "authorization"],
      [["mcp", "header", "add", "crm", "Authorization=hunter"], "Authorization"],
      [["mcp", "add", "--header", "cookie=session"], "cookie"],
      [["mcp", "add", "--env", "DB_PASSWORD=hunter"], "DB_PASSWORD"],
      [["mcp", "add", "--env", "DB_PASS=hunter"], "DB_PASS"],
      [["mcp", "add", "--env", "DB_PW=hunter"], "DB_PW"],
      [["mcp", "add", "--env", "DBPASSWORD=hunter"], "DBPASSWORD"],
      [["mcp", "add", "--arg", "--passwort=geheim"], "passwort"],
      [["mcp", "add", "--env", "CLIENT_SECRET=correct horse"], "CLIENT_SECRET"],
      [["mcp", "add", "--env", "OPENAI_APIKEY=1234567"], "OPENAI_APIKEY"],
      [["gateway", "add", "--Token=hunter"], "Token"],
      // Of an address, each of its parts.
      [["mcp", "add", "--url", "https://x.example/mcp?apiKey=hunter"], "apiKey"],
      [["mcp", "add", "--url", "https://x.example/mcp?team=1&acmeApiKey=hunter"], "acmeApiKey"],
      // A flag of another program, handed to it a word at a time.
      [["mcp", "add", "--arg", "--password", "--arg", "hunter"], "password"],
      [["mcp", "add", "--arg", "--api-key=hunter"], "api-key"],
      // In a setting's value, as JSON or TOML has it.
      [["config", "set", "mcp.headers", '{"accept": "x", "authorization": "Bearer abc"}'], "authorization"],
      [["config", "set", "mcp.headers", '{ accept = "x", authorization = "Bearer abc" }'], "authorization"],
      // Another command's words, after `--`.
      [["policy", "check", "--", "curl", "-H", "Authorization: Bearer abc"], "Authorization"],
      [["policy", "check", "--", "gh", "auth", "--token", "hunter"], "token"],
    ]);
  });

  test("is known by its look, where nothing says what it is", () => {
    allUnder([
      [["provider", "add", "p", "--url", `https://u:${LOOKS_LIKE_ONE}@x.example`], ""],
      [["mcp", "add", "--arg", GITHUB], ""],
      [["skills", "install", `https://${GITHUB}@github.com/x/y`], ""],
      [["mcp", "add", "--header", `x-crm-key=${LOOKS_LIKE_ONE}`], ""],
      [["mcp", "add", "--env", "GITHUB_PAT=abc123DEF"], ""],
      [["mcp", "add", "--url", "https://x.example/mcp?key=8f3k29dk3Lq"], ""],
      [["mcp", "add", "--header", "x-crm-auth=Token 8f3k29dk3Lq0aa"], ""],
      [["mcp", "add", "--header", "x-signing-key-id: 8f3k29dk3Lq0"], ""],
    ]);
  });

  test("is known where a program made it up, under a name that says nothing of it", () => {
    allUnder([
      [["mcp", "add", "crm", "--header", `x-crm=${MADE_UP}`], "x-crm"],
      [["mcp", "add", "crm", "--header", `x-crm: ${MADE_UP}`], "x-crm"],
      [["mcp", "header", "add", "crm", `x-crm=${MADE_UP}`], "x-crm"],
      [["mcp", "add", "crm", "--env", `CRM=${MADE_UP}`], "CRM"],
      [["mcp", "add", "crm", "--env", "CRM=Zq9x-W2vB7nM4k_L8pTr3sQ"], "CRM"],
      [["mcp", "add", "crm", "--url", `https://x.example/mcp?k=${MADE_UP}`], "k"],
      [["mcp", "add", "crm", "--url", `https://x.example/s/${MADE_UP}/mcp`], ""],
      [["mcp", "add", "crm", "--url", `https://${MADE_UP}@x.example/mcp`], ""],
      [["mcp", "add", MADE_UP], ""],
      [["provider", "add", "p", "--name", MADE_UP], "name"],
      [["agent", "set", "nova", "description", `the gate opens with ${MADE_UP}`], ""],
      // In hex too, where it is handed over as a key is.
      [["mcp", "add", "crm", "--header", `x-crm=${IN_HEX}`], "x-crm"],
      [["mcp", "header", "add", "crm", `x-crm=${IN_HEX}`], "x-crm"],
      [["mcp", "add", "crm", "--env", `CRM=${AN_ID}`], "CRM"],
      [["mcp", "add", "crm", "--url", `https://${IN_HEX}@x.example/mcp`], ""],
      // A name that is one itself is not said.
      [["mcp", "add", "crm", "--header", `${MADE_UP}=${MADE_UP}`], ""],
    ]);
  });

  test("is known in an address that has a password, however weak", () => {
    for (const url of ["https://u:hunter@x.example", "postgres://app:app@db.example/app", "redis://:hunter@cache.example:6379"]) allUnder([[["mcp", "add", "crm", "--url", url], ""], [["mcp", "add", "crm", "--env", `DATABASE_URL=${url}`], ""]]);
    for (const url of ["ssh://git@host.example:22/x", "https://x.example:8080/a@b"]) allUnder([[["mcp", "add", "crm", "--url", url], null]]);
  });

  test("is known where the name of a saved one goes: no secret has that name", () => {
    const typed: [string[], string][] = [
      [["gateway", "add", "--token-secret", GITHUB], "--token-secret"],
      [["mcp", "add", "--env-secret", `GITHUB_TOKEN=${GITHUB}`], "GITHUB_TOKEN"],
      [["mcp", "add", "--header", `authorization=secret:${GITHUB}`], "authorization"],
      [["mcp", "add", "--header", "x-crm=secret:/hun+ter=="], "x-crm"],
      [["mcp", "enable", "crm", "--env-secret", "API_KEY=hunter"], "API_KEY"],
    ];
    for (const [words, name] of typed) expect([words.join(" "), typedCredential(words, KNOWN)]).toEqual([words.join(" "), { under: name, asName: true }]);
    expect(typedCredential(["mcp", "add", "--header", "authorization=hunter"], KNOWN)).toEqual({ under: "authorization", asName: false });
  });

  test("what else is made up is none: an id, a commit, a host, a folder, and the name of a model", () => {
    for (const words of [
      ["grants", "revoke", "gnt_cde9677532964bfb9b81"],
      ["skills", "install", `https://github.com/x/y/tree/${IN_HEX}`],
      ["mcp", "add", "--url", `https://gateway.example/v1/${IN_HEX}/crm`],
      ["mcp", "add", "--url", `https://gateway.example/mcp?team=${IN_HEX}`],
      ["mcp", "add", "--url", "https://a1b2c3d4e5f6g7h8.execute-api.example.com/mcp"],
      ["mcp", "add", "--env", `ACCOUNT_ID=${IN_HEX}`, "--env", `projectId=${AN_ID}`, "--env", "SHEET_ID=1Bxi9xW2vB7nM4kL8pTr3s"],
      // After its flag too, as another program takes it.
      ["mcp", "add", "crm", "--arg", "--sheet-id", "--arg", MADE_UP],
      ["mcp", "add", "crm", "--arg", "--spreadsheetId", "--arg", MADE_UP],
      ["mcp", "add", "crm", "--arg", `--sheet-id=${MADE_UP}`],
      ["mcp", "add", "--command", "/opt/7x9zq2wB4nM8kL1p/bin/server", "--cwd=/srv/Zq9xW2vB7nM4kL8pTr3s", "--env", "DATA=~/Zq9xW2vB7nM4kL8pTr3s"],
      ["config", "set", "models.main", "acme:deepseek-ai/DeepSeek-V4.1-Flash-1214-fast"],
      ["config", "set", "models.main", "acme:Muse-Spark-Open-816B-A42B"],
      ["mcp", "add", "--env", "MODEL=accounts/acme/models/qwen3p8-2p4t-a95b"],
      // A provider here may be called anything.
      ["config", "set", "models.main", "acme-token-plan:glm-5.2"],
      ["config", "set", "llm.defaults.fallbacks", '["acme-token-plan:glm-5.2", "acme-token-plan:DeepSeek-V4.1"]'],
    ]) expect(under(words)).toEqual([words.join(" "), null]);
    // A name that says nothing of it is no such name, and what somebody makes keys of is one under any.
    allUnder([[["mcp", "add", "crm", "--arg", "--sheet", "--arg", MADE_UP], "sheet"]]);
    allUnder([[["mcp", "add", "crm", "--arg", "--sheet-id", "--arg", GITHUB], ""]]);
    allUnder([[["mcp", "add", "crm", "--arg", "--sheet-id", "--arg", `https://${MADE_UP}@x.example`], ""]]);
    // And one that is not here may not.
    allUnder([[["config", "set", "models.main", "other-token:glm-5.2"], "other-token"]]);
    allUnder([[["config", "set", "models.main", `acme-token-plan:${MADE_UP}`], ""]]);
  });

  test("a saved one's name is none, nor is a path, a switch, or what only stands for it", () => {
    for (const words of [
      ["mcp", "add", "--header", "authorization=secret:crm_token"],
      ["mcp", "header", "add", "crm", "x-api-key=secret:crm-token.2"],
      ["mcp", "add", "--env-secret", "API_KEY=crmToken2"],
      ["gateway", "add", "--token-secret", "telegramMain2"],
      ["mcp", "add", "--header", "X-Api-Key", "--stdin"],
      ["mcp", "add", "--env", "TOKEN=/run/token", "--env", "AUTH_COOKIE=false", "--env", "GITHUB_TOKEN=${GITHUB_TOKEN}", "--env", "API_KEY=<yours>"],
      ["mcp", "add", "--env", "TOKEN_URL=https://login.example.com/oauth/token", "--env", "MAX_TOKENS=400000", "--env", "CACHE_KEY=build", "--env", "SSH_KEY=/srv/x/.ssh/id"],
      ["mcp", "tools", "crm", "--only", "get_token,list_keys"],
      ["mcp", "add", "--env-secret", "API_KEY=<name>", "--token-secret", "--stdin"],
      ["mcp", "add", "--arg", "--use-token", "--arg", "--verbose"],
      ["skills", "install", "owner/repo#4f2a9d8c7b6e5f4a3b2c1d0e9f8a7b6c5d4e3f2a"],
      ["access", "allow", "telegram:123456789"],
      ["config", "set", "agents.nova.max_tokens", "8000"],
      // One word is not read on into the next.
      ["mcp", "add", "--env", "API_KEY=", "--env", "Mode2=fast"],
    ]) expect(under(words)).toEqual([words.join(" "), null]);
  });

  test("nothing the command line takes from an app is taken for one", () => {
    // What a flag takes, by the word its use has for it.
    const given: Record<string, string[]> = {
      nothing: [], "<id>": ["nova"], "<name>": ["crm-2"], "<exe>": ["npx"], "<url>": ["https://mcp.example.com/v2/mcp"], "<dir>": ["/srv/tools2"], "<path>": ["/srv/data2"], "<platform>": ["telegram"], "<kind>": ["openai"], "<value>": ["--verbose"],
      "<name=value>": ["x-app-tenant=acme2"], "<VAR=secret>": ["GITHUB_TOKEN=github_token2"], "<VAR=value>": ["LOG_LEVEL=info2"], "<registry-name>": ["io.github.example/server2"], "<tools>": ["get_token,list_keys2"], "<note>": ["the gate's code is hers"],
      "<text>": ["water the garden2"], "<key>": ["mira2"], "<file>": ["people2.toml"], "<connection>": ["telegram:nova2"], "<hubs>": ["hub-a,hub-b2"], "<agent>": ["nova2"], "<programs>": ["gh,git2"],
    };
    const typed: string[] = [];
    for (const [command, actions] of Object.entries({ ...FOR_AN_APP, ...WITH_SECRETS })) {
      for (const [form, flags] of Object.entries(GRAMMAR[command]!.forms)) {
        if (actions !== "all" && !actions.includes(form.split(" ")[0]!)) continue;
        for (const spec of flags) {
          const [flag, takes = "nothing"] = spec.split(" ");
          if (!flag!.startsWith("-") || /^--(?:token|key|value)$/.test(flag!)) continue;
          expect(Object.keys(given)).toContain(takes);
          // What a flag that takes nothing stands before is not its.
          const words = [command, ...form.split(" ").filter((word) => word !== "" && word !== "*"), flag!, ...given[takes]!, ...(takes === "nothing" ? ["crm"] : [])];
          expect([words.join(" "), notForAnApp(words, true, { ...KNOWN, secret: () => true })]).toEqual([words.join(" "), null]);
          typed.push(spec);
        }
      }
    }
    expect(typed.length).toBeGreaterThan(20);
  });

  test("words made to be slow to look through are looked through at once", () => {
    const upTo = (one: (n: number) => string): string[] => {
      const words: string[] = [];
      for (let size = 0; size < 100_000; size += words.at(-1)!.length + 1) words.push(one(words.length));
      return words;
    };
    const slow = [
      upTo(() => "a"), upTo((n) => (n % 2 ? `v${n}` : "--token-x")), upTo((n) => `key=${n}`), ["-".repeat(100_000)], ["a-".repeat(50_000)], [",a".repeat(50_000)], ["aA".repeat(50_000)], ['"a"         '.repeat(9_000)], [`?${"a=b&".repeat(25_000)}`],
      ["://".repeat(33_000)], [`://${"a:".repeat(49_000)}`], [`://${"a@".repeat(49_000)}`], ["a-".repeat(49_000) + "z"], ["a1B2".repeat(25_000)], ["a1b2-".repeat(20_000) + "z"], [" /a".repeat(33_000)], ["a:".repeat(50_000)],
      [`token=${"../".repeat(33_000)} `], [`token=<${"a".repeat(99_000)}`], [`token=${"*".repeat(99_000)}a`], ["-----BEGIN PRIVATE KEY-----".repeat(3_700)],
    ];
    for (const words of slow) {
      const began = performance.now();
      typedCredential(words, KNOWN);
      expect([words[0]!.slice(0, 20), performance.now() - began < 1_000]).toEqual([words[0]!.slice(0, 20), true]);
    }
  });
});
