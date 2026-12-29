/**
 * A command that prints credentials (`tools/credential-output.ts`), end to end through the real `exec`: every value a
 * `$TMP_SECRET_…` handle held for the conversation, usable by the next command and never seen.
 *
 * The live case (2026-10-21): `ssh proxmox "pct exec 106 -- cat /root/nougate/.env"` put a database password into the
 * conversation. Here `ssh` is a shell function that prints a fake copy of that file — the command line is the one that
 * ran, and nothing leaves the machine.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TransientSecrets } from "@nouride/secrets";
import type { ToolContext } from "@nouride/shared";
import { DEFAULT_CONFIG } from "@/modules/config/defaults.ts";
import { OutputCapture } from "@/modules/tools/builtins/exec-output.ts";
import { printedAfter, printedOutput, printedSource } from "@/modules/tools/credential-output.ts";
import { secretScope } from "@/modules/tools/held-secrets.ts";
import { createBuiltinTools } from "@/modules/tools/registry.ts";
import { workOf } from "../wait.ts";

const dir = mkdtempSync(join(tmpdir(), "nouride-printed-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const PASSWORD = "HarborLight2404";
const DB_URL = `postgres://postgres:${PASSWORD}@192.0.2.10:5432/nougate`;
const KEY = ["-----BEGIN OPENSSH PRIVATE KEY-----", "b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAAAMwAAAAtzc2gtZW", "-----END OPENSSH PRIVATE KEY-----"];
const STORE_VALUE = "stored-Value-9xW2vB7nM4";
const REMOTE_ENV = [
  "# nougate",
  `DB_URL="${DB_URL}"`,
  "PASSWORD=hunter2",
  "PORT=5432",
  "NODE_ENV=production",
  "export API_TOKEN='abc def'",
  `SAME_AS_STORE=${STORE_VALUE}`,
  ...KEY,
  "",
].join("\n");
/** What the fake `ssh` prints: a file whose own name says nothing, so only the command line can tell what it is. */
const remote = join(dir, "remote-output.txt");
writeFileSync(remote, REMOTE_ENV);
const LIVE = `ssh() { cat '${remote}'; }; ssh proxmox "pct exec 106 -- cat /root/nougate/.env"`;

const where = { gatewayId: "telegram:nouva", chatId: "chat-1" };
const scope = secretScope(where);
const held = new TransientSecrets();
const sentInChat = held.hold("chat-Sent-Zq9xW2vB7", { scope, label: "a password or key", from: "u1" });

const security = { ...DEFAULT_CONFIG.security, exec: { ...DEFAULT_CONFIG.security.exec, mode: "full" as const, ask: "off" as const } };
const base = { security, web: {} as never, memory: {} as never };
const tools = createBuiltinTools({ ...base, heldSecrets: held, ownSecrets: () => ({ store_token: STORE_VALUE }) });
const exec = tools.get("exec")!;

function ctx(over: Partial<ToolContext> = {}): ToolContext {
  return {
    agentId: "nouva",
    sessionId: "s",
    ...where,
    gateway: "telegram",
    senderId: "u1",
    chatType: "dm",
    workspaceDir: dir,
    agentDir: dir,
    workspaceRoots: [dir],
    turnId: "turn-1",
    signal: new AbortController().signal,
    ...over,
  };
}

const HANDLE = /\$TMP_SECRET_[0-9A-F]{12}/g;
const handleOf = (content: string, key: string): string => new RegExp(`${key}=["']?(\\$TMP_SECRET_[0-9A-F]{12})`).exec(content)?.[1] ?? "";

describe("the live case: a .env printed over ssh", () => {
  let first = "";

  test("every value is a handle, every key and every harmless value stays, and the result says how to use them", async () => {
    const result = await exec.execute({ command: LIVE }, ctx());
    first = result.content;
    expect(first).not.toContain(PASSWORD);
    expect(first).not.toContain("hunter2");
    expect(first).not.toContain("abc def");
    expect(first).not.toContain("BEGIN OPENSSH");
    expect(first).toMatch(/DB_URL="\$TMP_SECRET_[0-9A-F]{12}"/);
    expect(first).toMatch(/PASSWORD=\$TMP_SECRET_[0-9A-F]{12}/);
    expect(first).toMatch(/export API_TOKEN='\$TMP_SECRET_[0-9A-F]{12}'/);
    expect(first).toContain("PORT=5432\nNODE_ENV=production\n");
    expect(first).toContain("# nougate");
    // A value the daemon already holds by name keeps that name, and gains no handle.
    expect(first).toContain("SAME_AS_STORE=[REDACTED:store_token]");
    expect(first).toContain(
      "[4 values from proxmox:/root/nougate/.env are held as $TMP_SECRET_… handles in this conversation for an hour: use them in a command, never print them; ask the person to keep one for good with secret_save. Only this output is masked: nothing the command read, wrote or committed was changed]",
    );
  });

  test("each handle is its own value, labelled with its key and the file it came from", () => {
    const db = handleOf(first, "DB_URL");
    expect(held.get(db, scope)).toMatchObject({ value: DB_URL, label: "DB_URL in proxmox:/root/nougate/.env" });
    expect(held.get(handleOf(first, "PASSWORD"), scope)?.value).toBe("hunter2");
    expect(held.get(handleOf(first, "API_TOKEN"), scope)?.value).toBe("abc def");
    const key = held.heldIn(scope).find((secret) => secret.label === "private key in proxmox:/root/nougate/.env");
    expect(key && held.get(key.handle, scope)?.value).toBe(KEY.join("\n"));
  });

  test("the next command uses one: handed the real value in its environment, and what it prints is masked", async () => {
    const db = handleOf(first, "DB_URL");
    const counted = await exec.execute({ command: `printf '%s' "${db}" | wc -c` }, ctx());
    expect(counted.content.trim()).toBe(String(DB_URL.length));
    const echoed = await exec.execute({ command: `echo "${db}"` }, ctx());
    expect(echoed.content).not.toContain(PASSWORD);
  });

  test("a piece of the URL that carries its password is masked too — the password is held on its own", async () => {
    // A URL is matched only whole, so `${DB_URL%%@*}` — scheme, user and password — matched nothing before.
    const db = handleOf(first, "DB_URL").slice(1);
    const piece = await exec.execute({ command: `v="$${db}"; echo "\${v%%@*}"; echo "only:\${v#*postgres:}"` }, ctx());
    expect(piece.content).toContain("postgres://postgres:");
    expect(piece.content).not.toContain(PASSWORD);
    // Not a second line in the note: it is the same credential.
    expect(held.heldIn(scope).some((secret) => secret.label.endsWith("(its password)"))).toBe(true);
  });

  test("printed again, the same values are the same handles — nothing new is held", async () => {
    const before = held.heldIn(scope).length;
    const again = await exec.execute({ command: LIVE }, ctx());
    expect(again.content.match(HANDLE)?.sort()).toEqual(first.match(HANDLE)?.sort());
    expect(held.heldIn(scope)).toHaveLength(before);
    // The credential sent in chat earlier is still held.
    expect(held.get(sentInChat, scope)).toBeDefined();
  });
});

describe("a file with many variables", () => {
  test("forty-five values are forty-five handles, all kept — none pushes another out", async () => {
    const big = join(dir, "big-output.txt");
    writeFileSync(big, Array.from({ length: 45 }, (_, i) => `VAR_${i}=value-${i}-x9Q`).join("\n") + "\n");
    const many = new TransientSecrets();
    const tool = createBuiltinTools({ ...base, heldSecrets: many }).get("exec")!;
    const result = await tool.execute({ command: `cat '${big}' # what /srv/app/.env.production holds` }, ctx());
    const handles = result.content.match(HANDLE) ?? [];
    expect(new Set(handles).size).toBe(45);
    expect(many.heldIn(scope)).toHaveLength(45);
    expect(handles.map((handle) => many.get(handle, scope)?.value)).toEqual(Array.from({ length: 45 }, (_, i) => `value-${i}-x9Q`));
    expect(many.heldIn(scope)[0]?.label).toBe("VAR_0 in /srv/app/.env.production");
  });
});

describe("other things that print credentials", () => {
  const run = async (command: string, file: string, over: Partial<ToolContext> = {}) => {
    const path = join(dir, `${file}.txt`);
    return { path, run: (text: string) => (writeFileSync(path, text), exec.execute({ command: command.replaceAll("FILE", path) }, ctx(over))) };
  };

  test("`printenv` on another host", async () => {
    const { run: go } = await run(`ssh() { cat 'FILE'; }; ssh box printenv`, "printenv");
    const result = await go("HOME=/root\nSHLVL=1\nAPI_KEY=k-123456\n");
    expect(result.content).toMatch(/^HOME=\/root\nSHLVL=1\nAPI_KEY=\$TMP_SECRET_[0-9A-F]{12}\n/);
    expect(held.get(handleOf(result.content, "API_KEY"), scope)?.label).toBe("API_KEY from printenv on box");
  });

  test("`kubectl get secret -o yaml`: what the Secret holds, and nothing else", async () => {
    const { run: go } = await run(`kubectl() { cat 'FILE'; }; kubectl get secret db -o yaml`, "kube");
    const result = await go("apiVersion: v1\ndata:\n  password: aHVudGVyMg==\nkind: Secret\nmetadata:\n  name: db\n");
    expect(result.content).toMatch(/ {2}password: \$TMP_SECRET_[0-9A-F]{12}\nkind: Secret\nmetadata:\n {2}name: db/);
    expect(result.content).not.toContain("aHVudGVyMg==");
  });

  test("`.env.example` keeps its placeholders — only a secret's shape goes", async () => {
    const { run: go } = await run(`cat 'FILE' # .env.example`, "example");
    const result = await go("API_KEY=your-key-here\nDB_URL=postgres://app:pass2024x@db:5432/app\n");
    expect(result.content).toContain("API_KEY=your-key-here\n");
    expect(result.content).toMatch(/DB_URL=postgres:\/\/app:\$TMP_SECRET_[0-9A-F]{12}@db:5432\/app/);
  });

  test("a pattern that names a credential file is not one: a commit message stays as it was written", async () => {
    // Live (2026-10-23): a check before a commit, `grep -iE 'credential|\.env|\.key|token'`, was split at its `|` and
    // `\.key` taken for a private key, so every `key: value` line it printed was masked — `git log`'s "feat: …" became
    // "feat: $TMP_SECRET_…", and the agent rewrote and force-pushed a commit that was never wrong.
    const result = await exec.execute({ command: "printf 'feat: friendly tone for nouva\n' | grep -iE 'credential|\\.env|\\.key|feat'" }, ctx());
    expect(result.content).toBe("feat: friendly tone for nouva");
  });

  test("a command that names no such thing is left exactly as it printed", async () => {
    const result = await exec.execute({ command: "printf 'PASSWORD=swordfish-42\\nPORT=5432\\n'" }, ctx());
    expect(result.content).toBe("PASSWORD=swordfish-42\nPORT=5432");
  });

  test("no conversation to hold a handle in: masked by key instead — never left", async () => {
    const masked = createBuiltinTools(base).get("exec")!;
    const result = await masked.execute({ command: LIVE }, ctx());
    expect(result.content).toContain('DB_URL="[REDACTED:DB_URL]"');
    expect(result.content).toContain("PASSWORD=[REDACTED:PASSWORD]");
    expect(result.content).not.toContain(PASSWORD);
    expect(result.content).toContain("[5 values from proxmox:/root/nougate/.env were masked: this run has no conversation to hold them in. Only this output is masked: nothing the command read, wrote or committed was changed]");
  });

  test("a background one: its log goes through the same swap before the exact masking", async () => {
    let filter: (() => { push(text: string): string; end(): string }) | undefined;
    const background = createBuiltinTools({ ...base, heldSecrets: held, startJob: (job) => ((filter = job.filter), { id: "job_1", logPath: "/dev/null" }) }).get("exec")!;
    await background.execute({ command: `sleep 1; ${LIVE}`, background: true }, ctx());
    const stream = filter!();
    const logged = stream.push(REMOTE_ENV) + stream.end();
    expect(logged).not.toContain(PASSWORD);
    expect(logged).toMatch(/DB_URL="\$TMP_SECRET_[0-9A-F]{12}"/);
  });
});

describe("the interactive session", () => {
  test("given a line that prints a credential file, what it prints from then on is handles", async () => {
    const session = tools.get("session")!;
    const started = await session.execute({ action: "start", command: "sh" }, ctx());
    const id = /Session (\S+) started/.exec(started.content)![1]!;
    const secret = join(dir, ".env");
    writeFileSync(secret, `TOKEN=tok-Zq9xW2vB7nM4\n`);
    const shown = await session.execute({ action: "send", id, input: `cat '${secret}'` }, ctx());
    await session.execute({ action: "close", id }, ctx());
    expect(shown.content).not.toContain("tok-Zq9xW2vB7nM4");
    expect(shown.content).toMatch(/TOKEN=\$TMP_SECRET_[0-9A-F]{12}/);
    expect(shown.content).toContain("held as $TMP_SECRET_… handles");
  });

  test("a last line with no end to it is read too", async () => {
    const own = new TransientSecrets();
    const session = createBuiltinTools({ ...base, heldSecrets: own }).get("session")!;
    const started = await session.execute({ action: "start", command: ["sh", "-c", "read line; printf DOOR=plum-at-the-end; sleep 20"] }, ctx());
    const id = /Session (\S+) started/.exec(started.content)![1]!;
    const shown = await session.execute({ action: "send", id, input: "cat not-here/.env" }, ctx());
    await session.execute({ action: "close", id }, ctx());
    expect(shown.content).toMatch(/DOOR=\$TMP_SECRET_[0-9A-F]{12}/);
    expect(Object.values(own.values())).toEqual(["plum-at-the-end"]);
  });

  test("and a search on a later line says no less of what is still printed", async () => {
    const own = new TransientSecrets();
    const session = createBuiltinTools({ ...base, heldSecrets: own }).get("session")!;
    const id = /Session (\S+) started/.exec((await session.execute({ action: "start", command: "sh" }, ctx())).content)![1]!;
    await session.execute({ action: "send", id, input: "cat not-here/.env" }, ctx());
    const later = await session.execute({ action: "send", id, input: "grep -c x /dev/null; printf 'DOOR=%s\\n' plum-of-the-file" }, ctx());
    await session.execute({ action: "close", id }, ctx());
    expect(later.content).toMatch(/DOOR=\$TMP_SECRET_[0-9A-F]{12}/);
    expect(Object.values(own.values())).toEqual(["plum-of-the-file"]);
  });

  test("and a file named on a later line that is not there is said to be, by its name", async () => {
    const own = new TransientSecrets();
    const session = createBuiltinTools({ ...base, heldSecrets: own }).get("session")!;
    const id = /Session (\S+) started/.exec((await session.execute({ action: "start", command: "sh" }, ctx())).content)![1]!;
    await session.execute({ action: "send", id, input: "cat not-here/.env" }, ctx());
    const later = await session.execute({ action: "send", id, input: "cat list-of-plants" }, ctx());
    await session.execute({ action: "close", id }, ctx());
    expect(later.content).toMatch(/list-of-plants.*No such file or directory/);
    expect(Object.keys(own.values())).toEqual([]);
    // What the first line was still at when the second was typed is known by its own words.
    expect([...printedAfter(printedSource(["cat first/.env"])!, "cat second/list").words]).toEqual(expect.arrayContaining(["first/.env", "list"]));
  });
});

describe("the spill file", () => {
  test("output too big to hold goes to disk with the handles in it, never the values", () => {
    const spoolPath = join(dir, "spool.log");
    const printed = printedOutput({ kind: "file", name: ".env", words: new Set() }, { held, ctx: ctx(), known: {} });
    const capture = new OutputCapture({ spoolPath, env: {}, diskCapChars: 1_000_000, memoryChars: 16, excerptChars: 64, printed: printed.filter });
    for (const line of REMOTE_ENV.split("\n")) capture.push("stdout", `${line}\n`);
    capture.push("stdout", "x".repeat(2000));
    const captured = capture.finish();
    expect(captured.spooled).toBe(true);
    const onDisk = readFileSync(spoolPath, "utf8");
    expect(onDisk).not.toContain(PASSWORD);
    expect(onDisk).not.toContain("hunter2");
    expect(onDisk).toMatch(/DB_URL="\$TMP_SECRET_[0-9A-F]{12}"/);
  });
});

describe("a credential file the command line does not name in full", () => {
  const garden = join(dir, "garden");
  mkdirSync(join(garden, "app"), { recursive: true });
  mkdirSync(join(garden, "locales", "en"), { recursive: true });
  writeFileSync(join(garden, "app", ".env.local"), "DOOR=plum-Zq9xW2vB\nPORT=8080\n");
  writeFileSync(join(garden, "locales", "en", "auth.json"), '{\n  "DOOR": "The door"\n}\n');
  writeFileSync(join(garden, "gate.ts"), 'const at = { DOOR: "a door" };\nconst url = import.meta.env.URL || "https://192.0.2.10/a/garden";\n');
  const run = async (command: string) => {
    const own = new TransientSecrets();
    const { content } = await createBuiltinTools({ ...base, heldSecrets: own }).get("exec")!.execute({ command: `cd '${garden}' && ${command}` }, ctx());
    return { content, held: Object.values(own.values()) };
  };

  test("a pattern that begins as its name does", async () => {
    for (const command of ["cat app/.env*", "head -5 */.en*", "find . -name '.env*' -exec cat {} +"]) {
      const { content, held } = await run(command);
      expect({ command, held }).toEqual({ command, held: ["plum-Zq9xW2vB"] });
      expect(content).toContain("PORT=8080");
    }
  });

  test("a search that puts the file's name before the line, and no other file's lines", async () => {
    const { content, held } = await run("grep -rn DOOR .");
    expect(held).toEqual(["plum-Zq9xW2vB"]);
    expect(content).toMatch(/app\/\.env\.local:1:DOOR=\$TMP_SECRET_[0-9A-F]{12}/);
    expect(content).toContain('auth.json:2:  "DOOR": "The door"');
    expect(content).toContain('gate.ts:1:const at = { DOOR: "a door" };');
    expect(content).toContain("[1 value from a search is held as $TMP_SECRET_… handles");
    // Code that speaks of an env, up to its first colon, is no file's name.
    expect(await run("grep -h URL gate.ts")).toMatchObject({ content: 'const url = import.meta.env.URL || "https://192.0.2.10/a/garden";', held: [] });
  });
});

describe("a program's own line on the file", () => {
  // `cat .env` where there is none came back as `cat: $TMP_SECRET_…` and a note that a value was held; for an hour the
  // file's own path was masked out of everything said in that conversation.
  test("a file that is not there is said to be, and nothing is held for it", async () => {
    const own = new TransientSecrets();
    const alone = createBuiltinTools({ ...base, heldSecrets: own }).get("exec")!;
    const missing = await alone.execute({ command: "cat not-here/.env; ls -l not-here/.env; . ./not-here/.env" }, ctx());
    expect(missing.content.match(/not-here\/\.env.*: No such file or directory/g)).toHaveLength(3);
    expect(missing.content).not.toContain("TMP_SECRET_");
    expect(Object.keys(own.values())).toEqual([]);
    expect((await alone.execute({ command: "echo not-here/.env is still to be written" }, ctx())).content).toContain("not-here/.env is still to be written");
  });

  /** What a command that says `said` shows, and how many values are held for it. */
  const shown = (command: string, said: string): { out: string; held: number } => {
    const own = new TransientSecrets();
    const filter = printedOutput(printedSource(["sh", "-c", command])!, { held: own, ctx: ctx(), known: {} }).filter();
    const out = filter.push(said) + filter.end();
    return { out, held: Object.keys(own.values()).length };
  };

  test("as the programs word it: closed, a folder, a host that is away, a program that is not installed, `stat`'s table", () => {
    for (const [command, said] of [
      ["head -3 app/.env", "head: cannot open 'app/.env' for reading: Permission denied"],
      ["sed -n 1p app/.env", "sed: can't read app/.env: Is a directory"],
      ["awk 1 app/.env", 'awk: cannot open "app/.env" (No such file or directory)'],
      ["xargs -a app/.env", "xargs: Cannot open input file ‘app/.env’: No such file or directory"],
      ["while read l; do :; done < app/.env", "bash: line 1: app/.env: Permission denied"],
      ["cat ~/app/.env", "cat: /home/someone/app/.env: No such file or directory"],
      ["cat */.env", "cat: web/.env: Permission denied"],
      ["cat .env conf/*", "cat: conf/.npmrc: Permission denied"],
      ["python3 app/.env", "python3: can't open file '/srv/x/app/.env': [Errno 13] Permission denied"],
      ["node -e \"require('fs').readFileSync('app/.env')\"; cat app/.env", "Error: ENOENT: no such file or directory, open 'app/.env'"],
      ["jq .token auth.json", "bash: line 1: jq: command not found"],
      ["sudo cat /root/.env", "sudo: a password is required"],
      ["sudo cat /root/.env", 'sudo: The "no new privileges" flag is set, which prevents sudo from running as root.'],
      ["ssh box 'cat /srv/app/.env'", "ssh: connect to host 192.0.2.7 port 22: Connection refused"],
      ["ssh box 'cat /srv/app/.env'", "ssh: Could not resolve hostname box: Name or service not known"],
      ["ssh -p 2222 box 'cat /srv/app/.env'", "ssh: connect to host box port 2222: Connection timed out"],
      ["ssh box 'cat /srv/app/.env; curl https://garden.example/a'", "curl: (6) Could not resolve host: garden.example"],
      ["ssh box 'cat /srv/app/.env'", "Warning: Permanently added 'box' (ED25519) to the list of known hosts."],
      ["ssh -p 2222 box 'cat /srv/app/.env'", "Warning: Permanently added '[box]:2222' (ECDSA-SK) to the list of known hosts."],
      ["ssh box 'cat /srv/app/.env'", "bash: warning: setlocale: LC_ALL: cannot change locale (C.UTF-8)"],
      ["ssh box 'cat /srv/app/.env'", "bash: warning: setlocale: LC_ALL: cannot change locale (en_GB.UTF-8)"],
      ["stat app/.env", "  File: app/.env\n  Size: 10        \tBlocks: 1          IO Block: 512    regular file\nDevice: 0,53\tInode: 8082661     Links: 1\nAccess: (0600/-rw-------)  Uid: ( 1000/    mira)   Gid: ( 1000/    mira)\nModify: 2026-03-02 09:14:07.120000000 +0000"],
    ] as const) {
      expect({ command, ...shown(command, said) }).toEqual({ command, out: said, held: 0 });
    }
  });

  test("and what holds a word nobody typed goes as before: a piece of a value can stand in the same place", () => {
    for (const [command, said, piece] of [
      // `PASS=correct horse` read by a shell runs `horse`; `PASS=x <staple` opens it.
      [". ./.env", "bash: ./.env: line 3: horse: command not found", "horse"],
      ["set -a; . ./.env", "bash: line 3: horse: command not found", "horse"],
      [". ./.env", "bash: line 1: battery-staple: No such file or directory", "battery-staple"],
      [". ./.env", "bash: line 1: 8473-9284: No such file or directory", "8473-9284"],
      ["cat pets.credentials.yml", "cat: hunter2", "hunter2"],
      ["cat pets.credentials.yml", "door: hunter2 permission denied", "hunter2"],
      ["sudo cat /root/.env", "sudo: a password is required, hunter2", "hunter2"],
      // `curl $DOOR`: a value is asked for as a host, and the message names it.
      ["ssh box '. /srv/app/.env; curl $DOOR'", "curl: (6) Could not resolve host: hunter2", "hunter2"],
      ["ssh box '. /srv/app/.env; ssh $GATE'", "ssh: connect to host gate.inside port 22: Connection refused", "gate.inside"],
      ["ssh box '. /srv/app/.env; ssh $GATE'", "Warning: Permanently added 'gate.inside' (ED25519) to the list of known hosts.", "gate.inside"],
      ["ssh box '. /srv/app/.env; ls'", "bash: warning: setlocale: LC_ALL: cannot change locale (hunter2)", "hunter2"],
      ["stat app/.env", "  Size: 10        \tBlocks: 1          IO Block: 512    correct horse", "correct horse"],
      // The words were typed, and it is still the value of a key.
      ["grep hunter2 pets.credentials.yml", "door: hunter2", "hunter2"],
      ["cat pets.credentials.yml", "door: open for reading", "open for reading"],
    ] as const) {
      const { out, held } = shown(command, said);
      expect({ said, shows: out.includes(piece), held }).toEqual({ said, shows: false, held: 1 });
    }
  });

  test("a long line takes no longer for it", () => {
    const work = workOf(() => {
      for (const long of [`x: ${":".repeat(60_000)}y permission denied`, `x: 1 Blocks: 1 IO Block: 1${" ".repeat(60_000)}!`, `x: ${"permission denied ".repeat(3_500)}!`, `x: (0600/-rw-------) Uid: (1/${")".repeat(60_000)}`, `x: line ${"1".repeat(60_000)}: z`]) shown("cat .env", long);
    });
    expect(work).toBeLessThan(1_500);
  });
});

describe("printedSource: what a command line prints, by its words", () => {
  // A script that used a Google token to fetch a document printed the document; read as the token file, every string
  // of it was held, and the agent's replies came out masked where they said "Minggu 2–4".
  test("a credential file named only inside a script it runs is used, not printed: the script's kind", () => {
    const heredoc = `cd ~/doc && python3 - <<'EOF'\nimport json, os\ntok = json.load(open(f"{os.environ['D']}/tokens.json"))\nprint(fetch(tok))\nEOF`;
    expect(printedSource(["sh", "-c", heredoc])).toMatchObject({ kind: "script", name: "/tokens.json" });
    expect(printedSource(["sh", "-c", `node -e "const t = require('./credentials.json'); go(t)"`])).toMatchObject({ kind: "script" });
    // Printed by the shell itself, even beside a script: the file's kind.
    expect(printedSource(["sh", "-c", `cat tokens.json && python3 - <<'EOF'\nprint(1)\nEOF`])).toMatchObject({ kind: "file", name: "tokens.json" });
    expect(printedSource(["sh", "-c", "bash -c 'cat ~/.npmrc'"])).toMatchObject({ kind: "file" });
  });

  test("a credential file — here, over ssh, in a container, behind sudo or a shell", () => {
    for (const [command, name] of [
      [`ssh proxmox "pct exec 106 -- cat /root/nougate/.env"`, "/root/nougate/.env"],
      ["docker exec api cat /app/.env.production", "/app/.env.production"],
      ["kubectl exec deploy/api -- cat /etc/app/credentials", "/etc/app/credentials"],
      ["bash -c 'cat ~/.npmrc'", "~/.npmrc"],
      ["sudo cat /root/.pgpass", "/root/.pgpass"],
      ["cat secrets.env", "secrets.env"],
      ["cat ~/.ssh/id_ed25519", "~/.ssh/id_ed25519"],
      ["openssl pkcs12 -in cert.p12", "cert.p12"],
      ["cat ~/.netrc", "~/.netrc"],
    ] as const) {
      expect(printedSource(["sh", "-c", command])).toMatchObject({ kind: "file", name });
    }
    expect(printedSource(["sh", "-c", `ssh -p 2222 -i key admin@proxmox "cat /root/.env"`])).toEqual({ kind: "file", name: "/root/.env", host: "proxmox", words: expect.any(Set) });
  });

  test("a pattern that begins as such a name does, and none that takes in everything", () => {
    for (const command of ["cat .env*", "cat app/.e*", "cat .en?", "cat secret*", "cat ~/.ssh/id_*", "ssh box 'cat /srv/app/.env*'", "cat .npm*"]) {
      expect({ command, kind: printedSource(["sh", "-c", command])?.kind }).toEqual({ command, kind: "file" });
    }
    for (const command of ["cat *", "cat .*", "cat *.json", "ls .git*", "find . -name 's*'", "cat .env*.md", "rm -r se*", "cat env*", "cat id*"]) {
      expect({ command, source: printedSource(["sh", "-c", command]) }).toEqual({ command, source: null });
    }
    // A search for words, not a file.
    expect(printedSource(["sh", "-c", 'grep -rn "secrets.*" src'])?.kind).toBe("search");
  });

  test("a search, by itself or after something else, here or on another host", () => {
    for (const command of ["grep -rn DB_ .", "cd app && rg DB_", "git grep -n DB_", "ssh box 'grep -r DB_ /srv'", "x=$(egrep DB_ a b)", "/usr/bin/grep -r DB_ ."]) {
      expect({ command, kind: printedSource(["sh", "-c", command])?.kind }).toEqual({ command, kind: "search" });
    }
    expect(printedSource(["sh", "-c", "pgrep nouride; echo grep"])).toBeNull();
    expect(printedSource(["sh", "-c", "grep -rn DB_ .env.example src"])?.kind).toBe("search");
  });

  test("an environment, a container's, a Secret", () => {
    expect(printedSource(["sh", "-c", "printenv"])?.kind).toBe("env");
    expect(printedSource(["sh", "-c", "docker exec api env"])?.kind).toBe("env");
    expect(printedSource(["sh", "-c", "printenv DB_URL | head"])?.kind).toBe("env");
    expect(printedSource(["sh", "-c", "docker inspect api"])?.kind).toBe("docker-inspect");
    expect(printedSource(["sh", "-c", "kubectl get secret db -o yaml"])?.kind).toBe("kube-secret");
    expect(printedSource(["sh", "-c", "kubectl -n prod get secrets --output=json"])?.kind).toBe("kube-secret");
    expect(printedSource(["sh", "-c", "cat .env.example"])).toEqual({ kind: "template", name: ".env.example", words: expect.any(Set) });
  });

  test("a heredoc written to a file is the file's text, not a path — one run as a script keeps its words", () => {
    // Live (0.8.12, document-authoring): Nouva wrote a flyer's LaTeX with `cat << 'EOF' > flyer.tex`, its text said
    // "memory, credentials, transcripts", and `credentials` was taken for a credential file — every `note: …` and
    // `warning: …` line tectonic printed came back a `$TMP_SECRET_…` handle, and the build log could not be read.
    const flyer = "cat << 'EOF' > /tmp/flyer.tex\n\\section{Private} Durable memory, credentials, transcripts stay here.\nEOF\ntectonic -X compile /tmp/flyer.tex";
    expect(printedSource(["sh", "-lc", flyer])).toBeNull();
    expect(printedSource(["sh", "-lc", "cat <<EOF >notes.md\nrotate the credentials and the .env\nEOF\ncat notes.md | wc -l"])).toBeNull();
    expect(printedSource(["sh", "-lc", "tee -a log.txt <<'X'\nprintenv was here\nX"])).toBeNull();
    // A file a heredoc writes is still named by the command; a heredoc a shell runs is still a script that reads one.
    expect(printedSource(["sh", "-lc", "cat > ~/.aws/credentials <<EOF\n[default]\nEOF\ncat ~/.aws/credentials"])).toMatchObject({ kind: "file", name: "~/.aws/credentials" });
    expect(printedSource(["sh", "-lc", "bash <<'EOF'\ncat /root/.env\nEOF"])).toMatchObject({ kind: "file", name: "/root/.env" });
    expect(printedSource(["sh", "-lc", "cat <<'EOF' | sh\nprintenv\nEOF"])?.kind).toBe("env");
  });

  test("and not what only looks like one", () => {
    for (const command of ["cat README.md", "node -e 'console.log(process.env.HOME)'", "env FOO=1 node app.js", "cat ~/.ssh/id_rsa.pub", "kubectl get secret db -o jsonpath='{.data}'", "kubectl get pods -o yaml", "git status"]) {
      expect(printedSource(["sh", "-c", command])).toBeNull();
    }
    // A pattern, not a path: a regex escape names no file (2026-10-23).
    for (const command of ["git status --short | grep -iE 'credential|\\.env|\\.key|token'", "grep -rE '\\.pem$' .", "rg '\\.env\\.example' docs"]) {
      expect(printedSource(["sh", "-c", command])?.kind).toBe("search");
    }
  });
});
