# Contributing to Nouride

This guide covers what you need to work on the codebase. A coding agent starts at `AGENTS.md` in the
repository root: the rules the checks enforce, how a change is proven, and where the detail lives — the
contributing skill under `.agents/skills/`, with invariants, task-specific references, and a catalog of past
mistakes, and the testing skill beside it.

---

## Before your first pull request

Nouride is source-available under the Functional Source License (`LICENSE`), and Nouverse sells editions of it:
Pro, a hosted service and Enterprise. So a pull request is merged only once its author has agreed to the
[Contributor Licence Agreement](./CLA.md). You keep the copyright in your work; Nouverse may use it in every edition,
and under other licence terms later.

You agree once, by commenting on your first pull request:

> I have read the CLA Document and I hereby sign the CLA

If you contribute as part of your job, check with your employer first: section 5 of the agreement asks you to. To
agree for a company or organization, contact Nouverse through https://nouverse.com before you start.

Two checks run on a pull request, and both show on its page:

- **`checks`**: the lint and the whole test suite on what you propose, on GitHub's own runners: the lint on one, the
  suite's files in four parts on four more, and `checks` once all of them passed. A few minutes. On your first pull
  request it starts once a maintainer has allowed the run, which is GitHub's rule for a
  first contribution to a repository.
- **`cla`**: waiting until you have commented the sentence above, then agreed. Agreed once, it is agreed on every
  pull request after.

Run `bun run verify` first where you can: it is the same lint and suite. Where you cannot, say so in the pull request,
and `checks` is the answer.

---

## Prerequisites

- **Bun 1.5.0** — runtime, package manager, test runner: `.bun-version`, which CI, the images and
  the types all read
- **Docker + Compose** — for containerized dev (`run-dev.sh`), optional for native

```bash
git clone https://github.com/nouverse/nouride.git
cd nouride
bun install
```

That is all a contribution needs. `content/`, the built-in skills and agent packs (MIT), is a folder of this
repository: every build ships it and the tests read it.

### The two folders under `internals/`

They are git submodules, and a plain clone leaves both empty. The free edition builds, runs and passes its tests that
way: the checks of every push and of every pull request run on a clone without them.

| Folder | Repository | Who can clone it | What it adds |
|---|---|---|---|
| `internals/nougate` | `nouverse/nougate` | anyone | Nougate, the LLM gateway, compiled into a build so it can run inside the daemon. Without it the daemon has no gateway of its own and reaches a model through any provider you configure. To get it: `git submodule update --init internals/nougate` |
| `internals/pro` | `nouverse/nouride-pro` | the maintainers | The Pro plugins (multi-user accounts, sign-in with Nouverse, the Box appliance) and the build of the Pro editions |

Leave `--recurse-submodules` off the clone. With it, git asks for a GitHub sign-in for `nouride-pro` and ends with an
error. The checkout itself is whole and works.

What a clone without `internals/pro` does differently:

- The tests of the Pro plugins are reported as skipped, not passed.
- A config that names a Pro feature, an OAuth issuer for one, is refused when the daemon starts.
- `lint:public` says the private values are "not checked here". That is expected: the maintainers' run checks them.
- The maintainers' skills under `.agents/skills/` are links to files that are not there. The public ones
  (`nouride-contributing`, `nouride-testing`, `react-tailwind-daisyui`) are whole.

The layout and the reasons for it: `ARCHITECTURE.md` §2.

---

## Running

```bash
./run-dev.sh              # dev container: engine + dashboard, both watching
./run-dev.sh native       # same thing on the host, no Docker
bun run dev               # engine only, bun --watch
bun run dev:dashboard     # Vite on :18255, proxying /api and /health to the engine
```

| Surface | URL |
|---|---|
| Engine + API | `http://localhost:18254` |
| Dashboard | `http://localhost:18254/dashboard/` |
| Health | `http://localhost:18254/health` |

The daemon boots on built-in defaults with no config file. `run-dev.sh` creates
`.nouride/config.toml` from `config.example.toml` on first run as a convenience.

A daemon started from a checkout leaves your own HOME, npm and pip alone: the agents' toolchain
(`.nouride/bin`, the shared Python env) is set up only where HOME is the agents' own — a service unit or
the container image.

---

## Testing

```bash
bun run test                                    # everything (internals/nougate runs its own)
bun test ./packages/llm/                        # one package
bun test ./apps/engine/tests/pipeline/          # one directory
bun test ./apps/engine/ -t "silences"           # by name
```

> **The `./` prefix and trailing `/` matter.** Without them, `bun test` path filters
> can match the suite of the `internals/nougate` submodule, which is not ours to run.

### Key conventions

- **Prove the test catches the bug.** Break the fix → watch the test fail → restore.
- **Test the path the default config takes.** Streaming is on by default; a JSON
  double exercises nothing.
- **Inject, do not monkey-patch.** Use `HttpDeps`, `fetchImpl`, `SecretStore` env
  objects — tests never touch the network.
- **Isolate state.** `mkdtempSync` for directories, cleaned in `afterEach`.
- **Business logic takes a port, not a store.** A test of logic that reads no rows needs no database
  (`ARCHITECTURE.md` §3, rule 5).

---

## Linting & type-checking

```bash
bun run lint:check    # every lint below
bun run verify        # lint:check, then the whole test suite: run it before you push
bun run audit         # the packages in bun.lock against published advisories, critical only
```

`audit` is not part of `verify` or of a push's checks: an advisory against somebody else's package comes out on its own
day, and would turn a push red that did nothing wrong. It runs once a day (`.github/workflows/audit.yml`) and before a
release.

So does `bun run whatsapp:pairs` (`.github/workflows/whatsapp.yml`): the bridge's own connection on a folder with no
login, which WhatsApp answers with a QR to scan. It asks whether WhatsApp still accepts what the bridge says of itself,
which no test can: the day WhatsApp retired an app version, every install was refused within the hour. Exit 0 a QR was
offered, 1 none was, with why. `--as 2.3000.1043857760` makes every source name that retired version, which is how the
check is seen to fail. A push to a release branch runs it too, where the push changes the bridge or the check.

| Script | Holds |
|---|---|
| `lint:arch` | the import boundaries in [ARCHITECTURE.md §3](./ARCHITECTURE.md#3-dependency-rules) — notably that `Bun.*` appears only in `packages/runtime` |
| `lint:domains` | no engine domain (a folder of `apps/engine/src/modules/`) imports another but by a link recorded in `scripts/domain-links.ts`, today's as found and each new one with its reason |
| `lint:deps` | each workspace member's `package.json` against what its files import, both ways, and no cycle among them |
| `lint:sql` | that SQL is fast and safe: no injection, no table scan in a query plan, no read per item in a loop, none of SQLite's footguns (TD-015) |
| `lint:timers` | that no timer callback in the daemon can let an exception out — an uncaught one shuts the daemon down: each is `contained(log, "what failed", …)`, one `try … catch`, or a form that cannot throw |
| `lint:size` | no `any`, and no file past its code-line budget; each budget with one reason of at most 200 characters, and none for a file split on its seams |
| `lint:functions` | no named function past 150 lines of code but the ones recorded in `scripts/function-lengths.ts`, each at its length with its reason |
| `lint:markers` | no comment gains a release version, a date, an id of a private plan or review, or a person's name: each file's count is recorded in `scripts/comment-markers.json`, and may fall but not rise |
| `lint:skills` | `.claude/skills/` is a symlink to `.agents/skills/`, where the skills live: each one written there, or a link to the private one of its name |
| `lint:cli` | every command the CLI dispatches is in `nouride help`, and every flag there is read |
| `lint:deadcode` | no export, table or module that nothing reaches |
| `lint:pointers` | every path, file name, `file:symbol`, section, link and `nouride` verb in a comment, a doc or a skill leads somewhere; no line numbers; no doc comment stacked on another |
| `lint:public` | nothing private — real ids, the homelab's names and addresses, a home directory, a source map — in what would be published, and nothing there that points at a private document: a design note, a plan, the backlog, a skill of this repository's own |
| `lint:types` | `tsc` for every `tsconfig.json` under `apps/`, `packages/`, `scripts/` and the Pro tree, in a pool sized to the machine — except `apps/site`, whose pages are Astro's to typecheck |

---

## A stack trace from a release build

Release binaries and the Docker images' bundle are fully minified, identifiers included, and carry no source map. A
frame reads `at Rie (/$bunfs/root/nouride:41:6983)` from a binary and `at Rie (/app/nouride.bundle.js:41:6983)` from
a container: a position in the bundled code, not a file. Error names are kept, because every error class names itself
with a literal (`override name = "ConfigError"`; `error-names.test.ts` fails on one that does not), so the first line
of a trace still says `ConfigError: …`.

Every build writes a **private** source map for exactly the code it ships, to `dist/`:

- a binary's beside its tarball — `dist/nouride-linux-x64.map`, `dist/nouride-pro-linux-x64.map`, `dist/nouride.map`
  for a host build. It comes from a second compile with the same flags plus `--sourcemap=external`, and the build
  fails unless that binary's code is the shipped one's byte for byte;
- an image's bundle, `--bundle-only`, beside the bundle — `dist/nouride-image.map`, `dist/nouride-pro-image.map`, one
  per edition for every architecture. It comes from the same `bun build` as the bundle, which ships with only Bun's
  trailing `//# debugId=` line cut: byte for byte what a build without a map writes. Inside the image build the map
  leaves only through the Dockerfile's `source-map` stage; `release.yml` exports it, checks its hash against
  `/app/nouride.bundle.js` in the pushed image on each platform (`scripts/release/image-map-fits.sh`), and only then
  uploads it.

The checks are `scripts/build/source-map.ts`. Each map is stamped with the version, the edition, the target (`image`
for an image) and the SHA-256 of the code it maps. The release uploads the maps to the internal release only; a
tarball, an image or a published file that carries one fails the build, the release job or `lint:public`.

```bash
bun run symbolize --version 0.7.10 --edition pro --target linux-x64 crash.txt   # or pipe a journal excerpt in
docker logs nouride 2>&1 | bun run symbolize --version 0.7.10 --edition basic --target image
```

It prints each frame as `file:line:col  in <function>` with the source line, using only a map stamped for that
exact build: `dist/`, then `.cache/symbolize/<version>/`, then `gh release download` from the internal release.
`--offline` skips the download, `--map <file>` names one. When no map fits, it says so and resolves nothing; a
binary's frame is never read with an image's map, nor the other way round.

Builds are reproducible from any directory. Bun writes a CommonJS dependency's `__dirname` into the bundle as its
absolute path, and three do (`@discordjs/ws`, `pino`, `thread-stream`), so until 0.7.11 every artefact named the
checkout it was built in and a build elsewhere was different code. The build now defines `__dirname` and
`__filename` to a path that names no machine (`scripts/build/build-path.ts`), and fails an artefact that still names
its checkout. The same commit built with the Bun in `.bun-version` and a frozen install is the release's code, and its
map is the release's map, wherever it is built; for a release before 0.7.11, only at the path it was built at (the
Dockerfile's `/app` for an image, CI's checkout for a binary).

**How long the maps are kept.** Each tag puts about 400 MB of them on the internal release. A release keeps its maps
while it is one of the ten newest, or came out less than thirty days ago, or is named with `--keep` — a version the
Nouride Boxes page's Fleet still shows on a Box, or one a pod still pins. The rest lose their `.map` assets, and only
those: `scripts/release/prune-maps.ts` lists what would go and why the rest stays, and deletes only with `--apply`.
The release workflow never prunes on its own, because what is still installed is known only from Fleet. A map pruned
from 0.7.11 on can be built again from its tag, as above.

---

## What CI runs

A push to `main` or a release branch runs the lint and the contract tests (`bun run test:contracts`): a few minutes.
The whole suite is not run on a push. It runs on your machine before you push (`bun run verify`), and in CI on Linux
as a pull request's own check, a release's pull request included; a maintainer can also ask for it on any branch's
commit (`gh workflow run ci.yml --ref <branch>`). So a change that passes locally and breaks a test only Linux runs
is found at the pull request, not at the push: say in your change when it touches process groups, `prlimit`, `/proc`
or the pty.

**The same files are tested once.** A release's suite ran three times on files that had not changed: asked for on
the branch, as its pull request's check, and again on the merge commit, the Pro half twice among them. An hour of
every release was that waiting. Now what passed is read by the files a commit holds, not by the commit alone: a pull
request's merge commit holds what its branch held where `main` had nothing the branch lacked, so neither `main` nor
the tag runs again what the pull request's check passed (`ci.yml`'s `passed`, `release.yml`'s "Did CI already pass",
`publish.ts`'s `sameFiles`). Where the merge is other files, or a tag is put on a commit nothing ran on, the suite
runs before anything is built, as before. `tests/contracts/ci-passed.test.ts` runs both steps over a stand-in for
`gh`.

**A change of the site or the documentation alone runs less.** A pull request whose every file is under `apps/site` or
`docs`, a document at the root, or one of the site's own contract tests is held to the lint, the site's build and the
tests that read those files (`bun run test:site`), in `pr.yml`'s `site`, not to the whole suite: it took eight minutes
to say a link was right. `scripts/site-half.ts` decides it, and picks the tests from their code. One other file among
them, or a list that cannot be read, is the whole suite. `checks` is skipped on such a pull request, so a release never
takes it for the suite having passed; a release's own pull request always runs all of it.

**The suite runs in parts.** One file after another on one machine it was a quarter of an hour. In CI its files go
in four parts, a machine each (`bun run test --shard=<i>/4`, in `pr.yml` and `ci.yml`), beside the lint on a fifth;
one job, `checks` on a pull request and `verify` when the suite is asked for, is the name for all of it having
passed, and is what a release reads. Each part is the suite as it always ran, on a quarter of the files, so a test
meets nothing there it did not meet before. Where there is one machine, `bun run test:parts <parts>` runs that many
parts side by side and prints each one's output whole (`scripts/test-parts.ts`): a laptop with eight cores runs four
in about five minutes. Take fewer parts than the machine has cores: with every core busy a test that measures time
fails. `bun test --parallel` is not used: on a hosted runner
one of its workers never answered after a test's stream failed, and the run waited on it until the job's limit.

**The Pro half is the tests that read the private trees, not the suite a second time.** The Pro checks
(`verify-private`, run in the private repository) ran the whole suite with the submodules checked out: every test of
this repository again, one machine, three parts side by side. A test that reads nothing under `internals/` met the
same files there as in the pull request's own check and could fail only for the machine, which it did: a release
waited two hours on reds no change had caused. From source nothing under `internals/` is reached by a package's name
(the plugins resolve only in a Pro build), so a test meets the private trees by a path, and the path names
`internals`. `scripts/pro-half.ts` picks the test files whose code names it, or that import a file whose code does,
and `bun run test:pro` runs those beside the Pro tree's own tests, in parts on a machine each. What the tests do was
held against it once, every test file run alone with its file accesses traced: the ones that touched a private tree
are listed in `tests/contracts/pro-half.test.ts`, and each must stay picked. A test that reads a private tree some
other way than by a path in its code or its imports' is a test the Pro half would miss: give it the path.

**A failed test is named where a person looks.** `bun run test`, `bun run test:contracts` and `bun run test:pro` run
bun through `scripts/test-run.ts`, which passes bun's output on as it comes and, at the end of a run that failed,
names each failed test again with its file and the error bun gave, its `Expected` and `Received` among it. On a
GitHub run each is one annotation, titled with the test's name, where bun's own is titled with the error.

**A red part is run again alone.** `gh run rerun <run> --failed` runs the jobs that failed and the one job that is
the name for all of them, in `pr.yml`, `ci.yml` and the Pro checks alike. For the Pro half that run is `ci.yml`'s
`verify-private`: run again, it finds the commit's run of the Pro checks and has its failed jobs run again, not
every job, and a run that passed is taken as it is.

**Quarantine is for a test that fails now and then for a reason that is not the code.** Listed in
`scripts/test-quarantine.ts` with its file, its whole name, why (what was seen, and the issue or backlog line that
follows it) and the day, it still runs everywhere and is still named when it fails, as a warning, but a run whose
only failed tests are listed passes. Nothing else is excused: a test not listed beside it, a run cut off, an error
outside any test all fail the run as before. An entry holds for thirty days from its date and then counts again;
keeping it means a commit that moves the date. The fix removes the entry. A list that names no such test, or says
nothing of why, stops every run before it starts. First find out why it fails: a count of something the whole
process shares, a bound on the clock, a stand-in that answers other than the real thing does. Those are fixed, not
listed.

Each file runs in a global scope of its own (`bun test --isolate`, in `bun run test` and `bun run test:contracts`).
A file that sets a DOM's globals and leaves them was harmless only by the order of the files after it, and a part of
the suite has other neighbours than the whole: without it a part failed that the whole run passed. Write a test as
if its file ran alone, first or last: it does.

And a file leaves `globalThis` as it found it, since a folder run by hand (`bun test ./apps/engine/tests/<area>/`)
is one scope for all its files. What every `bun test` loads first checks it as each file ends
(`apps/engine/tests/globals-kept.ts`, in `bunfig.toml`): a name set and not taken back, one changed and not put
back, or one that was there and is gone fails the file, by name. Put back what was there and remove only what was
not: Bun has a `navigator`, an `Event`, a `CustomEvent` and a `fetch` of its own, and a harness that deleted
whatever it had set took them from every file after it. In the dashboard's tests `borrowed-globals.ts` does both
(`useBorrowedGlobals()` at a file's top, then `borrow(dom, GLOBALS)`). What a library keeps on `globalThis` for
itself is let through, by the two underscores its name starts with or by name in that file.

The classes of the dashboard's DOM are held the same way (`apps/dashboard/tests/dom-classes-kept.ts`): happy-dom has
one `Element` for every window of a process, so where a test says an element stands is said of every page after it.
`onClass(prototype, stubs)` puts it there for one test, and what it answers takes it off again.

## Where CI runs: one switch

Every job of every workflow — CI, the images, the site, the release and its signing — runs on GitHub's runners
(`ubuntu-24.04`) unless the repository variable `CI_RUNNER` names another, and that one line moves them all:

```bash
gh variable set CI_RUNNER --body '["self-hosted", "build-runner"]'   # the self-hosted build runner
gh variable delete CI_RUNNER                                          # back to GitHub's runners
```

Nouride's own work has no pull requests (the owner, 2026-10-29): it is committed to the release branch and pushed,
and `main` is fast-forwarded to it when the release is tagged. Somebody else's pull request starts two workflows of
its own (2026-11-13), and they are the two the switch does not move: `pr.yml`, the lint and the whole suite on the code
proposed (less for the site alone, above), and `cla.yml`, the status that says whether its author has agreed to the Contributor Licence Agreement. Both
name GitHub's runner outright, because the variable can name the machine that builds and signs releases and a fork's
code must not run there. `pr.yml` is given a token that reads and no secret; `cla.yml` writes one status and checks
nothing of the pull request out. `tests/contracts/pull-request-workflows.test.ts` holds each of those lines, and
`workflow-pins.test.ts` keeps every other workflow without the trigger.

The self-hosted runner keeps its working copy between jobs, so every job starts by clearing the submodules a job
before it left checked out — on GitHub's fresh runners that step has nothing to do. On the self-hosted runner, the
release is signed on a machine that also builds: the trade the switch makes, and the reason GitHub's runners are the
default. The variable was set from 2026-10-18, when GitHub's runners would not start for billing, and is unset again
now that the repository is public (2026-11-06).

---

## Cutting a release

The whole procedure — the checks, the end-to-end run on the maintainers' box, the rollout to Boxes — is in the
maintainers' private release runbook; the order, for anyone, is in `.agents/skills/nouride-contributing/references/repos-and-releases.md`.
Once the version is set, `bun run scripts/release/license-copy.ts` writes the License page's copy of the two editions
and of what a NOU costs from the Nouverse Vault, which `publish.ts` refuses a release without (0.8.73).
In short, since 0.8.36: the release branch goes to `main` by a pull request, merged with a merge commit (never a
squash: every commit a note cites stays in `main`), the branch is deleted, and the tag goes on the merge commit. The
pull request's own check is the whole suite; the Pro half of it is asked for beside it, and neither runs a second
time on the merge commit where it holds the files the branch held. `bun run scripts/release/publish.ts vX.Y.Z` runs
that order from the release branch (`--dry-run` says what it would run): it opens the pull request or takes the one
open, asks for the Pro half, waits for both, merges, deletes the branch, then moves the refs below and pushes the
tag. Where `main` had a commit the branch lacked, the merge is other files, and it asks for `ci.yml` on the merge and
waits for it to end green first. A red check stops it with nothing merged: a new commit on the branch and the same
command again. A release whose pull request was merged before, and left for its tag, is the same command run on
`main`: it goes on from there. After the merge, two
refs move, each only forward, and these are the lines to finish by hand when it stopped there:

```bash
git switch main && git pull --ff-only                                                    # main as the merge left it
git -C internals/pro push origin "$(git rev-parse main:internals/pro)":refs/heads/main   # the Pro repository's main, to the pin
git tag vX.Y.Z && git push origin vX.Y.Z                                                 # on the merge commit: starts release.yml
```

The first line is the Pro submodule's `main` following the pin the tag carries, as this repository's `main` follows
the release; a push that is not a fast-forward is refused, so it cannot move `main` anywhere else. A published tag is
never moved: its binaries are signed against its commit.

After the run, the maps of releases nothing runs any more (above):

```bash
bun run scripts/release/prune-maps.ts                    # what would go — check Fleet for a version still on a Box
bun run scripts/release/prune-maps.ts --keep vA.B.C --apply
```

---

## Project layout

```
apps/
  engine/       the daemon — boot, pipeline, tools, memory, web surface
  dashboard/    React 19 + Vite + TanStack + daisyUI SPA
  site/         the public website and the manual

packages/
  shared/       types, envelope, logger, errors — imports nothing
  runtime/      the only Bun.* in the codebase (TD-001)
  secrets/      named credentials: env-first, store-second
  llm/          OpenAI + Anthropic clients, SSE, token estimation
  queue/        keyed queue: ordered per key, parallel across keys
  persona/      agent pack loader, and the agent registry
  policy/       the exec decision: the fixed list, grants, approval levels
  mcp/          MCP client
  gateways/     Discord / Telegram / WhatsApp adapters
  update/       download, verify and swap a release
  system-packages/  `nouride pkg`, and the root service behind it
  wa-bridge/    the WhatsApp bridge (MIT)
  ui-graph/     the dashboard's graph canvas — browser code lives only in ui-*
  wire/         what the control API sends and takes, types only — the engine and the dashboard import it

internals/      two submodules: pro (the commercial plugins, private), nougate (the LLM gateway, public)
content/        what a human edits, not what runs — the built-in skills and agent packs, MIT
  agents/       example persona pack — config-as-code, copied by operators, never shipped
  skills/       skills that ship with the daemon — installed as `skills/` beside the binary
.nouride/        a local install (gitignored): config.toml, data/, agents/, memory/, workspace/
```

Package vs. engine: could a second tool in the Nouverse ecosystem use this without
importing the daemon? If yes → package. If no → engine.

---

## Documentation

| Document | Answers |
|---|---|
| **Start here** | |
| [README.md](./README.md) | what every document owns — read it before adding one |
| the private RFC index | what is open, and the proposals for it — the only home for either, and not in the public export |
| **Reference — living, keep correct** | |
| [SPEC.md](./SPEC.md) | what Nouride does — features, schemas, edge cases, and the roadmap's scope (§21) |
| [ARCHITECTURE.md](./ARCHITECTURE.md) | where code lives and what may import what |
| [TECH_DECISION.md](./TECH_DECISION.md) | why the stack was chosen (TD-nnn) |
| [CLI.md](./CLI.md) | the `nouride` CLI — operating the daemon |
| [DASHBOARD.md](./DASHBOARD.md) | the web dashboard — its structure, and the rules its UI has to keep |
| [DEPLOY.md](./DEPLOY.md) | putting it on a server — native binary or container — and upgrading it |
| [CONTRIBUTING.md](./CONTRIBUTING.md) | how to set up, test, and contribute |
| [SYSTEM_REQUIREMENTS.md](./SYSTEM_REQUIREMENTS.md) | what it costs to run, measured, and what to run it on ([id](./SYSTEM_REQUIREMENTS.id.md)) |
| [releases/](./releases/) | release notes, one per version |
| [content/agents/README.md](../content/agents/README.md) | how to define an agent |

These are living documents. If a change makes one of them wrong, update it in the
same commit.

[SYSTEM_REQUIREMENTS.md](./SYSTEM_REQUIREMENTS.md) is the one that goes wrong **silently**: it holds
measured figures, and nothing fails when a dependency or a new resident cache moves them. It carries
the commit it was measured at and the commands to reproduce it, so re-measure rather than adjust the
prose — and see its own "Keeping this current" section for what invalidates it.

---

## The invariants

These are not style preferences — each one corresponds to a bug that was written in
this repo. The full list with rationale is in the
contributing skill (private), but the short
version:

1. **`Bun.*`, `bun:*` and `node:*` only in `packages/runtime`** — portability discipline (TD-001)
2. **Never branch on a platform or provider id** — adapters own the difference
3. **Credentials are names, never values** — `api_key = "nougate"` names a secret
4. **Never invent a number; flag every estimate** — usage silence ≠ zero
5. **Unimplemented throws** — a capability that is not there says so, never a silent empty return
6. **Truncate in whole turns** — orphaned `tool_result` is a hard error
7. **Fail at load, not at first message** — validate config eagerly
8. **Errors shaped for their audience** — chat gets `toUserMessage()`, logs get everything
9. **Prove the test catches the bug** — and test the path that actually runs
10. **Inter-package imports follow each package's `package.json`** — `lint:deps`, both directions; between the engine's domains, only the links `lint:domains` records
11. **Import from the barrel, not the internals** — `@nouride/llm`, never `@nouride/llm/src/…`
12. **One file, one concern** — and no file grows past its budget (`lint:size`), no function past 150 lines of code (`lint:functions`)
13. **An export is a claim that something else needs it** — `lint:deadcode`
14. **The event stream is a contract** — within a major version a row only gains: `EVENT_CONTRACT`, its lock and `EVENTS_CHANGELOG.md` change together
15. **No timer callback lets an exception out** — `contained(…)` around the body; `lint:timers`
16. **Work nobody watches says what it did** — start, success and failure with its model, numbers and reason; a failure that repeats reaches `doctor`, `/health` and the dashboard; every model call records its `purpose` and `stop_reason` (`tests/contracts/usage-recorders.test.ts`)

---

## Git hygiene

- Commit only when asked.
- `.nouride/` is entirely gitignored — an install never appears in a diff. The tracked
  `content/agents/` is seed material, not a live install.
- Edit skills in `.agents/skills/`. `.claude/skills/` is a symlink to it, and `lint:skills`
  fails if it stops being one. A skill about the maintainers' own machines is private: it lives in the private
  submodule, and `.agents/skills/` holds a link to it of the same name.
- Never paste a real credential into a test fixture. Use obvious placeholders — `lint:public` fails on
  a real id or address in anything that would be published.

---

## License

The [Functional Source License 1.1, ALv2 Future License](../LICENSE), Nouverse Technologies: Nouride may be used, changed
and shared for any purpose but a competing product, and each version becomes Apache 2.0 two years after its release. The
WhatsApp bridge, `packages/wa-bridge`, and the built-in skills and agent templates, `content/`, are MIT. A pull request
is merged once its author has agreed to the [Contributor Licence Agreement](./CLA.md), as [above](#before-your-first-pull-request).
