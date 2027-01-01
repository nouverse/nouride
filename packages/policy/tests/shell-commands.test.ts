/**
 * A shell line read for the commands it runs, as far as a question about one of them needs: whatever stands before a
 * program, however its words are written, and whatever a bracket, a substitution or a text handed in runs.
 *
 * Each line is run by the real shell too, with stand-ins for the programs in it that write down how they were called:
 * what ran is what has to have been seen, so a line here proves no more than bash makes of it.
 */

import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { shellCommands, shellFile } from "../src/shell-commands.ts";

const dir = mkdtempSync(join(tmpdir(), "nouride-shell-commands-"));
mkdirSync(join(dir, "bin"));
for (const name of ["one", "two"]) {
  writeFileSync(join(dir, "bin", name), `#!/bin/sh\nu=$(printf '\\037')\ns=${name}\nfor a in "$@"; do s="$s$u$a"; done\nprintf '%s\\036' "$s" >> "$RAN"\n`, { mode: 0o755 });
}
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** What bash ran of the stand-ins for this line, each as its words; null where bash would not read it. */
function ran(line: string): string[][] | null {
  const kept = join(dir, "ran");
  rmSync(kept, { force: true });
  const out = spawnSync("bash", ["-c", `${line}\nwait`], { cwd: dir, env: { PATH: `${join(dir, "bin")}:/usr/bin:/bin`, RAN: kept }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  if (/syntax error|unexpected EOF/.test(out.stderr)) return null;
  return existsSync(kept) ? readFileSync(kept, "utf8").split("\x1e").filter(Boolean).map((call) => call.split("\x1f")) : [];
}

/** The commands seen in a line that run a stand-in. */
const seen = (line: string) => shellCommands(line).filter(([program]) => program === "one" || program === "two");

const ONE = ["one", "a", "b c"];

describe("a command is seen", () => {
  test.each([
    // What stands before it.
    ["A=b one a 'b c'"],
    [`A="b c" D='x;y' E=$(true) one a "b c"`],
    ["2>/dev/null >out one a 'b c'"],
    ["! one a 'b c'"],
    ["time -p one a 'b c'"],
    ["command one a 'b c'"],
    ["exec one a 'b c'"],
    ["command -- one a 'b c'"],
    ["exec -a other -- one a 'b c'"],
    ["time -p -- one a 'b c'"],
    [". one a 'b c'"],
    ["A=b source one a 'b c'"],
    ["source -- one a 'b c'"],
    // How its words are written.
    [`"one" 'a' b\\ c`],
    [`o''n"e" a "b c"`],
    [`$'one' $'\\x61' $'b\\x20c'`],
    ["one \\\n  a 'b c'"],
    // Where it stands.
    ["if one a 'b c'; then true; fi"],
    ["if true; then one a 'b c'; fi"],
    ["if false; then true; else one a 'b c'; fi"],
    ["for x in 1; do one a 'b c'; done"],
    ["while ! one a 'b c'; do break; done"],
    ["{ one a 'b c'; }"],
    ["(one a 'b c')"],
    ["(cd / && one a 'b c') | cat"],
    ["case x in y) true;; x) one a 'b c';; esac"],
    ["f() { one a 'b c'; }; f"],
    ["function f { one a 'b c'; }; f"],
    ["true & one a 'b c'"],
    ["true |& one a 'b c'"],
    // What a line runs inside another.
    ["echo $(one a 'b c') more"],
    [`echo "it is $(one a "b c") here"`],
    ["echo `one a 'b c'` more"],
    [`echo "it is \`one a 'b c'\` here"`],
    [`echo "$(case x in x) one a 'b c';; esac)"`],
    ["cat <(one a 'b c')"],
    [`eval "one a 'b c'"`],
    ["cat <<EOF\nit's $(one a 'b c')\nEOF"],
    ["bash <<'EOF'\nA=b one a 'b c'\nEOF"],
    [`echo "$(bash <<EOF\none a 'b c'\nEOF)"`],
    ["bash $(echo -s) <<'EOF'\none a 'b c'\nEOF"],
    // After what a careless reader loses its place in.
    ["true # it's a note\nA=b one a 'b c'"],
    ["cat <<'EOF'\nit's\nEOF\nA=b one a 'b c'"],
    ["cat <<-\"E F\" 2>&1\n\tit's\n\tE F\nA=b one a 'b c'"],
    ["true <&- >&- && A=b one a 'b c'"],
  ])("%j", (line) => {
    expect(ran(line)).toEqual([ONE]);
    expect(seen(line)).toEqual([ONE]);
  });

  test("two in one line are two, each with its own words", () => {
    const line = "A=b one x; { two y; } && one \"$(two z)\"";
    expect(ran(line)).toEqual([["one", "x"], ["two", "y"], ["two", "z"], ["one", ""]]);
    expect(seen(line)).toEqual([["one", "x"], ["two", "y"], ["two", "z"], ["one", "$()"]]);
  });
});

test("a pattern in brackets is a part of its word, whatever stands in it", () => {
  // Bash completes these from the folder, where nothing fits: each comes back as it was written.
  for (const [line, words] of [
    ["one @(no|nay) z", ["one", "@(no|nay)", "z"]],
    ["one no/?(a|b)c 'z'", ["one", "no/?(a|b)c", "z"]],
    ["one no+(a|@(b|!(c))) z", ["one", "no+(a|@(b|!(c)))", "z"]],
    ["one no@(#a|b) !(*)x*(;|&) z", ["one", "no@(#a|b)", "!(*)x*(;|&)", "z"]],
  ] as const) {
    expect(ran(`shopt -s extglob\n${line}`)).toEqual([[...words]]);
    expect(seen(line)).toEqual([[...words]]);
  }
  // Told by a quote, it is words; and what stands in it is seen as a command too, which it is in fish.
  expect(seen("one '@(two a)'")).toEqual([["one", "@(two a)"]]);
  expect(seen("one no+(two a)")).toEqual([["two", "a"], ["one", "no+(two a)"]]);
  // Where a command may start it is one that is turned round, and a substitution in one is run.
  for (const line of ["!(one a 'b c')", "if !(one a 'b c') then true; fi", "if !(false) then one a 'b c'; fi", "shopt -s extglob\ntrue @($(one a 'b c')|x)"]) {
    expect(ran(line)).toEqual([ONE]);
    expect(seen(line)).toEqual([ONE]);
  }
});

describe("what only names one is not one", () => {
  test.each([
    ["echo 'one; one a'"],
    [`echo "one \\$(one a) \\\`one a\\\`"`],
    ["echo '$(one a)'"],
    ["true # one a; one b"],
    ["command -v one"],
    ["command -ppv one"],
    ["cat <<'EOF'\n$(one a) `one b`\nEOF"],
    ["bash -c true; cat <<'EOF'\none a\nEOF"],
    ["cat $(bash -c true) > bash <<'EOF'\none a\nEOF"],
    ["git log --grep 'x' -- $'(one a)' || true"],
    [`true -m "$(cat <<'EOF'\nfix: it's \`one a\` (one b), and\nA=b one c\nEOF\n)"`],
  ])("%j", (line) => {
    expect(ran(line)).toEqual([]);
    expect(seen(line)).toEqual([]);
  });
});

describe("the file a shell is started with", () => {
  /** What a shell started so ran of the stand-ins, with nothing on its input. */
  const started = (argv: string[]) => {
    const kept = join(dir, "ran");
    rmSync(kept, { force: true });
    spawnSync(argv[0]!, argv.slice(1), { cwd: dir, env: { PATH: `${join(dir, "bin")}:/usr/bin:/bin`, RAN: kept }, stdio: "ignore" });
    return existsSync(kept) ? readFileSync(kept, "utf8").split("\x1e").filter(Boolean).map((call) => call.split("\x1f")) : [];
  };

  test.each([
    [["sh", "bin/one", "a", "b c"]],
    [["bash", "-x", "bin/one", "a", "b c"]],
    [["bash", "+x", "-euo", "pipefail", "bin/one", "a", "b c"]],
    [["bash", "--norc", "--rcfile", "/dev/null", "bin/one", "a", "b c"]],
    [["bash", "--", "bin/one", "a", "b c"]],
    [["/bin/sh", "-", "bin/one", "a", "b c"]],
  ])("%j runs it with the words after it", (argv) => {
    expect(started(argv)).toEqual([ONE]);
    expect(shellFile(argv)).toEqual(["bin/one", "a", "b c"]);
  });

  test("a line's own words are none, nor are words for what comes on its input, another program's, or nothing", () => {
    for (const argv of [["bash", "-c", "true", "bin/one", "a"], ["sh", "+c", "true", "bin/one", "a"], ["bash", "-ec", "--", "true", "bin/one"], ["bash", "-s", "bin/one", "a"], ["bash", "-es", "--", "bin/one"], ["cat", "bin/one"], ["bash"], ["bash", "-x"], ["bash", "--"]]) {
      expect({ argv, ran: started(argv), file: shellFile(argv) }).toEqual({ argv, ran: [], file: null });
    }
  });
});

test("a line made to hold itself over and over ends, and so does one with every bracket open", () => {
  const started = performance.now();
  expect(shellCommands(`${"eval ".repeat(5_000)}one`)).toEqual([]);
  expect(shellCommands("$(".repeat(50_000)).length).toBe(0);
  for (const pattern of ["@(".repeat(50_000), `${"@(".repeat(50_000)}${")".repeat(50_000)}`, `${"'a'@($('b' ".repeat(15_000)}${"))".repeat(15_000)}`]) expect(shellCommands(`one ${pattern}`).length).toBeGreaterThan(0);
  expect(shellCommands("cat <<E $(\n".repeat(5_000)).length).toBeGreaterThan(0);
  expect(performance.now() - started).toBeLessThan(3_000);
});
