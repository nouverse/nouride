/**
 * Which files a command runs, as its words name them: what a yes that is bound to their contents looks at. A script
 * behind another program or in a line in a line was in no yes, which then lasted whatever was written there next.
 */

import { describe, expect, test } from "bun:test";
import { innermost, namedInLine, scriptOperands } from "../src/commands-run.ts";
import { workOf } from "./wait.ts";

describe("what an interpreter is told to run", () => {
  test.each([
    [["bash", "deploy.sh"], ["deploy.sh"]],
    [["/usr/bin/python3", "-u", "script.py", "--fast"], ["script.py"]],
    // Only the disk tells a flag's value from the script behind it.
    [["bash", "-euo", "pipefail", "x.sh"], ["pipefail", "x.sh"]],
    [["python3", "-W", "ignore", "x.py", "data.json"], ["ignore", "x.py", "data.json"]],
    [["node", "--import", "tsx", "x.ts", "a", "b", "c"], ["tsx", "x.ts", "a", "b"]],
    // What `run` is told is the file, and a task's name ends it.
    [["bun", "run", "scripts/x.ts"], ["scripts/x.ts"]],
    [["bun", "run", "build", "x.ts"], ["build"]],
    [["bun", "test", "x.test.ts"], ["test"]],
    [["deno", "run", "--allow-net", "x.ts"], ["x.ts"]],
    [["node", "run", "x.js"], ["run", "x.js"]],
    [["python3", "-m", "json.tool", "data.json"], ["json.tool"]],
  ])("%j", (argv, told) => {
    expect(scriptOperands(argv)).toEqual(told);
  });

  test("a program that only reads the file, code in the command itself, and nothing at all name none", () => {
    for (const argv of [["cat", "deploy.sh"], ["git", "status"], ["python3", "-c", "print(1)"], ["node", "-e", "f()"], ["bash", "-c", "ls"], ["bash"], ["python3", "-u"], ["bun", "run"], []]) {
      expect({ argv, told: scriptOperands(argv) }).toEqual({ argv, told: [] });
    }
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
  const files = (line: string) => namedInLine(line)!.files.map((words) => words.join("|"));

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
  ])("%j", (line, named) => {
    expect(files(line)).toEqual(named);
  });

  test("what an interpreter is handed is among the words of its part of the line", () => {
    expect(files("bash < x.sh; cat notes.md")).toEqual(["bash", "x.sh"]);
    expect(files("cat x.sh | sed s/a/b/ | bash -s one && cat notes.md")).toEqual(["one", "cat", "x.sh", "sed", "s/a/b/", "bash", "-s"]);
    // Its own code, or a question about itself, runs nothing it is handed.
    expect(files("cat data.json | python3 -c 'f()'; cat x | bash --version; cat y | node -p 1")).toEqual(["1"]);
  });

  test("every folder it goes to, and no line of more than is looked at", () => {
    expect(namedInLine("cd a && (pushd b; ./x.sh); cd")!.folders).toEqual(["a", "b"]);
    const many = (count: number, one: (nth: number) => string) => namedInLine(Array.from({ length: count }, (_, nth) => one(nth)).join(";"));
    expect([many(100, (nth) => `./x${nth}`) === null, many(101, (nth) => `./x${nth}`) === null]).toEqual([false, true]);
    expect([many(16, (nth) => `cd d${nth}`) === null, many(17, (nth) => `cd d${nth}`) === null]).toEqual([false, true]);
    // The same one again is one.
    expect(many(5_000, () => "./x.sh")!.files).toEqual([["./x.sh"]]);
  });

  test("a long line takes no longer than its length", () => {
    for (const token of [". ", "source a;", "bash <a;", "a|bash ", "bash -c '", "env ", "(", "$("]) {
      expect({ token, slow: workOf(() => namedInLine(token.repeat(Math.ceil(200_000 / token.length)))) > 2_000 }).toEqual({ token, slow: false });
    }
  });
});
