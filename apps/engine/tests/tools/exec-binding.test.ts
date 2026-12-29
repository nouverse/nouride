/**
 * What an exec grant is bound to: every file the command runs, read the same way with a secret or without —
 * a script run by its path, an interpreter's script, each segment of a `bash -lc` line, after any `cd` in it,
 * behind another program and in a line in that line.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, realpathSync, rmSync, truncateSync, utimesSync, writeFileSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execGrantKey, looseSegments } from "@nouride/policy";
import { fileStamp } from "@nouride/runtime";
import { grantBinding, readAhead } from "@/modules/tools/exec-binding.ts";
import { workOf } from "../wait.ts";

const cwd = realpathSync(mkdtempSync(join(tmpdir(), "nouride-exec-binding-")));
mkdirSync(join(cwd, "sub"));
writeFileSync(join(cwd, "deploy.sh"), "echo deploy\n");
writeFileSync(join(cwd, "sub", "build.sh"), "echo build\n");
writeFileSync(join(cwd, "sub", "build.py"), "print('build')\n");
afterAll(() => rmSync(cwd, { recursive: true, force: true }));

const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const bound = (argv: string[], secrets: string[] = []) => grantBinding(argv, cwd, [cwd], "nouva", secrets);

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
    expect(bound(["bash", "-lc", "cd ~ && python3 build.py"])).toMatchObject({ digest: {}, pinned: false });
    // Nor is a relative program after it an installed one.
    expect(bound(["bash", "-lc", "cd ~ && sub/build.sh"])).toMatchObject({ digest: {}, pinned: false });
    expect(bound(["bash", "-lc", "cd sub && /bin/echo built"])).toMatchObject({ digest: {}, pinned: true });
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
    const read = (argv: string[]) => {
      let said = bound(["./deploy.sh"]);
      const work = workOf(() => (said = bound(argv)));
      return { tooLong: said.tooLong, files: said.files.size, slow: work > 300 };
    };
    expect(read(line(() => "./deploy.sh"))).toEqual({ tooLong: false, files: 1, slow: false });
    expect(read(line((nth) => `./s${nth}`))).toEqual({ tooLong: true, files: 500, slow: false });
    // In quotes too, which may be a line for another shell: what was not looked at is in no yes that lasts.
    const quoted = (many: number) => bound(["bash", "-lc", `echo '${Array.from({ length: many }, (_, nth) => `./s${nth}`).join(" | ")}' > out.txt`]).tooLong;
    expect([quoted(400), quoted(600)]).toEqual([false, true]);
  });

  test("a program by a path outside the roots is an installed one: named by the argv, not read", () => {
    expect(bound(["/bin/ls", "-la"])).toMatchObject({ digest: {}, pinned: true });
  });

  test("what is no file is nothing to bind, and is not waited for: a pipe", () => {
    expect(spawnSync("mkfifo", [join(cwd, "pipe")]).status).toBe(0);
    for (const line of ["./pipe", "bash pipe", "./sub"]) {
      const { digest, pinned, tooLong } = bound(["bash", "-lc", line]);
      expect({ line, digest, pinned, tooLong }).toEqual({ line, digest: {}, pinned: false, tooLong: false });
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
    const asked = async (text: string) => grantBinding(line(text), cwd, [cwd], "nouva", [], await readAhead(line(text), cwd, [cwd]));

    test("is read ahead of it, and bound to what it holds, as a short one is", async () => {
      made(long, 60);
      made(other, 8);
      // Each is short enough by itself, and so is one that is run twice. Both together are not.
      expect([await readAhead(line("./long"), cwd, [cwd]), await readAhead(line("./long; ./long; ./deploy.sh"), cwd, [cwd])]).toEqual([new Map(), new Map()]);
      expect(await readAhead(line("./long; ./other; ./deploy.sh"), cwd, [cwd])).toEqual(new Map([[other, { stamp: fileStamp(other), sha: contents(other) }]]));
      const both = { digest: { fileSha256: sha(`${contents(long)}\n${contents(other)}`) }, pinned: false, tooLong: false };
      expect(await asked("./long; ./other")).toMatchObject(both);
      // Strictly read, a command of long programs is as pinned as one of short ones.
      made(long, 65);
      expect(grantBinding(["./long"], cwd, [cwd], "nouva", [], await readAhead(["./long"], cwd, [cwd]))).toMatchObject({ digest: { fileSha256: contents(long) }, pinned: true, tooLong: false });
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
        const binding = grantBinding(line("./long"), cwd, [cwd], "nouva", [], read);
        return { read: [...read.keys()], tooLong: binding.tooLong, same: binding.key === key };
      };
      const reading = readAhead(line("./long"), cwd, [cwd]);
      write(long, "\0");
      expect(gate(await reading)).toEqual({ read: [long], tooLong: true, same: false });
      const read = await readAhead(line("./long"), cwd, [cwd]);
      expect(gate(read)).toEqual({ read: [long], tooLong: false, same: true });
      write(long, "\0");
      expect(gate(read)).toEqual({ read: [long], tooLong: true, same: false });
      // The time of its last write can be put back, and that is seen too.
      const old = () => utimesSync(long, 1_700_000_000, 1_700_000_000);
      old();
      const again = await readAhead(line("./long"), cwd, [cwd]);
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
      expect(await readAhead(["./long"], cwd, [cwd])).toEqual(new Map());
      made(long, 1000);
      made(other, 70);
      expect([...(await readAhead(line("./other; ./long; ./deploy.sh"), cwd, [cwd])).keys()]).toEqual([other]);
      expect((await asked("./other; ./long")).tooLong).toBe(true);
      // And once the call is over, nothing more is read for it.
      expect(await readAhead(["./other"], cwd, [cwd], AbortSignal.abort())).toEqual(new Map());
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
