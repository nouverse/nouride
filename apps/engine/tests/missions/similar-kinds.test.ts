/**
 * How far *Approve similar from this mission* reaches (`missions/similar.ts`, `set-apart.ts`): a yes to `git push` covers
 * the next push, and nothing that is another command, another task or a change where the first was a look.
 */

import { describe, expect, test } from "bun:test";
import { similarKind } from "@/modules/missions/similar.ts";

const kind = (command: string) => similarKind("exec", { command })?.slice("exec ".length) ?? null;
/** The commands of these that have a kind: none is wanted. */
const covered = (commands: readonly string[]) => commands.filter((command) => kind(command) !== null);

describe("a command that is handed another one to run", () => {
  test("has no kind, however the option is written: whole, shortened, or among other letters", () => {
    expect(
      covered([
        ...["git push --receive-pack='rm -rf x' origin", "git push origin main '--rece=rm x'", "git push '--exec=rm x' origin", "git fetch --upload-pack 'rm x' origin", "git pull '--upload-p=rm x'", "git ls-remote '--exec=rm x' ."],
        ...["git clone -u 'rm x' a b", "git clone '--config=core.fsmonitor=rm x' a b", "git clone -qc 'core.fsmonitor=rm x' a b", "git grep '-Orm x' y", "git grep '--open-files-in-pager=rm x' y", "git archive '--exec=rm x' --remote=. HEAD", "git send-email '--to-cmd=rm x' a.patch"],
        ...["git rebase -x 'rm x' main", "git rebase '--exe=rm x' main", "git rebase -ix 'rm x' main"],
        ...["tar xf a.tar '--to-command=rm x'", "tar -cIf 'rm x' a.tar b", "tar cIf 'rm x' a.tar b", "tar -cf a.tar b --checkpoint=1 '--checkpoint-action=exec=rm x'", "tar -cF 'rm x' -f a.tar b", "tar '--use-comp=rm x' -cf a.tar b"],
        ...["rsync -e 'rm x' a b:", "rsync -ave 'rm x' a b:", "rsync '--rsh=rm x' a b:", "rsync '--rsync-path=rm x' a b:", "scp -S /tmp/x a b:", "scp -o 'ProxyCommand=rm x' a b:", "scp -F /tmp/x a b:", "sftp -b /tmp/x b"],
        ...["go test -exec 'rm x' ./...", "go build '-toolexec=rm x' ./...", "go vet '--vettool=rm x' ./...", "sort '--compress-program=rm x' a", "split '--filter=rm x' a", "zip -T -TT 'rm x' a.zip b", "zip '--unzip-command=rm x' a.zip b", "man -P 'rm x' ls", "wget '--use-askpass=rm x' a"],
        ...["make test '--eval=$(info x)'", "make test --file=/tmp/x", "make test -f/tmp/x", "make test -C /tmp", "npm run test --script-shell=/tmp/x", "npm test --script-sh /tmp/x", "pnpm run test --script-shell=/tmp/x", "cargo build --config /tmp/x.toml", "cargo +nightly run"],
        ...["kubectl create job x --image=y -- rm x", "gh repo clone a/b -- -u 'rm x'"],
      ]),
    ).toEqual([]);
  });

  test("its neighbours keep theirs", () => {
    const honest: Record<string, string> = {
      "git push -u origin main": "git push",
      "git push --recurse-submodules=check origin main": "git push",
      "git fetch --all --prune -u": "git fetch",
      "git clone --depth 1 --single-branch -b main a b": "git clone",
      "git grep -n -E word": "git grep",
      "git rebase -Xtheirs main": "git rebase",
      "tar -xzf a.tgz -C out": "tar",
      "tar xzf a.tgz": "tar",
      "rsync -av --exclude=.git a b": "rsync",
      "scp -P 2222 -i key -o StrictHostKeyChecking=no a b:": "scp",
      "go test -run TestExec ./...": "go test",
      "sort -k2,2n -u a": "sort",
      "split -l 100 a": "split",
      "zip -r a.zip b": "zip",
      "npm run test -- --watch=false": "npm run test",
      "cargo test --workspace": "cargo test",
      "kubectl get pods -n x": "kubectl get",
    };
    expect(Object.fromEntries(Object.keys(honest).map((command) => [command, kind(command)]))).toEqual(honest);
  });

  test("nor one whose program runs another by what it is given to do, or keeps one for later", () => {
    expect(
      covered([
        ...["poetry run rm x", "pdm run rm x", "pipenv run rm x", "pixi run rm x", "conda run rm x", "bundle exec rm x", "mise exec -- rm x", "nix run nixpkgs#x", "composer exec rm"],
        ...["docker create a rm x", "docker service create a rm x", "podman unshare rm x", "kubectl debug node/a --image=b", "gh codespace ssh 'rm x'", "gh alias set a '!rm x'"],
        ...["git config core.fsmonitor 'rm x'", "npm config set script-shell /tmp/x", "npm set script-shell /tmp/x", "pnpm config set script-shell /tmp/x", "yarn config set a b", "gh config set pager 'rm x'"],
        ...["psql -c '\\! rm x'", "sqlite3 a.db '.shell rm x'", "mysql -e 'system rm x'", "sed '1e rm x' a", "vim -c ':!rm x' a", "crontab a", "tmux new -d 'rm x'", "npx cross-env A=1 rm x", "nix-shell --run 'rm x'"],
      ]),
    ).toEqual([]);
    expect(["poetry install", "bundle install --quiet", "nix build .", "composer install", "npm config get registry", "pnpm config get registry"].map(kind)).toEqual(["poetry install", "bundle install", "nix build", "composer install", "npm config get", "pnpm config"]);
  });
});

describe("what is done is the kind", () => {
  test("a look covers no change of the same name", () => {
    expect(covered(["git branch -D main", "git branch -rd origin/x", "git branch --del x", "git branch -M x", "git tag -d v1", "git tag -f v1", "git clean -fdx", "git clean --force", "git reset --hard", "git diff --output=/tmp/x", "git log --output /tmp/x", "go env -w CC=/tmp/x"])).toEqual([]);
    expect(["git branch -avv", "git branch --merged main", "git branch -m old new", "git tag -am v1", "git clean -n", "git reset HEAD", "git diff --stat", "go env GOPATH"].map(kind)).toEqual(["git branch", "git branch", null, "git tag", "git clean", "git reset", "git diff", "go env"]);
    expect(["npm pkg get version", "npm pkg set version=2", "terraform plan", "terraform apply", "helm list", "helm upgrade a b", "pip3 list", "pip3 install a", "service nginx status", "service nginx stop"].map(kind)).toEqual([
      ...["npm pkg get", "npm pkg set", "terraform plan", "terraform apply", "helm list", "helm upgrade", "pip3 list", "pip3 install", "service nginx status", "service nginx stop"],
    ]);
  });

  test("every target and every word of a cloud's command is in it, and a workflow has its name", () => {
    expect(["make test", "make test deploy", "make -j4 test", "make test -j4 deploy", "make test SHELL=/tmp/x", "just deploy prod", "mvn test deploy", "aws s3 ls", "aws s3 rm s3://a/b --recursive", "aws ec2 --region x terminate-instances"].map(kind)).toEqual([
      ...["make test", "make test deploy", null, "make test deploy", "make test SHELL=/tmp/x", "just deploy prod", "mvn test deploy", "aws s3 ls", "aws s3 rm s3://a/b", "aws ec2 x terminate-instances"],
    ]);
    expect(["gh workflow run ci.yml --ref a", "gh workflow run deploy.yml", "gh workflow run", "gh workflow list", "gh run view 1", "go tool cover -html=a", "go tool"].map(kind)).toEqual(["gh workflow run ci.yml", "gh workflow run deploy.yml", null, null, "gh run view", "go tool cover", null]);
  });

  test("two programs of one name are two, by the path they are run with; the system's own go by their name", () => {
    expect(["./a/tidy.sh --all", "./b/tidy.sh", "/usr/bin/rm x", "/bin/rm x", "/usr/local/bin/rm x", "./rm x", "/tmp/x/git push"].map(kind)).toEqual(["./a/tidy.sh", "./b/tidy.sh", "rm", "rm", "rm", "./rm", "/tmp/x/git push"]);
  });
});
