/**
 * The look before a commit beside what git really does, where a line changes on its way what git is asked: the folder it
 * is in, which a shell completes (`cd ap*`).
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { gitGuard } from "@/modules/tools/git-guard.ts";

let dir: string;
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), "nouride-lines-")));
  git("init", "-q");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: dir, encoding: "utf8" });
const writes = (files: Record<string, string>, base = dir) => {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(base, path)), { recursive: true });
    writeFileSync(join(base, path), text);
  }
};
const guard = (line: string, cwd = dir) => gitGuard(["bash", "-lc", line], cwd, { agentId: "nouva", privateDir: cwd });

/** The lines that the guard and git tell apart: what the guard said of each, and what git then took of the credential files. */
async function wrongOf(lines: readonly string[]): Promise<string[]> {
  const first = git("rev-parse", "HEAD").trim();
  const wrong: string[] = [];
  for (const line of lines) {
    const said = await guard(line);
    spawnSync("bash", ["-c", line], { cwd: dir });
    const taken = git("diff", "--name-only", first, "--cached").split("\n").filter((path) => /env|creds/.test(path));
    if ((said !== null) !== taken.length > 0) wrong.push(`${line}: ${said === null ? "goes" : "refused"}, and git took ${taken.join(" ") || "none"}`);
    git("reset", "-q", first);
    git("checkout", "-q", "--", ".");
    // What is ignored stays, and what a line made goes.
    git("clean", "-fdq", "-e", ".env*", "-e", "creds.json", "-e", "keep");
  }
  return wrong;
}

describe("a folder that a shell completes", () => {
  beforeEach(() => {
    writes({ "app/conf/.env.production": "K=1\n", "app/src/a.ts": "a\n", "docs/x.md": "x\n", "pack/one/.env": "K=1\n", "pack/two/x.md": "x\n", "[id]/.env.local": "K=1\n", "[id]/page.tsx": "p\n", "first.txt": "x\n" });
    git("add", "first.txt", "docs/x.md");
    git("commit", "-qm", "first");
    writes({ "docs/y.md": "y\n" });
  });

  test("is the one git is asked in, whatever way the line goes there", async () => {
    const lines = [
      ...["cd ap* && git add conf", "cd ap* && git add src", "cd ap*/conf && git add .", "cd ap*/src && git add .", "cd [a]pp && git add .", "cd a?p && git add conf", "cd a{p..p}p && git add conf"],
      ...["git -C ap* add conf", "git -C ap* add src", "pushd ap* && git add conf", "cd ./ap*/ && git add conf", "cd $PWD/ap* && git add conf", "cd ~+/ap* && git add src", "bash -c 'cd ap* && git add conf'", "cat <<E | sh\ncd ap*\ngit add conf\nE", "cat <<E | sh\ncd ap*\ngit add src\nE"],
      ...["conf", "src"].map((one) => `cat > run.sh <<E\ncd ap*\ngit add ${one}\nE\nsh run.sh`),
      ...["cd ap* && cd c* && git add .", "cd ap* && cd s* && git add .", "cd ap*/.. && git add docs", "cd ap*; cd ..; git add docs", "(cd ap*); git add docs", "(cd ap*); git add app", "cd ap* && cd - && git add docs"],
      ...["cd @(app|x) && git add conf", "cd @(app|x) && git add src", "cd +(ap)p && git add conf", "cd ?(x)app && git add conf", "git -C @(x|app) add conf"].map((line) => `shopt -s extglob\n${line}`),
      // One that there is none of, and more than one: the line stays where it was.
      ...["cd nowhere* && git add .", "cd nowhere*; git add .", "cd nowhere*; git add docs", "cd pack/*; git add docs", "cd pack/*; git add pack"],
      // A folder of that very name, in quotes or not.
      ...["cd [id] && git add .", "cd [id] && git add page.tsx", "cd '[id]' && git add .", "git -C '[id]' add page.tsx"],
      // What the line has ignored there is for that folder.
      ...["cd ap* && echo '.env*' >> .gitignore && git add .", "cd ap* && echo x >> .gitignore && git add .", "cd ap*/ && echo conf >> .gitignore && git add .", "cd app/ && echo conf >> .gitignore && git add ."],
    ];
    expect(await wrongOf(lines)).toEqual([]);
  }, 60_000);

  test("is looked into where it is a repository of its own, and where the line makes one of it", async () => {
    execFileSync("git", ["init", "-q", "pack/one"], { cwd: dir });
    expect(await guard("cd pack/o* && git add -A")).toContain("`.env` holds credentials");
    expect(await guard("cd pack/o* && git add x.md")).toBeNull();
    writes({ ".gitignore": "own/\n", "own/.env": "K=1\n" });
    expect(await guard("cd ow* && git add .")).toBeNull();
    for (const line of ["git init -q ow* && cd ow* && git add .", "git init -q own/ && cd own && git add ."]) expect(await guard(line)).toContain("`.env` holds credentials");
    const alone = join(dir, "keep", "alone");
    writes({ "project/.env": "K=1\n" }, alone);
    expect(await guard("cd proj* && git init -q && git add -A", alone)).toContain("`.env` holds credentials");
    expect(await guard("git init -q proj* && cd proj* && echo .env > .gitignore && git add -A", alone)).toBeNull();
  });

  test("may be the one of that very name, which a shell goes to where the word is in quotes", async () => {
    writes({ "i/x.md": "x\n" });
    expect([await guard("cd '[id]' && git add ."), await guard("cd '[id]' && git add x.md page.tsx")]).toEqual([expect.stringContaining("`[id]/.env.local` holds credentials"), null]);
  });

  test("runs nothing of the pattern, and a line that goes on from one to the next is followed no further than anybody writes", async () => {
    writes({ "a b/.env": "K=1\n" });
    expect(await guard("cd 'a b'* && git add .")).toContain("holds credentials");
    for (const line of ["cd '$(touch made)'* && git add docs", "cd '`touch made`'* && git add docs", "cd '*;touch made' && git add docs"]) await guard(line);
    expect(spawnSync("ls", ["made"], { cwd: dir }).status).not.toBe(0);
    expect(await guard(`${Array.from({ length: 40 }, (_, i) => `cd a*${i}`).join("; ")}; git add docs`)).toBeNull();
    expect(await guard(`${Array.from({ length: 40 }, () => "cd ap* && cd ..").join(" && ")} && git add docs`)).toBeNull();
    expect(await guard(`${Array.from({ length: 40 }, () => "cd ./*").join(" && ")} && git add docs`)).toBeNull();
    expect(await guard(`${Array.from({ length: 200 }, (_, i) => `git -C a*${i} add docs`).join("; ")}`)).toContain("split it");
  }, 60_000);
});
