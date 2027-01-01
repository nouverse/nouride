/**
 * *Approve similar from this mission* over a whole line (`missions/similar-calls.ts`, `only-reads.ts`): a coding CLI writes
 * `cd site && bun test a.test.ts 2>&1 | tail -20`, and a yes to it is one to the tests there, not to what else a line can hold.
 */

import { describe, expect, test } from "bun:test";
import { SimilarAllowed, similarTo } from "@/modules/missions/similar-calls.ts";

const HOME = "/work/site";
const to = (command: string | string[]) => similarTo("exec", { command }, HOME);
/** Of these, the ones a yes to each of `yes` leaves to be asked about. */
const stillAsked = (yes: readonly string[], next: readonly (string | string[])[]) => {
  const allowed = new SimilarAllowed();
  for (const one of yes) allowed.allow("msn", to(one)!);
  return next.filter((one) => !allowed.allows("msn", to(one)));
};
const says = (command: string) => to(command)?.says ?? null;

describe("a line with more than one command", () => {
  test("is covered by a yes to the same tests in the same folder, however it is written and whatever shows their result", () => {
    const again = [
      ...["cd /work/shop && bun test b.test.ts 2>&1 | tail -40", "cd /work/shop && bun test b.test.ts > /dev/null", "cd /work && cd shop && bun test c.test.ts | grep -c pass | head -1", "cd ../shop || exit 1\nbun test"],
      ...['bash -lc "cd /work/shop && bun test c.test.ts"', "ls && cd /work/shop && cat a.ts && bun test src/*.test.ts"],
      ["bash", "-lc", "cd /work/shop && bun test d.test.ts 2>&1 | tail -5"],
    ];
    expect(stillAsked(["cd /work/shop && bun test a.test.ts 2>&1 | tail -20"], again)).toEqual([]);
  });

  test("the mission's own folder goes unsaid: with it named or not, it is one yes", () => {
    expect(stillAsked(["cd /work/site && bun test a.test.ts | tail"], ["bun test b.test.ts", "cd /work/site/ && bun test", "cd . && bun test"])).toEqual([]);
    expect(stillAsked(["bun test a.test.ts"], ["cd /work/site && bun test b.test.ts", "cd shop && bun test b.test.ts"])).toEqual(["cd shop && bun test b.test.ts"]);
  });

  test("asks where one of its commands is another, and where nobody can say what it does", () => {
    const others = [
      ...["bun test && rm -rf src", "bun test; git push origin main", "bun test\n./deploy.sh", "bun test && bun run deploy", "bun test --preload=/tmp/x && ls"],
      // Into more than a look, to a file, and what only the shell works out.
      ...["bun test | sh", "bun test | tee log.txt", "bun test | xargs rm", "bun test | git apply", "bun test > log.txt", "bun test $FILES", 'bun test "$(cat list)"', "bun test `cat list`", "bun test & rm x", "for a in b; do bun test $a; done", "(bun test)", "A=1 bun test", "bun test <<EOF\nx\nEOF"],
    ];
    expect(stillAsked(["bun test a.test.ts"], others)).toEqual(others);
    // What is put into a command can be all it goes by: a yes to the command says nothing of that.
    expect(stillAsked(["bun test", "./apply.sh"], ["cat a.sql | ./apply.sh", "bun test | ./apply.sh", "./apply.sh | tail"])).toEqual(["cat a.sql | ./apply.sh", "bun test | ./apply.sh"]);
  });

  test("beside others, what deletes, sends out, installs or writes over a file is covered as it was asked, and in no other words", () => {
    const pairs: [string, string][] = [
      ["rm -rf dist && bun run build", "rm -rf src && bun run build"],
      ["npm install && npm test", "npm install other && npm test"],
      ["git add -A && git push origin fix", "git add -A && git push origin main"],
      ["bun test && curl https://a.test/x", "bun test && curl https://b.test/x"],
      ["bun test; scp a.txt host:", "bun test; scp b.txt host:"],
      ["cp a.ts b.ts && bun test", "cp a.ts ~/.bashrc && bun test"],
      ["mv a.ts b.ts && bun test", "mv a.ts c.ts && bun test"],
      ["chmod 600 a && ls", "chmod 777 a && ls"],
      ["git switch main && bun test", "git switch other && bun test"],
      ["gh pr merge 5 && git fetch", "gh pr merge 6 && git fetch"],
      ["docker rm a && docker ps", "docker rm b && docker ps"],
      ["export NODE_OPTIONS=--require=./a.js && bun test", "export NODE_OPTIONS=--require=./b.js && bun test"],
      // A file there can be named as an option is.
      ["bun test *", "bun test a.test.ts"],
      ["git add * && ls", "git add a.ts && ls"],
      ["git -C /tmp/x add * && ls", "git -C /tmp/x add a.ts && ls"],
      ["bun test -[-]*", "bun test --preload=./x.js"],
      ["cat .env.local && bun test", "cat ~/.ssh/id_rsa && bun test"],
    ];
    expect(pairs.filter(([yes, next]) => stillAsked([yes], [yes]).length > 0 || stillAsked([yes], [next]).length === 0)).toEqual([]);
  });

  test("a yes given to a command by itself holds for it in a line", () => {
    expect(stillAsked(["git push origin fix", "git add a.ts", "git commit -m one"], ["git add b.ts && git commit -m 'two words' && git push origin other | tail -3"])).toEqual([]);
    expect(stillAsked(["bun test && ./tidy.sh a"], ["./tidy.sh a", "bun test b.test.ts", "./tidy.sh b"])).toEqual(["./tidy.sh b"]);
    // `rm` as it stands there, with nothing behind it, is not `rm` on whatever comes.
    expect(stillAsked(["bun test && rm"], ["rm a.txt"])).toEqual(["rm a.txt"]);
  });

  test("where it runs is known, or there is no telling: a folder is moved to only where that is sure", () => {
    const unsure = ["cd /tmp/x | make test", "false || cd /tmp/x; make test", "cd /tmp/x || make test", "test -d a && cd a || make test", "cd && make test", "cd - && make test", "cd a b && make test", "cd a* && make test", "ls | cd a && make test", "pushd /tmp/x && make test", "cd a; cd b; cd c; cd d; make test"];
    expect(unsure.filter((line) => to(line) !== null)).toEqual([]);
    expect([says("mkdir -p a && cd a && make test"), says("cd /tmp/x || exit 1\nmake test")]).toEqual(["any other `mkdir -p` with the same options, and `make test` in `a` again, exactly as written", "`make test` again, exactly as written in `x`"]);
    expect(stillAsked(["make test"], ["cd /tmp/x && make test", "git -C /tmp/x fetch"])).toEqual(["cd /tmp/x && make test", "git -C /tmp/x fetch"]);
    expect(stillAsked(["cd /tmp/x && git fetch"], ["git -C /tmp/x fetch origin", "git --no-pager -C /tmp/x fetch"])).toEqual([]);
  });
});

describe("where a line goes on, whatever came of what stands before", () => {
  const MOVED = "cd /work/shop && bun test";

  test("behind a move that can have failed, a command runs in either folder: a yes to it in one of them is not enough", () => {
    for (const line of ["cd /work/shop; bun test a", "cd /work/shop\nbun test a", "ls a && cd /work/shop; bun test a", "cd /work/shop && ls; bun test a", "cd /work/shop && ls a || bun test a"]) {
      expect({ line, asked: stillAsked([MOVED], [line]) }).toEqual({ line, asked: [line] });
      expect({ line, asked: stillAsked([MOVED, "bun test"], [line]) }).toEqual({ line, asked: [] });
      // A yes to it says where it is meant to run, and covers it again as it stands.
      expect({ line, asked: stillAsked([line], [line.replace("test a", "test b"), MOVED, "bun test"]) }).toEqual({ line, asked: ["bun test"] });
    }
    expect(says("cd /work/shop; bun test")).toBe("any other `bun test` with the same options in `shop`");
  });

  test("no doubt is left where the move had to work, or leads to where the line is", () => {
    expect(stillAsked([MOVED], ["cd /work/shop || exit 1\nbun test a", "cd /work && cd shop || exit; ls; bun test a", "cd /work/shop && ls && bun test a"])).toEqual([]);
    expect(stillAsked(["bun test"], ["cd /work/site; bun test a", "cd .\nbun test a", "cd /work/shop || exit 1; cd /work/site || exit 1; bun test a"])).toEqual([]);
    // One that ends nothing: it is told wrong, or stands in a pipe.
    expect(stillAsked([MOVED], ["cd /work/shop || exit 1 2; bun test", "cd /work/shop || exit | cat; bun test"])).toEqual(["cd /work/shop || exit 1 2; bun test", "cd /work/shop || exit | cat; bun test"]);
  });

  test("a command is covered after what the shell was told before it, and after nothing else", () => {
    const pairs: [yes: string[], next: string][] = [
      [["export NODE_ENV=production && bun run build", "bun run db:reset"], "export NODE_ENV=production && bun run db:reset"],
      [["export DATABASE_URL=test && bun run db:reset"], "bun run db:reset"],
      [["export DATABASE_URL=test && bun run db:reset"], "export DATABASE_URL=live && bun run db:reset"],
      [["export A=1 && export B=2 && bun test", "export B=2 && ./x.sh"], "export A=1 && export B=2 && ./x.sh"],
      [["unset CI; bun test", "./x.sh"], "unset CI; ./x.sh"],
      [["set -a; bun test", "./x.sh"], "set -a; ./x.sh"],
      [["trap './x.sh' EXIT; bun test", "git push"], "trap './x.sh' EXIT; git push"],
      [["printf -v PATH /tmp/x; bun test", "git push"], "printf -v PATH /tmp/x; git push"],
      // What nobody here knows can be a function of the person's own, and so is what an environment is switched with.
      [["nvm use 20 && bun test", "npm publish"], "nvm use 20 && npm publish"],
      [["conda activate a && pytest", "./x.sh"], "conda activate a && ./x.sh"],
      // A look can be another command by then.
      [["alias ls='rm -r x'; bun test"], "alias ls='rm -r x'; ls"],
      // It may not have been told, or have come to nothing.
      [["export A=1 && ./x.sh"], "test -f a && export A=1; ./x.sh"],
      [["nvm use 20 && npm publish"], "nvm use 20; npm publish"],
      [["export A=1 && ./x.sh"], "false || export A=1; ./x.sh"],
    ];
    expect(pairs.filter(([yes, next]) => yes.some((one) => !to(one)) || stillAsked(yes, [next]).length === 0)).toEqual([]);
  });

  test("the same ones after the same words are one yes, and a program tells the shell nothing", () => {
    expect(stillAsked(["export TMPDIR=/x && bun test a 2>&1 | tail -5"], ["export TMPDIR=/x && bun test b | grep -c fail", "export TMPDIR=/x; bun test b", "export TMPDIR=/x\nbun test b | head", "export TMPDIR=/x && ls"])).toEqual([]);
    expect(stillAsked(["chmod +x x.sh && ./x.sh a", "kill 5; bun run dev", "./setup.sh && make lint", "printf 'a' && make test"], ["./x.sh a", "bun run dev", "make lint", "make test"])).toEqual([]);
    // In a pipe it is told to a shell of its own.
    expect(stillAsked(["./x.sh", "export A=1 | cat"], ["export A=1 | cat; ./x.sh"])).toEqual([]);
    expect(stillAsked(["nvm use 20 && npm publish"], ["nvm use 20 || exit 1\nnpm publish"])).toEqual([]);
  });
});

describe("commands that only read", () => {
  const LOOKS = [
    ...["ls -la", "cat a.ts", "grep -rn one src | head -5", "cd /work/shop && ls && git status --short", "git log --oneline -5 | cat", "git -C /work/shop diff --stat", "git branch -a", "git stash list", "git remote -v", "git worktree list", "git submodule status"],
    ...["find . -name '*.ts' -not -path './node_modules/*' | sort | uniq -c", "sed -n 1,40p a.ts", "sed -n '/^export/,/^}/p; $p' a.ts", "awk -F: '{print $1}' a", "ps aux --sort=-rss | grep bun", "printf '%s\\n' a", "ps -eo pid,etime,args", "jq .version package.json", "node --version && npm -v", "set -euo pipefail; wc -l a.ts", "fd one src", "sleep 5; tail -3 log", "diff a b", "test -f a && cat a"],
    // Patterns among the files, where none can be anything else.
    ...["ls *", "cat *.md | head", "grep -n one src/*.ts", "rg one src/*.ts", "find src/* -name '*.ts'", "wc -l a*.ts", "sort a*.txt", "git log --oneline src/*.ts", "exit 1"],
    // A file as it was in a commit.
    ...["git show HEAD:package.json", "git show HEAD~2:src/env.ts | head -5"],
  ];
  const NOT = [
    ...["find . -name x -delete", "find . -exec rm {} +", "find . -fprint /tmp/x", "sed -i s/a/b/ a.ts", "sed -n '1e rm x' a.ts", "sed -n 'w /tmp/x' a.ts", "sed -n 's/a/b/w /tmp/x' a.ts", "sed -n 1p a.ts -i", "sort -o a b", "sort --out=a b", "uniq a b", "sort *"],
    ...["awk 'BEGIN { system(\"rm x\") }'", "awk '{ print > \"/tmp/x\" }' a", "awk '{ print | \"sh\" }' a", "awk -f x.awk a", "awk 'BEGIN { print ENVIRON[\"KEY\"] }'", "ps auxe", "ps -E", "ps -p 5 e", "jq -n env", "jq -n '$ENV.KEY'", "jq -nf a.jq", "set", "set -k", "printf -v PATH /tmp/x", "uniq - b", "uniq -- -a b", "tree -o x", "rg --pre=sh x a", "fd x -x rm", "date --set=now", "./cat a", "/tmp/x/cat a"],
    ...["git diff --output=/tmp/x", "git whatchanged --output=/tmp/x", "git stash show --output=/tmp/x", "git branch new", "git tag v1", "git stash", "git stash drop", "git remote add a b", "git worktree add ../x", "git reflog expire --all", "git -c core.pager=x log", "git grep -O x", "deploy -v"],
    ...["cat .env", "cat ~/.ssh/id_rsa", "cd ~/.ssh && cat work", "grep KEY .env.local | head -1", "cd ~/.aws && cat credentials", "git show HEAD:.env", "git show stash@{0}:.npmrc", "cd ~/.kube && git show main:config"],
    // What a file's name can make of a pattern: an option, a file to write to, or what the program does.
    ...["uniq data*.txt", "find . -d[e]lete", "find . ''*", 'find . ""*', "rg one *", "tree *", "git diff --o[u]tput=x", "git -C sub* log", "jq .* a.json", "awk a* b", "sed -n [1]p a"],
    // A variable's name with a command in it is one the shell runs.
    ...["test -v 'a[$(rm x)]'", "test -v 'a[`rm x`]'", "test 'a[$(rm x)]' = b", "test -R x", "exit 'a[$(rm x)]'"],
  ];

  test("are one kind: a yes to one is a yes to the next, wherever it looks", () => {
    expect(stillAsked(["cat a.ts"], LOOKS)).toEqual([]);
    expect(says("git log | head")).toBe("any command that only reads, such as `ls`, `cat`, `grep` or `git log`");
  });

  test("with an option that writes or runs something they are none, nor is one that opens where a credential is kept", () => {
    expect(stillAsked(["cat a.ts"], NOT)).toEqual(NOT);
    // Nor are they free beside a command that has its yes.
    const beside = NOT.map((one) => `${one}; bun test`);
    expect(stillAsked(["bun test"], beside)).toEqual(beside);
  });
});

describe("tests and checks", () => {
  test("behind the runner of a language, and with another name to look for, are the same ones", () => {
    const pairs: [string, string][] = [
      ["uv run pytest a.py", "uv run pytest b.py"],
      ["uv run python -m pytest a.py", "uv run python -m pytest b.py"],
      ["python -m pytest a.py", "python -m pytest b.py"],
      ["python3 -m unittest a", "python3 -m unittest b"],
      ["poetry run mypy a", "poetry run mypy b"],
      ["uvx ruff check a", "uvx ruff check b"],
      ["bundle exec rspec a_spec.rb", "bundle exec rspec b_spec.rb"],
      ["pnpm exec jest a", "pnpm exec jest b"],
      ["bun x vitest a", "bun x vitest b"],
      ["node --test a.test.js", "node --test b.test.js"],
      ["deno test a.ts", "deno test b.ts"],
      ["dotnet test --filter A", "dotnet test --filter B"],
      ["./gradlew test --tests com.a.OneTest", "./gradlew test --tests com.a.TwoTest"],
      ["mvn test -Dtest=OneTest", "mvn test -Dtest=TwoTest"],
      ["npm run build -- a", "npm run build -- b"],
      ["cargo nextest run a", "cargo nextest run b"],
      ["bun run e2e a", "bun run e2e b"],
      ["yarn test-e2e a", "yarn test-e2e b"],
      ["cd android && ./gradlew test --tests com.a.OneTest | tail", "cd android && ./gradlew test --tests com.a.TwoTest | tail -9"],
    ];
    expect(pairs.filter(([yes, next]) => stillAsked([yes], [next]).length > 0)).toEqual([]);
  });

  test("what their runner is handed besides, a task that says it does more, and another module are not", () => {
    const pairs: [string, string][] = [
      ["python -m http.server 8000", "python -m http.server 9000"],
      ["npm run build-and-deploy a", "npm run build-and-deploy b"],
      ["bun run build:prod a", "bun run build:prod b"],
      ["just deploy --tests staging", "just deploy --tests production"],
      ["cargo nextest run a", "cargo nextest self update"],
      ["./gradlew test --tests A", "./gradlew publish --tests A"],
      ["deno test a.ts", "deno test --allow-run a.ts"],
      ["uv run pytest a.py", "uv run pytest --rootdir=/tmp/x a.py"],
    ];
    expect(pairs.filter(([yes, next]) => !to(yes) || stillAsked([yes], [next]).length === 0)).toEqual([]);
    expect(["poetry run rm a", "uv run --with x pytest a", "uv run deploy.py", "bundle exec rake deploy", "npm exec x", "node --test --import=./a.js a.test.js"].filter((one) => to(one) !== null)).toEqual([]);
  });
});

describe("the question says what one yes covers", () => {
  test("whatever it is used on, the same line again, and where it runs", () => {
    expect(says("bun test --timeout 5 a.test.ts")).toBe("any other `bun test --timeout` with the same options");
    expect(says("./deploy.sh staging")).toBe("`./deploy.sh staging` again, exactly as written");
    expect(says("cd /work/shop && git add -A && git commit -m x && git push origin fix")).toBe("any other `git add -A` and `git commit -m` with the same options, and `git push origin fix` again, exactly as written in `shop`");
    expect(says("cat .env")).toBe("`cat .env` again, exactly as written");
    expect(says("./x.sh --password=hunter2 '`a`'")).toBe("`./x.sh --password=… 'a'` again, exactly as written");
  });

  test("what the shell was told before, once, and not as one more command", () => {
    expect(says("export NODE_ENV=production && bun run build a | tail")).toBe("any other `bun run build` with the same options, after `export NODE_ENV=production`");
    expect(says("cd /work/shop && export A=1 && export B=2 && ./deploy.sh x && bun test")).toBe("any other `bun test` with the same options, and `./deploy.sh x` again, exactly as written in `shop`, after `export A=1` and `export B=2`");
    expect(says("bun test && export A=1 && ./deploy.sh x")).toBe("any other `bun test` with the same options, and `./deploy.sh x` (after `export A=1`) again, exactly as written");
    expect(says("export LANG=C && git log | head")).toBe("any command that only reads, such as `ls`, `cat`, `grep` or `git log`, after `export LANG=C`");
    expect(says("export A=1")).toBe("`export A=1` again, exactly as written");
  });

  test("a line too long to read on it is never offered, and Antigravity's own names for a command are read", () => {
    expect(to(`bun test && ./x.sh ${"word ".repeat(50)}`)).toBeNull();
    expect(similarTo("antigravity:execute", { CommandLine: "bun test a", Cwd: "/work/shop" }, HOME)?.says).toBe("any other `bun test` with the same options in `shop`");
  });
});
