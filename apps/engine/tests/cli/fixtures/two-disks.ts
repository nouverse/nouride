/**
 * An install whose folders lie on two disks, and a file to import into it: what the tests of an import across disks are
 * built on (`import-other-disk.test.ts`), and the process that stops one at each of its file operations
 * (`import-stops.ts`).
 *
 * The data is on one disk. On the other are the config and its people, the agents and the workspace, each beside its
 * own folder; and the memory, under a folder closed to this account, which can only be emptied from the inside.
 */

import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { renamesInto } from "@nouride/runtime";
import { SecretStore } from "@nouride/secrets";
import { commandKeyLayout } from "@/boot/secret-store.ts";
import { VERSION } from "@/commons/version.ts";
import { openAndMigrate } from "@/db/index.ts";
import { loadGlobalConfig } from "@/modules/config/global/index.ts";
import { writeExport } from "@/modules/transfer/archive.ts";

export const PASSPHRASE = "a long walk to the river";

/** A folder on another disk than the tests' own, or null where this machine has none: most Macs, for one. */
export const OTHER_DISK = ["/dev/shm", "/var/tmp", "/tmp"].find((folder) => renamesInto(tmpdir(), folder) === false) ?? null;

export const put = (path: string, text: string): void => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};

export interface TwoDisks {
  /** What `NOURIDE_CONFIG` names, on the other disk. */
  configPath: string;
  root: string;
  data: string;
  memory: string;
  /** The folder above the memory, closed once the install is made. */
  closed: string;
}

export const layoutOf = (at: TwoDisks) => commandKeyLayout({ dataDir: at.data, configPath: at.configPath });

/** `name`'s install over `here` and `there`, each file of it with words found nowhere else. */
export async function installOver(here: string, there: string, name: string, port: number): Promise<TwoDisks> {
  const root = join(there, name);
  const home = join(root, ".nouride");
  const at: TwoDisks = { root, configPath: join(home, "config.toml"), data: join(here, name, "data"), closed: join(there, name, "closed"), memory: join(there, name, "closed/memory") };
  put(at.configPath, `[daemon]\nname = "${name}"\ndata_dir = "${at.data}"\n\n[dashboard]\nport = ${port}\n\n[memory]\ndir = "${at.memory}"\n`);
  put(join(home, "people/first.toml"), `key = "first"\nname = "First of ${name}"\n`);
  put(join(home, `agents/${name}-agent/config.toml`), `id = "${name}-agent"\n`);
  put(join(home, `agents/${name}-agent/SOUL.md`), `who ${name}'s agent is\n`);
  put(join(home, `workspace/private/${name}-agent/work.md`), `what ${name}'s agent made\n`);
  put(join(home, "workspace/shared/plan.md"), `the plan of ${name}\n`);
  put(join(at.memory, "today.md"), `what ${name} remembers\n`);
  put(join(at.memory, `people/${name}.md`), `whom ${name} knows\n`);
  put(join(at.memory, `only-${name}.md`), `what only ${name} has\n`);
  put(join(dirname(at.data), "attachments/photo.txt"), `a photo sent to ${name}\n`);
  put(join(dirname(at.data), "knowledge/prices.md"), `prices of ${name}\n`);
  for (const [path, words] of [["uploads/scan.txt", "scan"], ["notes/day.json", "notes"]] as const) put(join(at.data, path), `"${words} of ${name}"\n`);
  (await openAndMigrate(join(at.data, "nouride.db"))).close();
  await (await SecretStore.open(at.data, {}, { layout: layoutOf(at) })).set(`secret_of_${name}`, `the secret of ${name}`);
  return at;
}

/** The folder above the memory closed, as one is that belongs to another account: what is in it cannot be renamed. */
export const close = (at: TwoDisks): void => chmodSync(at.closed, 0o500);
export const open = (at: TwoDisks): void => chmodSync(at.closed, 0o700);

/** An export of `at`, its agents' folders with it. */
export async function exportOf(at: TwoDisks, out: string, work: string): Promise<void> {
  const { config } = await loadGlobalConfig(at.root, { quiet: true });
  const db = await openAndMigrate(join(at.data, "nouride.db"));
  try {
    const store = await SecretStore.open(at.data, {}, { layout: layoutOf(at) });
    const made = await writeExport({ config, configPath: at.configPath, db, version: VERSION, agents: ["old-agent"], out, work, folders: true, credential: () => false, secrets: { passphrase: PASSPHRASE, store: store.sealedCopyText(), count: 1 } });
    if (!made.ok) throw new Error(made.error);
  } finally {
    db.close();
  }
}

/** Everything under `root` but what `skip` names: each file with its bytes' hash, each folder too. Two alike answer alike. */
export function everything(root: string, skip: (path: string) => boolean = () => false): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (at: string): void => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      const path = join(at, entry.name);
      if (skip(relative(root, path))) continue;
      out[relative(root, path)] = entry.isDirectory() ? "a folder" : createHash("sha256").update(readFileSync(path)).digest("hex").slice(0, 16);
      if (entry.isDirectory()) walk(path);
    }
  };
  walk(root);
  return out;
}
