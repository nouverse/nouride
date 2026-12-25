/**
 * The verbs of this daemon's own CLI that answer for a person or change who may talk to the agents are copied into
 * `@nouride/policy` (`own-cli.ts`), which puts each in front of a person when an agent runs it. The copy was checked
 * only with literal verbs of its own: a verb added to the CLI and not to the copy would have reached the daemon from an
 * agent with no one asked. These hold the copy to the CLI's own lists.
 */

import { describe, expect, test } from "bun:test";
import { classifyHardline, HARDLINE_SUMMARY } from "@nouride/policy";
import { dispatchedArgv, hasFlag } from "@nouride/cli-kit";
import { ACCESS_CHANGES } from "../../../cli/src/commands/access.ts";
import { APPROVAL_ACTIONS } from "../../../cli/src/commands/approvals.ts";

const gated = (args: string[]) => classifyHardline(["nouride", ...args]) !== null;

describe("the CLI's own verbs, run by an agent", () => {
  test("every answer `nouride approvals` takes reaches a person — with an id and without", () => {
    for (const action of APPROVAL_ACTIONS) {
      expect({ action, withId: gated(["approvals", action, "apr_1"]), bare: gated(["approvals", action]) }).toEqual({ action, withId: true, bare: true });
    }
  });

  test("every `nouride access` verb that changes somebody's standing does too, as access given or taken", () => {
    for (const action of ACCESS_CHANGES) expect({ action, cls: classifyHardline(["nouride", "access", action, "telegram:bot:1"])?.class }).toEqual({ action, cls: "access" });
  });

  test("the pairing mode and the MCP server's switch are settings, asked as one changed by its key is; a token of that server is access given", () => {
    for (const args of [["access", "mode", "pair"], ["--json", "access", "mode", "allowlist"], ["access", "--json", "mode", "pair"], ["mcp-server", "on"], ["mcp-server", "off"], ["mcp-server", "--json", "on"]]) {
      expect({ args, cls: classifyHardline(["nouride", ...args])?.class }).toEqual({ args, cls: "admin-setting" });
    }
    for (const action of ["create", "revoke"]) expect({ action, cls: classifyHardline(["nouride", "mcp-server", "token", action, "t_1"])?.class }).toEqual({ action, cls: "access" });
    for (const args of [["access", "mode"], ["mcp-server"], ["mcp-server", "token", "list"]]) expect({ args, gated: gated(args) }).toEqual({ args, gated: false });
  });

  test("which of an agent's commands get a saved secret is its config.toml: giving and taking are asked, listing is not", () => {
    // An agent that needs a key already in the store asks for it with the command, and a person answers: without the
    // command it asked its person, in a paragraph, to press a menu that did not exist.
    for (const args of [["secret", "give", "nougate_nix", "--to", "nouva", "--only", "curl,gh"], ["secrets", "give", "x", "--to=nix"], ["secret", "take", "nougate_nix", "--from", "nouva"], ["--json", "secret", "take", "x", "--from", "nix"]]) {
      expect({ args, cls: classifyHardline(["nouride", ...args])?.class }).toEqual({ args, cls: "config" });
    }
    expect(classifyHardline(["nouride", "secret", "give", "x", "--to", "nix"])?.reason).toBe("changes which of an agent's commands get a saved secret, in its config.toml");
    expect(classifyHardline(["nouride", "secret", "list"])).toBeNull();
  });

  test("importing a file of secrets is on the list as setting one is, under either name", () => {
    for (const args of [["secret", "import", ".env"], ["secrets", "import", "--stdin", "--as", "env"], ["--json", "secret", "import", "id_rsa"]]) {
      expect({ args, cls: classifyHardline(["nouride", ...args])?.class }).toEqual({ args, cls: "secret" });
    }
  });

  test("putting an agent to sleep or waking it reaches a person, under either name — an agent does not silence another (0.8.0)", () => {
    for (const action of ["sleep", "wake", "pause", "resume"]) expect({ action, gated: gated(["agent", action, "nox"]) }).toEqual({ action, gated: true });
    expect(gated(["agent", "reload", "nox"])).toBe(false);
  });

  test("a system package installed, removed or upgraded through nouride-pkg is on the list; checking one is not (0.8.15)", () => {
    for (const action of ["install", "remove", "upgrade"]) expect({ action, cls: classifyHardline(["nouride", "pkg", action, "jq"])?.class }).toEqual({ action, cls: "system-packages" });
    for (const args of [["pkg"], ["pkg", "status"], ["pkg", "check", "install", "jq"], ["pkg", "refresh"]]) expect({ args, gated: gated(args) }).toEqual({ args, gated: false });
  });

  test("a skill root added or removed through the CLI is asked as the agent's own request is: a persona change (0.8.24)", () => {
    for (const action of ["add", "rm"]) expect({ action, cls: classifyHardline(["nouride", "agent", "skill-root", action, "nix", "/srv/projects/app"])?.class }).toEqual({ action, cls: "persona" });
    expect(classifyHardline(["nouride", "--json", "agent", "skill-root", "add", "nix", "."])?.class).toBe("persona");
  });

  test("a group of this machine's given to an agent or taken away through the CLI is a class of its own; listing them is on no list", () => {
    for (const action of ["add", "rm"]) expect({ action, cls: classifyHardline(["nouride", "agent", "machine-group", action, "nix", "docker"])?.class }).toEqual({ action, cls: "machine-group" });
    expect(classifyHardline(["nouride", "--json", "agent", "machine-group", "add", "nix", "docker"])?.class).toBe("machine-group");
    expect(gated(["agent", "machine-group", "list", "nix"])).toBe(false);
  });

  test("a setting changed by its key is a class only an admin answers, however the command is wrapped; reading one is on no list", () => {
    const change = "nouride config set missions.per_agent 9 --agent nix";
    const cls = (argv: string[]) => classifyHardline(argv)?.class;
    for (const args of [["config", "set", "a.b", "1"], ["config", "reset", "a.b"], ["--json", "config", "set", "a.b", "1"], ["config", "--json", "reset", "a.b"], ["config", "set", "--agent=nix", "a.b", "1"], ["config", "set", "--", "a.b", "-1"]]) {
      expect({ args, cls: cls(["nouride", ...args]) }).toEqual({ args, cls: "admin-setting" });
    }
    for (const line of [change, `/srv/nouride/${change}`, `true; ${change}`, `cd /srv && ${change}`, `cat values | xargs -n1 echo; ${change}`, `echo 9 | ${change}`, `env A=b ${change}`, `sudo ${change}`, `nohup ${change} &`, `A=b ${change}`, `sudo A=b ${change}`, `if true; then ${change}; fi`, `(${change})`, `echo "$(${change})"`, `eval "${change}"`, `sh -c '${change}'`, `B=1 env -u X ${change}`, `nouride "config" 'set' a.b 1`, `nouride con''fig s\\et a.b 1`, `nouride \\\n config set a.b 1`]) {
      expect({ line, cls: cls(["sh", "-lc", line]) }).toEqual({ line, cls: "admin-setting" });
    }
    // Run for the agent by the CLI itself: as the daemon's user, or later with nobody asked.
    expect(cls(["nouride", "tools", "run", "--", "nouride", "config", "set", "a.b", "1"])).toBe("admin-setting");
    expect(cls(["nouride", "cron", "add", "--command", change])).toBe("admin-setting");
    for (const args of [["config"], ["config", "get", "missions"], ["config", "schema"], ["config", "explain", "missions.per_agent"], ["config", "check"]]) expect({ args, gated: gated(args) }).toEqual({ args, gated: false });
  });

  test("installing for every agent asks under trusted too, and turning an agent external or back changes its config (0.8.1)", () => {
    expect(classifyHardline(["nouride", "tools", "run", "--", "npm", "i", "-g", "x"])?.class).toBe("shared-tools");
    // A coding CLI updated (0.8.24) installs for every agent on it the same way; the way back too.
    for (const args of [["agents", "update", "claude-code"], ["agents", "update", "codex", "2.3.0"]]) expect({ args, cls: classifyHardline(["nouride", ...args])?.class }).toEqual({ args, cls: "shared-tools" });
    // Installed by its own row, or taken off: asked the same, with `--json` before the verb too.
    for (const args of [["agents", "install", "grok"], ["agents", "uninstall", "codex"], ["--json", "agents", "uninstall", "codex"]]) expect({ args, cls: classifyHardline(["nouride", ...args])?.class }).toEqual({ args, cls: "shared-tools" });
    expect(classifyHardline(["nouride", "agents", "uninstall", "codex"])?.reason).toContain("every agent on it stops answering");
    expect(gated(["agents", "scan"])).toBe(false);
    for (const args of [["agent", "external", "nix", "claude-code"], ["agent", "internal", "nix"]]) expect(classifyHardline(["nouride", ...args])?.class).toBe("config");
  });

  test("a command that changes one setting without its key is of the same class, and one that shows it is on no list", () => {
    for (const args of [["tool-budget", "500"], ["tool-budget", "--agent", "nix", "follow"], ["turn-budget", "900"], ["update", "--track", "lts"], ["--json", "update", "--track=lts"], ["update", "--start", "--track", "lts"], ["secret", "seal", "--off"], ["secrets", "seal", "--stdin"]]) {
      expect({ args, cls: classifyHardline(["nouride", ...args])?.class }).toEqual({ args, cls: "admin-setting" });
    }
    for (const args of [["tool-budget"], ["turn-budget"], ["--json", "tool-budget"], ["update"], ["update", "--check"]]) expect({ args, gated: gated(args) }).toEqual({ args, gated: false });
  });

  test("what writes the saved secrets, or every agent's chats, to a file is a copy of another agent's, with the secrets in it or without, and the question says which", () => {
    const verdict = (args: string[]) => classifyHardline(["nouride", ...args]);
    for (const args of [["secret", "decrypt", "--out", "x"], ["secrets", "decrypt", "--out=x"], ["--json", "secret", "unseal", "x", "--stdin", "--out", "y"]]) {
      expect({ args, verdict: verdict(args) }).toEqual({ args, verdict: { class: "agent-copy", reason: "writes every saved secret to a file in the clear, which an admin alone answers" } });
    }
    for (const [args, secrets] of [
      [["export", "--out", "x"], "every saved secret with them"],
      [["--json", "export", "--out=x", "--stdin", "--folders"], "every saved secret with them"],
      // Read as the CLI reads it: after `--` nothing is a flag.
      [["export", "--out", "x", "--", "--no-secrets"], "every saved secret with them"],
      [["export", "--out", "x", "--no-secrets"], "without the saved secrets"],
      [["--json", "export", "--no-secrets", "--out=x"], "without the saved secrets"],
    ] as [string[], string][]) {
      expect({ args, verdict: verdict(args) }).toEqual({ args, verdict: { class: "agent-copy", reason: `copies every agent's chats, memory and files to one file, ${secrets}, which an admin alone answers` } });
      expect({ args, without: hasFlag(dispatchedArgv(args).argv, "--no-secrets") }).toEqual({ args, without: secrets === "without the saved secrets" });
    }
    // Not a file, and it opens the same: whoever holds it reads all of that as an admin, and downloads it.
    for (const args of [["auth", "device", "--name", "x"], ["--json", "auth", "device", "--name=x"], ["auth", "--json", "device", "--name", "x"]]) {
      expect({ args, verdict: verdict(args) }).toEqual({ args, verdict: { class: "agent-copy", reason: "makes a sign-in as the dashboard's first admin, for whoever holds it, which an admin alone answers" } });
    }
    expect(gated(["auth"])).toBe(false);
    for (const args of [["chat"], ["chat", "nix"], ["--json", "chat", "nix"], ["acp"], ["acp", "--agent", "nix"]]) {
      expect({ args, verdict: verdict(args) }).toEqual({ args, verdict: { class: "agent-copy", reason: "speaks to an agent as the person at this machine's terminal, which an admin alone answers" } });
    }
    expect(gated(["help", "chat"])).toBe(false);
    expect(verdict(["doctor", "--heap", "--snapshot"])?.class).toBe("agent-copy");
    for (const args of [["doctor"], ["doctor", "--heap"], ["doctor", "--fix"], ["db", "backup"], ["db", "list"], ["db", "verify"]]) expect({ args, gated: gated(args) }).toEqual({ args, gated: false });
  });

  test("each command of this CLI that the printed list names is on the list as it says", () => {
    for (const row of HARDLINE_SUMMARY) {
      // The policy knows no setting: the `nouride` tool alone asks an everyday one of less than an admin.
      const cls = row.class === "setting" ? "admin-setting" : row.class;
      for (const example of row.examples.filter((text) => text.startsWith("nouride "))) {
        for (const command of example.slice("nouride ".length).split(", ").filter((words) => !words.startsWith("-"))) {
          const forms = command.split(" ").reduce<string[][]>((said, word) => said.flatMap((words) => word.split("|").map((one) => [...words, one])), [[]]);
          for (const args of forms) expect({ args, cls: classifyHardline(["nouride", ...args])?.class }).toEqual({ args, cls });
        }
      }
    }
  });

  test("the policy reads an argv as the CLI dispatches it — `dispatchedArgv`, which its copy follows", () => {
    // Read at fixed positions, `--json` before the verb or the action put every one of these on no list, while the CLI
    // took the flag off and ran it. Each is classified as the words the CLI runs are, and is on the list.
    for (const raw of [
      ["--json", "tools", "run", "--", "npm", "i", "-g", "x"],
      ["tools", "--json", "run", "--", "npm", "i", "-g", "x"],
      ["--json", "cron", "add", "--command", "id"],
      ["cron", "--json", "add", "--command", "id"],
      ["--json", "approvals", "allow-always"],
      ["approvals", "allow-always", "--json"],
      ["--json", "agent", "external", "kuro", "claude-code"],
      ["--json=access", "allow", "telegram:main:9"],
      ["cron", "add", "--command=nouride access allow telegram:main:9"],
      ["--json", "db", "--", "restore", "x.db"],
    ]) {
      const dispatched = dispatchedArgv(raw).argv;
      const verdict = classifyHardline(["nouride", ...raw]);
      expect({ raw, verdict }).toEqual({ raw, verdict: classifyHardline(["nouride", ...dispatched]) });
      expect({ raw, listed: verdict !== null }).toEqual({ raw, listed: true });
    }
  });

  test("accepting, answering, telling or going on with a mission is its person's: on the list as answering an approval is; reading, pausing or stopping one is not", () => {
    for (const args of [["mission", "accept", "msn_1"], ["mission", "answer", "msn_1", "agree"], ["mission", "continue", "msn_1"], ["mission", "tell", "msn_1", "go on"], ["--json", "mission", "accept", "msn_1"]]) {
      expect({ args, cls: classifyHardline(["nouride", ...args])?.class }).toEqual({ args, cls: "access" });
    }
    for (const args of [["mission"], ["mission", "list"], ["mission", "show", "msn_1"], ["mission", "stop", "msn_1"], ["mission", "pause", "msn_1"]]) expect({ args, gated: gated(args) }).toEqual({ args, gated: false });
  });

  test("and the verbs that only read stay ordinary — a gate on reading is one an operator switches off", () => {
    for (const args of [["approvals"], ["approvals", "list"], ["access"], ["access", "pending"], ["access", "mode"], ["access", "list"], ["artifact", "link", "a/index.html"], ["artifact", "check", "a/index.html"], ["artifacts", "link", "a/index.html"]]) {
      expect({ args, gated: gated(args) }).toEqual({ args, gated: false });
    }
  });
});
