/**
 * The move of a chat (`boot/chat-moves.ts`) stopped at its first file operation, then at its second, and so on to its
 * last, each time taken up by a start at which nothing fails: a process of its own, run by `chat-moves.test.ts` with the
 * ways to stop it, which reads the one line of JSON it prints.
 *
 * `dead`: nothing after that operation is done, in a file or in the database, which leaves the install as a kill or a
 * power cut at that moment does. `once`: that operation alone fails, and the start goes on with the rest. `look`: the same
 * of each call that only looks at a disk, since what could not be looked at for a moment is not gone. After the next start
 * each has to hold what a move that nothing stopped holds, in every table and every file.
 *
 * The calls are wrapped before anything of Nouride is loaded: a name imported from `node:fs` is read once.
 */

const fs = require("node:fs") as typeof import("node:fs");
type Call = (...args: unknown[]) => unknown;
/** Every call the move changes a disk with, and every one it looks at a disk with. */
const WRITES = ["renameSync", "rmSync", "rmdirSync", "unlinkSync", "mkdirSync", "writeFileSync", "copyFileSync"] as const;
const LOOKS = ["lstatSync", "statSync", "readdirSync", "readlinkSync", "readFileSync", "openSync", "accessSync"] as const;
const WAYS = { dead: WRITES, once: WRITES, look: LOOKS } as const satisfies Record<string, readonly string[]>;

let calls = 0;
/** The operation it stops at, null while nothing is to fail; and whether it came to that. */
let stopAt: number | null = null;
let how: keyof typeof WAYS = "dead";
let stopped = false;
function stop(what: string): never {
  stopped = true;
  throw Object.assign(new Error(`EIO: i/o error, ${what} (stopped at ${stopAt})`), { code: "EIO" });
}
for (const name of [...WRITES, ...LOOKS]) {
  const real = fs[name] as unknown as Call;
  (fs as unknown as Record<string, Call>)[name] = (...args) => {
    if (stopAt !== null && (WAYS[how] as readonly string[]).includes(name)) {
      calls += 1;
      if (how === "dead" ? calls > stopAt : calls === stopAt) stop(name);
    }
    return real(...args);
  };
}
/** The database, which does nothing either once the process is dead. */
const mortal = <Db extends object>(db: Db): Db =>
  new Proxy(db, {
    get(target, name) {
      if (how === "dead" && stopAt !== null && calls >= stopAt) stop("the database");
      const value = Reflect.get(target, name, target) as unknown;
      return typeof value === "function" ? value.bind(target) : value;
    },
  });

// Nothing here is read after a power cut, so nothing waits for the disk: the same writes, in a tenth of the time.
fs.fsyncSync = () => {};

const { join } = await import("node:path");
const { parseToml } = await import("@nouride/runtime");
const { configureLogger } = await import("@nouride/shared");
const { carryMovedChats } = await import("@/boot/chat-moves.ts");
const { keptFolders } = await import("@/boot/kept-folders.ts");
const { DaemonStateStore } = await import("@/commons/daemon-state.store.ts");
const { openAndMigrate } = await import("@/db/index.ts");
const { parseConfig } = await import("@/modules/config/global/index.ts");
const { ChatMoveStore } = await import("@/modules/gateways/chat-moves.store.ts");
const { filesUnder, installWithMovedGroup, MOVE } = await import("./moved-chat.ts");

configureLogger({ level: "silent" as never });
const at = join(process.argv[2]!, "at");
const pristine = join(process.argv[2]!, "pristine");
await installWithMovedGroup(at, true);
fs.cpSync(at, pristine, { recursive: true });

async function open() {
  const config = parseConfig(parseToml<Record<string, unknown>>(fs.readFileSync(join(at, "config.toml"), "utf8")));
  const db = mortal(await openAndMigrate(join(at, "data", "nouride.db")));
  db.exec("PRAGMA synchronous = OFF");
  return { config, configPath: join(at, "config.toml"), db, state: new DaemonStateStore(db), moves: new ChatMoveStore(db), kept: keptFolders(config) };
}

/** One start's move, stopped or not: whether it came to the stop, and what the install holds after it. */
async function start(stop: number | null): Promise<{ stopped: boolean; held: Set<string> }> {
  const install = await open();
  [calls, stopAt, stopped] = [0, stop, false];
  await carryMovedChats(install).catch(() => {});
  stopAt = null;
  const after = held(install.db);
  install.db.close();
  return { stopped, held: after };
}

/**
 * What the install holds: each row of each table, but for when it was written, and each file, but for the config's
 * backups and for the half-made file any write here leaves beside the whole one when it is cut off (`.tmp`).
 */
function held(db: Awaited<ReturnType<typeof open>>["db"]): Set<string> {
  const tables = db.prepare<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '%fts%' ORDER BY name").all();
  const rows = tables.flatMap(({ name }) => db.prepare<Record<string, unknown>>(`SELECT * FROM "${name}"`).all().map(({ updated_at: _updated, moved_at: moved, ...row }) => `${name} ${JSON.stringify({ ...row, moved: moved !== null })}`));
  const files = Object.entries(filesUnder(at)).filter(([path]) => !path.startsWith("data/nouride.db") && !/\.bak|\.tmp$/.test(path));
  return new Set([...rows, ...files.map(([path, text]) => `${path} holds ${JSON.stringify(text)}`)]);
}

/** What one of two installs holds and the other does not, in a few words of each; null where they hold the same. */
function unlike(one: Set<string>, whole: Set<string>): string | null {
  const only = (a: Set<string>, b: Set<string>, sign: string) => [...a].filter((part) => !b.has(part)).map((part) => `${sign} ${part.slice(0, 220)}`);
  const parts = [...only(one, whole, "+"), ...only(whole, one, "-")];
  return parts.length > 0 ? parts.join("\n") : null;
}

function again(): void {
  fs.rmSync(at, { recursive: true, force: true });
  fs.cpSync(pristine, at, { recursive: true });
}

const { held: whole } = await start(null);
const faults: string[] = [...whole].some((part) => part.includes(MOVE.to)) ? [] : ["nothing was there to move"];
const stops: Partial<Record<keyof typeof WAYS, number>> = {};
for (how of process.argv.slice(3) as (keyof typeof WAYS)[]) {
  stops[how] = 0;
  // From before the first one: the database's own part, which is one transaction, done or not.
  for (let n = how === "dead" ? 0 : 1; n < 1_000; n += 1) {
    again();
    if (!(await start(n)).stopped) break;
    stops[how]! += 1;
    const fault = unlike((await start(null)).held, whole);
    if (fault) faults.push(`${how} at ${n}, and the next start leaves:\n${fault}`);
  }
}
console.log(JSON.stringify({ stops, faults }));
export {};
