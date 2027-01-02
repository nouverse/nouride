/**
 * One import stopped at its first file operation, then at its second, and so on to its last: a process of its own, run
 * by `import-other-disk.test.ts`, which reads the one line of JSON it prints.
 *
 * `once`: that one call fails, as a disk does that answers again; the import says it failed, and both disks hold what
 * they held, no file and no folder more or less. Where what failed costs nothing, it goes in, and then whole. `look`:
 * the same of each call that only looks at a disk, since what could not be looked at for a moment is not gone. `dead`:
 * every call from that one on fails, which leaves the disks as a power cut or a kill at that moment does, with nobody
 * left to put anything back: each file this install held is where it was, or in a folder that the note left behind
 * names. `torn`: a copy that says it went well and did not. `full`: no call fails, and the other disk says it has no
 * room, which it did have as the file was opened: refused once more, with nothing copied.
 *
 * The calls are wrapped before anything of Nouride is loaded: a name imported from `node:fs` is read once.
 */

const fs = require("node:fs") as typeof import("node:fs");
type Call = (...args: unknown[]) => unknown;
/** Every call the import changes a disk with, and every one it looks at a disk with. */
const WRITES = ["renameSync", "rmSync", "rmdirSync", "mkdirSync", "writeFileSync", "copyFileSync", "utimesSync", "chmodSync", "linkSync", "unlinkSync"] as const;
const LOOKS = ["lstatSync", "statSync", "readdirSync", "readlinkSync", "readFileSync", "openSync", "accessSync"] as const;

const how = process.argv[2] as "once" | "look" | "dead" | "torn" | "full";
const [here, there, file, first, step] = process.argv.slice(3) as [string, string, string, string, string];

if (how === "full") {
  const said = fs.statfsSync;
  fs.statfsSync = ((...args: Parameters<typeof said>) => ({ ...said(...args), bavail: 0 })) as typeof said;
}

/** Calls counted since the import began; `stopAt`: the one it stops at, null while nothing is to fail. */
let calls = 0;
let copied = 0;
let stopAt: number | null = null;
const whole = { copy: fs.copyFileSync, write: fs.writeFileSync, read: fs.readFileSync };
for (const name of how === "look" ? LOOKS : WRITES) {
  const real = fs[name] as unknown as Call;
  (fs as unknown as Record<string, Call>)[name] = (...args) => {
    if (name === "copyFileSync") copied += 1;
    if (stopAt !== null && (how !== "torn" || name === "copyFileSync")) {
      calls += 1;
      if (how === "torn" && calls === stopAt) {
        whole.copy(args[0] as string, args[1] as string);
        const bytes = whole.read(args[1] as string);
        bytes[bytes.length - 1]! ^= 1;
        whole.write(args[1] as string, bytes);
        return undefined;
      }
      if ((how === "once" || how === "look" || how === "dead") && (calls === stopAt || (how === "dead" && calls > stopAt))) throw Object.assign(new Error(`EIO: i/o error, ${name} ${String(args[0])} (stopped at ${calls})`), { code: "EIO" });
    }
    return real(...args);
  };
}

const { cpSync, existsSync, rmSync } = fs;
const { dirname, join } = await import("node:path");
const { importBegins, lastImportFailure, stagingOf } = await import("@/boot/staged-import.ts");
const { VERSION } = await import("@/commons/version.ts");
const { loadGlobalConfig } = await import("@/modules/config/global/index.ts");
const { applyImport, openImport } = await import("@/modules/transfer/import.ts");
const { close, everything, installOver, layoutOf, open, PASSPHRASE } = await import("./two-disks.ts");

const at = await installOver(here, there, "new", 18555);
const { config } = await loadGlobalConfig(at.root, { quiet: true });
const [mine, theirs] = [dirname(at.data), at.root];
const pristine = join(here, "pristine");
cpSync(mine, join(pristine, "here"), { recursive: true });
cpSync(theirs, join(pristine, "there"), { recursive: true });
close(at);
// Opened once, and unpacked again by a copy: its passphrase takes longer than all the rest of an import.
const opened = await openImport({ file, staging: stagingOf(at.data), passphrase: PASSPHRASE, version: VERSION });
if (!opened.ok) throw new Error(opened.error);
cpSync(opened.staging, join(pristine, "staging"), { recursive: true });

/** Not the install's: where a file was unpacked, which the next import empties, the note, and a folder a rename was tried with. */
const left = (path: string): boolean => path.startsWith("import-staging") || path === "import-failed.json" || path.includes(".nouride-try-");
const held = () => ({ here: everything(mine, left), there: everything(theirs, left) });
const before = held();
const filesOf = (...trees: Record<string, string>[]): string[] => trees.flatMap((tree) => Object.values(tree)).filter((hash) => hash !== "a folder");
const hashes = filesOf(before.here, before.there);
const places = [at.root, at.data, join(mine, "attachments"), join(mine, "knowledge")];

/** The files this install held that are neither where its parts belong nor in one of these folders. */
function lost(named: readonly string[], belong = places, stayed: readonly string[] = []): number {
  const found = new Set([...belong, ...named].filter((folder) => existsSync(folder)).flatMap((folder) => filesOf(everything(folder))));
  return hashes.filter((hash) => !found.has(hash) && !stayed.includes(hash)).length;
}

/** Both disks as they were made. */
function again(): void {
  open(at);
  for (const folder of [mine, theirs]) rmSync(folder, { recursive: true, force: true });
  cpSync(join(pristine, "here"), mine, { recursive: true });
  cpSync(join(pristine, "there"), theirs, { recursive: true });
  close(at);
}

/** What an import that went in has to show: each file of the other install in its place, and each of this one's kept. */
function inWhole(report: { kept: string; keptElsewhere?: string[] }): string[] {
  const has = (path: string, words: string): boolean => existsSync(path) && whole.read(path, "utf8").includes(words);
  const home = join(at.root, ".nouride");
  const came: [string, string][] = [
    [join(home, "people/first.toml"), "First of old"],
    [join(home, "agents/old-agent/SOUL.md"), "who old's agent is"],
    [join(home, "workspace/private/old-agent/work.md"), "what old's agent made"],
    [join(home, "workspace/shared/plan.md"), "the plan of old"],
    [join(at.memory, "today.md"), "what old remembers"],
    [join(at.memory, "people/old.md"), "whom old knows"],
    [join(mine, "attachments/photo.txt"), "a photo sent to old"],
    [join(mine, "knowledge/prices.md"), "prices of old"],
    [join(at.data, "uploads/scan.txt"), "scan of old"],
    // The other install's, and at this one's own places.
    [at.configPath, 'name = "old"'],
    [at.configPath, "port = 18555"],
  ];
  const missing = came.filter(([path, words]) => !has(path, words)).map(([path]) => `${path} did not come`);
  // Moved there, all but the secret store's key and what of the data folder no export brings.
  const gone = lost([report.kept, ...(report.keptElsewhere ?? [])], [at.data], [before.there[".nouride/encryption.key"]!]);
  return gone > 0 ? [...missing, `${gone} files of this install are in no folder the report names`] : missing;
}

const faults: string[] = [];
let runs = 0;
let went = false;
// Every `step`th from `first`, so that two processes share the work.
for (let n = Number(first); !went && runs < 2_000; n += Number(step)) {
  rmSync(opened.staging, { recursive: true, force: true });
  cpSync(join(pristine, "staging"), opened.staging, { recursive: true });
  const kept = join(mine, "before-import-2027-01-02T00-00-00");
  [calls, copied] = [0, 0];
  stopAt = n;
  const done = await applyImport({ opened, config, configPath: at.configPath, kept, store: { env: {}, layout: layoutOf(at) }, begins: (stage) => importBegins(at.data, stage, 1) });
  const reached = calls >= n;
  stopAt = null;
  runs += 1;
  const note = lastImportFailure(at.data)?.error ?? "";
  if (how === "full") {
    went = true;
    if (done.ok || !done.error.startsWith("There is not enough room on the disk that holds") || copied > 0) faults.push(`it did not ask for the room: ${JSON.stringify(done)}, ${copied} files copied`);
    if (JSON.stringify(held()) !== JSON.stringify(before)) faults.push("something was touched");
    continue;
  }
  // Past its last call: nothing failed.
  if (!reached) went = true;
  if (how === "dead" && reached) {
    const gone = lost(/is in (.*?)(?:: remove it)?\.$/.exec(note)?.[1]?.split(", ") ?? []);
    if (gone > 0) faults.push(`stopped at ${n}: ${gone} files are nowhere the note names (${note})`);
    again();
    continue;
  }
  if (done.ok) {
    if (how === "torn" && reached) faults.push(`a torn copy went in, at ${n}`);
    faults.push(...inWhole(done.report).map((fault) => `${reached ? `${n} failed` : "nothing failed"}, and ${fault}`));
    again();
    continue;
  }
  if (!reached) faults.push(`nothing failed and it did not go in: ${done.error}`);
  const now = held();
  const same = JSON.stringify(Object.entries(now.here).sort()) === JSON.stringify(Object.entries(before.here).sort()) && JSON.stringify(Object.entries(now.there).sort()) === JSON.stringify(Object.entries(before.there).sort());
  if (done.restored && same) continue;
  faults.push(`failed at ${n} (${done.error}), and it is not as it was: ${JSON.stringify(difference(before, now))}`);
  again();
}
open(at);
console.log(JSON.stringify({ runs, ended: went, faults }));

function difference(was: ReturnType<typeof held>, is: ReturnType<typeof held>): string[] {
  return (["here", "there"] as const).flatMap((disk) => [...new Set([...Object.keys(was[disk]), ...Object.keys(is[disk])])].filter((path) => was[disk][path] !== is[disk][path]).map((path) => `${disk}:${path}`));
}
