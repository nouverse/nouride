/** Where a shell is when it runs each command of a line: what is said of it, and what bash itself says. */

import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { MOST_PLACES, placedIn } from "../src/places-run.ts";

const root = realpathSync(mkdtempSync(join(tmpdir(), "nouride-places-")));
for (const folder of ["sub", "app/sub", "a/b", "b", "s", "t"]) mkdirSync(join(root, folder), { recursive: true });
afterAll(() => rmSync(root, { recursive: true, force: true }));

const go = (from: string, to: string) => (to === "~" ? join(root, "t") : to.startsWith("/") ? to : join(from, to));
const short = (folders: readonly string[]) => folders.map((folder) => relative(root, folder) || ".").join(" ");
const placesOf = (line: string) => placedIn(line, root, go).filter(({ run }) => run[0] === "x");

describe("where each command of a line is run", () => {
  test.each([
    ["cd sub && x", "sub"],
    ["cd app; x; cd ..; x", "app, ."],
    ["cd -- app && x", "app"],
    ["cd -P app && x; builtin cd sub && x", "app, app/sub"],
    ["cd; x", "t"],
    // Over with the bracket, the pipe, the background or the line in a line it stands in.
    ["(cd sub && x); x", "sub, ."],
    ["a=$(cd sub && x >&2); x", "sub, ."],
    ["`cd sub`; x", "."],
    ["cd sub & x", "."],
    ["cd sub | true; x", "."],
    ["cd sub |& cat; x", "."],
    ["true | cd sub; x", "."],
    ["true | (cd sub; x) | cat; x", "sub, ."],
    ["bash -c 'cd sub && x'; x", "sub, ."],
    ["cd app && bash -c 'cd sub && x'; x", "app/sub, app"],
    ["bash <<E\ncd sub\nx\nE\nx", "sub, ."],
    // And not with what follows it on the same line.
    ["cd sub && x 2>&1 | cat; x", "sub, sub"],
    ["{ cd sub; x; }; x", "sub, sub"],
    ["eval 'cd sub'; x", "sub"],
    // Back again.
    ["cd sub; true; cd -; x", "."],
    ["pushd sub; true; popd; x", "."],
    ["pushd a; pushd b; pushd; x; popd; x", "a, a/b"],
    // It may have been run, or not.
    ["if true; then cd sub; fi; x", "sub ."],
    ["if false; then cd s; else cd t; fi; x", "t . s"],
    ["case b in a) cd s;; b) cd t;; esac; x", ". s t"],
    // The same where it begins behind another of the shell's words.
    ["{ if true; then cd sub; fi; }; x", "sub ."],
    ["{ if false; then cd s; else cd t; fi; }; x", "t . s"],
    ["y() { if false; then cd s; else cd t; fi; }; x", "t . s"],
    ["function y { if false; then cd s; else cd t; fi; }; x", "t . s"],
    ["if true; then if false; then cd s; fi; cd t; fi; x", "s/t t ."],
    ["for d in a; do if false; then cd s; else cd t; fi; done; x", "t . s"],
    ["! if false; then cd s; else cd t; fi; x", "t . s"],
    ["false && cd sub; x", "sub ."],
    ["true && cd sub && x", "sub"],
    ["cd a || cd b; x", "a a/b b"],
    ["cd a || exit 1; x", "a"],
    // What has parts of its own is over with the pipe it stands in, and holds for what comes behind it in a list.
    ["{ cd sub; } | true; x", "."],
    ["for d in a; do cd sub; done | true; x", "."],
    ["{ cd sub; } && x", "sub"],
    ["{ cd a; } || cd b; x", "a a/b b"],
    ["y() { cd sub; }; x", "sub ."],
  ])("%j", (line, places) => {
    expect(placesOf(line).map(({ dirs }) => short(dirs)).join(", ")).toBe(places);
  });

  test("bash runs each of them in a folder that was said of it, or in the one a `cd` that came to nothing left it in", () => {
    const wrong: string[] = [];
    for (const line of [
      ...["cd sub && x", "cd app; x; cd ..; x", "(cd sub && x); x", "a=$(cd sub && x >&2); x", "`cd sub`; x", "cd sub & x", "cd sub | true; x", "true | cd sub; x", "true | (cd sub; x) | cat; x", "bash -c 'cd sub && x'; x"],
      ...["cd sub && x 2>&1 | cat; x", "{ cd sub; x; }; x", "eval 'cd sub'; x", "cd sub; true; cd -; x", "pushd sub; true; popd; x", "pushd a; pushd b; pushd; x; popd; x", "if true; then cd sub; fi; x", "if false; then cd s; else cd t; fi; x"],
      ...["case b in a) cd s;; b) cd t;; esac; x", "false && cd sub; x", "cd a || cd b; x", "cd none || cd b; x", "cd none; x", "cd none || x", "cd none 2>/dev/null; cd b; x", "cd a && cd none || x", "for d in a b; do cd s; cd ..; done; x", "while false; do cd a; done; x", "cd a\ncd b\nx"],
      ...["{ if false; then cd s; else cd t; fi; x; }; x", "if true; then if false; then cd s; fi; x; cd t; fi; x", "for d in a; do if false; then cd s; else cd t; fi; x; done; x", "time if false; then cd s; else cd t; fi; x", "y() { if false; then cd s; else cd t; fi; }; y; x"],
    ]) {
      const { stdout, stderr } = spawnSync("bash", ["-c", `x() { echo "at $PWD"; }; export -f x\n${line}`], { cwd: root, encoding: "utf8" });
      const really = `${stderr}${stdout}`.split("\n").flatMap((said) => (said.startsWith("at ") ? [short([said.slice(3)])] : []));
      const places = placesOf(line).map(({ dirs, or }) => short([...dirs, ...or]).split(" "));
      if (really.length !== places.length || really.some((folder, at) => !places[at]!.includes(folder))) wrong.push(`${line}: ${really.join(", ")}, said ${places.join(" | ")}`);
    }
    expect(wrong).toEqual([]);
  });

  test.each([
    // One folder that a pattern stands for, none, and more than one: bash goes to none of those, and another shell to the first.
    ["cd su* && x", "sub"],
    ["cd su*; cd ..; x", "."],
    ["cd none*; x", ""],
    ["cd *; x", "a app ."],
    ["pushd su*; popd; x", "."],
    ["cd a || cd su*; x", "a a/sub sub"],
    // In quotes, or behind a backslash, it is the folder of that very name.
    ["cd 'su*'; x", "su*"],
    ['cd "su*" && x', "su*"],
    ["cd su\\*; x", "su*"],
    ["cd 's'u* && x", "sub"],
    ['cd "$PWD/su*"; x', "$PWD/su*"],
    // A word that braces make two of is one too many for bash.
    ["cd s{ub,x}; x", "sub ."],
    ["cd 's{ub,x}'; x", "s{ub,x}"],
  ])("%j, where a pattern stands for what is there", (line, places) => {
    const completes = (from: string, to: string, asWritten: boolean) => (asWritten ? go(from, to) : to === "s{ub,x}" ? [join(from, "sub")] : to === "*" ? ["a", "app", "b"].map((one) => join(from, one)) : to === "su*" ? [join(from, "sub")] : to === "none*" ? [] : go(from, to));
    expect(placedIn(line, root, completes).filter(({ run }) => run[0] === "x").map(({ dirs }) => short(dirs)).join(", ")).toBe(places);
  });

  test("a line that goes everywhere is read in no time, and says of no command more folders than are looked at", () => {
    // By the processor's time, which does not grow because the machine is busy.
    const started = process.cpuUsage();
    for (const token of ["cd a;", "true && cd a;", "(cd a;", "if cd a; then cd b; fi;", "pushd a;", "cd a || ", "cd a | ", "{ cd a;", "{ cd a; };", "cd 'a*';", "cd {a,b};"]) {
      const places = placedIn(`${token.repeat(Math.ceil(50_000 / token.length))} x`, "/", (from, to) => (from.length > 200 ? from : join(from, to)));
      expect({ token, most: Math.max(...places.map(({ dirs, or }) => Math.max(dirs.length, or.length))) <= MOST_PLACES + 1 }).toEqual({ token, most: true });
    }
    const { user, system } = process.cpuUsage(started);
    expect((user + system) / 1_000).toBeLessThan(5_000);
  }, 30_000);
});
