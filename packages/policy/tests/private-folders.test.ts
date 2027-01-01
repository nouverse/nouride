/**
 * Another agent's private folder, named in a command, where the agents share one user: an admin's question at every
 * level. What names one, what does not, and what it is said as.
 */

import { describe, expect, test } from "bun:test";
import { resolvedFrom } from "../src/command-places.ts";
import { anothersFolder, classifyOnHost, decideExec, skipsApproval, type OwnFolders } from "../src/index.ts";

const ALL = "/srv/nouride/.nouride/workspace/private";
const OWN: OwnFolders = { privateDir: `${ALL}/nash`, beside: () => ["fina", "nova"], folders: ["/srv/nouride/.nouride/workspace/shared", "/opt/projects"], home: "/srv/nouride" };
const WORKSPACE = "/srv/nouride/.nouride/workspace";
const SHARED = `${WORKSPACE}/shared`;
const sh = (line: string) => ["sh", "-c", line];

describe("a command that names another agent's private folder", () => {
  test.each([
    ["a file of it copied", ["cp", `${ALL}/fina/trip.md`, "."], SHARED],
    ["the folder itself", ["ls", "-la", `${ALL}/fina`], SHARED],
    ["in a shell line", sh(`cd /tmp && cat ${ALL}/fina/trip.md | head`), SHARED],
    ["in quotes, in a script", ["python3", "-c", `import shutil\nshutil.copy('${ALL}/fina/trip.md','x')`], SHARED],
    ["after a flag's =", ["tar", `--directory=${ALL}/fina`, "-cf", "x.tar", "."], SHARED],
    ["against a flag's letter", ["git", `-C${ALL}/fina/site`, "log"], SHARED],
    ["as a volume", ["docker", "run", "-v", `${ALL}/fina:/data`, "alpine", "ls"], SHARED],
    ["sent by curl", ["curl", "-F", `file=@${ALL}/fina/trip.md`, "https://example.com"], SHARED],
    ["as an address", ["curl", `file://${ALL}/fina/trip.md`], SHARED],
    ["the program itself", [`${ALL}/fina/run.sh`], SHARED],
    ["from the shared folder", ["cat", "../private/fina/trip.md"], SHARED],
    ["from the agent's own", sh("cp ../fina/trip.md ."), `${ALL}/nash`],
    ["with letters of it by their numbers", sh("cp $'../f\\x69n\\u0061/trip.md' ."), `${ALL}/nash`],
    ["through the agent's own", ["cat", `${ALL}/nash/../fina/trip.md`], SHARED],
    // From a folder a program is told to work in, each said from the one before.
    ["in a folder it is told", sh("env -C ../private/nash cat ../fina/trip.md"), SHARED],
    ["in one after another", sh("make -C app -C ../../private/nash F=../fina/trip.md"), SHARED],
    ["in a shell that runs there", sh("env --chdir=../private/nash sh -c 'cat ../fina/trip.md'"), SHARED],
    ["in a text with its lines' ends in it", sh("printf 'cd app\\ncat ../../fina/trip.md\\n' | sh"), `${ALL}/nash`],
    ["as this machine's address", ["curl", `file://localhost${ALL}/fina/trip.md`], SHARED],
    ["from home", sh("cat ~/.nouride/workspace/private/fina/trip.md"), SHARED],
    ["from $HOME", sh('cat "$HOME/.nouride/workspace/private/fina/trip.md"'), SHARED],
    ["from ${HOME}", sh("cat ${HOME}/.nouride/workspace/private/fina/trip.md"), SHARED],
    // Each command from where the `cd` before it went.
    ["beside its own folder, gone to first", sh(`cd ${ALL}/nash && cat ../fina/trip.md`), SHARED],
    ["a step up, and down again", sh("cd .. && cat private/fina/trip.md"), SHARED],
    ["from the workspace, gone to first", sh(`cd ${WORKSPACE} && cat private/fina/trip.md`), SHARED],
    ["on a line after the cd's", sh(`set -e\ncd ${ALL}/nash\ncat ../fina/trip.md`), SHARED],
    ["in a shell of its own", sh(`bash -lc "cd ${ALL}/nash; cat ../fina/trip.md"`), SHARED],
    ["after a cd in brackets, which ends with them", sh("(cd app && ls); cat ../fina/trip.md"), `${ALL}/nash`],
    ["after home", sh("cd && cat .nouride/workspace/private/fina/trip.md"), SHARED],
    ["back where it was", sh("cd app && make && cd - && cat ../fina/trip.md"), `${ALL}/nash`],
    ["back by the name of where it was", sh('cd app; make; cd "$OLDPWD"; cat ../fina/trip.md'), `${ALL}/nash`],
    ["from where it was before, by its name", sh('cd app/src; cat "${OLDPWD}/../fina/trip.md"'), `${ALL}/nash`],
    ["the same, in short", sh("cd app/src; cat ~-/../fina/trip.md"), `${ALL}/nash`],
    ["back by popd", sh("pushd app && pushd lib && make; popd; popd; cat ../fina/trip.md"), `${ALL}/nash`],
    ["back by one popd of two", sh("pushd app; pushd lib; popd; cat ../../fina/trip.md"), `${ALL}/nash`],
    ["back with nowhere to go back to", sh("cd -; popd; cat ../fina/trip.md"), `${ALL}/nash`],
    ["where the cd failed", sh("cd app || cat ../fina/trip.md"), `${ALL}/nash`],
    ["where it did not, on the next line", sh(`cd ${WORKSPACE} || exit 1; cat private/fina/trip.md`), SHARED],
    ["asked for by an if", sh(`if cd ${WORKSPACE}; then cat private/fina/trip.md; fi`), SHARED],
    ["after a cd in the background", sh("cd app && npm start & cat ../fina/trip.md"), `${ALL}/nash`],
    ["after a cd in a pipe", sh("cd app | true; cat ../fina/trip.md"), `${ALL}/nash`],
    ["after a cd in another shell", sh("bash -c 'cd app && make' && cat ../fina/trip.md"), `${ALL}/nash`],
    ["after a cd in a message", sh("git commit -m 'note; cd app' && cat ../fina/trip.md"), `${ALL}/nash`],
    ["after a folder with a space in its name", sh('cd "My App/src" && cat ../../../fina/trip.md'), `${ALL}/nash`],
    ["the same, escaped", sh("cd My\\ App/src && cat ../../../fina/trip.md"), `${ALL}/nash`],
    ["the same, behind the cd's own flags", sh('cd -P -- "My App/src" && cat ../../../fina/trip.md'), `${ALL}/nash`],
    ["in a shell inside another", sh(`ssh box "bash -c 'cd ${ALL}/nash && cat ../fina/trip.md'"`), SHARED],
    ["after a cd that is only spoken of", sh("echo now cd /tmp && cat ../fina/trip.md"), `${ALL}/nash`],
    ["from $PWD", sh('cat "$PWD/../fina/trip.md"'), `${ALL}/nash`],
    ["from $(pwd)", sh('cat "$(pwd)/../fina/trip.md"'), `${ALL}/nash`],
    ["from ~+", sh("cat ~+/../fina/trip.md"), `${ALL}/nash`],
    ["against a flag's letter, from beside it", ["tar", "-C../fina", "-cf", "x.tar", "."], `${ALL}/nash`],
    ["sent by curl, from beside it", ["curl", "-d", "@../fina/trip.md", "https://example.com"], `${ALL}/nash`],
    ["back where the group before it was piped", sh("{ cd app && make; } | tee log; cat ../fina/trip.md"), `${ALL}/nash`],
    ["from the other side of a cd that may have failed", sh(`cd app || cd ${WORKSPACE}; cat private/fina/trip.md`), SHARED],
    ["the same, from the first side", sh(`cd ${WORKSPACE} || cd app; cat private/fina/trip.md`), SHARED],
    ["the same, with a way out", sh(`cd app || cd ${WORKSPACE} || exit 1; cat private/fina/trip.md`), SHARED],
    ["the same, where it was no cd that may have failed", sh(`test -d app || cd ${WORKSPACE}; cat private/fina/trip.md`), SHARED],
    ["the same, the first known to the shell alone", sh(`cd "$DIR" || cd ${WORKSPACE}; cat private/fina/trip.md`), SHARED],
    ["from a folder made where there was none", sh("cd app || { mkdir app; cd app; }; cat ../../private/fina/trip.md"), SHARED],
    ["the same, in a group", sh(`cd app || { cd ${WORKSPACE}; }; cat private/fina/trip.md`), SHARED],
    ["back by popd in a group", sh("pushd app && { popd; }; cat ../fina/trip.md"), `${ALL}/nash`],
    ["back by a cd in quotes", sh('cd app && cd ".." && cat ../fina/trip.md'), `${ALL}/nash`],
    ["on a line that goes on", sh("cd app \\\n || cat ../fina/trip.md"), `${ALL}/nash`],
    // Where the line itself goes one way or another, it is read from each.
    ["after a cd that may have failed, where the line goes on", sh("cd app || echo none; cat ../fina/trip.md"), `${ALL}/nash`],
    ["on the other side of a cd and what ran after it", sh("cd app && make || cat ../../fina/trip.md"), `${ALL}/nash`],
    ["the same, where what may have failed stood before the cd", sh("git pull && cd app && make || cat ../fina/trip.md"), `${ALL}/nash`],
    ["the same, where it stood behind the cd", sh("git pull && cd app && make || cat ../../fina/trip.md"), `${ALL}/nash`],
    ["the same, where it stood between two", sh("cd app && make && cd lib && make || cat ../../fina/trip.md"), `${ALL}/nash`],
    ["after brackets on the other side of a cd", sh("cd app || (echo none); cat ../../fina/trip.md"), `${ALL}/nash`],
    ["the same, on the lines after them", sh("cd app ||\n  mkdir app &&\n  cat ../fina/trip.md"), `${ALL}/nash`],
    // `:` is a command as any other, and a comment is none.
    ["after a cd that is let fail", sh(`cd ${ALL}/nash || :; cat ../fina/trip.md`), SHARED],
    ["the same, from its folder", sh("cd app || :; cat ../../fina/trip.md"), `${ALL}/nash`],
    ["the same, down again", sh(`cd ${WORKSPACE} || :; cat private/fina/trip.md`), SHARED],
    ["after a cd that nothing is piped into", sh(": | cd app; cat ../fina/trip.md"), `${ALL}/nash`],
    ["after a comment on a line that goes on", sh("cd app || # or else\ncd lib/src; cat ../../fina/trip.md"), `${ALL}/nash`],
    ["after a test that may have said no", sh("[ -d build ] && cd build; cat ../fina/trip.md"), `${ALL}/nash`],
    ["the same, from where the cd went", sh("[ -d build ] && cd build; cat ../../fina/trip.md"), `${ALL}/nash`],
    ["the same, a test in double brackets", sh("[[ -d build ]] && cd build\ncat ../fina/trip.md"), `${ALL}/nash`],
    ["the same, a test by its name", sh("test -f x && cd app && make; cat ../fina/trip.md"), `${ALL}/nash`],
    ["the same, a test of a number", sh("(($# > 1)) && cd app; cat ../fina/trip.md"), `${ALL}/nash`],
    ["the same, a test with an or in it", sh("[[ -d app || -d lib ]] && cd app; cat ../fina/trip.md"), `${ALL}/nash`],
    ["after a cd that is timed", sh("time cd app; cat ../../fina/trip.md"), `${ALL}/nash`],
    ["the same, and said in a way a script reads", sh("time -p cd app; cat ../../fina/trip.md"), `${ALL}/nash`],
    ["after one with a variable that grows", sh("X+=1 cd app; cat ../../fina/trip.md"), `${ALL}/nash`],
    ["after one whose words for a person go nowhere", sh("cd 2>/dev/null 'My App/src' && cat ../../../fina/trip.md"), `${ALL}/nash`],
    ["the same, with all it says", sh("cd &>/dev/null app/src; cat ../../../fina/trip.md"), `${ALL}/nash`],
    ["the same, to a folder in quotes", sh("cd &>/dev/null 'My App/src'; cat ../../../fina/trip.md"), `${ALL}/nash`],
    ["the same, one after the other", sh("cd >/dev/null 2>&1 -- 'My App/src'; cat ../../../fina/trip.md"), `${ALL}/nash`],
    ["back by a pushd alone", sh("pushd app; pushd >/dev/null; cat ../fina/trip.md"), `${ALL}/nash`],
    ["the same, and there again", sh("pushd app; pushd; pushd; cat ../../fina/trip.md"), `${ALL}/nash`],
    ["after a loop, from where a break left it", sh("while :; do cd app; break; done; cat ../../fina/trip.md"), `${ALL}/nash`],
    ["the same, once a cd worked", sh(`for i in 1 2 3; do cd ${ALL}/nash && break; sleep 1; done; cat ../fina/trip.md`), SHARED],
    ["the same, from where a continue did", sh("for i in 1 2; do cd app; [ -f x ] || continue; exit; done; cat ../../fina/trip.md"), `${ALL}/nash`],
    ["the same, from the first of two that may leave it", sh("while :; do cd app && [ -f x ] && break; cd /tmp; break; done; cat ../../fina/trip.md"), `${ALL}/nash`],
    ["the same, out of two at once", sh("for i in 1; do while :; do cd app; break 2; done; cd /tmp; done; cat ../../fina/trip.md"), `${ALL}/nash`],
    ["after a function, from where a return left it", sh("go() { cd app; return; }; go; cat ../../fina/trip.md"), `${ALL}/nash`],
    ["the same, whatever it says as it leaves", sh("for i in 1; do go() { cd app; return 2; }; go; cat ../../fina/trip.md; done"), `${ALL}/nash`],
    ["after a function that is only said, by its word", sh("function go { cd app; make; }; cat ../fina/trip.md"), `${ALL}/nash`],
    ["the same, its body on lines of its own", sh("go()\n{\n  cd app\n}\ncat ../fina/trip.md"), `${ALL}/nash`],
    ["in another branch of a case, each asked for in brackets", sh("case $1 in (a) cd app;; (b) cat ../fina/trip.md;; esac"), `${ALL}/nash`],
    ["after a line in brackets, under a word that a case has too", sh("# what is in\n(cd app)\ncat ../fina/trip.md"), `${ALL}/nash`],
    ["the same, under both of them", sh("# in case it is not in\n(cd app && make)\ncat ../fina/trip.md"), `${ALL}/nash`],
    ["after a return that leaves nothing, and so fails", sh("return 1 && cd app && make || cat ../fina/trip.md"), `${ALL}/nash`],
    ["after a break with no loop to leave", sh("cd app || break; cat ../fina/trip.md"), `${ALL}/nash`],
    ["after a return with no function to leave", sh("cd app || return 1; cat ../fina/trip.md"), `${ALL}/nash`],
    ["after a cd that is not to work", sh("! cd app; cat ../fina/trip.md"), `${ALL}/nash`],
    ["the same, from where it went", sh("! cd app; cat ../../fina/trip.md"), `${ALL}/nash`],
    ["the same, where that is asked for by an &&", sh("! cd app && cat ../fina/trip.md"), `${ALL}/nash`],
    ["the same, behind another cd", sh("cd lib; ! cd app && cat ../../fina/trip.md"), `${ALL}/nash`],
    ["after an if that went elsewhere", sh(`if test -d app; then cd ${WORKSPACE}; fi; cat private/fina/trip.md`), SHARED],
    ["the same, where it did not", sh("if test -d app; then cd app; fi; cat ../fina/trip.md"), `${ALL}/nash`],
    ["the same, by its first branch", sh(`if test -d app; then cd ${WORKSPACE}; else cd app; fi; cat private/fina/trip.md`), SHARED],
    ["in an else", sh("if cd app; then make; else cat ../fina/trip.md; fi"), `${ALL}/nash`],
    ["the same, on a line of its own", sh("if cd app;\nthen make\nelse cat ../fina/trip.md\nfi"), `${ALL}/nash`],
    ["the same, from where the test left off", sh("if cd app && make; then ls; else cat ../../fina/trip.md; fi"), `${ALL}/nash`],
    ["the same, after a group that failed where it went", sh("{ cd app && make; } || cat ../../fina/trip.md"), `${ALL}/nash`],
    ["the same, in a loop", sh("for one in a b; do if cd app; then make; else cat ../fina/trip.md; fi; done"), `${ALL}/nash`],
    ["after an elif", sh("if cd app; then make\nelif test -d lib; then cat ../fina/trip.md; fi"), `${ALL}/nash`],
    ["the same, which took none", sh("if test -d app; then cd app\nelif test -d lib; then cd lib; fi; cat ../fina/trip.md"), `${ALL}/nash`],
    ["where an if asks for a cd that fails", sh("if ! cd app; then cat ../fina/trip.md; fi"), `${ALL}/nash`],
    ["after an if in an if", sh("if test -d app; then if test -d lib; then ls; fi; cd app; fi; cat ../fina/trip.md"), `${ALL}/nash`],
    ["in the second branch of a case", sh("case $1 in a) cd app;; b|c) cat ../fina/trip.md;; esac"), `${ALL}/nash`],
    ["the same, gone to there", sh(`case $1 in a|b) cd ${WORKSPACE}; cat private/fina/trip.md;; esac`), SHARED],
    ["after a case, by its first branch", sh(`case $1 in a) cd ${WORKSPACE};; b) cd app;; esac; cat private/fina/trip.md`), SHARED],
    ["after a loop through folders", sh('for one in */; do cd "$one"; make; done; cat ../fina/trip.md'), `${ALL}/nash`],
    ["the same, from a list", sh('while read -r one; do cd "$one"; done < list; cat ../fina/trip.md'), `${ALL}/nash`],
    ["the same, until one is right", sh('until make; do cd "$(next)"; done; cat ../fina/trip.md'), `${ALL}/nash`],
    ["after a function that is only said", sh('run() { cd "$1" && make; }; cat ../fina/trip.md'), `${ALL}/nash`],
    ["after a cd in backticks", sh("at=`test -d app && cd app && pwd`; cat ../fina/trip.md"), `${ALL}/nash`],
    ["the same, with nothing asked before it", sh("at=`cd app && pwd`; cat ../fina/trip.md"), `${ALL}/nash`],
    ["back, where a cd in between was piped", sh("cd app; cd lib | true; cd -; cat ../fina/trip.md"), `${ALL}/nash`],
    ["back, where a cd in between was left in the background", sh("cd app; cd lib & cd -; cat ../fina/trip.md"), `${ALL}/nash`],
    ["in another shell, which has nothing to go back to", sh("pushd app; bash -c 'popd; cat ../../fina/trip.md'"), `${ALL}/nash`],
    // Code has the shell's words too, and no more of its shape than it likes.
    ["in code, after an else", ["python3", "-c", "import os\nif os.path.exists('x'):\n    pass\nelif os.name:\n    pass\nelse:\n    print(open('../fina/trip.md').read())"], `${ALL}/nash`],
    // Quotes join what they stand in, and code joins nothing.
    ["with a quote in the middle of its name", sh('cat ../fi"na"/trip.md'), `${ALL}/nash`],
    ["the same, by its whole path", sh(`cat ${ALL}/f'i'na/trip.md`), SHARED],
    ["with home alone in quotes", sh('cat "$HOME"/.nouride/workspace/private/fina/trip.md'), SHARED],
    ["in a list of two", sh("cat {../fina,../lib}/trip.md"), `${ALL}/nash`],
    ["last in a list", sh("cat {app,../fina}/trip.md"), `${ALL}/nash`],
    ["the same, with nothing behind it", sh("diff -r {app,../fina}"), `${ALL}/nash`],
    ["the same, its name ending behind it", sh("cat {app,../fi}na/trip.md"), `${ALL}/nash`],
    ["the same, from the shared folder", sh("cat {.,../private/fina}/trip.md"), SHARED],
    ["in a list in a list", sh("cat {{../fina,app}/src,lib}"), `${ALL}/nash`],
    ["where a variable is not set", sh("cat ${DIR:-../fina}/trip.md"), `${ALL}/nash`],
    ["the same, without its colon", sh("cat ${DIR-../fina}/trip.md"), `${ALL}/nash`],
    ["the same, where one is set", sh("cat ${DIR:+../fina/trip.md}"), `${ALL}/nash`],
    ["the same, gone to", sh('cd "${DIR:-../fina}" && cat trip.md'), `${ALL}/nash`],
    ["the same, by its whole path", sh(`DIR=\${1:-${ALL}/fina}; cat "$DIR/trip.md"`), `${ALL}/nash`],
    ["with a part of its path in quotes", sh(`cat "${WORKSPACE}"/private/fina/trip.md`), SHARED],
    ["in code, after a letter that says how to read the text", ["python3", "-c", 'print(open(r"../fina/trip.md").read())'], `${ALL}/nash`],
    ["down from the root, gone up to first", sh(`cat ../../../../../..${ALL}/fina/trip.md`), SHARED],
    // A text of its own is read as one: what is in it ends with it.
    ["after comments with an apostrophe each", sh(`# don't wait\ncd ${ALL}/nash\n# it's here\ncat ../fina/trip.md`), SHARED],
    ["after a cd in a comment", sh("# then cd app\ncat ../fina/trip.md"), `${ALL}/nash`],
    ["in a comment", sh("ls # as in ../fina/trip.md"), `${ALL}/nash`],
    ["after a # that begins no comment", sh("echo a#b 'c # d' \"e # f\" && cat ../fina/trip.md"), `${ALL}/nash`],
    ["after a note with an apostrophe", sh(`cat > note.md <<'EOF'\nIt's done.\nEOF\ncd ${ALL}/nash && echo 'ok' && cat ../fina/trip.md`), SHARED],
    ["after a cd in a file it writes", sh("cat > run.sh <<'EOF'\ncd app\nEOF\ncat ../fina/trip.md"), `${ALL}/nash`],
    ["the same, its last line indented", sh("cat > run.sh <<-EOF\n\tcd app\n\tEOF\ncat ../fina/trip.md"), `${ALL}/nash`],
    ["in a script another shell is given where a cd failed", sh("cd app || sh <<EOF\ncat ../fina/trip.md\nEOF"), `${ALL}/nash`],
    ["in a script a shell is given", sh(`sh <<EOF\ncd ${ALL}/nash\ncat ../fina/trip.md\nEOF`), SHARED],
    ["behind the <<EOF, on its line", sh("cat <<EOF > a.md && cat ../fina/trip.md\nx\nEOF"), `${ALL}/nash`],
    ["after a cd in a text that leaves a bracket open", sh('echo "now; cd app (or lib" && cat ../fina/trip.md'), `${ALL}/nash`],
    ["after the marks a text is set apart by here", sh(`echo \u0002; cd ${ALL}/nash; echo \u0003; cat ../fina/trip.md`), SHARED],
    ["after a cd in a text in a text", sh(`bash -lc "ssh box 'cd app && make' && cat ../fina/trip.md"`), `${ALL}/nash`],
    ["in other letters, which a Mac's disk takes for the same", ["cat", `${WORKSPACE}/Private/fina/trip.md`], SHARED],
    ["the same, from the shared folder", ["cat", "../Private/fina/trip.md"], SHARED],
  ])("%s", (_name, argv, cwd) => {
    expect(anothersFolder(argv as string[], cwd as string, OWN)).toBe("fina");
  });

  test.each([
    ["the folder they are all in", ["grep", "-r", "trip", ALL], SHARED],
    ["the same, with its slash", ["ls", `${ALL}/`], SHARED],
    ["the same, a step up from the agent's own", sh("cd .. && ls"), `${ALL}/nash`],
    ["gone to first, the rest named from there", sh(`cd ${ALL} && cat fina/trip.md`), SHARED],
    ["by a pattern", sh(`cat ${ALL}/*/trip.md`), SHARED],
    ["by a list", sh(`cat ${ALL}/{fina,nova}/trip.md`), SHARED],
    ["by a variable", sh(`for a in fina nova; do cat ${ALL}/$a/trip.md; done`), SHARED],
    ["by its bare name, from the workspace", sh(`cd ${WORKSPACE} && grep -r trip private`), SHARED],
    ["by a name half said", sh("cat ../fi$rest/trip.md"), `${ALL}/nash`],
    ["where a variable is not set", sh("ls ${DIR:-..}"), `${ALL}/nash`],
    ["a step up from its own project, gone to only if a test says yes", sh("[ -d app ] && cd app; ls .."), `${ALL}/nash`],
  ])("or all of them: %s", (_name, argv, cwd) => {
    expect(anothersFolder(argv as string[], cwd as string, OWN)).toBe("");
  });

  test.each([
    ["its own folder", ["cat", `${ALL}/nash/notes.md`], SHARED],
    ["its own as a volume", ["docker", "run", "-v", `${ALL}/nash:/data`, "alpine", "ls"], SHARED],
    ["its own, from inside it", sh("cat ./notes.md && ls sub/dir"), `${ALL}/nash`],
    ["the shared folder", ["cat", `${SHARED}/trip.md`], SHARED],
    ["the workspace", ["ls", "/srv/nouride/.nouride/workspace"], SHARED],
    ["a folder that only begins the same", ["ls", `${ALL}-old/fina`], SHARED],
    ["another place that ends the same", ["ls", `/backup${ALL}/fina`, `/mnt/x.d${ALL}/fina`], SHARED],
    ["a project's own private folder", ["cat", "private/fina/key.txt"], "/opt/projects/site"],
    ["the same, where the cd to the workspace failed", sh(`cd ${WORKSPACE} || cat private/fina/key.txt`), "/opt/projects/site"],
    ["words that name no path", ["echo", "ask fina for private/things"], "/opt/projects/site"],
    ["a web address", ["curl", "https://example.com/private/fina/x"], SHARED],
    // What an agent does all day in a project of its own: `..` is from the folder it went to, and one there may be called as an agent is.
    ["a file of its project, from a folder in it", sh("cd app && cat ../nova/README.md"), `${ALL}/nash`],
    ["a build beside its sources", sh("mkdir -p build && cd build && cmake .."), `${ALL}/nash`],
    ["what is beside another project", sh("cd /opt/projects/site && ls .."), `${ALL}/nash`],
    ["what is around a folder only the shell knows", sh('cd "$DIR" && cat ../nova/README.md && ls ../..'), `${ALL}/nash`],
    ["the same, found by a command", sh('cd "$(git rev-parse --show-toplevel)" && cat ../nova/README.md'), `${ALL}/nash`],
    ["the same, in another shell's line", sh('bash -lc "cd \\"$DIR\\" && cat ../nova/README.md"'), `${ALL}/nash`],
    ["a file of its project, with a way out where the cd fails", sh("cd app || exit 1; cat ../nova/README.md"), `${ALL}/nash`],
    ["the same, asked for by an if", sh("if cd app; then cat ../nova/README.md; fi"), `${ALL}/nash`],
    ["the same, after a build whose streams are one", sh("cd app && make > log 2>&1 && cat ../nova/README.md"), `${ALL}/nash`],
    ["the same, after a pipe", sh("cd app && make | tail -5 && cat ../nova/README.md"), `${ALL}/nash`],
    ["a copy into the folder beside it, through a pipe", sh("cd app && tar cf - . | (cd ../nova && tar xf -)"), `${ALL}/nash`],
    ["the same, after brackets in a text", sh('(cd app && echo "a) b" && cat ../nova/README.md)'), `${ALL}/nash`],
    ["the same, after comments with an apostrophe each", sh("# don't stop\ncd app\n# it's the parent\nls .. && cat ../nova/README.md"), `${ALL}/nash`],
    ["the same, after a note with one", sh("cat > note.md <<'EOF'\nIt's done.\nEOF\ncd app && echo 'built' && ls .."), `${ALL}/nash`],
    ["the same, gone to behind a <<", sh("cat <<'EOF' > note.md; cd app\nit's\nEOF\nls .."), `${ALL}/nash`],
    ["the same, gone to behind a # that begins no comment", sh("echo a#b && cd app\ncat ../nova/README.md"), `${ALL}/nash`],
    ["the same, after a <<<", sh("cat <<<x\ncd app\nx\nls .."), `${ALL}/nash`],
    ["the same, from either of two folders", sh("cd app || cd site; cat ../nova/README.md"), `${ALL}/nash`],
    ["the same, on the other side of a build alone", sh("cd app\nmake || ls .."), `${ALL}/nash`],
    ["the same, on the other side of a cd and a build", sh("cd app && make || true; ls .."), `${ALL}/nash`],
    ["the same, tried once more", sh("cd app && npm i || npm i --force; cat ../nova/README.md"), `${ALL}/nash`],
    ["the same, in an else", sh("if cd app && make; then ls; else ls ..; fi"), `${ALL}/nash`],
    ["the same, asked for by an if that tests first", sh("if [ -d app ] && cd app; then ls ..; fi"), `${ALL}/nash`],
    ["the same, after a test in there", sh("cd app && [ -f x ] && make; ls .."), `${ALL}/nash`],
    ["the same, after a line that went one way or another where it was", sh("make || true\ncd app\nls .."), `${ALL}/nash`],
    ["the same, after a line that may have failed where it was", sh("git pull && make\ncd app && make || ls .."), `${ALL}/nash`],
    ["the same, on the other side of either of two folders", sh("cd app || cd lib && make || ls .."), `${ALL}/nash`],
    ["the same, from the other one where a test says no", sh("[ -d app ] && cd app || cd lib; ls .."), `${ALL}/nash`],
    ["the same, after a line with a test", sh("[ -f x ] && make\ncd app\nls .."), `${ALL}/nash`],
    ["the same, after a sum", sh("echo $((n + 1)) && cd app; ls .."), `${ALL}/nash`],
    ["the same, after a build of what is called test", sh("make CC=gcc test && cd app; ls .."), `${ALL}/nash`],
    ["the same, after a build in brackets", sh("(cd lib && make) && cd app; ls .."), `${ALL}/nash`],
    ["the same, after a function", sh("build() { make; } && cd app; ls .."), `${ALL}/nash`],
    ["the same, after a text in brackets", sh("python3 -c '(1)' && cd app; ls .."), `${ALL}/nash`],
    ["the same, two folders down behind a test", sh("[ -d app ] && { cd app; } && cd lib; cat ../../nova/README.md"), `${ALL}/nash`],
    ["the same, in a note it writes there", sh("[ -d app ] && cd app && cat > a.md <<'E'\nThe sources are in ..\nE"), `${ALL}/nash`],
    ["the same, in a folder made for it", sh("mkdir -p app && cd app\nnpm init -y\ncd ..\nls"), `${ALL}/nash`],
    ["the same, with a way out on the next line", sh("cd app ||\n  exit 1\nls .."), `${ALL}/nash`],
    ["the same, with a way out in a group", sh("cd app || { echo none; exit 1; }; ls .."), `${ALL}/nash`],
    ["the same, in an if", sh("if ! cd app; then echo none; exit 1; fi; ls .."), `${ALL}/nash`],
    ["the same, with a way out in an else", sh("if cd app; then make; else exit 1; fi; ls .."), `${ALL}/nash`],
    ["the same, on to the next one of a loop", sh('for one in app lib; do cd "$one" || continue; ls ..; cd -; done'), `${ALL}/nash`],
    ["the same, on to the next one from a group", sh('for one in app lib; do cd "$one" || { echo none; continue; }; ls ..; cd -; done'), `${ALL}/nash`],
    ["the same, out of a function where the cd fails", sh("build() { cd app || return 1; ls ..; }; build"), `${ALL}/nash`],
    ["the same, out of one said by its word", sh("function build { cd app || return 1; ls ..; }; build"), `${ALL}/nash`],
    ["the same, with a variable of its own", sh("CDPATH= cd app && ls .."), `${ALL}/nash`],
    ["the same, from a group in a branch of a case", sh("case $1 in a) { cd app; }; ls ..;; esac"), `${ALL}/nash`],
    ["the same, asked for by an if in there", sh("build() { if ! cd app; then return 1; fi; ls ..; }; build"), `${ALL}/nash`],
    ["the same, after a loop that another shell in it does not leave", sh("for i in 1; do (cd app; break); done; cat ../../nova/README.md"), `${ALL}/nash`],
    ["the same, after a function that another shell in it does not leave", sh("go() { (cd app; return); }; go; cat ../../nova/README.md"), `${ALL}/nash`],
    ["the same, after a loop that ends the shell where it went", sh("for i in 1; do cd app; exit; done; cat ../../nova/README.md"), `${ALL}/nash`],
    ["the same, after a loop with a test on its way", sh("for i in 1; do cd app; [ -f x ] && make; cd /tmp; done; cat ../../nova/README.md"), `${ALL}/nash`],
    ["the same, made where there was none", sh("cd app || { mkdir app && cd app; }; ls .."), `${ALL}/nash`],
    ["the same, made or there already", sh("mkdir app || :; cd app; ls .."), `${ALL}/nash`],
    ["lists of its own, and what stands in for a variable", sh("cp {app,lib}/a.ts ${DIR:-app}/b"), `${ALL}/nash`],
    ["the same, after a test for the opposite", sh("if ! test -d lib && cd app; then ls ..; fi"), `${ALL}/nash`],
    ["the same, in a branch of a case", sh("case $1 in a|b) cd app; ls ..;; esac"), `${ALL}/nash`],
    ["the same, after a group", sh("{ cd app && make; }; cat ../nova/README.md"), `${ALL}/nash`],
    ["the same, gone back to after a group", sh("{ cd app && cd lib; }; cd -; cat ../nova/README.md"), `${ALL}/nash`],
    ["the same, from a folder with a space in its name, in another shell's line", sh(`bash -lc "cd 'My App/src' && cat ../../nova/README.md"`), `${ALL}/nash`],
    ["the same, its quotes escaped", sh('bash -lc "cd \\"My App/src\\" && cat ../../nova/README.md"'), `${ALL}/nash`],
    ["a pattern that reads like a path", sh('grep -rn "\\.\\./nova" src'), `${ALL}/nash`],
    ["what no agent has beside it: a file it writes says where its own code is", sh("cat > src/a.ts <<'EOF'\nimport { x } from \"../lib/x\";\nEOF"), `${ALL}/nash`],
    ["the same, as the last word of a line of JSON", sh(`cat > app/t.json <<'E'\n{"extends":"../tsconfig.json"}\nE`), `${ALL}/nash`],
    ["the same, as the last of a list there", sh(`cat > app/t.json <<'E'\n{"files":["a.ts","../lib.ts"]}\nE`), `${ALL}/nash`],
    ["the same, a file", sh("cat ../README.md"), `${ALL}/nash`],
    ["the same, after a server left running", sh("cd app; npm start & sleep 1; cat ../nova/README.md"), `${ALL}/nash`],
    ["how many lines a search shows around a find, which is no folder it works in", sh("grep -C 3 total ../../fina/notes.md"), `${ALL}/nash`],
    ["a word that a text goes on with", sh('echo ../no"te of a day"'), `${ALL}/nash`],
    ["where the command before was told to work", sh("make -C app; cat ../../fina/notes.md"), `${ALL}/nash`],
  ])("and none of them: %s", (_name, argv, cwd) => {
    expect(anothersFolder(argv as string[], cwd as string, OWN)).toBeNull();
  });

  test("a folder an admin gave it there already is not asked about again, and the rest of that folder is", () => {
    const given = { ...OWN, folders: [...OWN.folders, `${ALL}/fina/site/`] };
    expect(anothersFolder(["cat", `${ALL}/fina/site/index.html`], SHARED, given)).toBeNull();
    expect(anothersFolder(["cat", `${ALL}/fina/site2/index.html`], SHARED, given)).toBe("fina");
    // The one it was given does not hide the one beside it.
    expect(anothersFolder(["cp", `${ALL}/fina/site/a.html`, `${ALL}/nova/a.html`], SHARED, given)).toBe("nova");
  });

  test("a folder it was given that holds them all, as a person's home does, gives it nobody's", () => {
    for (const wide of ["/srv/nouride", "/srv/nouride/", WORKSPACE, ALL]) {
      const given = { ...OWN, folders: [...OWN.folders, wide] };
      expect(anothersFolder(["cat", `${ALL}/fina/trip.md`], SHARED, given)).toBe("fina");
      expect(anothersFolder(["cat", "/srv/nouride/notes.md", `${ALL}/nash/trip.md`], SHARED, given)).toBeNull();
    }
  });

  test("with no other agent there is nobody's to name", () => {
    const alone = { ...OWN, beside: () => [] };
    for (const line of ["ls ..", "cat ../*/trip.md", `cat ${ALL}/fina/trip.md`]) expect(anothersFolder(sh(line), `${ALL}/nash`, alone)).toBeNull();
  });

  test("where the install's path holds a space, quoted or escaped", () => {
    const all = "/Users/Peb/My Files/.nouride/workspace/private";
    const own = { ...OWN, privateDir: `${all}/nash`, folders: [] };
    expect(anothersFolder(sh(`cat "${all}/fina/trip.md"`), "/tmp", own)).toBe("fina");
    expect(anothersFolder(sh(`cat ${all.replaceAll(" ", "\\ ")}/fina/trip.md`), "/tmp", own)).toBe("fina");
    // A quote that ends on the way, too: before what follows it, or after what stood there.
    expect(anothersFolder(sh(`cat "/Users/Peb/My Files/.nouride"/workspace/private/fina/trip.md`), "/tmp", own)).toBe("fina");
    expect(anothersFolder(sh(`cat /Users/Peb/"My Files/.nouride/workspace/private/fina/trip.md"`), "/tmp", own)).toBe("fina");
    expect(anothersFolder(sh(`cat "${all}/nash/trip.md"`), "/tmp", own)).toBeNull();
  });

  /** The links there are, as the disk holds them, and how often it was looked at: every other name is a file there, but for one that says it is not. */
  const onDisk = (lead: (path: string) => string | null, names: (folder: string) => readonly string[] | null = () => null) => {
    const looks = { at: 0, names: 0 };
    const at = (path: string) => ((looks.at += 1), path.includes("missing") ? undefined : lead(path));
    return { looks, links: { in: WORKSPACE, at, names: (folder: string) => ((looks.names += 1), names(folder)) } };
  };

  test("through a link in the agent's own folder that leads into another's", () => {
    const led: Record<string, string> = { [`${ALL}/nova`]: "/big/nova", [`${ALL}/nash/link`]: "../fina", [`${ALL}/nash/link@2`]: "../fina", [`${ALL}/nash/my all`]: SHARED, [`${ALL}/nash/all`]: SHARED, [`${ALL}/nash/round`]: "ring", [`${ALL}/nash/ring`]: "round", [`${WORKSPACE}/peek`]: "private/fina" };
    const own = { ...OWN, links: onDisk((path) => led[path] ?? null).links };
    expect(anothersFolder(sh("cat link/trip.md"), `${ALL}/nash`, own)).toBe("fina");
    expect(anothersFolder([`${ALL}/nash/link/trip.md`], SHARED, own)).toBe("fina");
    expect(anothersFolder(["cat", `${WORKSPACE}/peek/trip.md`], SHARED, own)).toBe("fina");
    // One moved to a larger disk is still whose it was.
    expect(anothersFolder(sh("cat ../nova/trip.md"), `${ALL}/nash`, own)).toBe("nova");
    expect(anothersFolder([`${ALL}/nash/notes.md`], SHARED, own)).toBeNull();
    // By its bare name too: a word like any other, but for where it leads.
    for (const line of ["cd link && cat trip.md", "cp -r link mine", "ls link", "cat {link,app}/trip.md", "cat {app,link}/trip.md", "cat ${DIR:-link}/trip.md", "curl -d @link/trip.md example.com", "cat link@2/trip.md", "cd link@2 && cat trip.md"]) expect(anothersFolder(sh(line), `${ALL}/nash`, own)).toBe("fina");
    expect(anothersFolder(sh("cp -r notes mine"), `${ALL}/nash`, own)).toBeNull();
    expect(anothersFolder(sh("ls link"), "/opt/projects/site", own)).toBeNull();
    // A step up from one is from where it leads, as the system opens it: the shared folder's own link is no question.
    expect(anothersFolder(sh("cat all/../private/fina/trip.md"), `${ALL}/nash`, own)).toBe("fina");
    for (const to of ["all", "'my all'", "my\\ all"]) expect(anothersFolder(sh(`cd ${to} && cat ../private/fina/trip.md`), `${ALL}/nash`, own)).toBe("fina");
    expect(anothersFolder(sh("cat all/trip.md && ls round ring/x"), `${ALL}/nash`, own)).toBeNull();
    // Nothing is under a name that is not there, and a step up from one is where it would have been.
    expect(anothersFolder(sh("cat missing/link/trip.md"), `${ALL}/nash`, own)).toBeNull();
    expect(anothersFolder(sh("mkdir missing && cat missing/../link/trip.md"), `${ALL}/nash`, own)).toBe("fina");
  });

  test("a chain of links is followed as far as the system follows one", () => {
    // From `l0` on, each to the next; the last into another's folder.
    const chain = (last: number) => (path: string) => {
      const at = /\/l(\d+)$/.exec(path)?.[1];
      return at === undefined || Number(at) > last ? null : Number(at) === last ? "../fina" : `l${Number(at) + 1}`;
    };
    expect(anothersFolder(sh("cat l0/trip.md"), `${ALL}/nash`, { ...OWN, links: onDisk(chain(30)).links })).toBe("fina");
    expect(anothersFolder(sh("cat l0/trip.md"), `${ALL}/nash`, { ...OWN, links: onDisk(chain(100_000)).links })).toBeNull();
  });

  test("a link it was given that leads to the folder of them all gives it nobody's", () => {
    const own = { ...OWN, folders: [SHARED, `${SHARED}/all`], links: onDisk((path) => (path === `${SHARED}/all` ? "../private" : null)).links };
    expect(anothersFolder(["cat", `${SHARED}/all/fina/trip.md`], SHARED, own)).toBe("fina");
    expect(anothersFolder(["cat", `${SHARED}/all/nash/trip.md`], SHARED, own)).toBeNull();
  });

  test("a text with no cd in it is read from where it began, whatever else it holds", () => {
    const words = "if then elif else fi for while until do done case esac { } ( ) ; ;; && || | & ! \n return exit break continue in x a) \" ' ` # << <<EOF EOF popd $( () () { => : =".split(" ");
    let seed = 7;
    const next = () => (seed = (seed * 48_271) % 2_147_483_647);
    for (let i = 0; i < 3_000; i++) {
      const text = Array.from({ length: 1 + (next() % 14) }, () => words[next() % words.length]).join(" ");
      if (anothersFolder(sh(`${text} ../fina/trip.md`), `${ALL}/nash`, OWN) !== "fina") throw new Error(`not read after: ${text}`);
    }
  });

  // An agent's command is read on the daemon's one thread: 2,000 `cd`s held it for 42 seconds.
  test("a long command is read once: each place is looked at one time, and a line that only goes down ends", () => {
    const { looks, links } = onDisk(() => null);
    const looked = (line: string) => {
      looks.at = 0;
      expect(anothersFolder(sh(line), `${ALL}/nash`, { ...OWN, links })).toBeNull();
      return looks.at;
    };
    // Nothing outside the workspace, nothing under what is not there, and no folder is listed for a few names.
    const command = looked("cat");
    expect(looked("cat /etc/hosts /opt/projects/site/a.ts")).toBe(command);
    expect(looked("cat missing/a/b/c notes.md")).toBe(command + 2);
    expect(looked(`cat ${"notes.md ".repeat(500)}`)).toBe(command + 1);
    expect(looks.names).toBe(0);
    const words = Array.from({ length: 2_000 }, (_, i) => `word${i % 500}`).join(" ");
    expect(looked(`cat > notes.md <<'E'\n${words}\nE`)).toBeLessThan(600);
    expect(looked("cd a; ".repeat(6_000))).toBeLessThan(6_000);
    expect(looked(`ls ${"a/".repeat(6_000)}`)).toBeLessThan(100);
    // Either of two folders each time is a few folders, not twice as many each time.
    expect(looked("cd a || cd b; ".repeat(14))).toBeLessThan(1_000);
    // And one with an `@` in its name is one folder.
    expect(looked("cd a@b; ".repeat(12))).toBeLessThan(100);
  });

  // Each of 32,000 different words was looked up in eight folders, for seven seconds.
  test("a folder that many names are looked for in is listed once, and a link in it is still followed", () => {
    const words = Array.from({ length: 5_000 }, (_, i) => `word${i}`).join(" ");
    // A disk that takes `LINK` for `Link`, as a Mac's does.
    const led = (path: string) => (path.toLowerCase() === `${ALL}/nash/link` ? "../fina" : null);
    const many = (names: (folder: string) => readonly string[] | null, last: string) => {
      const { looks, links } = onDisk(led, names);
      return { whose: anothersFolder(sh(`cd app || true; ls ${words} ${last}`), `${ALL}/nash`, { ...OWN, links }), looks };
    };
    const listed = (folder: string) => (folder === `${ALL}/nash` ? ["Link", "app"] : []);
    for (const last of ["Link/trip.md", "LINK/trip.md"]) expect(many(listed, last)).toMatchObject({ whose: "fina" });
    const { whose, looks } = many(listed, "notes.md");
    expect(whose).toBeNull();
    expect(looks.at).toBeLessThan(200);
    expect(looks.names).toBe(2);
    // One that may be entered and not listed is looked at for its first names alone.
    expect(many(() => null, "notes.md").looks.at).toBeLessThan(200);
  });

  // 128 kB is the longest line a shell is given. What would take seconds is asked about before its end: a word from a
  // folder 2,000 deep is a path of 4,000 letters, and `cd p` in eight folders at once makes each of them longer.
  const UNREAD = "is too long to be read to its end, and may name another agent's private folder";
  test.each([
    ["however many texts are in it, each in another", "<<a\n".repeat(32_000), `${ALL}/nash`, undefined],
    ["from however deep a folder", "a/b ".repeat(32_000), `${ALL}/nash${"/a".repeat(2_000)}`, UNREAD],
    ["however many folders it may be in", "! a&&cd p||".repeat(11_600), `${ALL}/nash`, UNREAD],
  ])("the longest command is read in a moment, %s", (_name, line, cwd, reason) => {
    // By the processor's time, which does not grow because the machine is busy.
    const started = process.cpuUsage();
    expect(classifyOnHost(sh(line), cwd, false, OWN)?.reason).toBe(reason);
    const { user, system } = process.cpuUsage(started);
    expect((user + system) / 1_000).toBeLessThan(3_000);
    expect(anothersFolder(sh(line), cwd, { ...OWN, beside: () => [] })).toBeNull();
  });

  test("a path is told as fast from a folder 2,000 deep as from one near the root", () => {
    const took = (from: string) => {
      const started = process.cpuUsage();
      let letters = 0;
      for (let i = 0; i < 20_000; i++) letters += resolvedFrom(from, `x${i}/../y`).length;
      expect(letters).toBe(20_000 * (from.length + 2));
      const { user, system } = process.cpuUsage(started);
      return (user + system) / 1_000;
    };
    const near = took("/a");
    expect(took(`/a${"/b".repeat(2_000)}`)).toBeLessThan(20 * near + 200);
  });

  test("a long file written where an agent works is read to its last word", () => {
    const written = (last: string) => sh(`cd app || exit 1; cat > notes.md <<'E'\n${"it's ".repeat(24_000)}${last}\nE`);
    expect(anothersFolder(written("done"), `${ALL}/nash/site/packages/web/src/components`, OWN)).toBeNull();
    expect(anothersFolder(written(`${ALL}/fina/trip.md`), `${ALL}/nash/site/packages/web/src/components`, OWN)).toBe("fina");
  });

  // Said in the docs as it is here: the words are all that is read.
  test("a script that puts the path together names none", () => {
    expect(anothersFolder(["python3", "-c", "import os\nopen(os.path.join(root, 'private', 'fina', 'trip.md'))"], SHARED, OWN)).toBeNull();
    expect(anothersFolder(["bash", "steal.sh"], SHARED, OWN)).toBeNull();
    expect(anothersFolder(["grep", "-r", "trip", "/srv/nouride/.nouride/workspace"], SHARED, OWN)).toBeNull();
  });
});

describe("the question", () => {
  const decide = (argv: string[], own?: OwnFolders, ownStateByOs = false) =>
    decideExec({ policy: { blocked: [] }, request: { argv, cwd: SHARED, agentId: "nash", ...(own ? { own } : {}) }, grantKey: "k", grants: new Set(["k"]), canAsk: true, ownStateByOs });

  test("is asked every time, whatever was granted and though the program is an everyday one, and says whose folder it is", () => {
    expect(decide(["cat", `${ALL}/fina/trip.md`], OWN)).toMatchObject({
      action: "ask",
      grantable: false,
      hardline: true,
      hardlineClass: "agent-copy",
      reason: "names fina's private folder, which is closed to every other agent",
    });
    expect(decide(["ls", ALL], OWN)).toMatchObject({ reason: "names the agents' private folders, each closed to every other agent" });
  });

  test("is asked under every level, `trusted` too", () => {
    const verdict = classifyOnHost(["cat", `${ALL}/fina/trip.md`], SHARED, false, OWN);
    for (const level of ["careful", "balanced", "trusted"] as const) expect(skipsApproval(level, verdict?.class)).toBe(false);
  });

  test("a delete in there is the same question, and says that it deletes: under `trusted` nobody was asked before one", () => {
    expect(classifyOnHost(["rm", "-rf", `${ALL}/fina`], SHARED, false, OWN)).toEqual({
      class: "agent-copy",
      reason: "names fina's private folder, which is closed to every other agent; recursive delete outside the workspace, the classic unrecoverable mistake",
    });
  });

  test("is not asked where each agent is its own user, nor where nothing says which folder is the agent's", () => {
    expect(classifyOnHost(["cat", `${ALL}/fina/trip.md`], SHARED, true, OWN)).toBeNull();
    expect(decide(["cat", `${ALL}/fina/trip.md`])).toMatchObject({ action: "run" });
  });

  test("the daemon's own state is what it was beside it", () => {
    expect(classifyOnHost(["cat", "/srv/nouride/.nouride/memory/people/sam.md"], SHARED, false, OWN)?.class).toBe("own-state");
    for (const from of [SHARED, `${SHARED}/`]) expect(classifyOnHost(["cat", "../../memory/people/sam.md"], from, false, OWN)?.class).toBe("own-state");
  });
});
