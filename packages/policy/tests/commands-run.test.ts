/**
 * Which files a command runs, as its words name them: what a yes that is bound to their contents looks at. A script
 * behind another program or in a line in a line was in no yes, which then lasted whatever was written there next.
 */

import { describe, expect, test } from "bun:test";
import { innermost } from "../src/commands-run.ts";
import { filesTold, holdsLine, namedInLine, scriptOperands } from "../src/files-run.ts";
import { workOf } from "./wait.ts";

describe("what an interpreter is told to run", () => {
  test.each([
    [["bash", "deploy.sh"], ["deploy.sh"]],
    [["/usr/bin/python3", "-u", "script.py", "--fast"], ["script.py"]],
    // A value one of its own flags takes, and one of another, which only the disk tells from the script behind it.
    [["bash", "-euo", "pipefail", "x.sh"], ["x.sh"]],
    [["python3", "-W", "ignore", "x.py", "data.json"], ["x.py", "data.json"]],
    [["node", "--conditions", "dev", "x.ts", "a", "b", "c"], ["dev", "x.ts", "a", "b"]],
    [["node", "--import", "tsx", "x.ts"], ["x.ts"]],
    [["node", "--import=tsx", "x.ts"], ["x.ts"]],
    // What `run` is told is the file, and a task's name ends it.
    [["bun", "run", "scripts/x.ts"], ["scripts/x.ts"]],
    [["bun", "run", "build", "x.ts"], ["build"]],
    [["bun", "test", "x.test.ts"], ["test"]],
    [["deno", "run", "--allow-net", "x.ts"], ["x.ts"]],
    [["node", "run", "x.js"], ["run", "x.js"]],
    // A shell's own flags, of which `-e` is code to others, and perl's loop over what a script says.
    [["bash", "-e", "x.sh"], ["x.sh"]],
    [["sh", "-xe", "x.sh"], ["x.sh"]],
    [["perl", "-p", "x.pl"], ["x.pl"]],
    // One named with its version.
    [["/usr/bin/python3.12", "x.py"], ["x.py"]],
    [["node-22", "x.js"], ["x.js"]],
    [["bash5.2", "x.sh"], ["x.sh"]],
    [["java", "-cp", "a.jar", "Main"], ["a.jar", "Main"]],
    [["go", "run", "./x.go"], ["./x.go"]],
    // A module is a file where the folder has one.
    [["python3", "-m", "json.tool", "data.json"], ["json/tool.py", "json/tool/__main__.py"]],
    [["python3", "-um", "a"], ["a.py", "a/__main__.py"]],
    [["python3", "-X", "dev", "-ma"], ["a.py", "a/__main__.py"]],
    // Behind the script it is a flag of that one's.
    [["python3", "x.py", "-m", "prod"], ["x.py", "prod"]],
    [["python3.12", "x.py", "--name", "a", "-mprod"], ["x.py", "a"]],
  ])("%j", (argv, told) => {
    expect(scriptOperands(argv)).toEqual(told);
  });

  test("a program that only reads the file, code in the command itself, and nothing at all name none", () => {
    for (const argv of [["cat", "deploy.sh"], ["git", "status"], ["python3", "-c", "print(1)"], ["python3.12", "-uc", "f()", "x"], ["node", "-e", "f()"], ["node", "-p", "x.y", "a.json"], ["perl", "-pe", "s/a$/b/", "a.txt"], ["perl", "-0777ne", "f", "a.txt"], ["php", "-r", "f();"], ["python4you", "x.py"], ["bash", "-c", "ls"], ["bash", "-ec", "./x.sh", "a.sh"], ["bash"], ["python3", "-u"], ["bun", "run"], ["go", "test", "./x"], ["lua", "-e", "f()", "x"], ["expect", "-c", "f", "x"], ["pwsh", "-Command", "f", "x"], []]) {
      expect({ argv, told: scriptOperands(argv) }).toEqual({ argv, told: [] });
    }
  });
});

describe("each file a command is told to run", () => {
  const told = (...argv: string[]) => filesTold(argv).map(({ words, sure }) => `${words.join("|")}${sure ? "" : "?"}`);

  test("beside its script: what its flags load, and what a program is told of by a flag alone", () => {
    expect(told("node", "-r", "./a.js", "--import=./b.js", "x.js")).toEqual(["x.js", "./a.js?", "./b.js?"]);
    expect(told("bash", "--rcfile", "a.sh", "-i")).toEqual(["a.sh?"]);
    expect([told("awk", "-f", "x.awk", "data"), told("gawk", "-fx.awk"), told("make", "--file=x.mk", "all")]).toEqual([["x.awk"], ["x.awk"], ["x.mk"]]);
    expect([told("awk", "{print}", "data"), told("make", "all"), told("cat", "x.sh")]).toEqual([[], [], []]);
    // Each package of a module runs before it, and the folder's own file or the one of that name is it.
    expect(told("python3", "-m", "a.b", "x.py")).toEqual(["a/b.py|a/b/__main__.py", "a/__init__.py?", "a/b/__init__.py?", "a/b/__main__.py?", "a/b.py?"]);
    expect(told("python3", "-m", "a.".repeat(5_000)).length).toBeLessThan(20);
  });

  test.each([
    [["uv", "run", "x.py", "data.csv"], ["x.py?"]],
    [["uv", "run", "--with", "requests", "x.py"], ["requests?", "x.py?"]],
    [["uv", "run", "python", "x.py"], ["python?", "x.py?"]],
    [["npx", "-y", "tsx", "x.ts"], ["tsx?", "x.ts?", "x.ts?"]],
    [["strace", "-f", "-o", "trace", "bash", "x.sh"], ["bash?", "x.sh?"]],
    [["find", ".", "-name", "a", "-exec", "bash", "x.sh", ";"], ["bash?", "x.sh|;?"]],
    [["parallel", "bash", ":::", "x.sh"], ["bash?", ":::|x.sh?"]],
    // Its own words, and what the other only reads.
    [["uv", "pip", "install", "x.py"], []],
    [["uv", "run", "pytest", "tests/x.py"], ["pytest?"]],
    [["npx", "prettier", "--write", "x.ts"], ["prettier?"]],
    [["npm", "run", "build"], []],
  ])("%j", (argv, files) => {
    expect(told(...argv)).toEqual(files);
  });

  test("what another program starts is a program, and what that one is given a script", () => {
    expect(filesTold(["strace", "/usr/bin/bash", "/x.sh"]).map(({ words: [word], program }) => [word, program])).toEqual([["/usr/bin/bash", true], ["/x.sh", false]]);
  });

  test("one in another as deep as anybody writes, at a cost its length bounds", () => {
    expect(told("uv", "run", "npx", "tsx", "x.ts")).toContain("x.ts?");
    expect(told(...Array.from({ length: 200 }, (_, nth) => (nth % 2 ? "-a" : "npx"))).length).toBeLessThan(200);
  });

  test("a line in one of its words is a line", () => {
    const holds = (argv: string[]) => holdsLine(argv, innermost(argv).run);
    for (const argv of [["bash", "-c", "ls"], ["flock", "x", "-c", "bash x.sh"], ["env", "-S", "bash x.sh"], ["watch", "-n1", "bash x.sh"]]) expect({ argv, holds: holds(argv) }).toEqual({ argv, holds: true });
    for (const argv of [["bash", "x.sh"], ["./my script.sh"], ["git", "commit", "-m", "a b"], ["uv", "run", "x.py", "a b"]]) expect({ argv, holds: holds(argv) }).toEqual({ argv, holds: false });
  });
});

describe("what a program that runs another runs", () => {
  test.each([
    [["timeout", "60", "bash", "x.sh"], ["bash", "x.sh"]],
    [["env", "A=b", "nohup", "nice", "-n", "5", "setsid", "./x.sh", "a"], ["./x.sh", "a"]],
    [["sudo", "-u", "app", "busybox", "sh", "x.sh"], ["sh", "x.sh"]],
    [["su", "app", "-c", "./x.sh"], ["sh", "-c", "./x.sh"]],
    [["bash", "x.sh"], ["bash", "x.sh"]],
  ])("%j", (argv, run) => {
    expect(innermost(argv)).toEqual({ run, all: true });
  });

  test("what is added to it as it runs, and what stands too deep, is not all it runs", () => {
    expect(innermost(["xargs", "-n1", "bash"])).toEqual({ run: ["bash"], all: false });
    expect(innermost([...Array<string>(40).fill("env"), "./x.sh"]).all).toBe(false);
  });
});

describe("the files a line names", () => {
  const files = (line: string) => namedInLine(line)!.files.map(({ words }) => words.join("|"));

  test.each([
    ["timeout 5 ./x.sh && sudo bash y.sh", ["./x.sh", "y.sh"]],
    ["exec ./x.sh", ["./x.sh"]],
    ["if ! ./x.sh; then echo; fi", ["./x.sh"]],
    ["bash -ec './x.sh && ./y.sh'", ["./x.sh", "./y.sh"]],
    ["timeout 9 sh -c \"su app -c './x.sh'\"", ["./x.sh"]],
    ["echo \"$(./x.sh)\" `./y.sh`", ["./x.sh", "./y.sh"]],
    ["source x.sh; . \"y.sh\" a", ["x.sh", "y.sh"]],
    ["(cd sub; ./x.sh) && bash y.sh", ["./x.sh", "y.sh"]],
    ["ssh host ./x.sh", []],
    ["cat x.sh; grep a y.sh > z.sh", []],
    ["flock l -c 'bash x.sh'; watch -d 'sh y.sh'", ["x.sh", "y.sh"]],
    ["eval \"$(cat x.sh)\"; bash -c \"$(< y.sh)\"", ["x.sh", "y.sh"]],
    ["BASH_ENV=x.sh bash -c true; env ENV=y.sh sh -c true", ["x.sh", "y.sh"]],
  ])("%j", (line, named) => {
    expect(files(line)).toEqual(named);
  });

  test("what a shell on another host is handed is this one's file, and what a program there reads is not", () => {
    for (const line of ["ssh h bash < x.sh", "ssh -p 22 h 'bash -s' < x.sh", "ssh h < x.sh", "bash /dev/stdin < x.sh"]) expect({ line, there: files(line).includes("x.sh") }).toEqual({ line, there: true });
    for (const line of ["ssh h 'cat > y' < x.sh", "ssh h uptime"]) expect({ line, files: files(line) }).toEqual({ line, files: [] });
  });

  test("what an interpreter is handed is among the words of its part of the line", () => {
    expect(files("bash < x.sh; cat notes.md")).toEqual(["bash", "x.sh"]);
    expect(files("cat x.sh | sed s/a/b/ | bash -s one && cat notes.md")).toEqual(["one", "cat", "x.sh", "sed", "s/a/b/", "bash", "-s"]);
    // Its own code, or a question about itself, runs nothing it is handed.
    expect(files("cat data.json | python3 -c 'f()'; cat x | bash --version; cat y | node -p 1")).toEqual([]);
  });

  test("every folder it goes to, and no line of more than is looked at", () => {
    expect(namedInLine("cd a && (pushd b; ./x.sh); cd")!.folders).toEqual(["a", "b"]);
    const many = (count: number, one: (nth: number) => string) => namedInLine(Array.from({ length: count }, (_, nth) => one(nth)).join(";"));
    expect([many(500, (nth) => `./x${nth}`) === null, many(501, (nth) => `./x${nth}`) === null]).toEqual([false, true]);
    expect([many(16, (nth) => `cd d${nth}`) === null, many(17, (nth) => `cd d${nth}`) === null]).toEqual([false, true]);
    // The same one again is one.
    expect(many(5_000, () => "./x.sh")!.files).toEqual([{ words: ["./x.sh"], as: "program" }]);
    // A script that is run by its path too is a script.
    for (const line of ["./x.sh; bash ./x.sh", "bash ./x.sh; ./x.sh"]) expect(namedInLine(line)!.files).toEqual([{ words: ["./x.sh"], as: "script" }]);
  });

  test("a long line takes no longer than its length", () => {
    for (const token of [". ", "source a;", "bash <a;", "a|bash ", "bash -c '", "env ", "(", "$(", "npx -a ", "uv run ", "watch 'a b' ", "ssh a ", "eval \"$(cat a", "ENV=a ", "a -c \"$(cat "]) {
      expect({ token, slow: workOf(() => namedInLine(token.repeat(Math.ceil(200_000 / token.length)))) > 2_000 }).toEqual({ token, slow: false });
    }
  });
});
