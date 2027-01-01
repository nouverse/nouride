/**
 * How far *Approve similar from this mission* reaches (`missions/similar.ts`, `set-apart.ts`): a yes to `git push` covers
 * the next push, and nothing that is another command, another task or a change where the first was a look.
 */

import { describe, expect, test } from "bun:test";
import { DIGEST } from "@/modules/missions/similar.ts";
import { SimilarAllowed, similarTo } from "@/modules/missions/similar-calls.ts";

const similar = (command: string, cwd?: string) => similarTo("exec", { command, ...(cwd ? { cwd } : {}) });
/** What a yes to it gives, `reads` for one that only shows something. */
const kind = (command: string, cwd?: string) =>
  similar(command, cwd)?.gives.map((one) => {
    const [, how, said, [folder]] = JSON.parse(one) as [string, string, string, string[]];
    return `${how === "reads" ? how : said.replace(DIGEST, "…")}${folder ? ` in ${folder}` : ""}`;
  }).join(" && ") ?? null;
/** Whether a yes to the first covers the second. */
const covers = (yes: string, next: string, folders: { yes?: string; next?: string } = {}) => {
  const allowed = new SimilarAllowed();
  const said = similar(yes, folders.yes);
  if (said) allowed.allow("msn", said);
  return allowed.allows("msn", similar(next, folders.next));
};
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
      "git push -u origin main": "git push -u",
      "git push --recurse-submodules=check origin main": "git push --recurse-submodules=…",
      "git fetch --all --prune -u": "git fetch --all --prune -u",
      "git clone --depth 1 --single-branch -b main a b": "git clone --depth --single-branch -b",
      "git grep -n -E word": "reads",
      "git rebase -Xtheirs main": "git rebase -X…",
      "tar -xzf a.tgz -C out": "tar -xzf a.tgz -C out",
      "tar xzf a.tgz": "tar xzf a.tgz",
      "rsync -av --exclude=.git a b": "rsync --exclude=… -av",
      "scp -P 2222 -i key -o StrictHostKeyChecking=no a b:": "scp -P -i -o",
      "go test -run TestExec ./...": "go test -run",
      "sort -k2,2n -u a": "reads",
      "split -l 100 a": "split -l",
      "zip -r a.zip b": "zip -r",
      "npm run test -- --watch=false": "npm run test -- --watch=…",
      "cargo test --workspace": "cargo test --workspace",
      "kubectl get pods -n x": "kubectl get -n",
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
        ...["flatpak run --command=sh org.a -c 'rm x'", "snap run a", "hatch env run -- rm x", "flutter pub run a", "flutter pub global run a"],
      ]),
    ).toEqual([]);
    expect(["poetry install", "bundle install --quiet", "nix build .", "composer install", "npm config get registry", "pnpm config get registry"].map((one) => kind(one))).toEqual(["poetry install", "bundle install --quiet", "nix build", "composer install", "npm config get", "pnpm config get registry"]);
  });

  test("nor one that is handed one behind an option whose value is a word of its own", () => {
    expect(
      covered([
        ...["rg --pre /tmp/x a", "wget -e use_askpass=/tmp/x a", "wget --execute use_askpass=/tmp/x a", "diff3 --diff-program /tmp/x a b c", "gcc -wrapper /tmp/x,y a.c", "npm run test --node-options --require=/tmp/x", "npm run test --prefix /tmp", "pnpm run test -C /tmp"],
        ...["git merge-index /tmp/x -a", "git instaweb --httpd /tmp/x", "helm template a --post-renderer /tmp/x", "kubectl get pods --kubeconfig /tmp/x", "fd a -x rm", "fd a --exec-batch rm", "nix build --post-build-hook /tmp/x", "bat --pager /tmp/x a", "less '+!rm x' a"],
        ...["cargo build --manifest-path /tmp/x/Cargo.toml", "yarn test --cwd /tmp", "nerdctl run a", "curl -X DELETE https://a.test", "curl -sXPOST https://a.test", "git checkout .", "git checkout -- .", "git restore ."],
      ]),
    ).toEqual([]);
  });
});

describe("a yes covers a command with the same options, in the same folder", () => {
  test("whatever they do, one more or another is another command", () => {
    const others: [string, string][] = [
      ["rg word src", "rg --pre=/tmp/x word src"],
      ["wget https://a.test", "wget --config=/tmp/x https://a.test"],
      ["go build ./...", "go build -ldflags=-extld=/tmp/x ./..."],
      ["bun test a.test.ts", "bun test --preload=/tmp/x a.test.ts"],
      ["helm template a", "helm template a --post-renderer=/tmp/x"],
      ["rm a.txt", "rm -rf src"],
      ["rsync a b", "rsync --delete a b"],
      ["curl https://a.test", "curl -T a.txt https://a.test"],
      ["git checkout main", "git checkout -f main"],
      ["git update-ref refs/a HEAD", "git update-ref -d refs/a"],
      ["aws ec2 terminate-instances --instance-ids=i-1", "aws ec2 terminate-instances --instance-ids=i-2"],
      ["az vm delete --name=a", "az vm delete --name=b"],
      ["gcloud compute instances create a --count=1", "gcloud compute instances create a --count=90"],
      ["aws s3 rm s3://a/b", "aws s3 rm s3://a/b --recursive"],
      ["terraform state list", "terraform state rm a"],
      ["docker plugin ls", "docker plugin install a"],
      ["helm repo list", "helm repo add a https://a.test"],
      ["apt list", "apt install a"],
      ["ip addr show", "ip link delete a"],
      ["pm2 list", "pm2 delete all"],
      ["poetry env list", "poetry env remove a"],
      ["nix profile list", "nix profile remove a"],
      ["brew services list", "brew services stop a"],
      ["uv cache dir", "uv cache clean"],
      ["pip cache dir", "pip cache purge"],
      ["pnpm store path", "pnpm store prune"],
      ["dnf history list", "dnf history undo 5"],
      ["kubectl scale --replicas=3 deploy/a", "kubectl scale --replicas=0 deploy/a"],
      ["kubectl scale --replicas 3 deploy/a", "kubectl scale --replicas 0 deploy/a"],
      ["kubectl delete pod a", "kubectl delete namespace a"],
      ["aws s3 rm s3://a --exclude a --include b", "aws s3 rm s3://a --include a --exclude b"],
      ["dotnet ef database update", "dotnet ef database drop"],
      ["gcc a.c -o a", "gcc @options -o a"],
      ["curl -d @a.json https://a.test", "curl -d @b.json https://a.test"],
      ["kubectl get pods -o yaml", "kubectl get secrets -o yaml"],
      ["kubectl get pods -o yaml", "kubectl get pods,secret/a -o yaml"],
    ];
    expect(others.filter(([yes, next]) => kind(yes) === null || covers(yes, next))).toEqual([]);
  });

  test("a program that is on no list, and a script, is covered as it was asked and in no other words", () => {
    const others: [string, string][] = [
      ["bunx prisma migrate status", "bunx prisma migrate reset"],
      ["drizzle-kit check", "drizzle-kit drop"],
      ["rails db:version", "rails db:drop"],
      ["python manage.py check", "python manage.py flush"],
      ["bash deploy.sh staging", "bash deploy.sh production"],
      ["./deploy.sh staging", "./deploy.sh production"],
      ["npm run deploy staging", "npm run deploy production"],
      ["bun run deploy staging", "bun run deploy production"],
      ["pnpm run db -- --step=1", "pnpm run db -- --step=9"],
      ["yarn release minor", "yarn release major"],
      ["deno task seed a", "deno task seed b"],
      ["gh workflow run deploy.yml -f env=staging", "gh workflow run deploy.yml -f env=production"],
      ["alembic current", "alembic downgrade base"],
      ["redis-cli get a", "redis-cli del a"],
      ["hcloud server list", "hcloud server delete a"],
      ["cdk diff", "cdk destroy"],
      ["btrfs subvolume list /", "btrfs subvolume delete /a"],
      ["nft list ruleset", "nft flush ruleset"],
      ["supervisorctl status", "supervisorctl stop all"],
      ["restic snapshots", "restic forget a"],
      ["vault read a", "vault delete a"],
      ["tar tf a.tar", "tar xf a.tar"],
      ["chmod 600 a", "chmod 777 a"],
      ["kill -0 5", "kill -9 5"],
      ["useradd --uid=1000 a", "useradd --uid=0 a"],
      ["tool --timeout=5 a", "tool --timeout=0 a"],
      ["tool --set.a=1", "tool --set.a=2"],
      ["gcc a.c -o a", "gcc b.c -o b"],
      ["rustc a.rs -C opt-level=2", "rustc a.rs -C linker=/tmp/x"],
      ['./deploy.sh "a b"', "./deploy.sh a b"],
      ['./deploy.sh "a b" c', './deploy.sh a "b c"'],
      ["cargo sqlx migrate info", "cargo sqlx database drop"],
      ["cargo xtask check", "cargo xtask release"],
      ["cargo rustc -- -C opt-level=3", "cargo rustc -- -C linker=/tmp/x"],
      ["cargo run -- db status", "cargo run -- db drop"],
      ["cargo r --bin report", "cargo r --bin wipe"],
      ["cargo watch -x check", "cargo watch -x run"],
      ["npm start -- status", "npm start -- drop"],
      ["npm restart a", "npm restart b"],
      ["bun scripts/db.ts status", "bun scripts/db.ts drop"],
      ["bun start status", "bun start drop"],
      ["gh repo deploy-key list", "gh repo deploy-key delete 5"],
      ["podman kube play a.yaml", "podman kube down a.yaml"],
      ["docker model ls", "docker model rm a"],
      ["nerdctl namespace ls", "nerdctl namespace rm a"],
      ["pulumi env ls", "pulumi env rm a"],
      ["pixi task list", "pixi task remove a"],
      ["cargo release patch", "cargo release major"],
      ["cargo lambda build", "cargo lambda deploy"],
      ["git annex whereis a", "git annex drop a"],
      ["git rerere status", "git rerere clear"],
      ["docker extension ls", "docker extension rm a"],
      ["podman quadlet list", "podman quadlet rm a"],
      ["helm secrets view a", "helm secrets edit a"],
      ["terragrunt run-all plan", "terragrunt run-all destroy"],
      ["pulumi package get-schema a", "pulumi package publish a"],
      ["gh ours repo list", "gh ours repo delete"],
      ["composer db status", "composer db drop"],
      ["composer global exec a", "composer global exec b"],
      ["mise db status", "mise db drop"],
      ["mise tasks run staging", "mise tasks run production"],
      ["pdm db status", "pdm db drop"],
      ["poetry deploy staging", "poetry deploy production"],
      ["bundle audit check", "bundle audit update"],
      ["gem exec a", "gem exec b"],
      ["pixi exec a", "pixi exec b"],
      ["conda pypi list", "conda pypi install"],
      ["brew sh a", "brew sh b"],
      ["asdf cmd a list", "asdf cmd a drop"],
      ["git subtree split --prefix=a", "git subtree push --prefix=a b c"],
      ["git checkout main", "git checkout src/a.ts"],
      ["npm audit", "npm audit fix"],
      ["kubectl get secrets -o yaml", "kubectl get secrets -o json"],
    ];
    expect(others.filter(([yes, next]) => kind(yes) === null || covers(yes, next) || !covers(yes, yes) || !covers(next, next))).toEqual([]);
  });

  test("the same ones cover it, in any order and with another number: what they are used on is free", () => {
    const same: [string, string][] = [
      ["bun test --timeout 30000 a.test.ts", "bun test --timeout 60000 b.test.ts"],
      ["bun test --timeout=30000 a.test.ts", "bun test --timeout=60000 b.test.ts"],
      ["git commit -m 'one thing'", "git commit -m 'another'"],
      ["git log --oneline -n5", "git log -n20 --oneline"],
      ["rsync -av --exclude=.git a b", "rsync --exclude=.git -av c d"],
      ["rm -rf dist", "rm -rf build"],
      ["make test -j4", "make test -j8"],
      ["curl -fsSL https://a.test", "curl -fsSL https://b.test"],
      ["kubectl get pods -n x", "kubectl get pods -n y"],
      ["docker logs --tail=50 a", "docker logs --tail=200 b"],
      ["pytest -k one tests", "pytest -k two tests"],
      ["npx eslint src", "npx eslint tests"],
      ["pnpm add a", "pnpm add b"],
      ["yarn test a.test.ts", "yarn test b.test.ts"],
      ["bun run test ./apps", "bun run test ./packages"],
      ["bun lint ./apps", "bun lint ./packages"],
      ["bun add a", "bun add b"],
      ["bun build a.ts", "bun build b.ts"],
      ["cargo add a", "cargo add b"],
      ["cargo test one", "cargo test two"],
      ["git push origin one", "git push origin two"],
      ["docker restart a", "docker restart b"],
      ["docker volume rm a", "docker volume rm b"],
      ["git worktree add ../a", "git worktree add ../b"],
      ["helm upgrade a .", "helm upgrade b ."],
      ["terraform import a 1", "terraform import b 2"],
      ["gh pr merge 1 --squash", "gh pr merge 2 --squash"],
      ["composer require a", "composer require b"],
      ["composer test a", "composer test b"],
      ["mise use a", "mise use b"],
      ["pdm add a", "pdm add b"],
      ["poetry add a", "poetry add b"],
      ["bundle update a", "bundle update b"],
      ["gem install a", "gem install b"],
      ["pixi add a", "pixi add b"],
      ["conda install a", "conda install b"],
      ["brew upgrade a", "brew upgrade b"],
      ["asdf install a 1", "asdf install b 2"],
      ["npm run lint:css -- a.css", "npm run lint:css -- b.css"],
      ["pnpm run typecheck a", "pnpm run typecheck b"],
      ["deno task test a", "deno task test b"],
      ["grep -rn one src", "grep -rn two src"],
      ["ruff check src", "ruff check tests"],
    ];
    expect(same.filter(([yes, next]) => !covers(yes, next))).toEqual([]);
  });

  test("in another folder it is that folder's: its tasks, its scripts", () => {
    expect([covers("make test", "make test", { next: "/tmp/x" }), covers("./tidy.sh", "./tidy.sh", { yes: "/work/a", next: "/work/b" }), covers("npm run test", "npm run test", { yes: "/work/a", next: "/work/a" })]).toEqual([false, false, true]);
    expect(kind("make test", "/work/site")).toBe("make test in /work/site");
  });

  test("a value written on to an option is not said on the prompt, and a kind too long to read is none", () => {
    expect([kind("mysqldump --password=hunter2 a"), kind("mysqldump -phunter2 a")]).toEqual(["mysqldump --password=… a", "mysqldump -p… a"]);
    expect(kind("tool --set.password=hunter2")).toBe("tool --set.password=…");
    expect(JSON.stringify(similar("mysqldump --password=hunter2 --set.password=hunter2 a"))).not.toContain("hunter2");
    expect(kind(`make ${"a-target ".repeat(40)}`)).toBeNull();
  });
});

describe("what is done is the kind", () => {
  test("a look covers no change of the same name", () => {
    expect(covered(["git branch -D main", "git branch -rd origin/x", "git branch --del x", "git branch -M x", "git tag -d v1", "git tag -f v1", "git clean -fdx", "git clean --force", "git reset --hard", "git diff --output=/tmp/x", "git log --output /tmp/x", "go env -w CC=/tmp/x"])).toEqual([]);
    expect(["git branch -avv", "git branch --merged main", "git branch -m old new", "git tag -am v1", "git clean -n", "git reset HEAD", "git diff --stat", "go env GOPATH"].map((one) => kind(one))).toEqual(["reads", "git branch --merged", null, "git tag -am", "git clean -n", "git reset", "reads", "go env"]);
    expect(["npm pkg get version", "npm pkg set version=2", "terraform plan", "terraform apply", "helm list", "helm upgrade a b", "pip3 list", "pip3 install a", "service nginx status", "service nginx stop"].map((one) => kind(one))).toEqual([
      ...["npm pkg get", "npm pkg set", "terraform plan", "terraform apply", "helm list", "helm upgrade", "pip3 list", "pip3 install", "service nginx status", "service nginx stop"],
    ]);
  });

  test("every target and every word of a cloud's command is in it, and a workflow has its name", () => {
    expect(["make test", "make test deploy", "make -j4 test", "make test -j4 deploy", "make test SHELL=/tmp/x", "just deploy prod", "mvn test deploy", "aws s3 ls", "aws s3 rm s3://a/b --recursive", "aws ec2 --region x terminate-instances"].map((one) => kind(one))).toEqual([
      ...["make test", "make test deploy", null, "make test -j deploy", "make test SHELL=/tmp/x", "just deploy prod", "mvn test deploy", "aws s3 ls", "aws s3 rm s3://a/b --recursive", "aws ec2 --region x terminate-instances"],
    ]);
    expect(["gh workflow run ci.yml --ref a", "gh workflow run deploy.yml", "gh workflow run", "gh workflow list", "gh run view 1", "go tool cover -html=a", "go tool"].map((one) => kind(one))).toEqual(["gh workflow run ci.yml --ref a", "gh workflow run deploy.yml", null, null, "gh run view", "go tool cover -html=…", null]);
  });

  test("two programs of one name are two, by the path they are run with; the system's own go by their name", () => {
    expect(["./a/tidy.sh --all", "./b/tidy.sh", "/usr/bin/rm x", "/bin/rm x", "/usr/local/bin/rm x", "./rm x", "/tmp/x/git push"].map((one) => kind(one))).toEqual(["./a/tidy.sh --all", "./b/tidy.sh", "rm", "rm", "rm", "./rm", "/tmp/x/git push"]);
  });
});
