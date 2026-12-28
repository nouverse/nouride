/**
 * The daemon's own secrets, reached by a command: by their names, by a pattern the shell completes to one, and by a
 * program that is given the folder they are in. And what looks there without reading any of them, which goes on.
 */

import { describe, expect, test } from "bun:test";
import { ownSecretReached, type OwnSecrets, type SecretReached } from "../src/index.ts";

const HOME = "/srv/nouride";
const INSTALL = `${HOME}/.nouride`;
const DATA = `${INSTALL}/data`;
const WORK = `${INSTALL}/workspace/private/nash`;
const OWN: OwnSecrets = { folders: [DATA], names: () => ["nouride.db", "secrets.enc", "secrets.json.bak-1788704461", ".control-token"], env: { HOME, KEPT: `${INSTALL}/agents/shared/.credentials` }, fromAbove: false };
const APP: OwnSecrets = { ...OWN, fromAbove: true };
const sh = (line: string) => ["bash", "-lc", line];
const reached = (line: string, own = OWN, cwd = WORK): SecretReached | null => ownSecretReached(sh(line), cwd, own);
const how = (line: string, own = OWN, cwd = WORK) => reached(line, own, cwd)?.how ?? "nothing";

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

  test("nor say the folder's name to what goes on with it, which is how a path is put together", () => {
    for (const line of [`printf "%s/.control-%s" ${DATA} token | xargs cat`, `z=$(dirname ${DATA}); cat $z/data/.c*`, `z=$(dirname ${DATA}/notes.txt); cat $z/.c*`, `cat $(dirname -- ${INSTALL}/a)/data/.c*`, `D=$(realpath ${INSTALL}/data); base64 $D/.c*`]) {
      expect([line, how(line, APP)]).toEqual([line, "holds"]);
      expect([line, how(line)]).toEqual([line, "nothing"]);
    }
    // What it is told of is the folder, not the file in it.
    expect(reached(`cat $(dirname ${DATA}/notes.txt)/.c*`, APP)).toEqual({ path: DATA, how: "holds" });
    for (const line of [`echo ${DATA}; ls -la ${DATA}`, `cd ${DATA} && x=$(date) && echo $x`, "echo ~ | xargs du -sh", `cd $(dirname ${DATA}/files/a.png) && ls`, `echo $(basename ${DATA}/files/a.png)`, "cat > a.ts <<'EOF'\nconst all = resolve(dirname(here), '../..');\nEOF\necho $(date)"]) expect([line, how(line, APP)]).toEqual([line, "nothing"]);
  });

  test("and looks around there as anybody does", () => {
    for (const line of ["ls / && echo $(date)", "du -sh ~", "cd / && uname -a", "find / -name nginx.conf", "cat ~/notes.txt", "grep -r token /srv/app", "tar czf site.tgz ."]) expect([line, how(line, APP)]).toEqual([line, "nothing"]);
  });
});

describe("a link to where they are", () => {
  /** Two of them in the agent's folder, and one beside it. */
  const leads: Record<string, string> = { [`${WORK}/there`]: "../../../data", [`${WORK}/up/around`]: INSTALL, [`${INSTALL}/workspace/shared/data`]: DATA, [`${WORK}/site`]: "/srv/app" };
  const links = {
    in: `${INSTALL}/workspace`,
    at: (path: string) => {
      if (!path.startsWith(`${INSTALL}/workspace/`)) throw new Error(`looked at ${path}`);
      return leads[path] ?? null;
    },
    names: () => null,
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
    ] as const)
      expect([line, reached(line, { ...OWN, links })]).toEqual([line, said]);
  });

  test("and what else is there goes on as ever, and so does one that leads elsewhere", () => {
    for (const line of ["ls -la there", "sqlite3 there/nouride.db .tables", "tail there/jobs/j1.log", "cat site/.c*", "tar cf - site", "cat /mnt/far/.c*", "cat missing/.c*"]) expect([line, how(line, { ...OWN, links })]).toEqual([line, "nothing"]);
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

  test("is read in no time, or not to its end, and is refused then", () => {
    const words = (one: string, many: number) => Array.from({ length: many }, () => one).join(" ");
    for (const line of [
      `cat ${DATA}/.c${"*".repeat(50_000)}z`,
      `cat ${DATA}/${"*?".repeat(40_000)}`,
      `cat ${DATA}/${"[".repeat(90_000)}`,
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
      `grep -r ${`"a b" `.repeat(30_000)}`,
      "while ".repeat(20_000),
      `$'${"\\x41".repeat(20_000)}`,
    ]) {
      const began = performance.now();
      reached(line, { ...OWN, fromAbove: true });
      expect([line.slice(0, 60), performance.now() - began < 1_500]).toEqual([line.slice(0, 60), true]);
    }
    expect([how(`cd /${"a/".repeat(500)} && cat ${words("x", 40_000)}`), how(`cd /${"a/".repeat(500)} && cat ${words("x", 400)}`)]).toEqual(["unread", "nothing"]);
  });
});
