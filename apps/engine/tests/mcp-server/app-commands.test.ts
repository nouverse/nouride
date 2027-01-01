/**
 * What of the command line a connected app may run, held to the command line's own grammar: every action there is either
 * named here or refused. An action added to a command is therefore let in on purpose, and one renamed is not left in the
 * list as a word that means nothing.
 */

import { describe, expect, test } from "bun:test";
import { GRAMMAR } from "../../../cli/src/grammar.ts";
import { allowed, FOR_AN_APP, notForAnApp, WITH_SECRETS } from "@/modules/mcp-server/app-commands.ts";

/** Each action an app may run, as the grammar names it: "" the command alone, "*" a word that is no action. */
const MAY: Record<string, string[]> = {
  help: ["", "*"],
  version: ["", "*"],
  status: [""],
  agents: ["", "scan"],
  agent: [
    "", "sleep", "wake", "pause", "resume", "reload", "enable", "disable", "external", "internal", "skill-root add", "skill-root rm", "folder add", "folder rm", "folder list",
    "machine-group add", "machine-group rm", "machine-group list", "delete",
  ],
  gateway: ["", "list", "status", "add", "set", "rm", "delete"],
  provider: ["", "list", "add", "set", "rm", "delete"],
  people: ["", "list", "set", "remove"],
  access: ["", "list", "pending", "approved", "denied", "blocked", "approve", "mode", "allow", "deny", "block", "revoke", "reset", "unblock"],
  skills: ["", "*", "on", "off", "drafts", "draft", "approve", "deny", "search", "install"],
  config: ["", "check", "schema", "explain", "get", "set", "reset"],
  mcp: ["", "ls", "list", "add", "enable", "disable", "search", "rm", "remove", "tools", "header", "logout"],
  policy: ["", "check"],
  grants: ["", "list", "revoke"],
  "tool-budget": ["", "*"],
  "turn-budget": ["", "*"],
};
const MAY_WITH_SECRETS: Record<string, string[]> = { secret: ["", "list", "field", "fields", "give", "take", "rm", "delete"] };

/** One secret saved, and one provider. */
const KNOWN = { secret: (name: string) => name === "crm_token", provider: (name: string) => name === "acme-token-plan" };

const wordsOf = (command: string, form: string): string[] => [command, ...(form === "*" ? ["anything"] : form.split(" ").filter(Boolean))];
/** Every form of the grammar those rules let through. */
const letThrough = (secrets: boolean): Record<string, string[]> =>
  Object.fromEntries(
    Object.entries(GRAMMAR).flatMap(([command, { forms }]) => {
      const may = Object.keys(forms).filter((form) => notForAnApp(wordsOf(command, form), secrets, KNOWN) === null);
      return may.length ? [[command, may.sort()]] : [];
    }),
  );
const sorted = (all: Record<string, string[]>) => Object.fromEntries(Object.entries(all).map(([command, forms]) => [command, [...forms].sort()]));

describe("what an app may run", () => {
  test("is this, action by action, and nothing else the command line has", () => {
    expect(letThrough(false)).toEqual(sorted(MAY));
    expect(letThrough(true)).toEqual(sorted({ ...MAY, ...MAY_WITH_SECRETS }));
  });

  test("names only commands and actions the command line has", () => {
    for (const [command, actions] of Object.entries({ ...FOR_AN_APP, ...WITH_SECRETS })) {
      expect([command, command in GRAMMAR]).toEqual([command, true]);
      if (actions !== "all") for (const action of actions) expect([command, action, action in GRAMMAR[command]!.forms]).toEqual([command, action, true]);
    }
    expect(allowed(false)).not.toContain("secret");
    expect(allowed(true)).toEndWith("`secret`");
  });

  test("is told by the command that would run, however it is written", () => {
    // By its other name, with a flag or `--` before its action, and with `--json`, which every command takes.
    for (const words of [["secrets", "list"], ["secret", "--json", "list"], ["--", "secret", "list"], ["secret", "--", "list"]]) {
      expect(notForAnApp(words, false, KNOWN)).toStartWith("An app does not run `nouride secret list`.");
      expect(notForAnApp(words, true, KNOWN)).toBeNull();
    }
    for (const words of [["mcp", "login", "x"], ["mcp", "--agent", "nova", "login"], ["mcp", "--", "login"], ["--", "mcp", "login"], ["agents", "--json", "install", "codex"], ["nothing"], ["-x"], ["constructor", "x"], ["__proto__"], ["toString"]]) {
      expect(notForAnApp(words, true, KNOWN)).toStartWith("An app does not run `nouride");
    }
  });

  test("a word every object has by itself is said as it was written", () => {
    expect(notForAnApp(["constructor", "x"], true, KNOWN)).toStartWith("An app does not run `nouride constructor x`.");
  });

  test("the help of any command is only printed, so it is an app's to read", () => {
    for (const words of [["update", "--help"], ["help", "update"], ["cron", "add", "--help"], [], ["--"]]) expect(notForAnApp(words, false, KNOWN)).toBeNull();
    // A word that only looks like it runs the command.
    expect(notForAnApp(["cron", "add", "--text", "--help me"], false, KNOWN)).toStartWith("An app does not run `nouride cron add`.");
  });

  test("a credential typed as a flag is refused by the flag's name alone, and after `--` it is another program's word", () => {
    for (const [words, flag] of [[["gateway", "add", "--token", "abc"], "--token"], [["provider", "add", "x", "--key", "abc"], "--key"], [["mcp", "add", "--token", "abc"], "--token"]] as const) {
      const said = notForAnApp(words, true, KNOWN)!;
      expect(said).toBe(`Give the credential in \`stdin\`, with \`--stdin\` in place of \`${flag}\`: what is typed in a command is recorded for good.`);
    }
    expect(notForAnApp(["policy", "check", "--", "gh", "release", "--key", "a"], true, KNOWN)).toBeNull();
    expect(notForAnApp(["gateway", "add", "--Token", "abc"], true, KNOWN)).toStartWith("Give the credential in `stdin`, with `--stdin` in place of `--Token`:");
  });

  test("one typed in any other way is refused by what it is under, with the ways that write none down", () => {
    const rest =
      ", and what is typed in a command is recorded for good. Have it saved as a secret and give that one's name: `--header authorization=secret:<name>`, `--env-secret API_KEY=<name>`. " +
      "A command that takes `--stdin` reads it from `stdin`. What takes neither is its owner's to type, on Nouride's dashboard. " +
      "What only says which one it is, as a document's id, goes under a name that ends in `id`: `--sheet-id <id>`.";
    expect(notForAnApp(["mcp", "header", "add", "crm", "authorization=hunter"], false, KNOWN)).toBe(`There is a password or key under \`authorization\`${rest}`);
    expect(notForAnApp(["provider", "add", "p", "--url", "https://u:hunter2-of-the-gate@x.example"], false, KNOWN)).toBe(`There is a password or key in these words${rest}`);
    // The help is only printed, and its words are kept all the same.
    expect(notForAnApp(["mcp", "add", "--help", "--env", "API_KEY=hunter"], false, KNOWN)).toBe(`There is a password or key under \`API_KEY\`${rest}`);
    // The key itself in the place of its name, or a name nobody saved: neither is said again.
    const typed = "Zq9xW2vB7nM4kL8pTr3s";
    const saveIt = "Have it saved first, then give its name, never the password or key itself: what is typed in a command is recorded for good.";
    expect(notForAnApp(["mcp", "add", "crm", "--env-secret", `API_KEY=${typed}`], true, KNOWN)).toBe(`No secret is saved under the name given for \`API_KEY\`. ${saveIt}`);
    expect(notForAnApp(["gateway", "add", "--token-secret", "hunter"], true, KNOWN)).toBe(`No secret is saved under the name given for \`--token-secret\`. ${saveIt}`);
    expect(notForAnApp(["mcp", "add", "crm", "--env-secret", `${typed}=hunter`], true, KNOWN)).toBe(`No secret is saved under the name given for one. ${saveIt}`);
    expect(notForAnApp(["mcp", "add", "crm", "--env-secret", "API_KEY=crm_token"], true, KNOWN)).toBeNull();
    // And a model of a provider that is called as one.
    expect(notForAnApp(["config", "set", "models.main", "acme-token-plan:glm-5.2"], false, KNOWN)).toBeNull();
    // What an app does not run is said first: nothing it says of the words would help.
    expect(notForAnApp(["cron", "add", "--env", "API_KEY=hunter"], false, KNOWN)).toStartWith("An app does not run `nouride cron add`.");
  });
});
