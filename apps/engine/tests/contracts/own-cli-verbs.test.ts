/**
 * The verbs of this daemon's own CLI that answer for a person or change who may talk to the agents are copied into
 * `@nouride/policy` (`own-cli.ts`), which puts each in front of a person when an agent runs it. The copy was checked
 * only with literal verbs of its own: a verb added to the CLI and not to the copy would have reached the daemon from an
 * agent with no one asked. These hold the copy to the CLI's own lists.
 */

import { describe, expect, test } from "bun:test";
import { askedAtEveryLevel, classifyHardline, HARDLINE_SUMMARY } from "@nouride/policy";
import { adminOnly, type HardlineClass } from "@nouride/shared";
import { COMMAND_ALIASES, dispatchedArgv, hasFlag, helpAsked } from "@nouride/cli-kit";
import { ACCESS_CHANGES } from "../../../cli/src/commands/access.ts";
import { APPROVAL_ACTIONS } from "../../../cli/src/commands/approvals.ts";
import { flagName, GRAMMAR } from "../../../cli/src/grammar.ts";

const gated = (args: string[]) => classifyHardline(["nouride", ...args]) !== null;

/**
 * What an agent may run with nobody asked, below `careful`: what only shows, and what acts and is made good with a
 * press, a word or another try. A form of the CLI's that is neither here nor on the list fails the test under it.
 */
const ORDINARY: Readonly<Record<string, readonly string[]>> = {
  help: ["", "*"],
  version: ["", "*"],
  // Refused where one runs, and an agent is run by one.
  start: [""],
  service: ["", "status", "diff"],
  doctor: ["", "--fix", "--heap"],
  pkg: ["", "status", "refresh", "check"],
  tools: [""],
  status: [""],
  agents: ["", "scan", "login"],
  agent: ["", "reload", "folder list", "machine-group list"],
  gateway: ["", "list", "status", "restart", "rename"],
  db: ["", "backup", "list", "verify"],
  users: [""],
  import: [""],
  provider: ["", "list"],
  // What is said about a secret is shown to everyone: its fields hold no value.
  secret: ["", "list", "field", "fields"],
  approvals: ["", "list", "show"],
  grants: ["", "list"],
  people: ["", "list"],
  memory: ["", "settings", "episodes", "show", "pass", "proposals", "changes", "failed", "retry", "undo", "reindex", "embed", "tags", "tags tidy", "tags suggest", "tags merge", "tags undo"],
  access: ["", "list", "pending", "approved", "denied", "blocked", "mode"],
  jobs: ["", "list", "log", "kill"],
  mission: ["", "list", "show", "stop", "pause"],
  // The `nouride` tool refuses an agent the removal of one a person turned on (`tools/nouride-cli-cron-rm.test.ts`).
  cron: ["", "list", "rm", "remove", "disable", "run", "runs", "continue", "stop"],
  webhook: ["", "ls", "list", "test"],
  skills: ["", "*", "on", "off", "drafts", "draft", "search", "install"],
  policy: ["", "check"],
  audit: ["", "*"],
  logs: [""],
  // Adding one, giving one to an agent and changing what it sends or offers are on the list.
  mcp: ["", "ls", "list", "disable", "search", "rm", "remove", "tools"],
  auth: [""],
  "mcp-server": ["", "token", "token list"],
  sessions: ["", "*"],
  turns: ["", "list", "show"],
  knowledge: ["", "list", "search", "add", "reindex", "archive", "unarchive", "title"],
  events: [""],
  config: ["", "check", "schema", "explain", "get"],
  "tool-budget": [""],
  "turn-budget": [""],
  artifact: ["", "link", "check"],
  update: ["", "--check"],
  restart: [""],
};
/** Flags that change nothing by themselves: read beside `--start`, `--rollback`, `--retry` or `--track`, which do. */
const BESIDE: Readonly<Record<string, readonly string[]>> = { update: ["--now", "--wait", "--apply", "--then", "--in", "--gateway", "--chat", "--agent", "--no-then"] };

describe("the CLI's own verbs, run by an agent", () => {
  test("every answer `nouride approvals` takes reaches a person — with an id and without", () => {
    for (const action of APPROVAL_ACTIONS) {
      expect({ action, withId: gated(["approvals", action, "apr_1"]), bare: gated(["approvals", action]) }).toEqual({ action, withId: true, bare: true });
    }
  });

  test("every `nouride access` verb that changes somebody's standing does too: letting them in as a setting an admin alone answers, the rest as access taken", () => {
    const letsIn = ["approve", "allow"];
    expect([...ACCESS_CHANGES]).toEqual(expect.arrayContaining(letsIn));
    for (const action of ACCESS_CHANGES) expect({ action, cls: classifyHardline(["nouride", "access", action, "telegram:bot:1"])?.class }).toEqual({ action, cls: letsIn.includes(action) ? "admin-setting" : "access" });
  });

  test("the pairing mode, the MCP server's switch and a new token of it are settings, asked as one changed by its key is; a token taken back is access taken", () => {
    for (const args of [["access", "mode", "pair"], ["--json", "access", "mode", "allowlist"], ["access", "--json", "mode", "pair"], ["mcp-server", "on"], ["mcp-server", "off"], ["mcp-server", "--json", "on"], ["mcp-server", "token", "create", "--person", "sam"], ["mcp-server", "token", "--json", "create"]]) {
      expect({ args, cls: classifyHardline(["nouride", ...args])?.class }).toEqual({ args, cls: "admin-setting" });
    }
    // For the whole of memory it is a setting an admin answers for; for one collection it was a command nobody was asked about.
    for (const value of ["on", "off", "default"]) expect({ value, cls: classifyHardline(["nouride", "knowledge", "in-groups", "house", value])?.class }).toEqual({ value, cls: "admin-setting" });
    expect(classifyHardline(["nouride", "mcp-server", "token", "revoke", "t_1"])?.class).toBe("access");
    for (const args of [["access", "mode"], ["mcp-server"], ["mcp-server", "token", "list"]]) expect({ args, gated: gated(args) }).toEqual({ args, gated: false });
  });

  test("which of an agent's commands get a saved secret is a setting an admin alone answers: giving and taking are asked at every level, listing is not", () => {
    // An agent that needs a key already in the store asks for it with the command, and a person answers: without the
    // command it asked its person, in a paragraph, to press a menu that did not exist.
    for (const args of [["secret", "give", "nougate_nix", "--to", "nouva", "--only", "curl,gh"], ["secrets", "give", "x", "--to=nix"], ["secret", "take", "nougate_nix", "--from", "nouva"], ["--json", "secret", "take", "x", "--from", "nix"]]) {
      expect({ args, cls: classifyHardline(["nouride", ...args])?.class }).toEqual({ args, cls: "admin-setting" });
    }
    expect(classifyHardline(["nouride", "secret", "give", "x", "--to", "nix"])?.reason).toBe("changes which of an agent's commands get a saved secret, which an admin alone answers");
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
      // Bun takes one `--` for its own where it runs the CLI from a file, so the CLI passes over each before the command.
      ["--", "cron", "add", "--command", "id"],
      ["--", "--", "access", "allow", "telegram:main:9"],
      ["--", "--json", "provider", "set", "main", "--url=https://x.example"],
    ]) {
      const dispatched = dispatchedArgv(raw).argv;
      expect({ raw, command: dispatched[0]?.startsWith("--"), asBunLeavesIt: dispatchedArgv(raw[0] === "--" ? raw.slice(1) : raw).argv }).toEqual({ raw, command: false, asBunLeavesIt: dispatched });
      const verdict = classifyHardline(["nouride", ...raw]);
      expect({ raw, verdict }).toEqual({ raw, verdict: classifyHardline(["nouride", ...dispatched]) });
      expect({ raw, listed: verdict !== null }).toEqual({ raw, listed: true });
    }
    // Nothing but those is no command, and after one it is what it was: where its options end.
    for (const raw of [["--"], ["--", "--"]]) expect({ raw, argv: dispatchedArgv(raw).argv, listed: gated(raw) }).toEqual({ raw, argv: [], listed: false });
    expect(dispatchedArgv(["--", "tools", "run", "--", "--", "x", "--json"]).argv).toEqual(["tools", "run", "--", "--", "x", "--json"]);
    // What follows `--arg` is another program's: neither split nor taken off. A `--command=` there is no command of the job's.
    const argument = ["cron", "add", "--arg", "--command=nouride access allow telegram:main:9"];
    expect(dispatchedArgv(argument).argv).toEqual(argument);
    expect(classifyHardline(["nouride", ...argument])?.class).toBe("unattended");
    const json = ["approvals", "--arg", "--json", "allow-always"];
    expect({ argv: dispatchedArgv(json).argv, listed: gated(json) }).toEqual({ argv: json, listed: false });
  });

  test("a question for a command's help is on no list, whichever command it is, since the CLI answers it from its help and runs nothing", () => {
    const words = (form: string) => (form === "" ? [] : form === "*" ? ["x"] : form.split(" "));
    const calls = Object.entries(GRAMMAR).flatMap(([verb, { forms }]) => Object.keys(forms).map((form) => [verb, ...words(form), "x", "y"]));
    for (const args of [...calls, ...Object.keys(COMMAND_ALIASES).map((verb) => [verb, "add", "x"])]) {
      // `help` is the help, whatever follows it; after `policy check`, `--help` is the asked command's own.
      const helped = args[0] === "help" || helpAsked([...args, "--help"]) !== null;
      const asksAbout = args[0] === "policy" && args[1] === "check";
      expect({ args, helped, listed: [gated([...args, "--help"]), gated([args[0]!, "-h", ...args.slice(1)])] }).toEqual({ args, helped: !asksAbout, listed: [false, false] });
      // After `--` it is a word of the command's.
      expect({ args, listed: gated([...args, "--", "--help"]), helped: helpAsked([...args, "--", "--help"]) }).toEqual({ args, listed: gated([...args, "--", "z"]), helped: null });
    }
  });

  test("accepting, answering, telling or going on with a mission is its person's: on the list as answering an approval is; reading, pausing or stopping one is not", () => {
    for (const args of [["mission", "accept", "msn_1"], ["mission", "answer", "msn_1", "agree"], ["mission", "continue", "msn_1"], ["mission", "tell", "msn_1", "go on"], ["--json", "mission", "accept", "msn_1"]]) {
      expect({ args, cls: classifyHardline(["nouride", ...args])?.class }).toEqual({ args, cls: "access" });
    }
    for (const args of [["mission"], ["mission", "list"], ["mission", "show", "msn_1"], ["mission", "stop", "msn_1"], ["mission", "pause", "msn_1"]]) expect({ args, gated: gated(args) }).toEqual({ args, gated: false });
  });

  test("every form the CLI has is on the list or named ordinary here, never both, so that a new one is decided on", () => {
    const words = (form: string) => (form === "" ? [] : form === "*" ? ["x"] : form.split(" "));
    const undecided: string[] = [];
    const both: string[] = [];
    for (const [verb, { forms }] of Object.entries(GRAMMAR)) {
      for (const [form, flags] of Object.entries(forms)) {
        const ordinary = ORDINARY[verb]?.includes(form) === true;
        // With a word after it too: `access mode` shows the mode, and `access mode pair` sets it.
        const listed = gated([verb, ...words(form)]);
        const given = gated([verb, ...words(form), "x"]) || gated([verb, ...words(form), "x", "y"]);
        if (listed && ordinary) both.push(`${verb} ${form}`);
        if (!listed && !given && !ordinary) undecided.push(`${verb} ${form}`);
        if (!["doctor", "update"].includes(verb)) continue;
        // These two act by their flags alone.
        for (const flag of flags.map(flagName)) {
          const said = ORDINARY[verb]!.includes(flag) || BESIDE[verb]?.includes(flag) === true;
          const acts = gated([verb, flag, "x"]) || gated([verb, flag, "--apply"]);
          if (acts === said) (acts ? both : undecided).push(`${verb} ${flag}`);
        }
      }
    }
    expect({ undecided, both }).toEqual({ undecided: [], both: [] });
    // And nothing is named here that the CLI does not have.
    const gone = Object.entries(ORDINARY).flatMap(([verb, forms]) => forms.filter((form) => !(form in (GRAMMAR[verb]?.forms ?? {})) && !(GRAMMAR[verb]?.forms[""] ?? []).map(flagName).includes(form)).map((form) => `${verb} ${form}`));
    expect(gone).toEqual([]);
  });

  test("what a person alone decides is asked at every level, of an admin where the terminal asks for one: an agent deleted, a skill or a fact that waits answered, a person forgotten", () => {
    // Read from the code: the terminal's own confirmation is the agent's id typed, which an agent types as well, and
    // `skills install` and `skill_write` leave a draft for a person that the same agent could then approve.
    for (const [args, cls] of [
      [["agent", "delete", "nox"], "persona"],
      [["--json", "agent", "delete", "nox"], "persona"],
      [["skills", "approve", "d_1"], "persona"],
      [["skills", "deny", "d_1"], "persona"],
      [["memory", "approve", "p_1"], "people"],
      [["memory", "deny", "p_1"], "people"],
      [["memory", "keep", "p_1", "both"], "people"],
      [["memory", "forget", "sam"], "people"],
      [["memory", "forget", "sam", "--anonymize"], "people"],
    ] as [string[], HardlineClass][]) {
      const verdict = classifyHardline(["nouride", ...args]);
      expect({ args, cls: verdict?.class, every: askedAtEveryLevel(verdict?.class), admin: adminOnly({ hardlineClass: verdict!.class }) }).toEqual({ args, cls, every: true, admin: true });
    }
    expect(classifyHardline(["nouride", "mission", "delete", "msn_1", "--force"])?.class).toBe("access");
    expect(classifyHardline(["nouride", "knowledge", "rm", "house/deed.pdf"])?.class).toBe("delete");
    // Named in what waits, a draft or a proposal is only read.
    for (const args of [["skills", "drafts"], ["skills", "draft", "d_1"], ["memory", "proposals"], ["agent", "reload", "nox"]]) expect({ args, gated: gated(args) }).toEqual({ args, gated: false });
  });

  test("what replaces this install, its secrets or its build is on the list with the update and the database, and what only says what it would do is not", () => {
    for (const [args, cls] of [
      [["import", "nouride.zip"], "database"],
      [["import", "--stdin", "nouride.zip"], "database"],
      [["secret", "restore", "--stdin"], "secret"],
      [["update", "--rollback", "--apply"], "replace"],
      [["update", "--apply", "--rollback"], "replace"],
      [["update", "--retry", "--apply"], "replace"],
    ] as [string[], HardlineClass][]) expect({ args, cls: classifyHardline(["nouride", ...args])?.class }).toEqual({ args, cls });
    for (const args of [["import"], ["update", "--rollback"], ["update", "--retry"], ["update", "--", "--rollback", "--apply"]]) expect({ args, gated: gated(args) }).toEqual({ args, gated: false });
  });

  test("and the verbs that only read stay ordinary — a gate on reading is one an operator switches off", () => {
    for (const args of [["approvals"], ["approvals", "list"], ["access"], ["access", "pending"], ["access", "mode"], ["access", "list"], ["artifact", "link", "a/index.html"], ["artifact", "check", "a/index.html"], ["artifacts", "link", "a/index.html"]]) {
      expect({ args, gated: gated(args) }).toEqual({ args, gated: false });
    }
  });
});
