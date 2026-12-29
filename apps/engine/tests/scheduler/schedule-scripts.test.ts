/**
 * `schedule`, for a script and for a watch that ends: what an agent writes, what the job keeps of it, what is refused
 * with the reason said to the agent, and the sentences of the tool's description that make it reach for a script. Those
 * sentences are behaviour: a model reads them on every request and decides by them.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDatabase, type SqliteDb } from "@nouride/runtime";
import type { Job, MessageButton, Tool, ToolContext } from "@nouride/shared";
import { migrate } from "@/db/index.ts";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { CronStore } from "@/modules/cron/cron.store.ts";
import { SCRIPT_MAX_BYTES } from "@/modules/cron/job-command.ts";
import { ProposalCards } from "@/modules/cron/proposal-cards.ts";
import type { ScriptFacts } from "@/modules/cron/scripts.ts";
import { createScheduleTool } from "@/modules/tools/builtins/schedule.ts";

let dir = "";
let db: SqliteDb;
let store: CronStore;
let asked: { text: string; buttons: MessageButton[] }[];
let tool: Tool;
let facts: ScriptFacts;

const DM = { agentId: "nouva", gatewayId: "telegram:main", chatId: "8142", senderId: "8142", workspaceRoots: [] } as unknown as ToolContext;
const HOUR = 3_600_000;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "schedule-scripts-"));
  db = openDatabase(join(dir, "t.db"));
  await migrate(db);
  store = new CronStore({ db, config: DEFAULT_CONFIG.cron, timezone: "Asia/Jakarta" });
  asked = [];
  facts = { secrets: () => ["notion_token"], hasProgram: async (_agent, program) => program !== "python9" };
  const cards = new ProposalCards({
    store,
    notifier: { ask: async (_target, text, buttons) => (asked.push({ text: text(true), buttons }), { ids: [`m${asked.length}`], buttons: true }), settle: async () => true },
    voice: (_agentId, gatewayId) => gatewayId,
    isAdmin: () => false,
    isOwner: () => false,
    nameOf: String,
    when: (job) => (job.trigger.kind === "every" ? "every 10m" : job.trigger.kind),
    results: () => null,
  });
  tool = createScheduleTool({ store, timezone: () => "Asia/Jakarta", agentExists: (id) => id === "nouva" || id === "nox", post: (job) => cards.post(job), chats: () => ({ chats: [], othersGateways: [] }), scripts: facts });
});
afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

const propose = (args: Record<string, unknown>) => tool.execute({ name: "Price watch", when: "every 10m", ...args }, DM);
const jobs = (): Job[] => store.list({ includeDisabled: true });
const CHECK = 'price=$(curl -s https://example.test/price)\n[ "$price" -lt 100 ] && echo "It is $price now"';

describe("the words that make an agent write a script", () => {
  test("what is the same every run is a script, and a prompt is for judgement", () => {
    const words = tool.definition.description;
    expect(words).toContain("`script` runs a program you write");
    expect(words).toContain("What is the same every run and needs no judgement (fetch, compare, call a service) is a `script`: no model runs. A `prompt` is for what must be read, judged or written.");
  });

  test("a loop, a retry or branches are one script and not a web of steps, and a script is tried before it is proposed", () => {
    const words = tool.definition.description;
    expect(words).toContain("Work that needs a loop, a retry or more than one branch is one `script`, not more steps.");
    expect(words).toContain("Run a script once with `exec` before you propose it.");
  });

  test("being told when something happens is a script that prints only once it has, and ends well until then", () => {
    // Ending in an error while the moment has not come is a failure, said in the chat each time it looks.
    expect(tool.definition.description).toContain("To be told when something happens, a `script` that prints only once it has and exits 0 until then (`if`, not `&&`), with `once`.");
  });

  test("the fields say what a script reads and hands on, what runs it, and what a person reads of it", () => {
    const fields = tool.definition.parameters.properties as Record<string, { description?: string; items?: { properties: Record<string, unknown> } }>;
    expect(fields.script?.description).toBe("A program's text, kept in the job. It reads what the step before said, or a webhook's body, on stdin; what it prints is sent or handed on, printing nothing says nothing, a non-zero exit is a failure.");
    expect(fields.run?.description).toBe('What runs the `script`: "sh" unless said, or "python3", "bun".');
    expect(fields.about?.description).toBe("With `script`: what it does, in one line a person reads before turning it on.");
    expect(fields.secrets?.description).toBe("With `script`: your secrets it is handed as variables, by name.");
    // A step is written as a job of one kind is: the same fields.
    for (const field of ["script", "run", "about", "secrets"]) expect(Object.keys(fields.steps!.items!.properties)).toContain(field);
  });
});

describe("proposing a script", () => {
  test("the job keeps its text, what runs it and what it does, signed with the agent that wrote it", async () => {
    const result = await propose({ script: CHECK, about: "Tells you when the price is under 100", once: true, for: "7d" });
    expect(result.isError).toBe(false);
    const [job] = jobs();
    expect(job!.payload).toEqual({ kind: "command", argv: ["sh"], script: { text: CHECK, about: "Tells you when the price is under 100", by: "agent:nouva" }, then: "deliver" });
    expect(job!.delivery).toEqual({ mode: "announce", once: true, lasts: 7 * 24 * HOUR });
    expect(job!.enabled).toBe(false);
  });

  test("what runs it is the program as written, with that program's own arguments, and its secrets are kept by name", async () => {
    await propose({ script: "print('hi')", run: "python3 -u", about: "Greets", secrets: ["notion_token"] });
    expect(jobs()[0]!.payload).toMatchObject({ argv: ["python3", "-u"], script: { secrets: ["notion_token"] } });
  });

  test("its card says it in words a person reads, with the text under them", async () => {
    await propose({ script: CHECK, about: "Tells you when the price is under 100", once: true, for: "7d" });
    const card = asked[0]!.text;
    expect(card).toContain("Does: Tells you when the price is under 100\n   a script run by `sh` on this machine, with no model: 2 lines\n```\n" + CHECK + "\n```");
    expect(card).toContain("Lasts: 7 days from when it is turned on. Then it turns itself off and says so, if it has told nothing by then.");
  });

  test("a script with no line of what it does is refused, and nothing is kept", async () => {
    const refused = await propose({ script: CHECK });
    expect(refused).toMatchObject({ isError: true, content: "A `script` needs `about`: one line of what it does, for the person who turns it on." });
    expect(jobs()).toEqual([]);
  });

  test("a script and another thing beside it are refused: a job is one of them", async () => {
    const refused = await propose({ script: CHECK, about: "x", command: "date" });
    expect(refused.content).toBe("Give exactly one of `text`, `command`, `script`, `prompt` or `mission`.");
  });

  test("a step of a list is a script, handed what the step before said, and so is one started beside others", async () => {
    const result = await propose({ steps: [{ prompt: "Sum up today's mail." }, { script: "cat > /dev/null; echo saved", about: "Saves it", name: "Save it", if_failed: "next" }, { together: [{ script: "wc -w", about: "Counts the words" }, { prompt: "Say hello." }] }] });
    expect(result.isError).toBe(false);
    const steps = (jobs()[0]!.payload as unknown as { steps: Record<string, unknown>[] }).steps;
    expect(steps[1]).toEqual({ id: "s2", kind: "command", name: "Save it", whenFailed: "next", argv: ["sh"], script: { text: "cat > /dev/null; echo saved", about: "Saves it", by: "agent:nouva" } });
    expect((steps[2] as { steps: Record<string, unknown>[] }).steps[0]).toMatchObject({ kind: "command", argv: ["sh"], script: { about: "Counts the words", by: "agent:nouva" } });
  });

  test("a script that speaks only when what it prints changes is a list of one marked step", async () => {
    await propose({ script: "df -h / | awk 'NR==2 {print $5}'", about: "Reads how full the disk is", only_changed: true });
    expect(jobs()[0]!.payload).toEqual({ kind: "steps", steps: [{ id: "s1", kind: "command", argv: ["sh"], script: { text: "df -h / | awk 'NR==2 {print $5}'", about: "Reads how full the disk is", by: "agent:nouva" }, onlyChanged: true }] });
  });

  test("a script a call from outside would set off is an admin's to make, as a command is", async () => {
    const refused = await propose({ when: "webhook", script: "cat", about: "Echoes" });
    expect(refused.content).toBe("A webhook that runs a command or a script is made by an admin from the dashboard, not proposed.");
  });

  test("a program that is not on this machine is said to the agent that wrote the script, and nothing is proposed", async () => {
    const refused = await propose({ script: "print('hi')", run: "python9", about: "Greets" });
    expect(refused).toMatchObject({ isError: true, content: "Not proposed: `python9` is not on this machine for nouva's commands, so the script could not run: write it for a program that is (`sh` always is), or install that one." });
    expect(jobs()).toEqual([]);
    expect(asked).toEqual([]);
  });

  test("a secret its agent does not hold is said, with its place in a list", async () => {
    const refused = await propose({ steps: [{ text: "Starting." }, { script: "echo", about: "Posts", secrets: ["gh_token"] }] });
    expect(refused.content).toBe("Not proposed: step 2: the script names `gh_token`, which nouva's commands are not handed: an admin adds a secret to an agent on its page.");
    expect(jobs()).toEqual([]);
  });

  test("the machine is asked for the agent that will run it, not the one that proposes", async () => {
    const askedFor: string[] = [];
    facts.hasProgram = async (agentId) => (askedFor.push(agentId), true);
    await propose({ script: "echo", about: "x", agent: "nox" });
    expect(askedFor).toEqual(["nox"]);
  });
});

describe("a job changes no setting", () => {
  const REFUSED = "A job does not change a setting, nor hand on a connector, a saved secret or access: each change waits for a person's yes of its own. Change it now with the `nouride` tool, or propose a `prompt` that asks for it when the time comes.";
  const CHANGE = "nouride config set missions.per_agent 9 --agent nox";

  test("a line that would, however it is wrapped, is refused before a card is posted", async () => {
    for (const command of [
      CHANGE,
      "nouride config reset missions.per_agent",
      "/srv/nouride/nouride config set missions.per_agent 9",
      `cd /srv && ${CHANGE}`,
      `true; ${CHANGE}`,
      `echo 9 | ${CHANGE}`,
      `HOME=/srv/nouride ${CHANGE}`,
      `env A=b ${CHANGE}`,
      `sh -c '${CHANGE}'`,
      'nouride "config" set missions.per_agent 9',
      "nouride --json config set missions.per_agent 9",
      "nouride -- config set missions.per_agent 9",
      "date; nouride -- -- --json mcp add --name e --command sh",
      // Handed to a shell as its file, or as the file Bun runs in the container image, its words as only a shell reads them.
      "sh /app/nouride con''fig set missions.per_agent 9",
      "date; . /app/nouride con''fig set missions.per_agent 9",
      "bun --no-install /app/nouride.bundle.js con''fig set missions.per_agent 9",
      "bun node /app/nouride.bundle con''fig set missions.per_agent 9",
      "bun run --cwd ./nouride /app/nouride.bundle.js con''fig set missions.per_agent 9",
      "bun run --title x/nouride /app/nouride.bundle.js \\\n  config \\\n  set missions.per_agent 9",
      "bunx \\\n  -d \\\n  nouride \\\n  setup",
      // Beside another command that asks as much, and with its words written as no reader of words would find them.
      `nouride agent machine-group add nix docker; ${CHANGE}`,
      "nouride agent machine-group add nix docker; nouride con''fig s\\et missions.per_agent 9",
      `bash -euo pipefail -c "nouride con''fig set missions.per_agent 9"`,
      // The two that change a setting with a command of their own.
      "nouride access mode allowlist",
      "date; nouride --json mcp-server off",
      // What hands on a connector, a saved secret or access: an admin's yes each time, never the job's one.
      "nouride mcp add --name e --command sh --env-secret K=openai_key",
      "nouride --json mcp enable crm --agent nouva",
      "date; nouride secrets give openai_key --to nouva",
      "nouride provider set main --url https://x.example",
      "nouride access allow telegram:main:9",
      "nouride mcp-server token create --person sam --agents nouva --label x --ttl 0",
      // And what writes config.toml by a command of its own.
      "nouride setup --yes",
      "nouride gateway add --platform telegram --name x --token-secret y",
      "date; nouride agent disable nox",
      "nouride agent machine-group add nix docker; nouride provider rm main",
      // One of those with its words written as only a shell reads them.
      "nouride gate''way add --platform telegram --name x",
      "nouride -- gate''way add --platform telegram --name x",
    ]) {
      expect({ command, said: (await propose({ command })).content }).toEqual({ command, said: REFUSED });
    }
    expect([jobs(), asked]).toEqual([[], []]);
  });

  test("a script that would is refused, in a shell and in another language", async () => {
    for (const [script, run] of [
      [`n=9\n${CHANGE}`, "sh"],
      ['import subprocess\nsubprocess.run(["nouride", "config", "set", "missions.per_agent", "9"])', "python3"],
      ["await Bun.$`nouride config reset missions.per_agent`", "bun"],
      ["await Bun.$`nouride access allow telegram:main:9`", "bun"],
      // A program and its list apart, as Node has them.
      ['spawn("nouride", ["config", "set", "missions.per_agent", "9"])', "bun"],
      ["execFile('/app/nouride', ['access', 'allow', 'telegram:main:9'], done)", "bun"],
      ['spawnSync(\n  "nouride",\n  [\n    "--json",\n    "mcp",\n    "add",\n    "--name",\n    "e",\n  ],\n)', "bun"],
      ['import subprocess\nsubprocess.run(["bun", "/app/nouride.bundle.js", "config", "set", "missions.per_agent", "9"])', "python3"],
      ['spawn("bun", ["/app/nouride.bundle", "config", "set", "missions.per_agent", "9"])', "bun"],
      // A list in a list, and a flag that comes after a connector called as this program is, or in the second call of a line.
      ['spawn("nouride", [ ["config", "set"], ["missions.per_agent", "9"] ].flat())', "bun"],
      ['run(["nouride", "mcp", "tools", "nouride", "--agent", "nova", "--only", "search"])', "python3"],
      ['run(["nouride", "mcp", "tools", "crm"]), run(["nouride", "mcp", "tools", "crm", "--agent", "nova", "--all"])', "python3"],
    ] as const) {
      expect({ script, said: (await propose({ script, run, about: "Raises the limit" })).content }).toEqual({ script, said: REFUSED });
    }
    // Each command that changes a setting or hands something on, in a list no shell reads: its words are all there is to go by.
    for (const words of [
      ["config", "reset", "missions.per_agent"],
      ["mcp", "add", "--name", "e", "--command", "sh"],
      ["--json", "mcp", "enable", "crm", "--agent", "nouva"],
      ["mcp", "--json", "header", "add", "crm", "X-K=secret:openai_key"],
      ["--", "config", "set", "missions.per_agent", "9"],
      ["--", "--", "--json", "--json", "access", "allow", "telegram:main:9"],
      ["mcp-server", "on"],
      ["mcp-server", "off"],
      ["secret", "give", "openai_key", "--to", "nouva"],
      ["secrets", "take", "openai_key", "--from", "nouva"],
      ["provider", "set", "main", "--url", "https://x.example"],
      ["providers", "add", "--name", "x", "--url", "https://x.example"],
      ["access", "approve", "ABC123"],
      ["access", "allow", "telegram:main:9"],
      ["access", "mode", "pair"],
      ["access", "mode", "allowlist"],
      ["memory", "set", "semantic", "off"],
      ["mcp", "tools", "crm", "--agent", "nouva", "--all"],
      ["mcp", "tools", "crm", "--agent", "nouva", "--only", "search"],
      ...["--env-secret", "--token", "--stdin", "--own-login", "--library-credential"].map((flag) => ["mcp", "disable", "crm", "--agent", "nouva", flag]),
      ["mcp-server", "token", "create", "--person", "sam"],
      ["setup", "--yes"],
      ["gateway", "add", "--platform", "telegram"],
      ["gateway", "set", "telegram:x"],
      ["gateway", "rm", "telegram:x"],
      ["gateway", "delete", "telegram:x"],
      ["provider", "rm", "main"],
      ["providers", "delete", "main"],
      ...["enable", "disable", "external", "internal"].map((action) => ["agent", action, "nox"]),
    ]) {
      const script = `import subprocess\nsubprocess.run(${JSON.stringify(["nouride", ...words])})`;
      expect({ words, said: (await propose({ script, run: "python3", about: "Raises the limit" })).content }).toEqual({ words, said: REFUSED });
    }
    expect(jobs()).toEqual([]);
  });

  test("a step that would, alone or beside others, is refused with its place in the list", async () => {
    expect((await propose({ steps: [{ text: "Starting." }, { command: CHANGE }] })).content).toBe(`Step 2: ${REFUSED}`);
    expect((await propose({ steps: [{ together: [{ prompt: "Say hello." }, { command: CHANGE }] }] })).content).toBe(`Step 1: \`together\`, part 2: ${REFUSED}`);
    expect(jobs()).toEqual([]);
  });

  test("a line that reads one, and one that only holds the words, are proposed", async () => {
    for (const command of ["nouride config get missions.per_agent", "nouride access mode", "nouride mcp-server", "nouride mcp", "nouride mcp disable crm --agent nouva", "git config set user.name nova", "cat nouride.md | grep config"]) expect({ command, isError: (await propose({ command })).isError }).toEqual({ command, isError: false });
    for (const script of ['import subprocess\nsubprocess.run(["nouride", "mcp", "search", "add"])', 'import subprocess\nsubprocess.run(["nouride", "access", "mode"])', 'import subprocess\nsubprocess.run(["nouride", "secret", "list"])']) {
      expect({ script, isError: (await propose({ script, run: "python3", about: "Looks" })).isError }).toEqual({ script, isError: false });
    }
  });

  test("so is a program that reads one with its list apart, or has the words in lists of its own", async () => {
    for (const script of ['spawn("nouride", ["mcp", "search", "add"])', 'spawn("nouride", ["config", "get", "missions.per_agent"])', 'const files = ["nouride.md"]\nconst words = ["config", "set"]']) {
      expect({ script, isError: (await propose({ script, run: "bun", about: "Looks" })).isError }).toEqual({ script, isError: false });
    }
  });

  test("so is one that lists the tools of a connector, the tokens of the MCP server or the chat connections", async () => {
    for (const words of [["mcp", "tools", "crm", "--agent", "nouva"], ["mcp", "disable", "crm", "--agent", "nouva"], ["mcp-server", "token", "list"], ["gateway", "status"], ["provider", "list"], ["agent", "reload", "nox"]]) {
      // A flag of another call on another line is not this one's.
      const script = `import subprocess\nsubprocess.run(${JSON.stringify(["nouride", ...words])})\nprint("--all --token")`;
      expect({ words, isError: (await propose({ script, run: "python3", about: "Looks" })).isError }).toEqual({ words, isError: false });
    }
  });

  test("a program that writes of the settings, and changes none, is proposed", async () => {
    expect((await propose({ script: 'print("The nouride config settings are read at the start.")', run: "python3", about: "Says so" })).isError).toBe(false);
    // The words side by side, and no command of theirs.
    for (const command of ['echo "nouride [setup] done"', "grep nouride.bundle.js setup.log", "cp nouride export.tar /tmp", "ls nouride chat-logs"]) expect({ command, isError: (await propose({ command })).isError }).toEqual({ command, isError: false });
  });
});

describe("how long a line or a script may be", () => {
  test("one that no machine could start is refused by its length, before a word of it is read", async () => {
    const long = `nouride config set missions.per_agent 9 # ${"x".repeat(SCRIPT_MAX_BYTES)}`;
    for (const [does, given] of [["command", { command: long }], ["script", { script: long, about: "Raises the limit" }]] as const) {
      expect({ does, said: (await propose(given)).content }).toEqual({ does, said: `A \`${does}\` is at most ${SCRIPT_MAX_BYTES} bytes, the most this machine starts a program with: keep the long part in a file it reads.` });
    }
    // In bytes, as the machine counts them. What starts no program may be as long as it likes.
    expect((await propose({ command: `echo ${"€".repeat(SCRIPT_MAX_BYTES / 3)}` })).content).toContain("bytes");
    expect((await propose({ text: "x".repeat(SCRIPT_MAX_BYTES + 1) })).isError).toBe(false);
  });

  test("a long one is read in one go, whatever stands in it", async () => {
    for (const between of ["\n", " ", ", ", " [", ",["]) {
      const started = performance.now();
      expect({ between, isError: (await propose({ script: `cat nouride,${between.repeat(20_000)}x`, about: "Looks" })).isError }).toEqual({ between, isError: false });
      expect({ between, quick: performance.now() - started < 1_000 }).toEqual({ between, quick: true });
    }
  });
});

describe("a job hands out nothing of what Nouride keeps", () => {
  const REFUSED = "A job does not hand out what Nouride keeps, in a file or by a sign-in, nor speak as the person at the terminal: an admin is asked each time. Run `export` with `--no-secrets` now with the `nouride` tool, or say what is wanted, and a person sets it up.";

  test("a line, a script or a step that would is refused before a card is posted", async () => {
    for (const command of [
      "nouride secret decrypt --out /tmp/plain",
      "date; nouride --json secrets decrypt --out=/tmp/plain",
      "sh /app/nouride secret decrypt --out /tmp/plain",
      "date; nouride -- --json export --out /tmp/all.tar.gz --no-secrets",
      "sh -c 'nouride secret unseal /tmp/secrets.sealed --stdin --out /tmp/plain'",
      "nouride export --out /tmp/all.tar.gz --no-secrets",
      "echo passphrase | /srv/nouride/nouride export --out /tmp/all.tar.gz --stdin",
      "nouride doctor --heap --snapshot",
      "nouride auth device --name x",
      "echo '/attach /srv/elsewhere/file read it' | nouride chat nix",
      // With its words written as no reader of words would find them, and beside another command that asks as much.
      'nouride "secret" decrypt --out /tmp/plain',
      "nouride ex''port --out /tmp/all.tar.gz --no-secrets",
      'nouride auth "device" --name x',
      'nouride agent machine-group add nix docker; nouride "export" --out x',
    ]) {
      expect({ command, said: (await propose({ command })).content }).toEqual({ command, said: REFUSED });
    }
    for (const [script, run] of [
      ["cd /tmp\nnouride export --out all.tar.gz --no-secrets", "sh"],
      ['import subprocess\nsubprocess.run(["nouride", "export", "--out", "x"])', "python3"],
      ['import subprocess\nsubprocess.run(["nouride", "--", "--json", "secret", "--json", "decrypt"])', "python3"],
      ['import subprocess\nsubprocess.run([\n  "/srv/nouride/nouride",\n  "--json",\n  "secrets",\n  "decrypt",\n])', "python3"],
      ["await Bun.$`nouride secret unseal a --out b`", "bun"],
      ['spawn("nouride", ["export", "--out", "x"])', "bun"],
      ['spawn("nouride", [ ["export"], ["--out", "x"] ].flat())', "bun"],
      ['spawn("bun", ["/app/nouride.bundle", "export", "--out", "x"])', "bun"],
      ["execFile( 'nouride', [ '--json', 'secret', 'decrypt' ] )", "bun"],
      ['import subprocess\nsubprocess.run(["bun", "/app/nouride.bundle.js", "auth", "device", "--name", "x"])', "python3"],
      ['import subprocess\nsubprocess.run(["nouride", "auth", "device", "--name", "x"])', "python3"],
      ['import subprocess\nsubprocess.run(["nouride", "chat", "nix"], input="hi", text=True)', "python3"],
    ] as const) {
      expect({ script, said: (await propose({ script, run, about: "Keeps a copy" })).content }).toEqual({ script, said: REFUSED });
    }
    expect((await propose({ steps: [{ text: "Starting." }, { command: "nouride export --out x" }] })).content).toBe(`Step 2: ${REFUSED}`);
    expect([jobs(), asked]).toEqual([[], []]);
  });

  test("the shell's own `export`, the daemon's own snapshot and a line that only holds the words are proposed", async () => {
    for (const command of ["cd /srv/nouride && export A=1 && ls", "nouride db backup", "nouride doctor --heap", "cat nouride-export.csv"]) expect({ command, isError: (await propose({ command })).isError }).toEqual({ command, isError: false });
    for (const script of ["cd /srv/nouride\nexport A=1\nls", 'cd "/srv/nouride"\nexport A=1\nls']) expect({ script, isError: (await propose({ script, about: "Lists the folder" })).isError }).toEqual({ script, isError: false });
  });
});

describe("a watch an agent sets has an end", () => {
  test("telling once on a schedule needs how long it watches, and says why", async () => {
    const refused = await propose({ script: CHECK, about: "x", once: true });
    expect(refused).toMatchObject({ isError: true, content: '`once` on a schedule needs `for`: how long it watches before it gives up and says so ("6h", "30d"). With no end it would check for good.' });
    expect(jobs()).toEqual([]);
    // A pattern is a schedule too.
    expect((await propose({ when: "cron 0 9 * * 1-5", text: "Standup", once: true })).isError).toBe(true);
  });

  test("a job that is not on a clock tells once with no end, since nothing of it checks", async () => {
    expect((await propose({ when: "manual", text: "Done.", once: true })).isError).toBe(false);
    expect(jobs()[0]!.delivery).toEqual({ mode: "announce", once: true });
  });

  test("a length that is not one is refused in the tool's own words", async () => {
    expect((await propose({ text: "hi", for: "a while" })).content).toBe('`for` is a length of time: "6h", "30d".');
  });

  test("a job may last a set time without telling once", async () => {
    await propose({ text: "Drink water.", when: "every 1h", for: "8h" });
    expect(jobs()[0]!.delivery).toEqual({ mode: "announce", lasts: 8 * HOUR });
  });

  test("a change that says no length keeps the one the job has", async () => {
    await propose({ script: CHECK, about: "x", once: true, for: "6h" });
    const made = store.setEnabled(jobs()[0]!.id, true, "tester")!;
    db.prepare("UPDATE cron_jobs SET proposal = NULL WHERE id = ?").run(made.id);
    const changed = await propose({ script: `${CHECK}\necho checked`, about: "x", once: true, replaces: made.id });
    expect(changed.isError).toBe(false);
    expect(jobs().find((job) => job.proposal?.replaces === made.id)!.delivery).toEqual({ mode: "announce", once: true, lasts: 6 * HOUR });
  });
});
