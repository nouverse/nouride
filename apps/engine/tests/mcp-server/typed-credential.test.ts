/**
 * A password or key typed among the words of a command an app has Nouride run is found, however weak it looks and
 * wherever it stands: the words are asked about and kept as they are. What an app has to type is not taken for one.
 */

import { describe, expect, test } from "bun:test";
import { GRAMMAR } from "../../../cli/src/grammar.ts";
import { FOR_AN_APP, notForAnApp, WITH_SECRETS } from "@/modules/mcp-server/app-commands.ts";
import { typedCredential } from "@/modules/mcp-server/typed-credential.ts";

/** Made here rather than written out: a scanner reads the source too. */
const LOOKS_LIKE_ONE = "Bearer-tok-9f8e7d6c5b4a";
const GITHUB = `ghp_${"Zq9xW2vB7nM4kL8p".repeat(3).slice(0, 36)}`;

const under = (words: string[]) => [words.join(" "), typedCredential(words)];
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
      // The key itself, where the name of a saved one goes.
      [["gateway", "add", "--token-secret", GITHUB], ""],
      [["mcp", "add", "--env-secret", `GITHUB_TOKEN=${GITHUB}`], ""],
      [["mcp", "add", "--header", `authorization=secret:${GITHUB}`], ""],
      [["mcp", "add", "--header", "x-signing-key-id: 8f3k29dk3Lq0"], ""],
    ]);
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
          const words = [command, ...form.split(" ").filter((word) => word !== "" && word !== "*"), flag!, ...given[takes]!];
          expect([words.join(" "), notForAnApp(words, true)]).toEqual([words.join(" "), null]);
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
      [`token=${"../".repeat(33_000)} `], [`token=<${"a".repeat(99_000)}`], [`token=${"*".repeat(99_000)}a`], ["-----BEGIN PRIVATE KEY-----".repeat(3_700)],
    ];
    for (const words of slow) {
      const began = performance.now();
      typedCredential(words);
      expect([words[0]!.slice(0, 20), performance.now() - began < 1_000]).toEqual([words[0]!.slice(0, 20), true]);
    }
  });
});
