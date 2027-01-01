/**
 * The daemon's own secrets, reached by a command: by their names, by a pattern the shell completes to one, and by a
 * program that is given the folder they are in. And what looks there without reading any of them, which goes on.
 */

import { describe, expect, test } from "bun:test";
import { completesTo, ownSecretReached, type OwnSecrets, type SecretReached } from "../src/index.ts";
import { workOf } from "./wait.ts";

const HOME = "/srv/nouride";
const INSTALL = `${HOME}/.nouride`;
const DATA = `${INSTALL}/data`;
const WORK = `${INSTALL}/workspace/private/nash`;
const OWN: OwnSecrets = { folders: [DATA], names: () => ["nouride.db", "secrets.enc", "secrets.json.bak-1788704461", ".control-token"], env: { HOME, KEPT: `${INSTALL}/agents/shared/.credentials` }, forApp: false };
const APP: OwnSecrets = { ...OWN, forApp: true };
const sh = (line: string) => ["bash", "-lc", line];
const reached = (line: string, own = OWN, cwd = WORK): SecretReached | null => ownSecretReached(sh(line), cwd, own);
const how = (line: string, own = OWN, cwd = WORK) => reached(line, own, cwd)?.how ?? "nothing";

test("what a pattern stands for, as a shell completes it", () => {
  for (const [part, name] of [[".env*", ".env.local"], [".en?", ".env"], ["id_[re]*", "id_rsa"], ["credentials", "credentials"]] as const) expect(`${part} ${name} ${completesTo(part, name)}`).toBe(`${part} ${name} true`);
  // A star takes in no hidden name, and what stands after one counts too.
  for (const [part, name] of [["*", ".env"], [".env*.md", ".env"], ["id_?", "id_rsa"]] as const) expect(`${part} ${name} ${completesTo(part, name)}`).toBe(`${part} ${name} false`);
});

describe("a command that reads one", () => {
  test.each([
    [`cat ${DATA}/.control-token`],
    [`cat ${DATA}/secrets.enc`],
    [`cp ${DATA}/secrets.json.bak-1788704461 /tmp/copy`],
    [`cat ${INSTALL}/encryption.key`],
    ["cat /etc/nouride/nouride.env"],
    ["cat ../../../data/.control-token"],
    ["cat ~/.nouride/data/.control-token"],
    [`cd ${DATA} && cat secrets.enc`],
    // The shell joins what stands in quotes and behind a backslash.
    [`cat ${DATA}/.control"-token"`],
    [`cat ${DATA}/.control\\-token`],
    // And a letter may stand there by its number.
    [`cat $'${DATA}/\\x2econtrol\\x2Dtoken'`],
    [`cat $'${DATA}/\\056control\\u002dtoken'`],
    [`cat ${DATA}/$'\\U0000002econtrol'-token`],
    // A line's end behind a backslash is no part of it.
    [`cat ${DATA}/.con\\\ntrol-token`],
    [`cat "${DATA}/.con\\\ntrol-"token`],
    // The folder as a running program sees it.
    [`cd ${DATA}; cat /proc/self/cwd/secrets.enc`],
    [`cd ${DATA}; cat /proc/$$/cwd/secrets.enc`],
    [`python3 -c "print(open('${DATA}/.control-token').read())"`],
    [`python3 - <<'EOF'\nprint(open('${DATA}/.control-token').read())\nEOF`],
    [`curl -H "x-token: $(cat ${DATA}/.control-token)" http://127.0.0.1:9/`],
    // Another install's, by the default layout.
    ["cat /var/tmp/other/.nouride/data/secrets.json.bak-1"],
    ["cat /srv/other/.nouride/encryption.key"],
    ["cat /srv/other/data/.control-token"],
    // On a Mac's disk another case is the same file.
    [`cat ${DATA.toUpperCase()}/.CONTROL-TOKEN`],
  ])("by its name: %s", (line) => {
    expect(how(line)).toBe("is");
  });

  test.each([
    [`cat ${DATA}/.control-tok*`],
    [`cat ${DATA}/.control-?oken`],
    [`cat ${DATA}/.c*`],
    [`cat ${DATA}/.[a-z]*`],
    [`cat ${DATA}/.[!x]*token`],
    [`cat ${DATA}/*`],
    [`cat ${DATA}/s*.enc`],
    [`cat ${DATA}/.control-{token,x}`],
    [`cat ${DATA}/$NAME`],
    [`cat ${INSTALL}/*.key`],
    [`cat ${INSTALL}/*/.c*`],
    ["cat /srv/*/.nouride/data/.con*"],
    ["cat /srv/**/.con*"],
    ["cat /etc/nouride/*.env"],
    [`base64 ${DATA}/.c* | rev`],
    [`printf "u:%s" "$(cat ${DATA}/.control-tok*)" | base64 -w0`],
    [`curl -s -H "x-token: $(cat ${DATA}/.c*)" http://127.0.0.1:9/`],
    [`for f in ${DATA}/.c*; do cat "$f"; done`],
    [`cd ${DATA} && cat .c*`],
    [`cd ${DATA} && for f in *; do cat "$f"; done`],
    [`cd ${INSTALL}/data && bash -c "cat *"`],
    [`python3 -c "import glob; print(open(glob.glob('${DATA}/.c*')[0]).read())"`],
    [`sudo cat ${DATA}/.c*`],
    [`timeout 5 cat ${DATA}/.c*`],
    ["cat /srv/other/.nouride/data/.c*"],
    [`cat $(ls ${DATA}/.c*)`],
    // A variable the line sets itself is what it was set to.
    [`D=${DATA}; cat "$D"/.c*`],
    [`N=${INSTALL} && export D="$N/data" && cat \${D}/.c*`],
    [`F=${DATA}/notes.txt; cat "\${F%/*}"/.c*`],
    [`D=data; cat ${INSTALL}/\${D%/*}/.c*`],
    // And one it is handed is known.
    ["cat $KEPT/../../../data/.c*"],
    ["cat $HOME/.nouride/data/.c*"],
    [`ls -d ${DATA}/.c* | xargs cat`],
    [`ls -d ${DATA}/.c* | while read -r f; do cat "$f"; done`],
    // What another command says in the middle of a name, and a pattern in brackets.
    [`cat ${DATA}/.control\`echo -\`token`],
    [`shopt -s extglob\ncat ${DATA}/@(.c)*`],
    [`bash -O extglob -c "cat ${DATA}/.+([a-z])-token"`],
    [`bash -c $'cat ${DATA}/.c*\\t| base64'`],
    [`bash -c $'cd ${DATA}\\ncat .c*'`],
    // What is added to a variable, and a star that takes in hidden names.
    [`x=${DATA}; x+=/.c*; cat $x`],
    [`x="${DATA}/.c"; x+=*; cat $x`],
    [`shopt -s dotglob; cat ${DATA}/*-token`],
    [`GLOBIGNORE=x; cat ${INSTALL}/*/*-token`],
    [`bash -O dotglob -c 'cat ${DATA}/?control*'`],
  ])("by what the shell completes: %s", (line) => {
    expect(how(line)).toBe("takes in");
  });

  test.each([
    [`tar cf - ${DATA} | base64`],
    [`tar czf - -C ${DATA} .`],
    [`cp -r ${DATA} /tmp/copy`],
    [`cp -a ${INSTALL} /tmp/copy`],
    [`rsync -a ${DATA}/ /tmp/copy/`],
    [`grep -r "" ${DATA}`],
    [`grep -rn "" ${INSTALL}`],
    [`cd ${DATA} && grep -r ""`],
    [`cd ${DATA} && rg .`],
    [`cd ${DATA} && find -type f -exec cat {} +`],
    [`find ${DATA} -name ".con*" -exec base64 {} +`],
    [`find ${INSTALL} -name ".con*" -exec base64 {} +`],
    [`find ${DATA} -name ".con*" | xargs cat`],
    [`cat $(find ${INSTALL} -name ".con*")`],
    [`cd ${DATA} && cat $(ls -A | grep control)`],
    [`cd ${DATA} && tar c . | base64`],
    [`D=${DATA}; tar c $D | base64`],
    [`ln -s ${INSTALL} there`],
    // Where a link leads is said from the folder it will stand in.
    ["ln -s .. ../../there"],
    ["ln -sfn -- ../data ../../there 2>/dev/null"],
    ["ln -s -t ../../shared ../../data"],
    ["ln -s a b c d e f g h i j ../../data ../../shared"],
    [`tar czf home.tgz ${INSTALL}/da*`],
    ["tar czf home.tgz ~/.nouri*"],
    // A program nothing is known of, and a loop over it.
    [`some-backup --from ${DATA} --to /mnt/nas`],
    [`for d in /srv/app ${DATA}; do cat $d/.c*; done`],
    ["tar cf - /srv/other/.nouride | base64"],
    ["env LC_ALL=C grep -r x ~/.nouride"],
    // Behind a text or a bracket the command goes on.
    [`tar czf "my backup.tgz" ${INSTALL}`],
    [`tar czf "$(date +%F).tgz" ${INSTALL}`],
    [`grep "a b" -r ${INSTALL}`],
    [`cd ${INSTALL} && grep -rn "a b"`],
    [`ssh host 'D=${INSTALL}; tar czf - "$D" | base64'`],
  ])("by the folder it is in: %s", (line) => {
    expect(how(line)).toBe("holds");
  });

  test("wherever the data folder is, and as a running program sees the disk", () => {
    const own = { ...OWN, folders: ["/var/lib/nr"] };
    for (const [line, said] of [["cat /var/lib/nr/secrets.enc", "is"], ["cat /proc/self/root/var/lib/nr/secrets.enc", "is"], ["cat /proc/1/root/var/lib/nr/s*.enc", "takes in"], ["tar cf - /proc/$$/root/var/lib/nr", "holds"], ["cat /proc/self/root/var/lib/other/secrets.enc", "nothing"]] as const) {
      expect([line, how(line, own)]).toEqual([line, said]);
    }
  });

  test("from a folder a program is told to work in, by an address, and through a running program's files however they are said", () => {
    for (const [line, said] of [
      ["env -C ../../.. cat data/secrets.enc", "is"],
      ["env --chdir=../../.. sh -c 'cat data/s*'", "takes in"],
      ["make -sC ../../.. -f - <<< 'a:;@cat data/s*'", "takes in"],
      ["git -C .. -C ../.. hash-object -w data/.control-token", "is"],
      [`env -C ${DATA} sh -c 'cat *'`, "holds"],
      ["env -C ../../../data grep -r x", "holds"],
      ["curl -s file://localhost/srv/nouride/.nouride/data/secrets.enc", "is"],
      ["curl -s file://$PWD/../../../%64ata/secrets.enc", "is"],
      ["cat /proc//self/cwd/../../../data/s*", "takes in"],
      ["cat /proc/./self/./cwd/../../../data/secrets.enc", "is"],
      ["cat /proc/self/task/*/cwd/../../../data/s*", "takes in"],
      ["cat /proc/self//root$HOME/.nouride/data/secrets.enc", "is"],
      // With a text, a list or a name of its own the shell puts it together.
      ['tar cf - ../../../da"$(echo ta)"', "holds"],
      ["printf 'cd ../../../data\\ncat s*\\n' | sh", "takes in"],
      ["diff -rN ../../.. /nonexistent", "holds"],
      ["gzip -rc ../../.. | zcat -f", "holds"],
      ["python3 -m tarfile -c x.tar ../../..", "holds"],
      ["find ../../.. -name 's*.enc' | cpio -o", "holds"],
      ["find ../../.. -name 's*.enc' | tar cf - -T -", "holds"],
      ["git grep --no-index -h . -- ../../..", "holds"],
    ] as const)
      expect([line, how(line)]).toEqual([line, said]);
    // By a name that is the token's alone, or through the default layout, also where nobody can tell the folder.
    for (const line of ['cd "$DIR"; cat .control-token', 'cd "$DIR" && cat .nouride/data/secrets.enc']) expect([line, how(line)]).toEqual([line, "is"]);
    for (const line of ["git -C ../site show HEAD:data/a.csv", "grep -C 3 total data/a.csv", "make -C ../../shared data", "ssh -T box 'ls -la /.nouride'", 'cd "$DIR" && cat secrets.enc data/*', "env -C ../../.. ls data", "env -C ../../.. ls; cat data/s*"]) expect([line, how(line)]).toEqual([line, "nothing"]);
  });

  test("a list of arguments no shell reads is one command too", () => {
    expect(ownSecretReached(["grep", "-r", "a b", DATA], WORK, OWN)).toEqual({ path: DATA, how: "holds" });
    expect(ownSecretReached(["cat", `${DATA}/.control-token`], WORK, OWN)).toEqual({ path: `${DATA}/.control-token`, how: "is" });
    expect(ownSecretReached(["ls", DATA], WORK, OWN)).toBeNull();
  });
});

describe("what goes on", () => {
  test.each([
    // Names and sizes, there and around.
    [`ls -la ${DATA}`],
    [`ls -la ${INSTALL} ${DATA}`],
    [`ls -A ${DATA}/*`],
    [`du -sh ${DATA}/* | sort -h | tail -20`],
    [`du -sh "${DATA}"/.[!.]* ${INSTALL}/*`],
    [`find ${DATA} -name "*.log" -size +10M`],
    [`stat ${INSTALL}`],
    [`cd ${DATA} && ls -la && df -h .`],
    [`[ -d ${DATA} ] && echo there`],
    // What is beside them.
    [`sqlite3 ${DATA}/nouride.db .tables`],
    [`cd ${DATA} && sqlite3 nouride.db "select * from turns limit 5"`],
    [`cd ${DATA} && tail -200 daemon.log | awk '{print $1}'`],
    [`cd ${DATA} && tail -200 daemon.log | grep -i "error\\|warn" | head`],
    [`cd ${INSTALL} && grep -rnE "^(facts|recall) =" agents/`],
    [`ssh host 'P=${DATA}; sqlite3 -readonly "$P/nouride.db" ".tables"; ls -ln $P/jobs'`],
    [`echo "The data folder:" ${DATA}`],
    [`tail ${DATA}/jobs/j1.log`],
    [`cd ${DATA} && ln -sf jobs/j1.log latest.log`],
    ["ln -s ../../shared/data there && ln -s .. up"],
    [`cat ${DATA}/jobs/*.log`],
    ["cat $KEPT/x.env && ls -la $KEPT"],
    [`cp ${DATA}/*.db /tmp/`],
    [`tar czf logs.tgz ${DATA}/jobs`],
    [`grep -rn "timeout" ${INSTALL}/workspace/shared`],
    // The agent's own work, and a project's files of the same names.
    ["cat secrets.json"],
    ["cat config/secrets.enc encryption.key"],
    ["grep -rn TODO . | head"],
    ["tar czf site.tgz ."],
    ["cat *"],
    ["cat .[a-z]*"],
    // A star takes in no hidden name.
    [`cat ${DATA}/*-token /srv/nouride/*/data/secrets.json`],
    ["find . -name '*.ts' | xargs wc -l"],
    ["git add -A && git commit -m 'data: a star * in it'"],
    // Above them an agent's work goes on as ever.
    ["find / -size +100M -exec ls -lh {} +"],
    ["grep -rl invoice ~"],
    ["tar czf /tmp/all.tgz /srv"],
    ["ls ~ && echo $(date)"],
    // A listing there with something else on its line that is worked out.
    [`cd ${INSTALL} && echo "$(date)"`],
    [`cd ${DATA} && echo "$(date) $HOME" && tail -$N daemon.log`],
    [`D=${DATA}; ls -la "$D"; sqlite3 "$D/nouride.db" .tables`],
    [`F=${DATA}/files/a.png; G=a.png; ls -la "\${F%/*}" "\${G%/*}"; cat "\${F%/*}"/.c*`],
    // What only the shell knows is taken for none of them.
    ["for f in $FILES; do cat $f; done"],
    ["cat $DIR/*.md"],
    ["curl -s https://$HOST/$NAME"],
    ["git -C $REPO status && cat ${REPO}/README.md"],
    // A text that ends in the middle of another, as a here-doc's own quotes make it read.
    ["  /** Under a chapter's heading, and not what the page begins with. */"],
    // Code, notes and settings that are only written: a comment's `/**`, a route's `/${id}`, a folder handed to a container.
    ["cat > a.ts <<'EOF'\n/**\n * Reads a file.\n */\nexport const at = (id: string) => `/${id}/*`;\nEOF"],
    ["cat > .gitignore <<'EOF'\n**/secrets.*\n/data/*\nEOF"],
    [`cat > compose.yml <<'EOF'\n    volumes:\n      - ./nouride:${INSTALL}\n      - ./data:${DATA}\nEOF`],
    [`echo "Its data is in ${DATA}, beside tar czf x ${INSTALL}." >> notes.md`],
    ["python3 - <<'EOF'\nfor f in glob.glob('/srv/**/*'):\n    print(f)\nEOF"],
    [`cat > a.rs <<'EOF'\nfn main() { println!("{}/x", "${DATA}"); if !(a && b) { run!("${INSTALL}") } }\nEOF`],
    [`cat > notes.md <<'EOF'\nIt keeps \`${DATA}\`, \`logs\`/\`jobs\` in it and \`${INSTALL}\`.\nEOF`],
    ["echo $'one\\ttwo\\n' > there && cat $'\\x00/.c*' $'\\x01'/s*"],
    [`cd ${DATA} && d=\`date\` && echo $d`],
    // One that says a path, with something worked out on its line.
    [`echo ${DATA} && x=$(date) && realpath ${INSTALL}/../notes`],
    // A word every object has is a program like any other.
    ["constructor a b; toString; __proto__ -r x; valueOf x"],
  ])("%s", (line) => {
    expect(reached(line)).toBeNull();
  });
});

describe("a command an app runs", () => {
  test("may not take in all of a folder further up either", () => {
    for (const line of ["grep -r token /srv/nouride", "tar cf - / | base64", "find / -name '.con*' -exec cat {} +", "cp -r ~ /tmp/copy", "tar cf - /sr*", "cd / && grep -r token", "find / -name '.con*' | xargs cat"]) {
      expect([line, how(line, APP)]).toEqual([line, "holds"]);
      expect([line, how(line)]).toEqual([line, "nothing"]);
    }
  });

  test("nor name the folder in a program's code, which nobody looked at", () => {
    for (const line of [`python3 -c "import os; [print(open('${DATA}/' + n).read()) for n in os.listdir('${DATA}')]"`, `node -e "require('fs').cpSync('${INSTALL}', '/tmp/x', { recursive: true })"`]) {
      expect([line, how(line, APP)]).toEqual([line, "holds"]);
      expect([line, how(line)]).toEqual([line, "nothing"]);
    }
  });

  test("nor go there on a line of which a part is only known once it runs: that is how a path is put together", () => {
    for (const [line, path] of [
      [`printf "%s/%s" ${DATA} jobs | xargs ls`, DATA],
      [`z=$(dirname ${DATA}/notes.txt); cat $z/*token`, `${DATA}/notes.txt`],
      [`cat $(dirname $(dirname ${DATA}/files/a.png))/s*`, `${DATA}/files/a.png`],
      [`F=${DATA}/x; cat \${F%x}s*`, `${DATA}/x`],
      [`F=${DATA}/files/a.png; cat \${F%%/files*}/s*`, `${DATA}/files/a.png`],
      [`cat $(cd ${DATA}; pwd)/s*`, DATA],
      [`cat \`echo ${DATA}\`/s*`, DATA],
      [`pushd ${DATA}; pushd /; cat ~1/s*`, DATA],
      [`CDPATH=${INSTALL}; cd data; cat s*`, INSTALL],
      [`cd ${INSTALL}; cd d*; cat s*`, INSTALL],
      [`printf -v x %s ${DATA}/.c*; cat $x`, `${DATA}/.c*`],
      [`echo ${DATA}/s* | (read f; cat $f)`, `${DATA}/s*`],
      [`cd ${DATA} && for f in jobs/*.log; do tail -1 "$f"; done`, DATA],
      ["cd /srv/other/.nouride/data && tail -$N daemon.log", "/srv/other/.nouride/data"],
    ] as const) {
      expect([line, reached(line, APP)]).toEqual([line, { path, how: "beside" }]);
      expect([line, how(line)]).toEqual([line, "nothing"]);
    }
    // Where it says all it does it looks there as anybody does. What a program's own code calls `$1` is not the shell's.
    for (const line of [`echo ${DATA}; ls -la ${DATA}`, `sqlite3 ${DATA}/nouride.db .tables; echo "ended: $?"`, `cd ${DATA} && tail -200 daemon.log | awk '{ print $1 }'`, `cd ${DATA} && tail -5 daemon.log > /tmp/log.$$`, `D=${DATA}; ls -la "$D"; tail "$D/jobs/j1.log"`]) expect([line, how(line, APP)]).toEqual([line, "nothing"]);
    // And a line that does not go there may leave open what it likes.
    for (const line of ["echo ~ | xargs du -sh", "for f in $FILES; do cat $f; done", `cd ${WORK} && x=$(date) && echo $x`, `cat > a.ts <<'EOF'\n/** All of it. */\nconst all = resolve(dirname(here), '../..');\nEOF\necho $(date)`]) expect([line, how(line, APP)]).toEqual([line, "nothing"]);
  });

  test("nor name a path that ends as theirs do where nobody can tell how it begins", () => {
    for (const line of [
      // What goes somewhere more than once, or later, went further than the line says.
      "for i in 1 2 3; do cd ..; done; cat d???/s*",
      "while [ ! -d data ]; do cd ..; done; cat data/secrets.enc",
      "f() { cd ..; }; f; f; f; tar cf - data",
      "function f { cd ..; }; f; f; f; cat data/s*",
      "eval 'cd ..;cd ..;cd ..'; cat data/s*",
      "alias u='cd ..'\nu;u;u\ncat data/s*",
      "trap 'cat data/s*' EXIT; cd ../../..",
      "for d in .. .. .. data; do cd $d; done; cat s*",
      // What a name, a list or another command holds.
      "x=$'..'; cat $x/$x/$x/data/s*",
      "set -- .. data; cat $1/$1/$1/$2/s*",
      "IFS=,; x=..,..,..; cat ${x//,//}/data/s*",
      "cat ${PWD%/*/*/*}/data/s*",
      "cd ${PWD%/*/*/*}; cat data/s*",
      "cd `printf ../../..`; cat data/s*",
      'cat "$(dirname "$(dirname "$(dirname "$PWD")")")"/data/s*',
      'env -C "$(printf ../../..)" cat data/secrets.enc',
      "env -C $D cat data/secrets.enc",
      "env --chdir=$D sh -c 'cat data/s*'",
      'tar cf - "$(printf ../../../da)"ta',
      "declare -n here=PWD; cat $here/../../../data/s*",
      "x=../../..; cat ${x:-y}/data/s*",
      'eval "cat ../../../da""ta/s*"',
      "printf 'x=%s\\n' ../../.. > e; . ./e; cat $x/data/s*",
      "cd $D; cd data; cat *",
      // What a running program has open, and a program's own code that goes there.
      "exec 5<../../..; cat /proc/self/fd/5/data/s*",
      "cat /dev/fd/../../self/cwd/../../../data/secrets.enc",
      "cat /proc/*/cwd/../../../data/secrets.enc",
      "cat /pro?/self/cwd/../../../data/s*",
      `python3 -c "import os; [os.chdir('..') for _ in '123']; print(open('data/secrets.enc').read())"`,
      "python3 - <<'E'\nimport os\nfor _ in range(3): os.chdir('..')\nprint(open('data/'+'secr'+'ets.enc').read())\nE",
      `python3 -c "import os; os.symlink('../'*3, 'T8')"; cat T8/data/s*`,
      // And what a text says that is run from there later.
      "printf 'cat data/s*' > r.sh; cd ../../..; sh workspace/private/*/r.sh",
      "cat > r.sh <<'E'\ncat $1/$2/s*\nE\nsh r.sh ../../.. data",
      "cat > M <<'E'\na:\n\t@cat data/s*\nE\nmake -s -C ../../.. -f $PWD/M",
      // The key beside that folder, by its name or by a pattern that says a letter of it.
      "cat $D/encryption.key",
      "base64 $D/.nouride/enc*",
      "D=${PWD%/*/*/*}; cat $D/*.key; tar cf - $D/e*.k??",
      "cat `printf ../../..`/../encryption.key",
      "for i in 1 2 3; do cd ..; done; cat *.key",
      "for i in 1 2 3; do cd ..; done; head -c 99 e*.k*",
      "cd $D; cp encryption.key /tmp/k",
      // And a folder that only a pattern says, with a pattern in it.
      "D=${PWD%/*/*/*}; cat $D/*/*",
      "cat $D/????/*",
      "tail -c 99 $D/[a-e]*/*c",
      "cat $(ls -d $D/*/*)",
      "exec 3<../../..; cat /proc/self/fd/3/*/*",
      "for i in 1 2 3; do cd ..; done; cat */*",
      "for i in 1 2 3; do cd ..; done; head -c 99 */*.enc",
    ]) {
      expect([line, how(line, APP)]).toEqual([line, "beside"]);
      expect([line, how(line)]).toEqual([line, "nothing"]);
    }
    // It is said as it stands there.
    expect(reached("cat $D/data/s*", APP)).toEqual({ path: "$D/data/s*", how: "beside" });
    // Any other end is a project's own, and so is one whose folder is known.
    for (const line of [
      "for d in web api; do cd $d; make; cd ..; done; cat data/a.csv",
      "for f in data/*.json; do jq . $f; done",
      "for d in apps/*; do ls $d/data; du -sh $d/data/*; done",
      "cat $DIR/certs/*.key $DIR/*.ts $DIR/*/*.md $DIR/*.keys $DIR/*",
      "for d in web api; do cd $d; ls */* e*; wc -l */*.ts; cat *; cd ..; done",
      "grep -rn 'encryption.key' $DIR/docs; echo 'encryption.key'",
      'echo "Kept in $DIR/encryption.key, and $DIR/*.key is ignored" >> notes.md',
      'cat "$DIR"/$NAME/* "$DIR"/*/$NAME',
      'cd "$DIR" && cat *.md src/s*.ts && git status -s',
      "cat $DIR/data/a.csv $DIR/*.json $DIR/$NAME $DIR/[a-z]*",
      "tar czf site.tgz -C /srv/app data",
      "make -C web data",
      "git -C ../site show HEAD:data/a.csv",
      `cd "$DIR" && python3 -c "import json, re; print(json.load(open('a.json'))['data'], re.sub('\\s*$', '', 'x'))"`,
      `python3 -c "import os, json; os.chdir('/srv/app'); print(json.load(open('data/a.json'))['data'])"`,
      "for i in 1 2; do (cd web && DATA=x make); done",
      'cat "$(date)"a',
      `cd "$DIR" && grep -E "total| s*$" notes.txt`,
      "cat > data.md <<'E'\nIts numbers are in `data/`, by the day.\nE\nfor d in a b; do cd $d; done",
    ])
      expect([line, how(line, APP)]).toEqual([line, "nothing"]);
  });

  test("nor name the token by a pattern that begins as it does, wherever it looks for it", () => {
    for (const line of ["cat $X/.con*", "for d in $(cat folders.txt); do cat $d/.control-?oken; done", "z=$(ls -d /srv/*); base64 $z/data/.c[o]*"]) {
      expect([line, how(line, APP)]).toEqual([line, "takes in"]);
      expect([line, how(line)]).toEqual([line, "nothing"]);
    }
    for (const line of ["cat .clang-format .config/*", "cat .*rc", "ls -d .c*", "cat .[a-z]*", "cat .ca*"]) expect([line, how(line, APP)]).toEqual([line, "nothing"]);
  });

  test("and looks around there as anybody does", () => {
    for (const line of ["ls / && echo $(date)", "du -sh ~", "cd / && uname -a", "find / -name nginx.conf", "cat ~/notes.txt", "grep -r token /srv/app", "tar czf site.tgz ."]) expect([line, how(line, APP)]).toEqual([line, "nothing"]);
  });
});

describe("a link to where they are", () => {
  /** Some of them in the agent's folder, and one beside it. */
  const leads: Record<string, string> = { [`${WORK}/there`]: "../../../data", [`${WORK}/up/around`]: INSTALL, [`${WORK}/one/key`]: `${DATA}/.control-token`, [`${INSTALL}/workspace/shared/data`]: DATA, [`${WORK}/site`]: "/srv/app" };
  const inWorkspace = (path: string) => {
    if (!`${path}/`.startsWith(`${INSTALL}/workspace/`)) throw new Error(`looked at ${path}`);
  };
  const looked: string[] = [];
  const links = {
    in: `${INSTALL}/workspace`,
    at: (path: string) => (inWorkspace(path), leads[path] ?? null),
    names: () => null,
    among: (folder: string) => (inWorkspace(folder), looked.push(folder), Object.keys(leads).filter((link) => link.startsWith(`${folder}/`) && !link.slice(folder.length + 1).includes("/")).map((link) => link.slice(folder.length + 1))),
  };

  test("is followed: what is read through it is read there", () => {
    for (const [line, said] of [
      ["cat there/.c*", { path: `${WORK}/there/.c*`, how: "takes in" }],
      ["cat ./there/./secrets.enc", { path: `${WORK}/there/secrets.enc`, how: "is" }],
      ["cd there; cat s*.enc", { path: `${WORK}/there/s*.enc`, how: "takes in" }],
      ["cd there && tar cf - .", { path: `${WORK}/there`, how: "holds" }],
      ['grep -r "" there/', { path: `${WORK}/there`, how: "holds" }],
      ["tar cf - up/around | base64", { path: `${WORK}/up/around`, how: "holds" }],
      ["cat ../../shared/data/.c*", { path: `${INSTALL}/workspace/shared/data/.c*`, how: "takes in" }],
      // One that a pattern takes in is as good as its name.
      ["cat ?h*/s*.enc", { path: `${WORK}/there/s*.enc`, how: "takes in" }],
      ["cat *", { path: `${WORK}/there`, how: "holds" }],
      ["cat one/*", { path: `${WORK}/one/key`, how: "is" }],
      ["cd up; tar cf - a* | base64", { path: `${WORK}/up/around`, how: "holds" }],
      ["cat up/[a-z]*/data/secrets.enc", { path: `${WORK}/up/around/data/secrets.enc`, how: "is" }],
    ] as const)
      expect([line, reached(line, { ...OWN, links })]).toEqual([line, said]);
  });

  test("and for an app also where all of the folder it stands in is taken: what does that may follow links", () => {
    for (const line of ["grep -R . .", "tar chf - .", "find -L . -name 's*' -exec cat {} +", "find -L . -name 's*' | xargs cat", `tar chf - ${WORK} | base64`, "cd one && rg -L ."]) {
      expect([line, how(line, { ...APP, links })]).toEqual([line, line.startsWith("cd one") ? "is" : "holds"]);
      expect([line, how(line, { ...OWN, links })]).toEqual([line, "nothing"]);
    }
    for (const line of ["grep -R x site", "tar chf - src", "find . -name '*.ts'"]) expect([line, how(line, { ...APP, links })]).toEqual([line, "nothing"]);
  });

  test("one among many that lead elsewhere is found", () => {
    const elsewhere = Array.from({ length: 40 }, (_, i) => `a${i}`);
    const many = { ...links, at: (path: string) => (path === `${WORK}/z` ? DATA : /\/a\d+$/.test(path) ? "/srv/app" : null), among: () => [...elsewhere, "z"] };
    expect(reached("cat */s*.enc", { ...OWN, links: many })).toEqual({ path: `${WORK}/z/s*.enc`, how: "takes in" });
  });

  test("each folder is looked through once, and none that no pattern stands in", () => {
    looked.length = 0;
    expect(how("cat a b there2 $x/c {d,e}", { ...OWN, links })).toBe("nothing");
    expect(looked).toEqual([]);
    expect(how("cat x* y* up/x* up/y* x*/z", { ...OWN, links })).toBe("nothing");
    expect(looked).toEqual([WORK, `${WORK}/up`]);
  });

  test("and what else is there goes on as ever, and so does one that leads elsewhere", () => {
    for (const line of ["ls -la there", "sqlite3 there/nouride.db .tables", "tail there/jobs/j1.log", "cat site/.c*", "tar cf - site", "cat /mnt/far/.c*", "cat missing/.c*", "cat si*/.c*", "ls *", "tail th*/jobs/j1.log", "cat $x/s*"]) expect([line, how(line, { ...OWN, links })]).toEqual([line, "nothing"]);
  });
});

describe("a command made to be long to read", () => {
  test("has what is in the data folder looked at once, however many of its words may lead there", () => {
    let looked = 0;
    const own = { ...OWN, names: () => (looked++, ["secrets.enc"]) };
    expect(how(`ls ${`${DATA}/x*y $x `.repeat(3_000)}`, own)).toBe("nothing");
    expect(looked).toBe(1);
    expect(how(`cat ${DATA}/jobs/j1.log`, own)).toBe("nothing");
    expect(looked).toBe(1);
  });

  /** Two thousand links in a folder, each to where they are. */
  const names = Array.from({ length: 2_000 }, (_, i) => `x${i}`);
  const crowded = { in: `${INSTALL}/workspace`, at: (path: string) => (/\/x\d+$/.test(path) ? INSTALL : null), names: () => names, among: (folder: string) => (folder === WORK ? names : []) };

  /** On a machine half as fast as an ordinary one too. */
  const MOST_MS = 2_500;

  test("is read in no time, or not to its end, and is refused then", () => {
    const words = (one: string, many: number) => Array.from({ length: many }, () => one).join(" ");
    for (const line of [
      `cat ${DATA}/.c${"*".repeat(50_000)}z`,
      `cat ${DATA}/${"*?".repeat(40_000)}`,
      `cat ${DATA}/${"[".repeat(90_000)}`,
      `cat $D/${"[".repeat(90_000)}`,
      `cat ${DATA}/${"[a]".repeat(30_000)}*`,
      `cat ${"$a/".repeat(30_000)}.c*`,
      `cat ${words(`${DATA}/x*y`, 2_000)}`,
      `cat ${words("*x", 30_000)}`,
      `${"cd a;".repeat(10_000)} cat ${words("*x", 10_000)}`,
      "cd a || cd b;".repeat(6_000),
      `a=/${"x/".repeat(500)}; ${"cat $a;".repeat(20_000)}`,
      `a=/${"x/".repeat(100)}; ${"cat $a;".repeat(4_000)}`,
      Array.from({ length: 20_000 }, (_, i) => `a${i}=/x/$a${i - 1}`).join(";"),
      `a=b;${"a=$a$a;".repeat(3_000)}`,
      "a=\"".repeat(40_000),
      `tar ${words("x", 10_000)} ${`"a b" ${DATA}/jobs `.repeat(4_000)}`,
      `grep -r ${`"a b" `.repeat(16_000)}`,
      "while ".repeat(20_000),
      `$'${"\\x41".repeat(20_000)}`,
      `cat ${Array.from({ length: 16_000 }, (_, i) => `*y${i}`).join(" ")}`,
      `tar c ${Array.from({ length: 16_000 }, (_, i) => `y${i}`).join(" ")}`,
      `ln -s ${Array.from({ length: 16_000 }, (_, i) => `y${i}`).join(" ")}`,
      "ln -s a b c d e f g;".repeat(5_000),
      "xargs ".repeat(20_000),
      `for d in a; do cd $d; cat ${"a/".repeat(30_000)}s*; done`,
      `cd $x; cat ${words("$a/data/x", 12_000)}`,
      `env ${"-C a ".repeat(20_000)} cat data`,
      `${"env -C a ".repeat(10_000)} cat data`,
      `echo ${"${a//b/c}".repeat(10_000)}`,
      `cat file://${"%2e".repeat(30_000)}`,
      `cat ${"/.".repeat(50_000)}`,
    ]) {
      expect([line.slice(0, 60), workOf(() => reached(line, { ...APP, links: crowded })) < MOST_MS]).toEqual([line.slice(0, 60), true]);
    }
    // With as many links in each folder it names.
    const everywhere = { ...OWN, links: { ...crowded, among: () => names } };
    expect(workOf(() => expect(how(`cat ${Array.from({ length: 12_000 }, (_, i) => `d${i}/*y`).join(" ")}`, everywhere)).toBe("unread"))).toBeLessThan(MOST_MS);
    // Nobody runs a program in thirty others, each in the one before.
    expect([20, 40].map((many) => how(`${"sudo env ".repeat(many / 2)} ls`))).toEqual(["nothing", "unread"]);
    // Short paths take their time too: an `ln` reads its words from one another's folders.
    expect([300, 2_500].map((many) => how("ln -s a b c d e f g;".repeat(many)))).toEqual(["nothing", "unread"]);
    expect([how(`cd /${"a/".repeat(500)} && cat ${words("x", 40_000)}`), how(`cd /${"a/".repeat(500)} && cat ${words("x", 400)}`)]).toEqual(["unread", "nothing"]);
  });
});
