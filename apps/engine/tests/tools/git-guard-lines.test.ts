/**
 * The look before a commit beside what git really does, where a line changes on its way what git is asked: the folder it
 * is in, which a shell completes (`cd ap*`), and what is ignored, by a `.gitignore` written anew or taken away.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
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
/** For real, in that folder alone: handed the folder that this process was in before, a line's `cd -` led out of it. */
const runs = (line: string) => spawnSync("bash", ["-c", line], { cwd: dir, env: { PATH: process.env.PATH, HOME: dir } });

/** The lines that the guard and git tell apart: what the guard said of each, and what git then took of the credential files. `takes`: what git is to do with every one of them. */
async function wrongOf(lines: readonly string[], takes?: boolean): Promise<string[]> {
  const first = git("rev-parse", "HEAD").trim();
  const wrong: string[] = [];
  for (const line of lines) {
    const said = await guard(line);
    runs(line);
    const taken = git("diff", "--name-only", first, "--cached").split("\n").filter((path) => /env|creds/.test(path));
    if ((said !== null) !== taken.length > 0 || (takes ?? said !== null) !== taken.length > 0) wrong.push(`${line}: ${said === null ? "goes" : "refused"}, and git took ${taken.join(" ") || "none"}`);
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

  test("is none in quotes, where the line is left where it was, and none of several", async () => {
    const lines = [
      ...['cd "do*"\ngit add .', 'cd "ap*"; git add app', "cd 'ap*'; git add -A app", 'cd "$PWD/ap*"; git add app', 'cd "ap*" || git add app', "cd do\\*\ngit add .", 'cd "do*"\ngit add docs', "pushd 'do*'; git add .", "cd '~'; git add app", "cd docs; cd '~/app'; git add .", "bash -c 'cd \"do*\"; git add .'"],
      ...['cd "do"*\ngit add .', "cd do*\ngit add .", 'cd "docs"\ngit add .', 'cd "app"\ngit add src', "cd \"[id]\"\ngit add page.tsx", 'git -C "docs" add .'],
      // A word that a shell makes two of is one too many for a `cd`, whatever there is of them.
      ...["cd do{cs,x}; git add app", "cd do{cs,x}\ngit add .", "cd app/{conf,src} && cd docs || git add -A app", "cd {docs,app}; git add docs"],
      // What a group goes to is over where it stands in a pipe, and holds behind it where it does not.
      ...["{ cd ap*; } | git add app", "for i in 1 2; do cd ap*; done | git add -A app", "{ cd docs; } | true; git add .", "{ cd docs; }; git add .", "{ cd docs; } && git add .", "{ cd ap*; }\ngit add conf"],
      // A list of what is ignored is written where the quotes say: nowhere.
      ...["echo '.env*' > \"ap*/.gitignore\"; git add app", "echo '.env*' > 'app/.gitignore'; git add app", "cd \"do*\"; echo '.env*' > .gitignore; git add app", "cat <<E | sh\ncd \"do*\"\ngit add app\nE", "cat > run.sh <<'E'\ncd \"do*\"\ngit add app\nE\nsh run.sh"],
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

describe("a folder that the line makes", () => {
  beforeEach(() => {
    writes({ "docs/x.md": "x\n", "app/.env.local": "K=1\n" });
    git("add", "docs/x.md");
    git("commit", "-qm", "first");
  });

  test("is in the repository that it is made in, all of which an add of everything takes", async () => {
    const lines = [
      ...["mkdir -p docs/new && cd docs/new && echo hi > a.md && git add -A", "mkdir new && cd new && echo hi > a.md && git add --all", "cp -r docs docs2 && cd docs2 && git add -A", "mv docs docs2 && cd docs2 && git add -A", "git mv docs docs2 && cd docs2 && git add -A", "mkdir -p {one,two} && cd two && git add -A", "mkdir -p new/deep/er && cd new/deep && git add -A"],
      ...["mkdir new && git -C new add -A", "mkdir new && cd new && git add ..", "mkdir new && cd new && git add :/", "mkdir new && cd new && git add ../app", "bash -c 'mkdir new && cd new && git add -A'", "install -d new && cd new && git add -A", "mkdir -p docs/new; cd docs/new; git add -A"],
      // Of what is in it alone, and of what git knows already.
      ...["mkdir new && cd new && echo hi > a.md && git add .", "mkdir new && cd new && echo hi > a.md && git add a.md", "mkdir new && cd new && git add ../docs", "mkdir -p docs/new && cd docs/new && git add -u", "mkdir -p docs && cd docs && echo hi > a.md && git add ."],
    ];
    expect(await wrongOf(lines)).toEqual([]);
  }, 60_000);

  test("is looked past where the line makes a repository of it or brings one, and where only a variable says which it is", async () => {
    for (const line of ["mkdir new && cd new && git init -q && echo hi > a.md && git add -A", "git clone -q . copy && cd copy && git add -A", "mkdir copy && git clone -q . copy && cd copy && git add -A", "mkdir -p $ELSEWHERE/new && cd $ELSEWHERE/new && git add -A"]) expect([line, await guard(line)]).toEqual([line, null]);
  });

  test("a commit or a push from it sends what was staged elsewhere", async () => {
    git("add", "-f", "app/.env.local");
    expect(await guard("mkdir new && cd new && echo hi > a.md && git add a.md && git commit -m x")).toContain("`git commit` would commit it");
    git("commit", "-qm", "second");
    expect(await guard("mkdir new && cd new && git push origin HEAD")).toContain("once pushed");
  });
});

describe("a `.gitignore` that the line writes anew or takes away", () => {
  beforeEach(() => {
    writes({ ".gitignore": ".env\n.env.local\nignored/\n", ".env": "K=1\n", "docs/.env.local": "K=1\n", "ignored/.env.local": "K=1\n", "docs/x.md": "x\n", "packages/a/.gitignore": ".env\n", "packages/a/.env": "K=1\n", "packages/b/.gitignore": "creds.json\n", "packages/b/creds.json": "{}\n" });
    git("add", "-A");
    git("commit", "-qm", "first");
    writes({ "docs/y.md": "y\n", "src/a.ts": "a\n" });
  });

  test("keeps out no more what it did: refused where git would really stage it", async () => {
    const lines = [
      ...["echo x > .gitignore", "rm .gitignore", "rm -f ./.gitignore", "> .gitignore", ": > .gitignore", "echo x >| .gitignore", "echo x &> .gitignore", "echo x | tee .gitignore", "ls nowhere 2> .gitignore", "echo '.env*' 2> .gitignore"],
      ...["mv .gitignore list", "mv docs/x.md .gitignore", "cp docs/x.md .gitignore", "ln -sf docs/x.md .gitignore", "truncate -s 0 .gitignore", "unlink .gitignore", "dd if=/dev/null of=.gitignore", "git rm -qf .gitignore", "git mv .gitignore list", "rm .git[i]gnore", "sudo -n true; env A=b rm .gitignore"],
      ...["rm packages/b/.gitignore", "rm packages/*/.gitignore", "cd packages/b && rm .gitignore; cd ../..", "for d in packages/*; do rm $d/.gitignore; done", "cp docs/x.md packages/b/.gitignore", "mkdir new && mv .gitignore new", "cp packages/a/.gitignore .", "find . -name .gitignore -delete", "find . -mindepth 2 -name .gitignore -exec rm {} +", "nowhere && cd docs; rm .gitignore", "if false; then cd docs; fi; rm .gitignore", "pushd docs; popd; rm .gitignore", "cd pack* && cd ..; rm .gitignore"],
      // Written by an option of the program, or by the place of a word.
      ...["sort -o .gitignore docs/x.md", "sort -o.gitignore docs/x.md", "sort -uo .gitignore docs/x.md", "sort --output=.gitignore docs/x.md", "sort --out .gitignore docs/x.md", "sort docs/x.md -o ./.gitignore", "uniq docs/x.md .gitignore", "uniq -f 1 docs/x.md .gitignore", "iconv -o .gitignore docs/x.md", "git log -1 --format=%h --output=.gitignore", "git log -1 --format=%h --output .gitignore", "eval 'sort -o .gitignore docs/x.md'", "echo '.env*' >> .gitignore && sort -o .gitignore docs/x.md", "echo '.env*' >> .gitignore && git log -1 --format=%h --output=.gitignore"],
      // By the program's path, and behind a word that runs it.
      ...["/usr/bin/sort -o .gitignore docs/x.md", "echo x | /usr/bin/tee .gitignore", "command sort -o .gitignore docs/x.md", "command -p cp docs/x.md .gitignore", "command rm .gitignore", "command -- sort -o .gitignore docs/x.md", "command -p -- rm .gitignore", "command -pp rm .gitignore", "cat docs/x.md | /usr/bin/uniq - .gitignore", "builtin echo x > .gitignore", "iconv --out=.gitignore docs/x.md", "/bin/cp docs/x.md .gitignore"],
      // A rule for folders alone is none for a file of that name.
      ...["echo '.env*/' > .gitignore", "printf '.env/\\nignored/\\n' > .gitignore", "printf '/.env/\\n/docs/.env.local/\\n' > .gitignore"],
      ...["bash -c 'rm .gitignore'", "bash <<E\nrm .gitignore\nE", "x() { rm .gitignore; }; x", 'echo "$(date)" > .gitignore', "cat > .gitignore <<E\nx\nE", "cat > .gitignore <<E\n$(echo .env)\nE", "X='!.env'; cat > .gitignore <<E\n.env*\n$X\nE", "echo '!.env' >> .gitignore", "echo '!.env*' >> .gitignore", "eval 'rm .gitignore'", "function x { rm .gitignore; }; x", "true <> .gitignore; rm .gitignore"],
      ...["tee -a .gitignore <<< '!.env*'", "tee .gitignore <<< x", "cat > .gitignore <<< x", "bash <<< 'rm .gitignore'", `eval "echo '!.env' >> .gitignore"`, "x() { find . -name .gitignore -delete; }; x", "x() { find . -name .gitignore -exec rm {} +; }; x", "x() { echo x >| .gitignore; }; x"],
      // Taken back further down, which the list above it does not undo.
      ...["echo '!.env.local' > docs/.gitignore", "cd docs && echo '!.env*' >> .gitignore; cd ..", "printf '%s\\n' '!.env*' .env > docs/.gitignore", "eval \"echo '!.env*' > docs/.gitignore\"", "(false || { echo x; echo '!.env*'; }) > docs/.gitignore", "(false || echo '!.env*') >> docs/.gitignore"],
      // Where a `cd` that comes to nothing leaves it, one in a pipe, or one in a text that is not read.
      ...["cd nowhere; rm .gitignore", "cd nowhere || rm .gitignore", "cd nowhere; rm .git*ore", "cd docs; cd nowhere; cd ..; rm .gitignore", "cd docs; cd nowhere; cd -; rm .gitignore", "pushd docs; pushd nowhere; popd; rm .gitignore", "(cd docs; cd nowhere); rm .gitignore", "cd docs | true; rm .gitignore", "cd docs && pwd | cat; rm ../.gitignore; cd ..", "eval 'cd docs'; rm ../.gitignore; cd ..", "popd; rm .gitignore", "true | cd docs; rm .gitignore", "true || cd docs && rm .gitignore", "rm -f list; git rm -q --cached docs/x.md; cd nowhere; rm .gitignore", "git rm -q docs/x.md; cd nowhere; rm .gitignore", "cd nowhere; rm packages/[b]/.gitignore"],
      ...["if true; then rm .gitignore; fi", "[ -f .gitignore ] && rm .gitignore", "[ -f list ] || rm .gitignore", "if [ -f .gitignore ]; then echo x > .gitignore; fi", "if [ ! -f .gitignore ] || true; then echo x > .gitignore; fi", "if [ ! -f list ]; then echo x > .gitignore; fi", "false || echo x > .gitignore", "[ -f list ] || git -C packages/b rm -qf .gitignore", "[ -f packages/b/list ] || (cd packages/b; rm .gitignore)"],
      // Written with the one and not with the other, or taken back again.
      ...["echo .env > .gitignore", "echo '.env*' > .gitignore; rm .gitignore", "{ echo '.env*'; } > .gitignore; echo x > .gitignore", "(echo x; echo y) > .gitignore", "{ false && echo '.env*'; echo x; } > .gitignore"],
      // Above the repository, where git reads none.
      ...["rm .gitignore; echo '.env*' > ../.gitignore", "rm .gitignore; echo '.env*' >> ../.gitignore"],
    ].map((line) => `${line}\ngit add -A`);
    expect(await wrongOf([...lines, "bash -c 'rm .gitignore; git add -A'", "rm .gitignore; git add ignored", "rm .gitignore && git add .", "rm .gitignore; git add packages docs", "for i in 1 2; do git add -A; rm -f .gitignore; done", "git -C packages/b rm -qf .gitignore; git add packages"], true)).toEqual([]);
  }, 60_000);

  test("with the file in what it is given, or in another that stays, it goes", async () => {
    const all = ".env*\nignored/\ncreds.json\n";
    const lines = [
      ...[`printf '.env*\\nignored/\\n' > .gitignore`, `echo '.env*' > .gitignore`, `echo -e 'x\\n.env*' > .gitignore`, `echo 'x\n.env*' > .gitignore`, `echo '.env*' | tee .gitignore`, `printf '%s\\n' x '.env*' > ./.gitignore`],
      ...[`cat > .gitignore <<'E'\n${all}E`, `cat > .gitignore <<E\n${all}E`, `cat <<'E' > .gitignore\n${all}E`, `cat<<-'E' | tee .gitignore > /dev/null\n\t.env*\n\tE`, `tee .gitignore > /dev/null << "E"\n${all}E`, `cat - <<\\E > .gitignore\n${all}E`],
      ...["printf '/.env\\ndocs/\\nignored/\\n' > .gitignore", "printf '.env\\n/docs/\\nign*/\\n' > .gitignore"],
      ...["{ echo x; echo '.env*'; } > .gitignore", "(echo x; echo '.env*') > .gitignore", "{ echo x; echo '.env*'; } | tee .gitignore", "bash -c \"echo '.env*' > .gitignore\""],
      ...["cat <<< '.env*' > .gitignore", "tee .gitignore <<< '.env*'", "grep -q x <<< y; echo '.env*' > .gitignore"],
      ...["rm .gitignore; echo '.env*' > .gitignore", "rm .gitignore; echo '.env*' >> .gitignore", "echo x > .gitignore; echo '.env*' >> .gitignore", "mkdir -p new && echo '.env*' > .gitignore"],
      // Only where there is none, and there is one: or the one with it in it, whichever it comes to.
      ...["[ -f .gitignore ] || echo x > .gitignore", "test -e ./.gitignore || { echo x > .gitignore; echo y; }", "[ ! -f .gitignore ] && echo x > .gitignore", "if [ ! -f .gitignore ]; then echo x > .gitignore; fi", "if ! [[ -f .gitignore ]]; then\n  echo x > .gitignore\nfi", "[ -s .gitignore ] || (echo x > .gitignore)", "(cd docs; cd nowhere); [ -f .gitignore ] || echo x > .gitignore"],
      ...["if [ -f .gitignore ]; then echo '.env*' >> .gitignore; else echo '.env*' > .gitignore; fi", "[ -d nowhere ] || echo '.env*' > .gitignore", "true || echo '.env*' > .gitignore"],
      // Another keeps it out as well, or the one that goes is no list for it.
      ...["rm packages/a/.gitignore", "cd packages/a && rm .gitignore; cd ../..", "echo x > packages/a/.gitignore", "echo x > docs/.gitignore", "mkdir -p new && cd new && echo x > .gitignore && cd ..", "pushd docs; echo x > .gitignore; popd", "true <> .gitignore", "cd nowhere && rm .gitignore", "cd docs && ls | cat; echo x > .gitignore; cd .."],
      // In a folder that the line has made by then, or that only a variable names.
      ...["mkdir -p one; cd one; echo x > .gitignore; cd ..", "mkdir -p two/deep; cd two; echo x > .gitignore; cd ..", "mkdir -p {three,four}; cd three; echo x > .gitignore; cd ..", "cp -r docs copied; cd copied; echo x > .gitignore; cd ..", "tar -cf - docs | tar -xf - --transform s/docs/unpacked/; cd unpacked; echo x > .gitignore; cd ..", "N=named; mkdir $N; cd $N; echo x > .gitignore; cd ..", "D=docs; cd $D; echo x > .gitignore; cd .."],
      // Added to, looked at, copied, changed where it is.
      ...["echo dist >> .gitignore", "echo '!.env.example' >> .gitignore", "echo '!dist/keep' >> .gitignore", "printf '%s\\n' '!.env*' '.env*' >> docs/.gitignore", "sed -i 's/ignored/ignored/' .gitignore", "touch .gitignore", "cp .gitignore list", "cat .gitignore > list", "grep -c env .gitignore > list 2>&1", "ls -a .gitignore; rm -f list"],
      // Sorted where it is, or read by one that writes another file.
      ...["sort -o .gitignore .gitignore", "/usr/bin/sort -o .gitignore .gitignore", "command -v rm .gitignore", "command -p -- sort .gitignore > list", "/usr/bin/uniq - list < .gitignore", "sort -u .gitignore -o .gitignore", "sort -o list .gitignore", "sort -k 1 -t o .gitignore > list", "uniq .gitignore list", "uniq -f 1 .gitignore", "echo dist >> .gitignore && sort -o list docs/x.md", "git log -1 --output=list -- .gitignore", "eval 'sort .gitignore > list'"],
      // In a text that is not read, where another command than the one that writes names it.
      ...["x() { rm -f list; cat .gitignore; }; x", "x() { find . -name list -delete; grep env .gitignore; }; x", "x() { cat .gitignore | tee list; }; x", "x() { find . -name .gitignore; }; x"],
    ].map((line) => `${line}\ngit add -A`);
    expect(await wrongOf([...lines, "git add -A; rm .gitignore", "rm .gitignore; git add src", "rm .gitignore; git add -u", "rm .gitignore && echo '.env*' >> .gitignore && git add -A", "rm .gitignore && git add src && git commit -qm \"$(date)\"", `cat > .gitignore <<'E' && git add -A && git commit -qm x\n${all}E`], false)).toEqual([]);
  }, 60_000);

  test("one that is a link is no list to git, and none to the look at those that stay", async () => {
    writes({ "docs/.env": "K=1\n", list: ".env*\n" });
    symlinkSync("../list", join(dir, "docs/.gitignore"));
    git("add", "-A");
    git("commit", "-qm", "second");
    expect(await wrongOf(["rm .gitignore\ngit add docs", "rm packages/a/.gitignore\ngit add docs"])).toEqual([]);
  });

  test("the word says why, git's other lists still count, and a repository that the line makes has none but what is there", async () => {
    expect(await guard("rm .gitignore && git add -A")).toContain("once this line has written the `.gitignore` that keeps it out anew or taken it away: `.env` holds credentials");
    writes({ ".git/info/exclude": ".env*\n" });
    expect(await guard("rm .gitignore && git add -A")).toBeNull();
    expect(await guard("rm packages/b/.gitignore && git add -A")).toContain("`packages/b/creds.json` holds credentials");
    expect(await guard(`${"rm packages/a/.gitignore; ".repeat(1_100)}git add -A`)).toContain("split it");
    const alone = join(dir, "keep", "alone");
    writes({ ".env": "K=1\n", ".gitignore": ".env\n" }, alone);
    expect(await guard("git init -q && git add -A", alone)).toBeNull();
    for (const goes of ["rm .gitignore", "find . -name .gitignore -delete"]) expect(await guard(`${goes}; git init -q && git add -A`, alone)).toContain("`.env` holds credentials");
    expect(await guard("git init -q; echo '.env*' > .gitignore; git add -A", alone)).toBeNull();
    writes({ "docs/.env": "K=1\n", "docs/.gitignore": "x\n" }, alone);
    expect(await guard("rm docs/.gitignore; git init -q && git add -A", alone)).toBeNull();
  });
});

describe("a file that was taken out of the repository", () => {
  const SECOND = "K=second";
  beforeEach(() => {
    git("config", "user.name", "t");
    git("config", "user.email", "t@example.com");
    writes({ ".env": "K=first\n", "a.ts": `${SECOND}\n`, "app/b.ts": "b\n", "app/.env.local": "K=first\n", ".gitignore": "keep\n" });
    git("add", "-A");
    git("commit", "-qm", "first");
    git("tag", "first");
  });
  /** Out of what git keeps, each still in its folder with another text. */
  const outOfTheIndex = (ignored: boolean) => {
    git("rm", "-q", "--cached", ".env", "app/.env.local");
    writes({ ".env": `${SECOND}\n`, "app/.env.local": `${SECOND}\n`, "a.ts": `${SECOND}\nmore\n`, ...(ignored ? { ".gitignore": ".env*\n" } : {}) });
    git("add", ".gitignore");
  };
  const outOfTheFolder = () => {
    for (const file of [".env", "app/.env.local"]) rmSync(join(dir, file));
    writes({ "a.ts": `${SECOND}\nmore\n` });
  };
  /** The lines of which the guard and git say different things, each from the same state. Git takes a file where its other text is staged or in a commit. */
  async function differ(state: () => void, lines: readonly string[]): Promise<string[]> {
    const wrong: string[] = [];
    for (const line of lines) {
      state();
      const said = await guard(line);
      runs(line);
      const takes = [git("diff", "--cached", "first", "--", "*.env*"), git("log", "-p", "--format=", "first..HEAD", "--", "*.env*")].some((text) => text.includes(`+${SECOND}`));
      if ((said !== null) !== takes) wrong.push(`${line}: ${said === null ? "goes" : "refused"}, and git ${takes ? "took it" : "left it"}`);
      git("reset", "-q", "--hard", "first");
      git("clean", "-fdqx");
      git("stash", "clear");
    }
    return wrong;
  }

  test("stays out by the commit of its removal, and by all that comes after it", async () => {
    const lines = [
      ...["git commit -qm x", "git commit -qam x", "git commit -qm x a.ts", "git commit -qm x -- app/b.ts a.ts", "git add -u", "git add a.ts app/b.ts && git commit -qm x", "git commit -q --amend --no-edit"],
      // Put back into the index, it is in a commit only where one takes what is not staged.
      ...["git reset -q && git commit -qm x", "git reset -q && git add a.ts && git commit -qm x", "git restore --staged a.ts && git commit -qm x"],
      // The file comes from the commit with it, or the index is left as it is.
      ...["git reset -q --hard && git commit -qam x", "git reset -q --soft HEAD && git commit -qam x", "git restore -SW . && git commit -qam x", "git checkout -qf && git commit -qam x", "git stash list; git commit -qam x"],
    ];
    for (const ignored of [true, false]) expect(await differ(() => outOfTheIndex(ignored), lines)).toEqual([]);
    expect(await differ(() => outOfTheIndex(true), ["git add -A", "git add . && git commit -qm x"])).toEqual([]);
  }, 60_000);

  test("is refused where the line puts it back: named to a commit, or in the index again before one that takes every change", async () => {
    const lines = [
      ...["git commit -qm x .env", "git commit -qm x -- .env", "git commit -qm x .", "git commit -qm x app", "git commit -qm x '*.local'", "git --literal-pathspecs commit -qm x .env", "echo .env > list; git commit -qm x --pathspec-from-file=list", "cd app && git commit -qm x .env.local"],
      ...["git reset -q && git commit -qam x", "git reset -q HEAD .env; git commit -qam x", "git reset -q --mixed && git add -u && git commit -qm x", "git reset -q --keep; git commit -qam x", "git reset -q && git add .", "git reset -q && git add app"],
      ...["git restore --staged .env && git commit -qam x", "git restore -S . && git add -u", "git read-tree HEAD && git commit -qam x", "git stash -q && git stash pop -q; git commit -qam x", "git stash -q && git stash apply -q; git add -u", "cat <<E | sh\ngit reset -q\ngit commit -qam x\nE"],
    ];
    for (const ignored of [true, false]) expect(await differ(() => outOfTheIndex(ignored), lines)).toEqual([]);
    outOfTheIndex(true);
    expect([await guard("git commit -m x .env"), await guard("git reset -q && git add -u")]).toEqual([expect.stringContaining("where a plain `git commit` keeps it out: `.env` holds credentials"), expect.stringContaining("`git add` would stage it again: `.env` holds credentials")]);
  }, 60_000);

  test("out of its folder alone, it is refused where the line writes one of its name, and one that is gone from both never is", async () => {
    const lines = [
      ...["cp a.ts .env && git commit -qam x", "cp a.ts .env; git add -A", "cp a.ts .env && git add -u", "cp a.ts .env && git commit -qm x .env", "cat a.ts > .env; git commit -qam x", `echo ${SECOND} >.env && git add . && git commit -qm x`, "cat a.ts | tee .env >/dev/null; git commit -qam x", "git show HEAD:a.ts > '.env' && git commit -qam x", "dd if=a.ts of=.env 2>/dev/null; git commit -qam x"],
      ...["cd app && cp ../a.ts .env.local && git commit -qam x", `python3 -c "open('.env','w').write('${SECOND}')"; git commit -qam x`, `cat <<E > .env\n${SECOND}\nE\ngit commit -qam x`, "sort -o .env a.ts; git commit -qam x", `cat <<E | sh\ncp a.ts .env\ngit commit -qam x\nE`],
      // Its removal, whatever the line says of it.
      ...["git commit -qam x", "git commit -qm x .env", "git add -A && git commit -qm x", "cp a.ts .env.example; git commit -qam x", "cp a.ts .env && git commit -qm x", "rm -f .env; git commit -qam x", "[ -f .env ] || echo none; git commit -qam x", "grep -c K .env; sed -i s/.env/x/ a.ts; git commit -qam 'no .env'", "git checkout -q -- .env && git commit -qam x"],
    ];
    expect(await differ(outOfTheFolder, lines)).toEqual([]);
    expect(await differ(() => git("rm", "-q", ".env", "app/.env.local"), ["git commit -qm x .env", "git commit -qm x .", "git reset -q && git commit -qam x", "git reset -q && git add -A"])).toEqual([]);
  }, 60_000);
});
