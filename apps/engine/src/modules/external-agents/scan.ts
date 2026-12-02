/**
 * Which coding CLIs this box has (`nouride agents scan` and New Agent's Answered by): each
 * row's version command run once, read as installed and a version, or as missing with how to install it. Nouride
 * ships no CLI; this only says what is there.
 */

import { cliPart, cliStanding, type CliPart, type CliRow, type CliVersionView } from "@nouride/acp";
import { fileExistsSync, join, runCommand } from "@nouride/runtime";
import { buildEnv } from "@/modules/tools/builtins/exec.ts";
import type { NewestVersions } from "./newest.ts";
import { readParts } from "./parts.ts";

export interface ScannedCli {
  id: string;
  name: string;
  /** Not yet run on a real account: offered with an Experimental label. */
  experimental?: true;
  /** Who makes it: "Anthropic". */
  maker?: string;
  command: string;
  installed: boolean;
  /** As the CLI printed it; absent where it printed none Nouride could read. */
  version?: string;
  /** Said where it is not installed. */
  install: string;
  /** Whether a sign-in can be run for it from here. */
  login: boolean;
  loginNote?: string;
  /** The npm package that carries it (0.8.24); absent for a person's own CLI. */
  package?: string;
  /** The versions of its package this Nouride was tested with. */
  tested?: { lowest: string; highest: string };
  /** The newest the npm registry said, where it was reached (`newest.ts`). */
  newest?: string;
  /** Where its version stands against `tested` and `newest`, where both its version and `tested` are known. */
  standing?: CliVersionView;
  /** What it runs on, the CLI itself first (`parts.ts`); absent where nothing of it could be read. */
  parts?: CliPart[];
  /** Nouride installs it itself, from its card: a package, or its maker's script. Absent: some other way. */
  installs?: true;
  /** Installed, and in the install's own bin, where Nouride's install puts it: what Uninstall takes off (`cli-jobs.ts`). */
  uninstalls?: true;
}

/**
 * The scanned CLIs with the newest each package has published, where the registry said, and where each version stands
 * (0.8.24): against the connector's newest, the CLI's own version that carries, and the CLI's own newest. The registry
 * is asked about the installed ones only; `check` asks it now rather than once a day.
 */
export async function withStanding(clis: readonly ScannedCli[], newest: Pick<NewestVersions, "of"> | undefined, check: boolean, rows: readonly CliRow[] = []): Promise<ScannedCli[]> {
  const asked = clis.flatMap((cli) => {
    if (!cli.installed || !cli.package) return [];
    const carries = rows.find((row) => row.id === cli.id)?.carries;
    return [{ package: cli.package, ...(carries ? { carries: { package: carries.package, field: carries.field } } : {}) }];
  });
  const said = newest ? await newest.of(asked, check) : {};
  return clis.map((cli) => {
    const out = cli.package ? said[cli.package] : undefined;
    const standing = cli.installed && cli.version && cli.tested ? cliStanding(cli.version, cli.tested, out, cliPart(cli.parts)?.version) : null;
    return { ...cli, ...(out?.version ? { newest: out.version } : {}), ...(standing ? { standing } : {}) };
  });
}

const VERSION = /\d+\.\d+(?:\.\d+)?(?:[-+][\w.]+)?/;
const MISSING = /not found|No such file|ENOENT|executable file not found/i;

export async function scanCli(row: CliRow, run: typeof runCommand = runCommand, env: Record<string, string> = buildEnv({})): Promise<ScannedCli> {
  const base = {
    id: row.id,
    name: row.name,
    ...(row.experimental ? { experimental: true as const } : {}),
    ...(row.maker ? { maker: row.maker } : {}),
    command: row.command,
    install: row.install,
    login: (row.login?.length ?? 0) > 0,
    ...(row.loginNote ? { loginNote: row.loginNote } : {}),
    ...(row.package ? { package: row.package } : {}),
    ...(row.tested ? { tested: row.tested } : {}),
    // A package, or its maker's script: what the card's Install runs (`cli-jobs.ts`). Another way is a person's to run.
    ...(row.package || row.script ? { installs: true as const } : {}),
  };
  try {
    const out = await run([row.command, ...row.versionArgs], { cwd: "/", env, timeoutMs: 20_000, maxOutputBytes: 8192 });
    // 126 and 127 are the shell's "cannot run" and "not found"; a CLI that ran and failed its version flag is there.
    if (out.exitCode === 127 || out.exitCode === 126 || MISSING.test(out.stderr) && out.exitCode !== 0) return { ...base, installed: false };
    const version = `${out.stdout}\n${out.stderr}`.match(VERSION)?.[0];
    const carried = await readParts(row, env, run);
    // A CLI no package carries is the command itself (one its maker's script installed, or a person's own): the version
    // it printed is its own, and it is named by it. Its row said "installed" beside a version Nouride had read.
    const parts = carried.length === 0 && !row.package && version ? [{ kind: "cli" as const, name: row.name, version }] : carried;
    // Nouride's own install leaves the command in the install's bin (`toolchainEnv`, `script-install.ts`). One found
    // only further down the PATH is whoever runs the server's, and its card offers no Uninstall for it.
    const ours = base.installs && env.NOURIDE_BIN ? fileExistsSync(join(env.NOURIDE_BIN, row.command)) : false;
    return { ...base, installed: true, ...(version ? { version } : {}), ...(parts.length > 0 ? { parts } : {}), ...(ours ? { uninstalls: true as const } : {}) };
  } catch (err) {
    if (MISSING.test(String(err))) return { ...base, installed: false };
    throw err;
  }
}

/**
 * The scan of what is installed, kept: read again once it is older than `standsMs`, behind the answer before.
 *
 * A look takes what was last read and does not wait for each CLI to say its version, a second and a half on a box
 * just started. `fresh` waits for the new read; so does the first look of a process, which has no answer before it.
 * The service makes that first read as it starts, so a person's first look finds it done.
 */
export class KeptScan {
  /** The read on its way or done: when it began, its answer, and `found`, the last answer read, this one's or the one before's. */
  private reading: { at: number; clis: Promise<ScannedCli[]>; found?: ScannedCli[] } | null = null;

  constructor(private readonly deps: { rows: () => readonly CliRow[]; scan: (row: CliRow) => Promise<ScannedCli>; standsMs: number; now: () => number }) {}

  async read(fresh = false): Promise<ScannedCli[]> {
    const now = this.deps.now();
    if (fresh || !this.reading || now - this.reading.at > this.deps.standsMs) {
      const before = this.reading?.found;
      const reading: NonNullable<typeof this.reading> = { at: now, clis: Promise.all(this.deps.rows().map(this.deps.scan)), ...(before ? { found: before } : {}) };
      // Kept on the read's own record: one forgotten meanwhile is dropped with what it found.
      void reading.clis.then((clis) => void (reading.found = clis), () => undefined);
      this.reading = reading;
    }
    return fresh ? await this.reading.clis : (this.reading.found ?? (await this.reading.clis));
  }

  /** What was read is no longer true: a CLI installed, updated or taken off. The next look waits for a new read. */
  forget(): void {
    this.reading = null;
  }
}

