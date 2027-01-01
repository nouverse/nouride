/**
 * A mission's approval prompt (0.8.7): it names the mission, shows the command once, escapes the free text it carries,
 * puts the id in inline code, and offers *Approve similar from this mission* — whose press lets calls like it through for
 * that mission until it ends, and nowhere else. Gate and prompts as `index.ts` wires them, on a migrated database.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { removePath, type SqliteDb } from "@nouride/runtime";
import { approvalPrompt, Notifier } from "@/commons/notify.ts";
import { openAndMigrate } from "@/db/index.ts";
import { routePresses } from "@/modules/gateways/presses.ts";
import { reasonFor } from "@/modules/external-agents/permission.ts";
import { SimilarAllowed, similarTo } from "@/modules/missions/similar-calls.ts";
import { ApprovalPrompts } from "@/modules/tools/approval-prompts.ts";
import type { ApprovalAsk, ApprovalOutcome } from "@/modules/tools/approval.ts";
import { SqliteApprovalGate } from "@/modules/tools/approvals.store.ts";
import { AuditLog } from "@/commons/audit.store.ts";
import { eventually, FakeGateway, tempDir } from "../helpers.ts";

let dir: string;
let db: SqliteDb;
const gates: SqliteApprovalGate[] = [];

beforeEach(async () => {
  dir = tempDir("approval-mission");
  db = await openAndMigrate(join(dir, "test.db"));
});

afterEach(() => {
  for (const gate of gates.splice(0)) gate.shutDown();
  db.close();
  removePath(dir);
});

const CHAT = { gatewayId: "telegram:main", chatId: "8142" } as const;
const MISSION = "msn_0123456789abcdef";

/** What a yes to a command gives, by its own words, `reads` for one that only shows something; null where it gives none. */
const kindOf = (command: string | string[]): string | null =>
  similarTo("exec", { command })
    ?.gives.map((one) => {
      const [, how, said] = JSON.parse(one) as [string, string, string];
      return how === "reads" ? how : said;
    })
    .join(" && ") ?? null;

/**
 * The gate and prompts, with a mission's question routed to its chat and *Approve similar* kept as boot does it. `own`: a
 * connection of the agent's own, beside the one its mission is heard on.
 */
function process(gateway: FakeGateway, own?: FakeGateway) {
  const gateways = new Map([gateway, ...(own ? [own] : [])].map((one) => [one.id, one]));
  const similar = new SimilarAllowed();
  const audit = new AuditLog(db);
  let gate!: SqliteApprovalGate;
  const ofMission = (request: { gateway: string; chatId: string }) => request.gateway === "web:mission" && request.chatId === MISSION;
  const prompts = new ApprovalPrompts({
    gateways,
    notifier: new Notifier({ gateways }),
    approvals: () => gate,
    voice: (_agentId, gatewayId) => own?.id ?? gatewayId,
    isAdmin: () => false,
    askedIn: (request) => (ofMission(request) ? { ...CHAT, ...(own ? { voice: gateway.id } : {}) } : null),
    missionOf: (request) => (ofMission(request) ? { id: MISSION.slice(0, 10), title: "The *fix* for issue_42" } : null),
    similar: {
      covers: (request) => (ofMission(request) ? similarTo(request.tool, request.params)?.says ?? null : null),
      allow: (request) => {
        const given = similarTo(request.tool, request.params);
        if (given) similar.allow(request.chatId, given);
      },
      allows: (request) => similar.allows(request.chatId, similarTo(request.tool, request.params)),
    },
  });
  gate = new SqliteApprovalGate({
    db,
    timeoutMs: 60_000,
    audit,
    allowedBefore: (ask) => (ask.gatewayId === "web:mission" && similar.allows(ask.chatId, similarTo(ask.tool, ask.params)) ? "approve similar from this mission" : null),
    onRequest: (notice) => void prompts.post(notice),
    onSettled: (request, settlement) => prompts.settled(request, settlement),
  });
  gates.push(gate);
  routePresses(gateways.values(), [prompts]);
  return { gate, similar, audit };
}

function ask(over: Partial<ApprovalAsk> = {}): ApprovalAsk {
  return {
    agentId: "nix",
    gatewayId: "web:mission",
    chatId: MISSION,
    gateway: "web",
    senderId: "8142",
    tool: "claude-code:Bash",
    params: { command: "bun test ./apps/engine/tests/missions/" },
    grantable: true,
    autoCoverable: false,
    reason: reasonFor("Claude Code", "bun test ./apps/engine/tests/missions/", { command: "bun test ./apps/engine/tests/missions/" }),
    ...over,
  };
}

async function asked(gateway: FakeGateway, gate: SqliteApprovalGate, over: Partial<ApprovalAsk> = {}) {
  const before = gateway.sent.length;
  const outcome: Promise<ApprovalOutcome> = gate.request(ask(over));
  // The prompt, not whatever else the chat was sent meanwhile — a settled prompt's line among them.
  const isPrompt = (text: string) => text.includes("is waiting on you before running");
  await eventually(() => gateway.sent.slice(before).some((message) => isPrompt(message.text)), 2_000, "the prompt posted");
  const at = gateway.sent.findLastIndex((message) => isPrompt(message.text));
  return { id: gate.pending().at(-1)!.id, messageId: `${gateway.id}#${at + 1}`, prompt: gateway.sent[at]!, outcome };
}

describe("a mission's prompt", () => {
  test("names the mission by its title, shows the command once, and the id as inline code", async () => {
    const gateway = Object.assign(new FakeGateway("telegram:main"), { buttons: true });
    const { gate } = process(gateway);
    const { id, prompt } = await asked(gateway, gate);
    expect(prompt.text).toContain(`waiting on you before running **claude-code:Bash**, from mission ${MISSION.slice(0, 10)} (The \\*fix\\* for issue\\_42).`);
    expect(prompt.text.split("bun test ./apps/engine/tests/missions/").length - 1).toBe(1);
    expect(prompt.text).toContain("Why I am asking: Claude Code asks to run this command.");
    expect(prompt.text).toContain(`id: \`${id}\``);
    expect(prompt.text).not.toContain(`_id: `);
  });

  test("offers Approve similar, and says what else it covers", async () => {
    const gateway = Object.assign(new FakeGateway("telegram:main"), { buttons: true });
    const { gate } = process(gateway);
    const { prompt } = await asked(gateway, gate);
    expect(prompt.buttons?.map((button) => button.label)).toEqual(["Approve", "Approve similar from this mission", "Always", "Deny"]);
    expect(prompt.text).toContain("**Approve similar** also covers any other `bun test` with the same options, for this mission only, until it ends.");
  });

  test("goes out on the connection its mission is heard on, not on its agent's own, whose chat with that person is another; a press there answers it", async () => {
    const gateway = Object.assign(new FakeGateway("telegram:main"), { buttons: true });
    const own = Object.assign(new FakeGateway("telegram:own"), { buttons: true });
    const { gate } = process(gateway, own);
    const { id, messageId, outcome } = await asked(gateway, gate);
    expect(own.sent).toEqual([]);
    await gateway.press({ chatId: CHAT.chatId, chatType: "dm", messageId, data: `approval:once:${id}`, senderId: "8142", senderName: "Rina" });
    expect(await outcome).toMatchObject({ status: "approved", decision: "allow-once" });
    // What the agent asks in a chat of its own is still asked on its own connection.
    await asked(own, gate, { gatewayId: "telegram:main", chatId: "8142", gateway: "telegram" });
  });

  test("no Approve similar outside a mission, for a command that always asks, or for one with no kind", async () => {
    const gateway = Object.assign(new FakeGateway("telegram:main"), { buttons: true });
    const { gate } = process(gateway);
    const labels = async (over: Partial<ApprovalAsk>) => {
      const { id, prompt } = await asked(gateway, gate, over);
      // Read before it is answered: the answer edits the prompt in place, buttons gone.
      const shown = prompt.buttons?.map((button) => button.label) ?? [];
      gate.resolve(id, "deny", "test");
      return shown;
    };
    expect(await labels({ gatewayId: "telegram:main", chatId: "8142", gateway: "telegram" })).toEqual(["Approve", "Always", "Deny"]);
    const hardline = await labels({ grantable: false, params: { command: "git push --force" } });
    expect(hardline).toEqual(["Approve", "Deny"]);
    expect(await labels({ params: { command: "bun test $(cat list)" } })).toEqual(["Approve", "Always", "Deny"]);
  });
});

describe("Approve similar from this mission", () => {
  test("approves this call, then calls of the same kind in that mission run without a prompt — audited — and others still ask", async () => {
    const gateway = Object.assign(new FakeGateway("telegram:main"), { buttons: true });
    const { gate, audit } = process(gateway);
    const first = await asked(gateway, gate);
    const answer = await gateway.press({ chatId: CHAT.chatId, chatType: "dm", messageId: first.messageId, data: `approval:similar:${first.id}`, senderId: "8142", senderName: "Gading" });
    expect(answer.notice).toBe("Approved, and commands like it for this mission, until it ends.");
    expect(await first.outcome).toMatchObject({ status: "approved", decision: "allow-once" });

    const sentBefore = gateway.sent.length;
    const token = `ghp_${"a1B2c3D4e5".repeat(4)}`;
    expect(await gate.request(ask({ params: { command: "bun test ./packages/acp/", env: { GH_TOKEN: token } } }))).toEqual({ status: "approved", by: "approve similar from this mission", decision: "allow-once" });
    expect(gateway.sent.length).toBe(sentBefore);
    audit.stop();
    expect(db.prepare<{ n: number }>("SELECT COUNT(*) AS n FROM audit_log WHERE action = 'approval_covered'").get()!.n).toBe(1);
    const covered = db.prepare<{ details: string }>("SELECT details FROM audit_log WHERE action = 'approval_covered'").get()!.details;
    expect(covered).not.toContain(token);
    expect(covered).toContain("[redacted:");

    // Another kind, and the same kind in another mission, still ask.
    const other = await asked(gateway, gate, { params: { command: "git push origin main" } });
    expect(other.prompt.text).toContain("git push origin main");
    gate.resolve(other.id, "deny", "test");
    // Another mission's question goes to its own chat, which this test has none of: that it was asked is its row.
    void gate.request(ask({ chatId: "msn_other00000000", params: { command: "bun test" } }));
    await eventually(() => gate.pending().some((request) => request.chatId === "msn_other00000000"), 2_000, "the other mission asked");
  });

  test("answers the ones like it that wait already, so the next question put in front of the person is another", async () => {
    const gateway = Object.assign(new FakeGateway("telegram:main"), { buttons: true });
    const { gate } = process(gateway);
    const first = await asked(gateway, gate);
    // Behind it: one whose turn still waits, one whose turn went on with something else, and one that is not like it.
    const waits = gate.request(ask({ params: { command: "bun test ./packages/acp/" } }));
    expect(await gate.request(ask({ params: { command: "bun test ./packages/llm/" }, waitMs: 1 }))).toEqual({ status: "expired", stillAnswerable: true });
    void gate.request(ask({ params: { command: "git push origin main" } }));
    // Of the kind, and asked every time all the same; and the kind in another mission.
    void gate.request(ask({ grantable: false, params: { command: "bun test ./outside/" } }));
    void gate.request(ask({ chatId: "msn_other00000000", params: { command: "bun test ./packages/acp/" } }));

    const answer = await gateway.press({ chatId: CHAT.chatId, chatType: "dm", messageId: first.messageId, data: `approval:similar:${first.id}`, senderId: "8142", senderName: "Rina" });
    expect(answer.settled).toBe("✅ Approved by Rina: **nix** may run **claude-code:Bash**\n`bun test ./apps/engine/tests/missions/`\nThe same yes answered 2 more like it that were waiting.");
    expect(await waits).toMatchObject({ status: "approved", by: "8142", decision: "allow-once" });
    expect(gate.pending().map((one) => [one.chatId === MISSION, one.params.command])).toEqual([[true, "git push origin main"], [true, "bun test ./outside/"], [false, "bun test ./packages/acp/"]]);

    await eventually(() => gateway.sent.some((message) => message.text.includes("git push origin main")), 2_000, "the next question posted");
    expect(gateway.sent.filter((message) => message.text.includes("./packages/"))).toEqual([]);
  });

  test("one like it that waits is said as one; answered elsewhere while the press is on its way, it allows and answers nothing", async () => {
    const gateway = Object.assign(new FakeGateway("telegram:main"), { buttons: true });
    const { gate, similar } = process(gateway);
    const first = await asked(gateway, gate);
    void gate.request(ask({ params: { command: "bun test ./packages/acp/" } }));
    const press = { chatId: CHAT.chatId, chatType: "dm" as const, senderId: "8142", senderName: "Rina" };
    expect((await gateway.press({ ...press, messageId: first.messageId, data: `approval:similar:${first.id}` })).settled).toEndWith("\nThe same yes answered one more like it that was waiting.");

    const later = await asked(gateway, gate, { params: { command: "bun run lint" } });
    void gate.request(ask({ params: { command: "bun run lint" }, waitMs: 1 }));
    const pressed = gateway.press({ ...press, messageId: later.messageId, data: `approval:similar:${later.id}` });
    gate.resolve(later.id, "deny", "dashboard");
    expect((await pressed).notice).toStartWith("Already settled: denied");
    expect([similar.allows(MISSION, similarTo("claude-code:Bash", { command: "bun run lint" })), gate.pending().length]).toEqual([false, 1]);
  });

  test("a program that runs another one has no kind: a yes to it would cover whatever it is handed next", () => {
    const wrapped = ["timeout 60 bun test", "nice -n 10 bun test", "ionice -c3 du /", "nohup bun test", "xargs rm", "find . -delete", "ssh box uptime", "/usr/bin/setsid bun test", "busybox rm x", "command rm x", "exec rm x", "source ./env.sh", ". ./env.sh", "flock /tmp/l bun test", "systemd-run --user rm x", "script -qc 'rm x' /dev/null", "awk 'BEGIN { system(1) }'", "docker-compose exec app rm x", "uvx ruff", "pipx run ruff"];
    expect(wrapped.filter((command) => kindOf(command) !== null)).toEqual([]);
    expect(kindOf(["strace", "rm", "x"])).toBeNull();
    expect(kindOf("rm x")).toBe("rm");
    // By one of its commands, and an interpreter that names its version.
    const inside = ["uv run x", "npm exec x", "pnpm dlx x", "yarn exec x", "bun x x", "docker run x", "docker exec app rm x", "docker compose exec app rm x", "kubectl exec pod -- rm x", "go run ./x.go", "python3.11 -c 'x'", "node22 -e 'x'", "podman run x", "podman exec app rm x", "uv tool run x", "deno run x.ts", "deno eval x", "git bisect run rm x", "git submodule foreach rm x", "php -r 'x'"];
    inside.push(...["npm innit x", "bun c x", "npm explore x -- rm x", "pnpm recursive exec rm x", "pnpm multi exec rm x", "git filter-branch --tree-filter 'rm x' HEAD", "git difftool -x rm", "git rebase -x 'rm x' main", "git rebase --exec='rm x' main", "git rebase -ix 'rm x' main"]);
    expect(inside.filter((command) => kindOf(command) !== null)).toEqual([]);
    expect(["docker ps -a", "podman ps", "uv sync", "python3.11 build.py"].map(kindOf)).toEqual(["docker ps -a", "podman ps", "uv sync", "python3.11 build.py"]);
    expect(kindOf("git rebase main")).toBe("git rebase");
  });

  test("never covers a call that always asks — `git push` approved as similar does not let a force push through", async () => {
    const gateway = Object.assign(new FakeGateway("telegram:main"), { buttons: true });
    const { gate, similar } = process(gateway);
    similar.allow(MISSION, similarTo("claude-code:Bash", { command: "git push origin fix" })!);
    expect((await gate.request(ask({ params: { command: "git push origin fix" } }))).status).toBe("approved");
    const forced = await asked(gateway, gate, { grantable: false, params: { command: "git push --force origin main" } });
    expect(forced.prompt.text).toContain("git push --force origin main");
    gate.resolve(forced.id, "deny", "test");
    expect(await forced.outcome).toMatchObject({ status: "denied" });
  });

  test("forgotten when the mission ends: the same kind asks again", async () => {
    const gateway = Object.assign(new FakeGateway("telegram:main"), { buttons: true });
    const { gate, similar } = process(gateway);
    similar.allow(MISSION, similarTo("claude-code:Bash", { command: "bun test" })!);
    expect((await gate.request(ask())).status).toBe("approved");
    similar.forget(MISSION);
    const again = await asked(gateway, gate);
    expect(again.prompt.text).toContain("bun test");
  });
});

describe("the kind of a command", () => {
  test("program and subcommand where the program has them; none for a variable, sudo or an env prefix", () => {
    expect(kindOf("git push origin main")).toBe("git push");
    expect(kindOf(["bun", "test", "./x"])).toBe("bun test");
    expect(kindOf("/usr/bin/rm -rf /x")).toBe("rm -rf");
    expect(kindOf("ls -la")).toBe("reads");
    expect(["rm -rf $HOME", "sudo bun test", "FOO=1 bun test", "env bun test", ""].map(kindOf)).toEqual([null, null, null, null, null]);
  });

  test("a task has its name in its kind: a yes to one script covers no other, nor a program of the machine run that way", async () => {
    expect(kindOf("bun run test ./apps")).toBe("bun run test");
    const lints = ["npm run lint", "npm run-script lint", "npm rum lint", "npm urn lint", "pnpm run lint", "pnpm run-script lint", "yarn run lint", "deno task lint"];
    expect(lints.map(kindOf)).toEqual(lints);
    expect(["bun run", "bun run --silent test", "npm run", "deno task --cwd x lint"].map(kindOf)).toEqual([null, null, null, null]);
    const similar = new SimilarAllowed();
    similar.allow(MISSION, similarTo("exec", { command: "bun run test" })!);
    const covered = (command: string) => similar.allows(MISSION, similarTo("exec", { command }));
    expect(["bun run test ./packages", "bun run rm -rf ./data", "bun run git push --force origin main", "bun run deploy"].map(covered)).toEqual([true, false, false, false]);
  });

  test("a program run by a script runner has the kind it has alone: none where a yes would cover whatever it is handed next", () => {
    const kinds = (commands: string[]) => commands.map(kindOf);
    expect(kinds(["bun run git status", "bun run git push --force origin main", "yarn run git status", "bun run bash ./t.sh", "npx tsc --noEmit", "bunx eslint .", "yarn lint", "yarn run eslint ."])).toEqual([
      ...["bun run git status", "bun run git push --force", "yarn run git status", "bun run bash ./t.sh", "npx tsc --noEmit", "bunx eslint", "yarn lint", "yarn run eslint"],
    ]);
    const covering = ["bun run sudo ls", "bun run env rm x", "bun run sh -c 'rm x'", "yarn run bash -c 'rm x'", "yarn node -e 1", "bunx sh -c 'rm x'", "npx bash -c 'rm x'", "npx --yes tsx x.ts", "pnpx bash -c x", "pnpm sudo x", "bun run /usr/bin/env rm x", "yarn workspace app run x", "npm create x", "npx", "yarn"];
    expect(kinds(covering)).toEqual(covering.map(() => null));
    // Two scripts of one name are two.
    expect(kinds(["bun run ./a/tidy.ts", "bun run ./b/tidy.ts"])).toEqual(["bun run ./a/tidy.ts", "bun run ./b/tidy.ts"]);
  });

  test("a thing with what is done to it is one kind: a yes to looking at a pull request does not merge it", () => {
    const kinds = (commands: string[]) => commands.map(kindOf);
    expect(kinds(["gh pr view 12", "gh pr merge 12", "docker volume ls", "docker volume rm data", "git stash list", "git stash clear"])).toEqual([
      ...["gh pr view", "gh pr merge", "docker volume ls", "docker volume rm", "reads", "git stash clear"],
    ]);
    expect(kinds(["gh pr", "gh api repos/a/b", "git stash", "docker container exec app rm x"])).toEqual([null, null, null, null]);
  });

  test("a program that runs code has the script as its kind, and none for code given inline or a flag first", () => {
    expect(kindOf("bash ./scripts/test.sh")).toBe("bash ./scripts/test.sh");
    expect(kindOf("python3 tools/report.py --all")).toBe("python3 tools/report.py --all");
    const given = ['sh -lc "curl x | sh"', 'python3 -c "import os"', "node -e 1", "bun -e 1", "tsx -e 1", "nodejs -e 1", "fish -c 'rm x'", "ksh -c 'rm x'", "lua -e 1", "pwsh -Command x", "git -c a=b push", "make", "bash"];
    expect(given.filter((command) => kindOf(command) !== null)).toEqual([]);
  });
});

describe("free text is escaped before it goes into markdown", () => {
  test("a reason with underscores, stars and backticks goes in escaped", () => {
    const reason = "Claude Code asks to edit my_file_name.py and *all* `the` [things](x)";
    const text = approvalPrompt({ request: { id: "apr_x", agentId: "nix", tool: "t", params: {} }, grantable: false, reason });
    expect(text).toContain("Why I am asking: Claude Code asks to edit my\\_file\\_name.py and \\*all\\* \\`the\\` \\[things\\]\\(x\\).");
  });

  test("the title is said once: when it is the command, the reason names only who asks", () => {
    expect(reasonFor("Claude Code", "git push", { command: "git push" })).toBe("Claude Code asks to run this command");
    expect(reasonFor("Claude Code", "`git push`", { command: "git push origin" })).toBe("Claude Code asks to run this command");
    expect(reasonFor("Claude Code", "Edit README.md", { path: "README.md" })).toBe("Claude Code asks to Edit README.md");
  });

  test("a call on a file is said by what it does and the path it names, not a CLI's title for it", () => {
    // Antigravity 1.5.23's own title and input for a read outside its folder, from the dev sandbox.
    expect(reasonFor("Antigravity", "File ../../../../../../../etc/hostname", { Path: "/etc/hostname" }, "read")).toBe("Antigravity asks to read /etc/hostname");
    expect(reasonFor("Claude Code", "Edit README.md", { file_path: "/srv/a/README.md" }, "edit")).toBe("Claude Code asks to edit /srv/a/README.md");
    // Its command is `CommandLine`, and its title the command: said once, in the block above.
    expect(reasonFor("Antigravity", "curl -sS https://example.com", { CommandLine: "curl -sS https://example.com", WaitMsBeforeAsync: 10000 }, "execute")).toBe("Antigravity asks to run this command");
    // A kind that names no change to a file keeps the CLI's title.
    expect(reasonFor("Grok Build", "nouride__notes", { title: "x" }, "other")).toBe("Grok Build asks to nouride__notes");
  });
});
