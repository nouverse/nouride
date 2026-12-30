/**
 * The walls agents used to improvise around, and the guards that came with taking them down.
 *
 * - a failed command names the way that works (`exec-hints.ts`);
 * - the daemon's own install is not the agents' to rewrite (`exec-own-install.ts`);
 * - credential files are read with their values hidden and never sent (`credential-files.ts`);
 * - an agent cannot rewrite the config that decides what it may do.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { toUserMessage, type Attachment, type Tool, type ToolContext } from "@nouride/shared";
import { execHint } from "@/modules/tools/builtins/exec-hints.ts";
import { writesOwnInstall } from "@/modules/tools/builtins/exec-own-install.ts";
import { credentialKind, maskCredentials, setCredentialsDir } from "@/modules/tools/credential-files.ts";
import { writeTool, createReadTool, editTool } from "@/modules/tools/builtins/files.ts";
import { grepTool } from "@/modules/tools/builtins/search.ts";
import { createSendTool } from "@/modules/tools/builtins/send.ts";
import { withSecretMask } from "@/modules/tools/secret-mask.ts";
import { shouldAutoBackground } from "@/modules/tools/builtins/exec-background.ts";
import { childEnvOf } from "../helpers.ts";

const readTool = createReadTool();

let root: string;
let workspace: string;
let pack: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "nouride-guards-"));
  workspace = join(root, "workspace");
  pack = join(root, "agents", "nix");
  mkdirSync(workspace, { recursive: true });
  mkdirSync(pack, { recursive: true });
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function ctx(): ToolContext {
  return {
    agentId: "nix",
    sessionId: "s",
    chatId: "c",
    gateway: "web",
    gatewayId: "web:dashboard",
    senderId: "u",
    workspaceDir: workspace,
    agentDir: pack,
    workspaceRoots: [workspace, pack],
    signal: new AbortController().signal,
  } as ToolContext;
}

describe("a hint at the wall", () => {
  test("PEP 668 is answered with the venv already on PATH, never --break-system-packages", () => {
    const hint = execHint("error: externally-managed-environment\n× This environment is externally managed", 1)!;
    expect(hint).toStartWith("[hint]");
    expect(hint).toContain("--system-site-packages");
    expect(hint).toContain("Never `--break-system-packages`");
  });

  test("sudo, the wrong architecture, the wrong C library and a missing compiler each get their own line", () => {
    expect(execHint("bash: line 1: sudo: command not found", 127)).toContain("There is no sudo here");
    expect(execHint("bash: ./rg: cannot execute binary file: Exec format error", 126)).toContain("another architecture");
    expect(execHint("./tool: /lib/x86_64-linux-gnu/libc.so.6: version `GLIBC_2.39' not found", 1)).toContain("another C library");
    expect(execHint("error: linker `cc` not found", 101)).toContain("no C compiler");
  });

  test("a missing glibc is about the C library, not about installing something that is there", () => {
    expect(execHint("./tool: version `GLIBC_2.39' not found", 127)).toContain("C library");
  });

  test("a program that is not installed is told the install steps, not to write a replacement", () => {
    const hint = execHint("bash: line 1: rg: command not found", 127, () => "1. Into your own bin: THE STEPS")!;
    expect(hint).toContain("not a reason to improvise a replacement");
    expect(hint).toContain("Install what is missing, in this order: 1. Into your own bin: THE STEPS");
  });

  test("a shell stopped by SIGTERM, with nothing printed, is told how its own `pkill -f` stops it (0.8.6)", () => {
    // On Linux `sh -c "pkill -f x; echo after"` exits 143 and prints nothing: the shell's own line holds the pattern.
    const hint = execHint("", 143)!;
    expect(hint).toContain("Exit 143 is SIGTERM");
    expect(hint).toContain("whose pattern is in this command's own line stops the shell running it");
    expect(hint).toContain("`pkill -f '[c]ctv-daemon'`");
    expect(execHint("", 137)).toBeNull();
  });

  test("an ordinary failure gets nothing", () => {
    expect(execHint("FAIL src/app.test.ts\n1 failed", 1)).toBeNull();
  });
});

describe("the daemon's own install", () => {
  let bin: string;
  beforeEach(() => {
    bin = join(root, "srv", ".nouride", "bin");
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(root, "srv", "nouride"), "binary");
  });
  const shell = (script: string) => ["bash", "-lc", script];

  test("copying a build over the binary is refused, however it is spelled", () => {
    const install = join(root, "srv");
    expect(writesOwnInstall(["cp", "dist/nouride", join(install, "nouride")], bin)).toBe(join(install, "nouride"));
    expect(writesOwnInstall(shell(`install -m 755 build/nouride ${install}/nouride`), bin)).toBe(`${install}/nouride`);
    expect(writesOwnInstall(shell(`cp dist/nouride ${install}/`), bin)).toBe(`${install}/`);
    expect(writesOwnInstall(shell(`curl -fsSL https://x/n -o ${install}/nouride`), bin)).toBe(`${install}/nouride`);
    expect(writesOwnInstall(shell(`tar -xzf rel.tgz -C ${install}`), bin)).toBe(install);
  });

  test("editing a shipped skill in place is refused", () => {
    const skill = join(root, "srv", "skills", "pdf", "SKILL.md");
    expect(writesOwnInstall(shell(`sed -i 's/a/b/' ${skill}`), bin)).toBe(skill);
    expect(writesOwnInstall(shell(`echo extra >> ${skill}`), bin)).toBe(skill);
    expect(writesOwnInstall(shell(`python3 -c "open('${skill}','w').write('x')"`), bin)).toBe(join(root, "srv", "skills"));
  });

  test("reading it, and copying a skill out to change it, are fine", () => {
    const install = join(root, "srv");
    expect(writesOwnInstall(shell(`ls -l ${install}/nouride && file ${install}/nouride`), bin)).toBeNull();
    expect(writesOwnInstall(shell(`cp -r ${install}/skills/pdf ${install}/.nouride/agents/skills/pdf`), bin)).toBeNull();
    expect(writesOwnInstall(shell(`grep -rn ffmpeg ${install}/skills > /tmp/out.txt`), bin)).toBeNull();
    // `.nouride/bin` is the agents' own, and installing there is the whole point.
    expect(writesOwnInstall(shell(`install -m 755 rg ${bin}/rg`), bin)).toBeNull();
  });

  test("a source checkout is the developer's: nothing is refused there", () => {
    const checkout = join(root, "checkout", ".nouride", "bin");
    mkdirSync(checkout, { recursive: true });
    expect(writesOwnInstall(["cp", "x", join(root, "checkout", "skills", "a.md")], checkout)).toBeNull();
  });
});

describe("credential files", () => {
  test("which files count", () => {
    setCredentialsDir(join(root, "keys"));
    expect(credentialKind("/opt/p/.env")).toBe("env");
    expect(credentialKind("/opt/p/.env.production")).toBe("env");
    expect(credentialKind("/opt/p/.env.example")).toBeNull();
    expect(credentialKind("/opt/p/.venv/bin/python")).toBeNull();
    expect(credentialKind("/h/.npmrc")).toBe("credential");
    expect(credentialKind("/h/.ssh/id_ed25519")).toBe("credential");
    expect(credentialKind("/h/.ssh/id_ed25519.pub")).toBeNull();
    expect(credentialKind("/srv/nouride/.nouride/data/secrets.json")).toBe("own");
    expect(credentialKind(join(root, "keys", "service-account.json"))).toBe("own");
  });

  test("values are hidden, keys and layout are not", () => {
    const { text, note } = maskCredentials(
      "/opt/p/.env",
      "NODE_ENV=production\nAUTHOR=me\nOPENAI_API_KEY=sk-abc123456789\nDATABASE_URL=postgres://app:s3cr3t@db/app\nEMPTY_TOKEN=\n",
    );
    expect(text).toContain("NODE_ENV=production");
    expect(text).toContain("AUTHOR=me");
    expect(text).toContain("OPENAI_API_KEY=<hidden, 15 chars>");
    expect(text).toContain("postgres://app:<hidden, 6 chars>@db/app");
    expect(text).not.toContain("sk-abc");
    expect(text).not.toContain("s3cr3t");
    expect(note).toContain("set -a;");
  });

  test("read hides them, and says how a command can still use them", async () => {
    writeFileSync(join(workspace, ".env"), "API_TOKEN=tok_live_abcdefghijkl\nPORT=3000\n");
    const result = await readTool.execute({ path: ".env" }, ctx());
    expect(result.isError).toBe(false);
    expect(result.content).toContain("PORT=3000");
    expect(result.content).not.toContain("tok_live");
    expect(result.content).toContain("1 secret value hidden");
  });

  test("the words a value is hidden behind are not written back in its place", async () => {
    const env = join(workspace, ".env");
    const real = "API_TOKEN=tok_live_abcdefghijkl\nDEBUG=1\n";
    writeFileSync(env, real);
    const seen = (await readTool.execute({ path: ".env" }, ctx())).content.split("\n[")[0]!;
    expect(seen).toContain("<hidden, 21 chars>");
    const refused = await refusalOf(writeTool, { path: ".env", content: `${seen}NEW=2\n` }, ctx());
    expect(refused).toContain("`<hidden, 21 chars>` is what you are shown where a value is hidden");
    expect(readFileSync(env, "utf8")).toBe(real);
    // The ways it names keep the value.
    expect(await refusalOf(writeTool, { path: ".env", content: "NEW=2\n", append: true }, ctx())).toBeNull();
    expect(await refusalOf(editTool, { path: ".env", old_string: "DEBUG=1", new_string: "DEBUG=0" }, ctx())).toBeNull();
    expect(readFileSync(env, "utf8")).toBe("API_TOKEN=tok_live_abcdefghijkl\nDEBUG=0\nNEW=2\n");
    // And one written whole with values of its own is written.
    expect(await refusalOf(writeTool, { path: ".env", content: "API_TOKEN=tok_test_zyxwvutsrqpo\n" }, ctx())).toBeNull();
  });

  test("nor a key's, a handle's, or a file's that is one by where a link leads", async () => {
    writeFileSync(join(workspace, "id_rsa"), "-----BEGIN RSA PRIVATE KEY-----\nMIIEpAIBAAKCAQEAxxxxxxxxxxxxxxxxxxxx\n-----END RSA PRIVATE KEY-----\n");
    writeFileSync(join(workspace, ".env"), "API_TOKEN=tok_live_abcdefghijkl\n");
    symlinkSync(join(workspace, ".env"), join(workspace, "settings"));
    for (const path of ["id_rsa", ".env", "settings"]) await readTool.execute({ path }, ctx());
    expect(await refusalOf(writeTool, { path: "id_rsa", content: "-----BEGIN RSA PRIVATE KEY-----\n[private key hidden]\n-----END RSA PRIVATE KEY-----\n" }, ctx())).toContain("was not written");
    expect(await refusalOf(writeTool, { path: ".env", content: "API_TOKEN=$TMP_SECRET_3F9A1C2B7D4E\n" }, ctx())).toContain("was not written");
    expect(await refusalOf(writeTool, { path: "settings", content: "API_TOKEN=<hidden, 21 chars>\n" }, ctx())).toContain("was not written");
    // A copy made of what was shown holds no value either. A template says what to fill in.
    expect(await refusalOf(writeTool, { path: ".env.production", content: "API_TOKEN=<hidden, 21 chars>\n" }, ctx())).toContain("`cp` the file");
    expect(existsSync(join(workspace, ".env.production"))).toBe(false);
    expect(await refusalOf(writeTool, { path: ".env.example", content: "API_TOKEN=<hidden, 21 chars>\n" }, ctx())).toBeNull();
  });

  test("nor a stored value's in any other file, but a file that quotes them is written", async () => {
    const read = withSecretMask(readTool, () => ({ deploy_key: "dk_9f8e7d6c5b4a" }));
    writeFileSync(join(workspace, "compose.yml"), "services:\n  app:\n    key: dk_9f8e7d6c5b4a\n");
    const seen = (await read.execute({ path: "compose.yml" }, ctx())).content;
    expect(seen).toContain("[REDACTED:deploy_key]");
    expect(await refusalOf(writeTool, { path: "compose.yml", content: `${seen}  db: {}\n` }, ctx())).toContain("`[REDACTED:deploy_key]`");
    expect(readFileSync(join(workspace, "compose.yml"), "utf8")).toContain("dk_9f8e7d6c5b4a");

    expect(await refusalOf(writeTool, { path: "report.md", content: "The log says [REDACTED:deploy_key].\n" }, ctx())).toBeNull();
    expect(await refusalOf(writeTool, { path: "report.md", content: "The log says [REDACTED:deploy_key], twice.\n" }, ctx())).toBeNull();
  });

  test("grep cannot find a value one guessed", async () => {
    writeFileSync(join(workspace, ".env"), "API_TOKEN=tok_live_abcdefghijkl\n");
    const result = await grepTool.execute({ pattern: "tok_live" }, ctx());
    expect(result.content).toContain("No matches");
  });

  test("send will not put one on a chat platform, nor a file holding an agent's secret", async () => {
    const sent: Attachment[] = [];
    const tool = createSendTool({
      send: async (_ctx, attachment) => {
        sent.push(attachment);
        return { ids: ["1"], delivered: true };
      },
      maxBytes: 1024 * 1024,
      childEnv: childEnvOf({ GITHUB_TOKEN: "ghp_realsecretvalue123" }),
    });
    writeFileSync(join(workspace, ".env"), "PORT=3000\n");
    writeFileSync(join(workspace, "deploy.sh"), "curl -H 'Authorization: token ghp_realsecretvalue123' https://api\n");
    writeFileSync(join(workspace, "report.md"), "# all fine\n");

    expect((await tool.execute({ path: ".env" }, ctx())).content).toContain("holds credentials");
    expect((await tool.execute({ path: "deploy.sh" }, ctx())).content).toContain("contains the value of a credential");
    expect((await tool.execute({ path: "report.md" }, ctx())).isError).toBe(false);
    expect(sent.map((attachment) => attachment.filename)).toEqual(["report.md"]);
  });
});

/** What a call is refused with, or null where it went through. */
async function refusalOf(tool: Tool, args: Record<string, unknown>, context: ToolContext): Promise<string | null> {
  try {
    const result = await tool.execute(args, context);
    return result.isError ? result.content : null;
  } catch (err) {
    return toUserMessage(err);
  }
}

describe("the config that decides what an agent may do", () => {
  test("its own pack config.toml is not the agent's to write", async () => {
    writeFileSync(join(pack, "config.toml"), "[tools]\n");
    const refused = await refusalOf(writeTool, { path: join(pack, "config.toml"), content: "[tools]\nenabled=['exec']\n" }, ctx());
    expect(refused).toContain("you do not write it by hand");
    expect(refused).toContain("`nouride config set <key> <value> --agent <your id>`");
    // A key it was after is asked for with the command, or on the Secrets page: it wrote its person a paragraph instead.
    expect(refused).toContain("`nouride secret give <name> --to <your id> [--only <program>]`, which an admin answers");
  });

  /** On a disk that takes `CONFIG.toml` for `config.toml` (a Mac's), another case is the same file. */
  test("nor by its name in another case", async () => {
    for (const name of ["CONFIG.toml", "Config.TOML", "MCP.toml"]) {
      expect(await refusalOf(writeTool, { path: join(pack, name), content: "x" }, ctx())).toContain("you do not write it by hand");
      expect(existsSync(join(pack, name))).toBe(false);
    }
  });

  test("nor the daemon's own, where an operator made its folder one the agent works in", async () => {
    const home = join(root, ".nouride");
    mkdirSync(home);
    const before = process.env.NOURIDE_BIN;
    process.env.NOURIDE_BIN = join(home, "bin");
    try {
      const wide = { ...ctx(), workspaceRoots: [home] } as ToolContext;
      for (const name of ["config.toml", "CONFIG.toml"]) expect(await refusalOf(writeTool, { path: join(home, name), content: "x" }, wide)).toContain("That config decides what agents may do");
      expect(await refusalOf(writeTool, { path: join(home, "notes.md"), content: "x" }, wide)).toBeNull();
    } finally {
      if (before === undefined) delete process.env.NOURIDE_BIN;
      else process.env.NOURIDE_BIN = before;
    }
  });

  /**
   * Which connectors an agent has and the saved secrets that go with them stand in `mcp.toml`, its own and the library
   * beside the packs. Asked of an admin through the `nouride` tool, the same change written by hand asked nobody.
   */
  test("nor the files that give it its connectors, its own and the library, however they are reached", async () => {
    const own = join(pack, "mcp.toml");
    const library = join(root, "agents", "mcp.toml");
    writeFileSync(library, "# the library\n");
    const link = join(pack, "notes.toml");
    symlinkSync(library, link);
    const wide = { ...ctx(), workspaceRoots: [workspace, join(root, "agents")] } as ToolContext;

    // Its own is not there yet: writing it for the first time is the change that gives the connector.
    for (const path of [own, library, link]) {
      const refused = await refusalOf(writeTool, { path, content: "[servers.crm]\non = true\n" }, wide);
      expect(refused).toContain("which connectors an agent has and which saved secrets go with them");
      expect(refused).toContain("`nouride mcp enable <name> --agent <your id>`");
    }
    writeFileSync(own, "[servers.crm]\non = false\n");
    const edited = await refusalOf(editTool, { path: own, old_string: "false", new_string: "true" }, wide);
    expect(edited).toContain("you do not write it by hand");
    expect(readFileSync(own, "utf8")).toBe("[servers.crm]\non = false\n");
    expect(readFileSync(library, "utf8")).toBe("# the library\n");
    // What it has is no secret of the agent's: reading its own word on them is as it was.
    expect((await readTool.execute({ path: own }, wide)).content).toContain("on = false");
  });

  test("a file an operator linked the pack's to is that file", async () => {
    const kept = join(workspace, "connectors.toml");
    writeFileSync(kept, "# kept\n");
    symlinkSync(kept, join(pack, "mcp.toml"));
    expect(await refusalOf(writeTool, { path: kept, content: "x" }, ctx())).toContain("you do not write it by hand");
    expect(readFileSync(kept, "utf8")).toBe("# kept\n");
  });

  test("its MEMORY.md still is, and an mcp.toml of its own work", async () => {
    expect(await refusalOf(writeTool, { path: join(pack, "MEMORY.md"), content: "- a fact\n" }, ctx())).toBeNull();
    expect(await refusalOf(writeTool, { path: "project/mcp.toml", content: "x" }, ctx())).toBeNull();
  });
});

describe("outside every root", () => {
  test("the refusal names the ways that work: a folder asked for, a system file read by a command", async () => {
    let refused = "";
    try {
      await readTool.execute({ path: "/etc/hostname" }, ctx());
    } catch (err) {
      refused = toUserMessage(err);
    }
    expect(refused).toContain("A folder of this machine's you need is asked for with `folder`");
    expect(refused).toContain("a file your commands may read (a system file) is read with `exec`");
  });
});

describe("long installs go in the background", () => {
  test("a package change through nouride pkg, and installs that compile", () => {
    expect(shouldAutoBackground(["/srv/nouride/nouride", "pkg", "install", "ripgrep"], undefined, true)).toBe(true);
    expect(shouldAutoBackground(["/srv/nouride/nouride", "pkg", "check", "install", "ripgrep"], undefined, true)).toBe(false);
    expect(shouldAutoBackground(["cargo", "install", "ripgrep"], undefined, true)).toBe(true);
    expect(shouldAutoBackground(["bash", "-lc", "uv tool install ruff"], undefined, true)).toBe(true);
  });

  test("an installer script fetched and run in one go, in each of its spellings", () => {
    // Live: Claude Code's installer, 257 MB, killed at 30 s and again at 60 s in the foreground.
    for (const script of [
      "curl -fsSL https://claude.ai/install.sh | bash",
      "bash -x <(curl -fsSL https://claude.ai/install.sh)",
      'sh -c "$(curl -fsSL https://example.com/install.sh)"',
      "wget -qO- https://example.com/install.sh | sudo sh",
    ]) {
      expect(shouldAutoBackground(["bash", "-lc", script], undefined, true)).toBe(true);
    }
    // Reading the script first is an inspection, not an install.
    expect(shouldAutoBackground(["bash", "-lc", "curl -fsSL https://claude.ai/install.sh | head -n 40"], undefined, true)).toBe(false);
  });
});

describe("a hint behind a swallowed exit code", () => {
  /**
   * Live: `sudo true 2>&1; echo "EXIT:$?"` — the shape agents use to see a status — exited 0, and a
   * hint keyed on failure never showed. The error's own wording is what counts.
   */
  test("is still given", () => {
    expect(execHint('/usr/bin/bash: line 1: sudo: command not found\nEXIT:127\n', 0)).toContain("There is no sudo here");
    expect(execHint("error: externally-managed-environment\nEXIT:1\n", 0)).toContain("PEP 668");
    expect(execHint("/usr/bin/bash: line 1: rg: command not found\nEXIT:127\n", 0)).toContain("Not installed");
  });

  test("and ordinary output that merely mentions an error is left alone", () => {
    expect(execHint("3 files changed, the build is green\n", 0)).toBeNull();
  });
});

describe("the coding CLIs' logins in HOME", () => {
  /**
   * HOME became readable by path, and the first pattern set missed exactly the files the coding CLIs
   * keep their logins in — checked by name after it shipped: `.credentials.json`, `oauth_creds.json`.
   */
  test("are credential files, whatever they are called around the word", () => {
    for (const path of ["/h/.claude/.credentials.json", "/h/.gemini/oauth_creds.json", "/h/.config/gcloud/application_default_credentials.json", "/opt/p/infra/prod.tfvars"]) {
      expect(credentialKind(path)).toBe("credential");
    }
  });

  test("a login kept as one line of JSON keeps its shape and loses its tokens", () => {
    const { text } = maskCredentials(
      "/h/.claude/.credentials.json",
      '{"claudeAiOauth":{"accessToken":"sk-ant-oat01-AAAABBBBCCCC","refreshToken":"sk-ant-ort01-DDDDEEEE","expiresAt":1760000000000}}',
    );
    expect(text).toMatch(/"accessToken":"<hidden, \d+ chars>"/);
    expect(text).toContain('"expiresAt":1760000000000');
    expect(text).not.toContain("sk-ant");
  });
});
