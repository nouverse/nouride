/**
 * What an exec grant is bound to: every file the command runs, read the same way with a secret or without —
 * a script run by its path, an interpreter's script, each segment of a `bash -lc` line, after any `cd` in it,
 * behind another program and in a line in that line.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { chmodSync, closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, realpathSync, rmSync, symlinkSync, truncateSync, utimesSync, writeFileSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execGrantKey, looseSegments } from "@nouride/policy";
import { fileStamp } from "@nouride/runtime";
import { FilesOfCalls, grantBinding, readAhead } from "@/modules/tools/exec-binding.ts";
import { workOf } from "../wait.ts";

const cwd = realpathSync(mkdtempSync(join(tmpdir(), "nouride-exec-binding-")));
mkdirSync(join(cwd, "sub"));
writeFileSync(join(cwd, "deploy.sh"), "echo deploy\n");
writeFileSync(join(cwd, "sub", "build.sh"), "echo build\n");
writeFileSync(join(cwd, "sub", "build.py"), "print('build')\n");
afterAll(() => rmSync(cwd, { recursive: true, force: true }));

/** What its agent's commands may name, and the home folder they have: one beside it, and one of theirs. */
const within = { roots: [cwd], home: join(cwd, "sub") };
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const bound = (argv: string[], secrets: string[] = []) => grantBinding(argv, cwd, within, "nouva", secrets);

describe("the files a command runs", () => {
  test("a script run by its path, alone or with arguments, is bound to its contents", () => {
    for (const argv of [["./deploy.sh"], ["./deploy.sh", "--prod"], [join(cwd, "deploy.sh")]]) {
      expect(bound(argv)).toMatchObject({ digest: { fileSha256: sha("echo deploy\n") }, pinned: true });
    }
  });

  test("one file's digest is its own sha256, so the key is the one a grant made before 0.7.7 holds", () => {
    const binding = bound(["bash", "deploy.sh"]);
    expect(binding.key).toBe(execGrantKey({ agentId: "nouva", cwd, argv: ["bash", "deploy.sh"], fileSha256: sha("echo deploy\n") }));
  });

  test("several files: the digest of their list", () => {
    const binding = bound(["bash", "-lc", "python3 sub/build.py && /bin/echo done && python3 sub/build.py"]);
    expect(binding).toMatchObject({ digest: { fileSha256: sha(`${sha("print('build')\n")}\n${sha("print('build')\n")}`) }, pinned: true });
  });

  test("a cd moves where the segments after it look", () => {
    expect(bound(["bash", "-lc", "cd sub && python3 build.py"])).toMatchObject({ digest: { fileSha256: sha("print('build')\n") }, pinned: true });
    // An absolute cd is taken as written — the relative case alone passed with absolute paths joined
    // onto the working directory.
    expect(bound(["bash", "-lc", `cd ${join(cwd, "sub")} && python3 build.py`])).toMatchObject({ digest: { fileSha256: sha("print('build')\n") }, pinned: true });
    // Somewhere it cannot know: nothing relative after it is bound, and the command is not pinned.
    expect(bound(["bash", "-lc", 'cd "$X" && python3 build.py'])).toMatchObject({ digest: {}, pinned: false });
    // Nor is a relative program after it an installed one.
    expect(bound(["bash", "-lc", 'cd "$X" && sub/build.sh'])).toMatchObject({ digest: {}, pinned: false });
    expect(bound(["bash", "-lc", "cd sub && /bin/echo built"])).toMatchObject({ digest: {}, pinned: true });
  });

  test("the home folder is where the agent's commands have it: gone to, or in the script's own path", () => {
    const [build, deploy] = [sha("echo build\n"), sha("echo deploy\n")];
    for (const line of ["cd ~ && ./build.sh", "cd && bash build.sh", "cd ~/../sub && ./build.sh", 'cd "$HOME" && ./build.sh', "cd ${HOME}/ && ./build.sh", "~/build.sh", "bash ~/build.sh --all", 'bash "$HOME/build.sh"', "timeout 60 ~/build.sh", "if cd ~; then ./build.sh; fi", "source ~/build.sh", "bash < ~/build.sh", "bash -c 'cd ~ && ./build.sh'", "pushd sub && ./build.sh", "cd /nowhere; pushd ~; ./build.sh"]) {
      expect({ line, digest: bound(["bash", "-lc", line]).digest }).toEqual({ line, digest: { fileSha256: build } });
    }
    expect(bound(["bash", "-lc", "cd ~/.. && ./deploy.sh"]).digest).toEqual({ fileSha256: deploy });
    // Where nobody says which it is, and where only the line knows as it runs.
    for (const [line, home] of [["cd ~ && ./build.sh", undefined], ["cd ~nova && ./build.sh", within.home], ["cd -; ./build.sh", within.home]] as const) {
      expect({ line, digest: grantBinding(["bash", "-lc", line], cwd, { roots: [cwd], home }, "nouva").digest }).toEqual({ line, digest: {} });
    }
    // In a home outside what the agent works in it may write a program too, so one there is none of the installed ones.
    const away = (line: string) => grantBinding(["bash", "-lc", line], join(cwd, "sub"), { roots: [], home: cwd }, "nouva", ["TOKEN"]);
    writeFileSync(join(cwd, "tool"), "echo deploy\n");
    for (const line of ["~/tool", "~/tool > out", "strace ~/tool", "bash ~/tool", "~/deploy.sh", "~/deploy.sh > out"]) expect({ line, digest: away(line).digest }).toEqual({ line, digest: { fileSha256: deploy } });
    expect([away(join(cwd, "tool")).pinned, away(`bash ${join(cwd, "tool")}`).pinned]).toEqual([true, false]);
    rmSync(join(cwd, "tool"));
  });

  test("a script is one behind a shell's own flags, and an interpreter one with its version in its name", () => {
    for (const argv of [["bash", "-e", "deploy.sh"], ["sh", "-xe", "deploy.sh"], ["bash", "-euo", "pipefail", "deploy.sh"], ["python3.12", "deploy.sh"], ["/usr/bin/ruby3.2", "-W0", "deploy.sh"], ["perl", "-p", "deploy.sh"]]) {
      expect({ argv, digest: bound(argv).digest }).toEqual({ argv, digest: { fileSha256: sha("echo deploy\n") } });
    }
    // Code in the command itself, and the file it only reads.
    for (const argv of [["perl", "-pe", "s/a$/b/", "deploy.sh"], ["ruby", "-ne", "puts $_", "deploy.sh"], ["node", "-p", "1", "deploy.sh"], ["php", "-r", "f();", "deploy.sh"], ["bash", "-ec", "ls", "deploy.sh"]]) {
      expect({ argv, digest: bound(argv).digest }).toEqual({ argv, digest: {} });
    }
  });

  test("a script with a `-m` behind it is still the script, and a module all that runs of it", () => {
    const main = bound(["bash", "deploy.sh"]).digest;
    for (const argv of [["python3", "deploy.sh", "-m", "prod"], ["python3", "deploy.sh", "--name", "a", "-m", "prod"]]) expect({ argv, digest: bound(argv).digest }).toEqual({ argv, digest: main });
    mkdirSync(join(cwd, "pkg", "in"), { recursive: true });
    const files = ["pkg/__init__.py", "pkg/in/__init__.py", "pkg/in/__main__.py", "pkg/in.py"];
    for (const file of files) writeFileSync(join(cwd, file), "a = 1\n");
    const module = ["python3", "-m", "pkg.in"];
    const before = bound(module, ["TOKEN"]);
    expect(before.pinned).toBe(true);
    for (const file of files) {
      writeFileSync(join(cwd, file), "a = 2\n");
      expect({ file, same: bound(module, ["TOKEN"]).key === before.key }).toEqual({ file, same: false });
      writeFileSync(join(cwd, file), "a = 1\n");
    }
    expect(bound(module, ["TOKEN"]).key).toBe(before.key);
    rmSync(join(cwd, "pkg"), { recursive: true });
  });

  // Root looks wherever it likes, so there is nothing closed to it.
  test.skipIf(process.getuid?.() === 0)("no yes lasts for a script in a folder that is closed to the daemon", () => {
    const shut = join(cwd, "shut");
    mkdirSync(shut);
    writeFileSync(join(shut, "x.sh"), "echo one\n");
    chmodSync(shut, 0);
    try {
      for (const line of ["bash shut/x.sh", "shut/x.sh", "cd shut && ./x.sh", ". shut/x.sh", "timeout 60 bash shut/x.sh > out"]) {
        const [one, two] = [bound(["bash", "-lc", line]), bound(["bash", "-lc", line])];
        expect({ line, same: one.key === two.key, lasts: !one.tooLong }).toEqual({ line, same: false, lasts: false });
      }
      // One that is not there takes no yes away.
      expect(bound(["bash", "-lc", "python3 -m pytest"]).tooLong).toBe(false);
      expect(bound(["bash", "-lc", "bash none/x.sh"]).tooLong).toBe(false);
    } finally {
      chmodSync(shut, 0o700);
      rmSync(shut, { recursive: true });
    }
  });

  test("whatever is told to run it: another program, a flag, the shell's own words", () => {
    const [deploy, dir] = [sha("echo deploy\n"), realpathSync(mkdtempSync(join(tmpdir(), "nouride-elsewhere-")))];
    for (const line of ["uv run deploy.sh", "uv run --with x python3.12 deploy.sh", "npx tsx deploy.sh", "strace -f -o trace bash deploy.sh", "flock lock -c 'bash deploy.sh'", "env -S 'bash deploy.sh'", "watch -n 1 'bash deploy.sh'", "find . -maxdepth 0 -exec bash deploy.sh \\;", "awk -f deploy.sh data", "node --require=./deploy.sh -e 1", "nodejs deploy.sh", "eval \"$(cat deploy.sh)\"", "BASH_ENV=deploy.sh bash -c true", "ssh h bash < deploy.sh", "bash $PWD/deploy.sh", 'bash "${PWD}/deploy.sh"', "$PWD/deploy.sh", "bash ./dep*.sh"]) {
      expect({ line, digest: bound(["bash", "-lc", line]).digest }).toEqual({ line, digest: { fileSha256: deploy } });
    }
    // A text may say `*` of anything.
    for (const line of ["echo 'select * from t' | bash", "sed 's/. *//' notes > out"]) expect({ line, named: bound(["bash", "-lc", line]).named }).toEqual({ line, named: [] });
    // A file of the name of a flag's value is no script, and a program that is no file takes no yes away.
    writeFileSync(join(cwd, "pipefail"), "x\n");
    expect(bound(["bash", "-o", "pipefail", "deploy.sh"]).digest).toEqual({ fileSha256: deploy });
    rmSync(join(cwd, "pipefail"));
    expect(bound(["uv", "run", "pytest", "sub/build.py"], ["TOKEN"])).toMatchObject({ digest: {}, pinned: true });

    // Outside the folders it works in: bound to what it holds, and with a secret asked about every time as before.
    try {
      writeFileSync(join(dir, "o.sh"), "echo deploy\n");
      expect(bound(["bash", join(dir, "o.sh")], ["TOKEN"])).toMatchObject({ digest: { fileSha256: deploy }, pinned: false });
      expect(bound([join(dir, "o.sh")]).digest).toEqual({ fileSha256: deploy });
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  test("a command that would run another file than at its question is not run: a link led elsewhere, one that was not there", async () => {
    const at = (name: string) => join(cwd, "swap", name);
    mkdirSync(at("one"), { recursive: true });
    mkdirSync(at("two"));
    for (const name of ["one/run.sh", "two/run.sh"]) writeFileSync(at(name), "echo the same\n");
    const relink = (to: string) => {
      rmSync(at("now"), { force: true });
      symlinkSync(to, at("now"));
    };
    const cases: [string, () => void, () => void][] = [
      ["bash swap/now/run.sh", () => relink("one"), () => relink("two")],
      ["swap/now/run.sh", () => relink("one"), () => relink("two")],
      ["bash swap/new.sh", () => rmSync(at("new.sh"), { force: true }), () => writeFileSync(at("new.sh"), "echo new\n")],
      ["cat a; bash swap/new.sh > out", () => writeFileSync(at("new.sh"), "echo new\n"), () => rmSync(at("new.sh"))],
    ];
    try {
      for (const [line, before, after] of cases) {
        before();
        const [files, args] = [new FilesOfCalls(), {}];
        files.bind(args, ["bash", "-lc", line], cwd, { agentId: "nouva", workspaceRoots: [cwd] }, []);
        expect({ line, changed: await files.changed(args) }).toEqual({ line, changed: null });
        after();
        expect({ line, changed: await files.changed(args) }).toEqual({ line, changed: expect.stringContaining("changed after this command was looked at") });
      }
    } finally {
      rmSync(join(cwd, "swap"), { recursive: true });
    }
  });

  // Root reads whatever it likes, so there is nothing to see as root.
  test.skipIf(process.getuid?.() === 0)("one that its agent closed to everybody else is one that nobody read: no yes to it lasts, and it runs while it stays as it was", async () => {
    const closed = join(cwd, "closed.sh");
    writeFileSync(closed, "echo closed\n", { mode: 0o700 });
    chmodSync(closed, 0o300);
    try {
      const [once, again] = [bound(["./closed.sh"]), bound(["./closed.sh"])];
      expect([once.tooLong, once.pinned, once.key === again.key, once.were === again.were]).toEqual([true, false, false, true]);
      const files = new FilesOfCalls();
      const args = {};
      files.bind(args, ["./closed.sh"], cwd, { agentId: "nouva", workspaceRoots: [cwd] }, []);
      expect(await files.changed(args)).toBeNull();
      writeFileSync(closed, "echo another\n");
      expect(await files.changed(args)).toContain(`${closed} changed after this command was looked at`);
      expect(bound(["./closed.sh"]).were).not.toBe(once.were);
    } finally {
      rmSync(closed, { force: true });
    }
  });

  test("a cd is followed as far as a path can go, and no further: one that only goes down took seconds", () => {
    const from = (line: string) => bound(["bash", "-lc", `${line} python3 build.py`]);
    const built = { digest: { fileSha256: sha("print('build')\n") }, pinned: true };
    const back = `cd sub;${"cd ../sub;".repeat(500)}`;
    expect([from(back), from("cd sub;".repeat(2_000) + back)]).toMatchObject([built, { digest: {}, pinned: false }]);
    // An absolute one says it all again.
    expect(from(`${"cd sub;".repeat(2_000)} cd ${join(cwd, "sub")};`)).toMatchObject(built);
    expect(workOf(() => bound(["bash", "-lc", "cd a;".repeat(25_000)]))).toBeLessThan(1_500);
  });

  test("a line the strict reader gives up on is read loosely for its files, and never counts as pinned", () => {
    // `./deploy.sh` is no literal program name to the reader that decides what may run.
    expect(bound(["bash", "-lc", "./deploy.sh && echo done"])).toMatchObject({ digest: { fileSha256: sha("echo deploy\n") }, pinned: false });
    // An interpreter is a program that runs another, which the strict reader does not follow either.
    expect(bound(["bash", "-lc", "bash deploy.sh && bash sub/build.sh"])).toMatchObject({
      digest: { fileSha256: sha(`${sha("echo deploy\n")}\n${sha("echo build\n")}`) },
      pinned: false,
    });
    expect(bound(["bash", "-lc", "cd sub && ./build.sh > out.txt"])).toMatchObject({ digest: { fileSha256: sha("echo build\n") }, pinned: false });
  });

  test("a script behind another program, in a line of its own, sourced or handed in is in it too", () => {
    const contents = sha("echo deploy\n");
    const lines = [
      ...["timeout 60 bash deploy.sh", "env A=b nohup nice -n 5 setsid ./deploy.sh", "busybox sh deploy.sh", "sudo -u app ./deploy.sh", "ls | xargs -n1 bash deploy.sh", "/usr/bin/time ./deploy.sh"],
      ...["bash -ec './deploy.sh'", "timeout 5 sh -c 'exec ./deploy.sh'", "source deploy.sh", ". ./deploy.sh", "bash < deploy.sh", "cat deploy.sh | tr a a | sh", "bash -euo pipefail deploy.sh", "bun run ./deploy.sh"],
      ...["if ./deploy.sh; then ls; fi", "echo $(./deploy.sh)", "(cd sub && ls) && ./deploy.sh > out.txt"],
    ];
    for (const line of lines) expect({ line, ...bound(["bash", "-lc", line]) }).toMatchObject({ line, digest: { fileSha256: contents }, tooLong: false });
    // Said as words, it is as bound as the script by itself, and one the command does not show is not.
    expect(bound(["timeout", "60", "bash", "deploy.sh"])).toMatchObject({ digest: { fileSha256: contents }, pinned: true });
    for (const argv of [["timeout", "60", "bash", "gone.sh"], ["xargs", "bash", "deploy.sh"], ["timeout", "9", "bash", "-c", "./deploy.sh"], ["env", "bun", "run", "build"]]) {
      expect({ argv, pinned: bound(argv).pinned }).toEqual({ argv, pinned: false });
    }
  });

  test("and in the folder a bracket went to, where a line goes on from the one before it", () => {
    const both = sha(`${sha("echo deploy\n")}\n${sha("echo build\n")}`);
    expect(bound(["bash", "-lc", "(cd sub; ./build.sh) && ./deploy.sh"]).digest).toEqual({ fileSha256: sha(`${sha("echo build\n")}\n${sha("echo deploy\n")}`) });
    expect(bound(["bash", "-lc", "./deploy.sh; (cd nowhere; cd ../sub; ./build.sh)"]).digest).toEqual({ fileSha256: both });
  });

  test("and in a line in a line, from each folder the one around it went to", () => {
    mkdirSync(join(cwd, "sub", "deep"), { recursive: true });
    writeFileSync(join(cwd, "sub", "deep", "far.sh"), "echo far\n");
    for (const [line, contents] of [["cd sub && bash -ec './build.sh'", "echo build\n"], ["cd sub; cd deep; timeout 5 sh -c '. ./far.sh'", "echo far\n"], ["bash -c 'cd sub && cd deep && ./far.sh'", "echo far\n"]] as const) {
      expect({ line, ...bound(["bash", "-lc", line]) }).toMatchObject({ line, digest: { fileSha256: sha(contents) }, pinned: false });
    }
  });

  test("a yes lasts while such a script stays as it was, and no longer", () => {
    const script = join(cwd, "later.sh");
    for (const line of ["timeout 60 bash later.sh", "bash < later.sh", "bash -c '. ./later.sh'"]) {
      const key = () => bound(["bash", "-lc", line]).key;
      writeFileSync(script, "echo one\n");
      const before = key();
      writeFileSync(script, "echo two\n");
      const after = key();
      writeFileSync(script, "echo one\n");
      expect({ line, other: after !== before, back: key() === before }).toEqual({ line, other: true, back: true });
    }
  });

  test("what a line only reads or says is not in it", () => {
    for (const line of ["cat deploy.sh > out.txt", "echo ./deploy.sh > out.txt", "timeout 5 cat deploy.sh", "chmod +x ./deploy.sh > out.txt", "ssh host ./deploy.sh > out.txt"]) {
      expect({ line, digest: bound(["bash", "-lc", line]).digest }).toEqual({ line, digest: {} });
    }
  });

  test("a line of more scripts than are looked at has no yes that lasts", () => {
    const line = ["bash", "-lc", Array.from({ length: 501 }, (_, nth) => `./s${nth}`).join("; ")];
    expect([bound(line).tooLong, bound(line).key === bound(line).key]).toEqual([true, false]);
  });

  test("a path is asked of the disk once however often a line has it, and no more of them than are looked at", () => {
    // Each was asked for again at every place it stood: seconds for one line, while everything waited.
    const line = (one: (nth: number) => string) => ["bash", "-lc", Array.from({ length: 12_000 }, (_, nth) => one(nth)).join(" | ")];
    const least = (argv: string[]) => Math.min(...Array.from({ length: 5 }, () => workOf(() => bound(argv))));
    // Beside a line as long that names no path: what a machine is quick at, both are.
    const plain = least(line(() => "deploy.sh"));
    const read = (argv: string[], times: number) => {
      const { tooLong, files } = bound(argv);
      return { tooLong, files: files.size, slow: least(argv) > times * plain };
    };
    expect(read(line(() => "./deploy.sh"), 7)).toEqual({ tooLong: false, files: 1, slow: false });
    // Of these 500 are looked for on the disk, which a machine may be slow at.
    expect(read(line((nth) => `./s${nth}`), 20)).toEqual({ tooLong: true, files: 500, slow: false });
    // In quotes too, which may be a line for another shell: what was not looked at is in no yes that lasts.
    const quoted = (many: number) => bound(["bash", "-lc", `echo '${Array.from({ length: many }, (_, nth) => `./s${nth}`).join(" | ")}' > out.txt`]).tooLong;
    expect([quoted(400), quoted(600)]).toEqual([false, true]);
  });

  test("a program by a path outside the roots is an installed one: named by the argv, not read", () => {
    expect(bound(["/bin/ls", "-la"])).toMatchObject({ digest: {}, pinned: true });
  });

  test("a folder is nothing to bind, and a pipe is what nobody read, and is not waited for", () => {
    expect(spawnSync("mkfifo", [join(cwd, "pipe")]).status).toBe(0);
    for (const [line, unread] of [["./pipe", true], ["bash pipe", true], ["./sub", false]] as const) {
      const { digest, pinned, tooLong, key } = bound(["bash", "-lc", line]);
      expect({ line, digest: digest.fileSha256 !== undefined, pinned, tooLong, again: key === bound(["bash", "-lc", line]).key }).toEqual({ line, digest: unread, pinned: false, tooLong: unread, again: !unread });
    }
  });

  test("a script read from a stream, or from a path that is none, has no key that is found again", () => {
    symlinkSync("/proc/self/fd/0", join(cwd, "input"));
    expect(spawnSync("mkfifo", [join(cwd, "fifo")]).status).toBe(0);
    const lines = ["/proc/self/fd/0", "/dev/stdin", "input", "sub/../input", "/dev/null", "/sys/kernel/uevent_seqnum", "fifo"].map((path) => ["bash", path]);
    for (const argv of [...lines, ["python3", "/dev/stdin"], ["bash"], ["bash", "-s"], ["bash", "-"], ["python3", "-"], ["timeout", "5", "bash", "-s"], ["bash", "-lc", "cat x | bash"], ["bash", "-lc", "source /dev/stdin"], ["bash", "-lc", "bash <(curl x)"]]) {
      expect({ argv, pinned: bound(argv).pinned, stream: bound(argv).stream, again: bound(argv).key === bound(argv).key }).toEqual({ argv, pinned: false, stream: true, again: false });
    }
    // A file's own text, a module, a path that is not there, what a command writes to, and what is handed to a script are not it.
    for (const argv of [["bash", "deploy.sh"], ["python3", "-m", "pytest"], ["bash", "gone.sh"], ["bash", "-lc", "bash deploy.sh 2>/dev/null"], ["bash", "deploy.sh", "/dev/null"], ["bash", "-lc", "bash <<EOF\necho hi\nEOF"]]) {
      expect({ argv, stream: bound(argv).stream }).toEqual({ argv, stream: false });
    }
  });

  describe("a program too long for the gate", () => {
    const MB = 1024 * 1024;
    const [long, other] = [join(cwd, "long"), join(cwd, "other")];
    const contents = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");
    const made = (path: string, mb: number) => {
      writeFileSync(path, "#!/bin/sh\n");
      truncateSync(path, mb * MB);
    };
    /** Into the middle of it, as a program that keeps it open does. */
    const write = (path: string, text: string) => {
      const file = openSync(path, "r+");
      writeSync(file, text, 40 * MB);
      closeSync(file);
    };
    const line = (text: string) => ["bash", "-lc", text];
    /** As the exec tool does it: the long ones read first, then the gate. */
    const asked = async (text: string) => grantBinding(line(text), cwd, within, "nouva", [], await readAhead(line(text), cwd, within));

    test("is read ahead of it, and bound to what it holds, as a short one is", async () => {
      made(long, 60);
      made(other, 8);
      // Each is short enough by itself, and so is one that is run twice. Both together are not.
      expect([await readAhead(line("./long"), cwd, within), await readAhead(line("./long; ./long; ./deploy.sh"), cwd, within)]).toEqual([new Map(), new Map()]);
      expect(await readAhead(line("./long; ./other; ./deploy.sh"), cwd, within)).toEqual(new Map([[other, { stamp: fileStamp(other), sha: contents(other) }]]));
      const both = { digest: { fileSha256: sha(`${contents(long)}\n${contents(other)}`) }, pinned: false, tooLong: false };
      expect(await asked("./long; ./other")).toMatchObject(both);
      // Strictly read, a command of long programs is as pinned as one of short ones.
      made(long, 65);
      expect(grantBinding(["./long"], cwd, within, "nouva", [], await readAhead(["./long"], cwd, within))).toMatchObject({ digest: { fileSha256: contents(long) }, pinned: true, tooLong: false });
    });

    test("is another after a write that leaves its length, and the same again once what it held is back", async () => {
      made(long, 65);
      const before = await asked("./long");
      write(long, "rm -r build\n");
      const after = await asked("./long");
      expect([after.digest.fileSha256, after.key === before.key]).toEqual([contents(long), false]);
      write(long, "\0".repeat(12));
      expect(await asked("./long")).toMatchObject({ key: before.key, digest: before.digest, tooLong: false });
    });

    test("written to while it is read, or between that and the gate, is one that nobody read", async () => {
      made(long, 65);
      const { key } = await asked("./long");
      const gate = (read: Awaited<ReturnType<typeof readAhead>>) => {
        const binding = grantBinding(line("./long"), cwd, within, "nouva", [], read);
        return { read: [...read.keys()], tooLong: binding.tooLong, same: binding.key === key };
      };
      const reading = readAhead(line("./long"), cwd, within);
      write(long, "\0");
      expect(gate(await reading)).toEqual({ read: [long], tooLong: true, same: false });
      const read = await readAhead(line("./long"), cwd, within);
      expect(gate(read)).toEqual({ read: [long], tooLong: false, same: true });
      write(long, "\0");
      expect(gate(read)).toEqual({ read: [long], tooLong: true, same: false });
      // The time of its last write can be put back, and that is seen too.
      const old = () => utimesSync(long, 1_700_000_000, 1_700_000_000);
      old();
      const again = await readAhead(line("./long"), cwd, within);
      write(long, "\0");
      old();
      expect(gate(again)).toEqual({ read: [long], tooLong: true, same: false });
    });

    test("that nobody read is never the same twice, so that no yes lasts for it", async () => {
      made(long, 65);
      const [once, again] = [bound(["./long"]), bound(["./long"])];
      expect([once.tooLong, once.pinned, once.key === again.key, bound(["./deploy.sh"]).tooLong]).toEqual([true, false, false, false]);
      // Longer than anything is read ahead: by itself, or with the one before it.
      made(long, 1025);
      expect(await readAhead(["./long"], cwd, within)).toEqual(new Map());
      made(long, 1000);
      made(other, 70);
      expect([...(await readAhead(line("./other; ./long; ./deploy.sh"), cwd, within)).keys()]).toEqual([other]);
      expect((await asked("./other; ./long")).tooLong).toBe(true);
      // And once the call is over, nothing more is read for it.
      expect(await readAhead(["./other"], cwd, within, AbortSignal.abort())).toEqual(new Map());
    });
  });

  test("the secrets a command is handed are in its key, and only when there are any", () => {
    expect(bound(["./deploy.sh"], ["pypi_token"]).key).not.toBe(bound(["./deploy.sh"]).key);
    expect(bound(["./deploy.sh"], []).key).toBe(execGrantKey({ agentId: "nouva", cwd, argv: ["./deploy.sh"], fileSha256: sha("echo deploy\n") }));
  });
});

describe("looseSegments", () => {
  test("splits on the operators, drops quotes and leading assignments, and leaves an argv alone", () => {
    expect(looseSegments(["bash", "-lc", `FOO=1 "./x.sh" --a && (cd y; ./z) | tee log`])).toEqual([["./x.sh", "--a"], ["cd", "y"], ["./z"], ["tee", "log"]]);
    expect(looseSegments(["./x.sh", "&&", "y"])).toEqual([["./x.sh", "&&", "y"]]);
  });
});
