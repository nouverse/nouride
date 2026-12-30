/**
 * The operator's veto list: which commands a pattern refuses, and which it leaves alone.
 */

import { describe, expect, test } from "bun:test";
import { decideExec, execGrantKey, findBlocked } from "../src/index.ts";

/** The pattern a line is refused for, run as itself and as a line handed to a shell. */
const inShell = (line: string, blocked: string[]) => [findBlocked(line.split(" "), blocked), findBlocked(["bash", "-lc", line], blocked)];

/**
 * The blocklist used to be `program === pattern || argv.join(" ").includes(pattern)`, which meant a
 * multi-word pattern only matched the exact spelling the operator happened to type. Every rewrite
 * below produced a different joined string and ran.
 */
describe("findBlocked", () => {
  test("an absolute path does not get past a bare program name", () => {
    expect(findBlocked(["/usr/bin/rm", "-rf", "/tmp/x"], ["rm"])).toBe("rm");
  });

  test("a split flag cluster still matches the pattern that names both flags", () => {
    // The reported bypass: `rm -rf` blocked, `["rm", "-r", "-f"]` allowed.
    expect(findBlocked(["/usr/bin/rm", "-r", "-f", "/"], ["rm -rf"])).toBe("rm -rf");
  });

  test("reordered and merged flags match too", () => {
    expect(findBlocked(["rm", "-fr", "/tmp"], ["rm -rf"])).toBe("rm -rf");
    expect(findBlocked(["rm", "-f", "-v", "-r"], ["rm -rf"])).toBe("rm -rf");
  });

  test("an argument between the program and the flags does not hide them", () => {
    expect(findBlocked(["git", "push", "--force"], ["git --force"])).toBe("git --force");
  });

  test("a long flag matches however it carries its value", () => {
    expect(findBlocked(["curl", "--proxy=http://x"], ["curl --proxy"])).toBe("curl --proxy");
    expect(findBlocked(["curl", "--proxy", "http://x"], ["curl --proxy"])).toBe("curl --proxy");
  });

  test("a pattern that names a value means that exact pairing", () => {
    expect(findBlocked(["curl", "--proxy=http://x"], ["curl --proxy=http://x"])).toBe(
      "curl --proxy=http://x",
    );
    expect(findBlocked(["curl", "--proxy=http://y"], ["curl --proxy=http://x"])).toBeNull();
  });

  test("a subcommand is matched as an operand", () => {
    expect(findBlocked(["git", "push", "origin"], ["git push"])).toBe("git push");
    expect(findBlocked(["git", "status"], ["git push"])).toBeNull();
  });

  test("a different program with the same flags is not blocked", () => {
    // Structure, not substring: `-rf` on something that is not `rm` is not what the pattern said.
    expect(findBlocked(["ls", "-r", "-f"], ["rm -rf"])).toBeNull();
  });

  test("a blocked command smuggled into an argument is still caught", () => {
    // The substring pass earns its keep here — structurally this is `bash`, and the danger is in a
    // string bash will re-parse.
    expect(findBlocked(["bash", "-c", "rm -rf /"], ["rm -rf"])).toBe("rm -rf");
  });

  test("an empty list blocks nothing, and a miss returns null", () => {
    expect(findBlocked(["rm", "-rf", "/"], [])).toBeNull();
    expect(findBlocked(["echo", "hi"], ["rm", "curl"])).toBeNull();
  });
});

/** A pattern of one word was found inside any longer one, so the example config's own list refused everyday work. */
describe("a pattern of one word", () => {
  const LIST = ["rm", "shutdown", "reboot"];

  test("leaves a command alone that only has it inside a longer word", () => {
    for (const line of ["terraform plan", "npm run format", "rmdir build", "git commit -m confirm", "bun test tests/platform.test.ts", "uname -m && echo arm64"]) {
      expect([line, ...inShell(line, LIST)]).toEqual([line, null, null]);
    }
    expect(inShell("cat notes.txt", ["at"])).toEqual([null, null]);
    expect(inShell("sudo ls", ["su"])).toEqual([null, null]);
    // A commit is named by letters and digits, two of which are a program's name.
    expect(inShell("git show dd7e147 -- a3dd1", ["dd"])).toEqual([null, null]);
  });

  test("leaves docker's `--rm` alone, which runs no `rm`", () => {
    expect(inShell("docker run --rm alpine true", LIST)).toEqual([null, null]);
    expect(inShell("docker run --rm=true alpine true", LIST)).toEqual([null, null]);
    expect(inShell("docker run --rm alpine rm x", LIST)).toEqual(["rm", "rm"]);
  });

  test("refuses that word wherever it stands by itself", () => {
    for (const line of ["rm x", "/bin/rm x", "git rm x", "docker rm web", "sudo -n rm x", "find . -name x -exec rm {} +", "timeout 5 rm x"]) {
      expect([line, ...inShell(line, LIST)]).toEqual([line, "rm", "rm"]);
    }
    for (const line of ["ls;rm x", "ls&&rm x", "(rm x)", "echo $(rm x)", "A=rm;$A x", "\\rm x", "'rm' x", 'bash -c "rm x"', "python3 -c \"os.system('rm x')\"", "xargs rm<list"]) {
      expect([line, findBlocked(["bash", "-c", line], LIST)]).toEqual([line, "rm"]);
    }
  });

  test("refuses a name it is a part of: a program's other names, a file's, an option's", () => {
    const lines = [
      ["apt", "apt-get install x"],
      ["python", "/usr/bin/python3.12 x.py"],
      ["pip", "pip3 install x"],
      ["mkfs", "mkfs.ext4 /dev/sdb"],
      ["docker", "docker-compose up"],
      ["prod", "./deploy-prod.sh"],
      ["prod", "docker compose -f compose.prod.yml down"],
      ["prod", "kubectl apply -f prod/web.yaml"],
      ["prod", "kubectl --context=prod get pods"],
      ["prod", "vercel --prod"],
      ["prod", "psql -h prod2.example.com"],
      ["force", "git push --force"],
    ] as const;
    for (const [word, line] of lines) expect([line, ...inShell(line, [word])]).toEqual([line, word, word]);
    // One name of a program is not the whole of it: the longer pattern leaves the shorter name alone.
    expect(inShell("apt list", ["apt-get"])).toEqual([null, null]);
  });

  test("refuses that word behind the end of a line, however that is written for the program that reads it", () => {
    for (const line of ["bash -c $'cd x\\nrm -rf y'", "printf 'cd x\\nrm -rf y' | sh", "printf 'cd x\\trm y'", "echo -e 'cd x\\r\\nrm y' | sh", "printf 'cd x\\012rm y' | sh", "bash -c $'cd x\\x0arm y'", "bash -c $'cd x\\u000arm y'"]) {
      expect([line, ...inShell(line, ["rm"])]).toEqual([line, "rm", "rm"]);
    }
    // And where the letter behind it is the first of a name.
    expect(inShell("grep -r 'C:\\nano' .", ["nano"])).toEqual(["nano", "nano"]);
    for (const line of ["printf 'cd x\\nterraform plan' | sh", "printf 'a\\nnpm run format\\n'"]) expect([line, ...inShell(line, ["rm"])]).toEqual([line, null, null]);
  });

  test("may have blanks around it", () => {
    expect(inShell("rm x", ["rm "])).toEqual(["rm ", "rm "]);
    expect(inShell("npm run confirm now", ["rm "])).toEqual([null, null]);
  });
});

test("an option is looked for as it is written, and what it goes on to", () => {
  expect(inShell("git push --force-with-lease", ["--force"])).toEqual(["--force", "--force"]);
  expect(inShell("git push", ["--force"])).toEqual([null, null]);
  expect(inShell("rm -rf x", ["-r"])).toEqual(["-r", "-r"]);
  expect(inShell("docker run --rm alpine true", ["--rm"])).toEqual(["--rm", "--rm"]);
});

test("the decision reads the list as whoever runs the command does", () => {
  const decide = (argv: string[], blocked: string[]) => {
    const request = { argv, cwd: "/ws", agentId: "nouva" };
    return decideExec({ policy: { blocked }, request, grantKey: execGrantKey(request), grants: [], canAsk: true, ownStateByOs: true }).action;
  };
  expect(decide(["terraform", "plan"], ["rm"])).toBe("ask");
  expect(decide(["git", "rm", "x"], ["rm"])).toBe("refuse");
  expect(decide(["rm", "-f", "-r", "x"], ["rm -rf"])).toBe("refuse");
});
