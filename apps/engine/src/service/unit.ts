/**
 * Why `Environment=HOME` is in the hardening block below.
 *
 * `ProtectHome=read-only`, or where each agent is its own user `ReadOnlyPaths=` on it, leaves the service user's real
 * home read-only, and every tool an agent runs wants to write there. Found by reading job logs: `ssh` opened *every* background job
 * with "Failed to add the host to the list of known hosts (/home/nouride/.ssh/known_hosts)". Harmless
 * on its own — ssh proceeds — but host keys were never remembered, `accept-new` re-accepted on every
 * connection, and that line was the first thing in every failure report on the box. `git config`, the
 * Bun cache and npm's prefix were all failing the same way, silently.
 *
 * Pointing HOME at a writable directory fixes them and keeps the hardening — all but ssh, which reads the home
 * /etc/passwd gives and not HOME; the wrappers `boot/ssh-config.ts` writes cover it since 0.7.17: a daemon whose
 * whole purpose is running commands on this host is the last one that should be able to write to a
 * person's home directory.
 *
 * `.nouride/home` since 0.6, not the install directory itself: an agent's ssh keys and config, its
 * known hosts, a CLI it logged in to — all of it is state the agent built, and it belongs with the
 * rest of that state, so copying `.nouride/` moves an install whole. `install.sh` copies what the old
 * HOME held across on upgrade, and leaves the old copy where it was.
 */

import { DAEMON_UNIT_TEMPLATE, factsOf, renderTemplate, type Facts } from "@nouride/isolation";
import { guardDir, guardScript } from "@/service/update-guard.ts";
/**
 * Service unit generation — `nouride service install`.
 *
 * The units are written here rather than shipped as static files because three of their values are
 * only knowable at install time: the absolute path of the binary, the working directory holding
 * `data/` and `agents/`, and the user to run as. A static unit with placeholders is a unit someone
 * edits wrongly at 1am.
 *
 * The hardening directives are the point of doing this at all. A daemon that runs arbitrary
 * commands on the operator's host should at least not be able to write to `/usr` while doing it —
 * and on a server this is the only layer between "the agent ran something odd" and "the machine
 * needs reinstalling".
 */

export interface UnitParams {
  /** Absolute path to the `nouride` binary or `bun` entrypoint. */
  execStart: string;
  /** Directory containing `data/` and `agents/`. */
  workingDir: string;
  /** POSIX user to run as. Never `root` unless `privileged` is set — see `assertNotRoot`. */
  user: string;
  /**
   * Privileged mode: this daemon owns the host it runs on.
   *
   * A posture, not a product tier — nothing here knows or cares which edition this is, and it is
   * deliberately unrelated to appliance pairing and licensing. What it describes is a machine with
   * one user, one purpose and no other workload, whose whole value is that the agent can operate
   * it: `apt install`, `systemctl`, reading logs that root owns. A Nouride Box is the obvious case;
   * a homelab VM somebody dedicated to this is the same case.
   *
   * Three directives in the standard hardening block make all of that impossible, and each of them
   * is right for an ordinary install:
   *
   *   `User=<unprivileged>`     an account with no sudoers entry
   *   `NoNewPrivileges=true`    `sudo` is setuid, so it cannot elevate even given sudoers
   *   `ProtectSystem=strict`    `/usr` and `/etc` are read-only, so `apt` fails as root too
   *
   * An agent that hits all three does not report "permission denied" and stop. It works around
   * them — installing into a home directory, vendoring a binary, answering a different question
   * from the one it was asked — which is worse than a refusal, because the operator never learns
   * that the box is the reason.
   *
   * So this mode drops them, and what stands in front of the model is the layer that was always
   * doing the real work: the approval level (`careful` approves each new command once, through the paired
   * chat) over the fixed list that can never become standing grants (`mkfs`, `dd`, `rm -rf /`, stopping
   * this daemon). Those are unchanged here, and they are what to tighten on a host like this, because they
   * refuse per command instead of refusing everything.
   *
   * **Never a default.** `nouride service install --privileged` sets it, and the Box image is built
   * with it. An install that does not ask for it keeps every directive above.
   */
  privileged?: boolean;
  /** Extra environment, e.g. `PORT`. Secrets belong in an env file, not here. */
  env?: Record<string, string>;
  /**
   * Soft memory ceiling for the whole slice, in bytes. Omitted leaves the machine unbounded.
   *
   * A number and **not** `80%`, which is what this was first written as. Inside an LXC systemd
   * resolves a percentage against the *host's* memory, not the container's: on a 2 GB container of a
   * 62 GB Proxmox box, `MemoryHigh=80%` came out as 49.8 GB — a ceiling forty times above anything
   * the container could reach, which is to say no ceiling at all. Measured, not guessed.
   *
   * Computed at install time from what this machine reports, so it is right for the machine it is
   * written on and stale if that machine is later resized. Re-running the installer fixes that.
   */
  memoryHighBytes?: number;
  /**
   * Size of the service's private `/tmp`, in bytes. Omitted falls back to `PrivateTmp=`, unbounded.
   *
   * `PrivateTmp=` mounts a tmpfs, and a tmpfs is RAM. systemd sizes it at half of what the kernel
   * reports, which inside an LXC is the **host's** memory: on a 2 GB container of a 62 GB Proxmox box
   * `df` advertised 32 GB of free space in `/tmp`. The same mistake `MemoryHigh=80%` made above, in a
   * place with no percentage to get wrong.
   *
   * An agent then ran `git clone` of a 1.2 GB repository into `/tmp` — nothing warned, because as far
   * as anything could see there was 32 GB free. The clone's pages are charged to the service's cgroup,
   * so it crossed `MemoryHigh`, and the kernel throttled the daemon until its gateways timed out. It
   * did not crash and systemd never restarted it; it simply stopped answering, which from a chat
   * window is indistinguishable from dead.
   *
   * Bounded, the same write fails with ENOSPC — a failure the agent can see, report and work around.
   * Measured at install time, like the ceiling above, and stale if the machine is later resized.
   */
  tmpSizeBytes?: number;
  /**
   * Path to a file of `KEY=value` lines holding credentials.
   *
   * Separate from `env` on purpose: unit files are world-readable by default and end up in
   * version control and pasted into issues. A provider key in `Environment=` is a leaked key.
   */
  envFile?: string;
  /**
   * Root's file of the secret store's key, `/etc/nouride/nouride.env` (0.8.19), made by `install.sh`. systemd reads an
   * `EnvironmentFile=` as root before it starts the service as `User=`, so the key reaches the daemon and its user never
   * reads the file. After `envFile`, so it wins over a key line the daemon left in the install's `.env`; `-` so a unit
   * whose file is gone still starts, and the daemon says what is missing.
   */
  keyFile?: string;
  /**
   * The systemd this unit is for, as `systemctl --version` says. A directive newer than it is left out, so the
   * unit keeps saying only what that systemd knows — one it does not is a warning in the journal and a setting that
   * looks made and is not. Unknown, every directive newer than the unit's floor (v238, `TemporaryFileSystem=`) is
   * left out.
   */
  systemdVersion?: number;
  /**
   * Each agent's commands run as its own user, through the root helper `nouride-run` (`install.sh` passes
   * `--agent-users` once it is installed). Then `/home` is written to, where people keep the folders they give an
   * agent: each agent user's own rights are the wall there. Without it the agents share the service's user, whose
   * rights would be the only wall, and `/home` stays read-only (`ProtectHome=read-only`).
   */
  agentUsers?: boolean;
  /** The service user's own home from the user database, kept read-only where `/home` is written to. */
  serviceHome?: string;
}

export const SYSTEMD_UNIT_NAME = "nouride.service";

/** The service's HOME: inside `.nouride/`, beside everything else the agents keep. See the note at the top. */
function agentHome(workingDir: string): string {
  return `${workingDir.replace(/(?<!\/)\/+$/, "")}/.nouride/home`;
}
export const LAUNCHD_LABEL = "tech.nouverse.nouride";

/** Where launchd writes the daemon's output, from its working directory — the daemon keeps it to one size (`startLogFileRotation`). */
export const LAUNCHD_LOG_FILE = ".nouride/data/nouride.log";

/**
 * What the unit is written with, as the template names it (`root/set/nouride.service.in` in `@nouride/isolation`): the
 * values `install.sh` records for root (`FACTS_FILE`), from which the root helper writes the same unit after an update.
 *
 * The template holds the directives, each with its reason beside it. What it cannot say for itself:
 *
 * - **`/tmp`** is `TemporaryFileSystem=` and not `PrivateTmp=`, because only the former takes a size and the isolation
 *   is the same: a fresh tmpfs over each path, invisible to and from the host. `mode=1777` is what `/tmp` is; left off,
 *   nothing unprivileged can write there. `/var/tmp` gets a quarter: it is for files that outlive a reboot, which a
 *   tmpfs is not. Where the size is unknown the unit keeps `PrivateTmp=`, unbounded, as it always shipped.
 * - **`MemoryHigh`** is a soft limit on purpose. `MemoryMax` kills, and what it kills is whichever process asks for the
 *   next page: as likely the daemon holding nine gateway connections as the build that caused it. Written after a
 *   2-core/2 GB container was taken down by twelve typecheck processes an agent started.
 * - **`OOMPolicy=continue`** (systemd 243): the default stops the whole unit when any of its processes is OOM-killed, so
 *   a build an agent ran took the daemon, every gateway and every turn down with it.
 * - **`Delegate=yes`**: the unit's cgroup is the daemon's to split (`process-cgroup.ts` in the runtime), itself protected
 *   and every command an agent starts capped below `MemoryHigh`. `NOURIDE_CGROUP` is how the daemon knows it was handed
 *   the cgroup, not merely able to write it, as root always is.
 * - **`ProtectControlGroups=private`** (systemd 257): `true` made the daemon's own cgroup read-only too. Before 257 the
 *   line goes, and the account's permissions are what stand there.
 * - **`/home`** is written to where each agent is its own user, whose rights are the wall there; the service user's own
 *   home stays read-only. Where the agents share the service's user it is read-only, as before.
 * - **A privileged unit** drops every directive that bounds what the daemon can do to a host it shares: this host shares
 *   nothing (`UnitParams.privileged`). `RestrictNamespaces` and `ProtectControlGroups` go too, or Docker, Podman and LXC
 *   do not run. `/tmp` keeps its ceiling, which is sizing, not hardening: the Box's own `/tmp` is a tmpfs of half its
 *   RAM, and every page written there is charged to this unit. `/var/tmp` stays the host's, on disk, where a file meant
 *   for another service is the one that service sees.
 */
export function unitFacts(params: UnitParams): Facts {
  return factsOf({
    user: params.user,
    dir: params.workingDir,
    exec_start: params.execStart,
    guard_dir: guardDir(params.workingDir),
    agent_home: agentHome(params.workingDir),
    env: Object.entries(params.env ?? {}).map(([key, value]) => `${key}=${value}`),
    env_file: params.envFile,
    key_file: params.keyFile,
    memory_high: params.memoryHighBytes || undefined,
    tmp_size: params.tmpSizeBytes || undefined,
    var_tmp_size: params.tmpSizeBytes ? Math.floor(params.tmpSizeBytes / 4) : undefined,
    privileged: params.privileged === true,
    agent_users: params.agentUsers === true,
    // The service user's own home, kept read-only where `/home` is written to.
    service_home_ro: params.agentUsers && params.serviceHome && /^\/home\//.test(params.serviceHome) ? params.serviceHome : undefined,
    // A directive newer than this systemd is left out; unknown, every one newer than the unit's floor is.
    systemd: params.systemdVersion,
  });
}

/**
 * Bun's virtual filesystem root inside a `--compile` binary.
 *
 * The compiled entrypoint is reported as `/$bunfs/root/nouride`, a path that exists only to Bun's own
 * module resolver.
 */
const BUNFS_PREFIX = "/$bunfs/";

/**
 * The command a service manager should run to start the daemon.
 *
 * Two shapes, because the daemon is launched two ways. From a checkout it is `bun <script> start`; a
 * compiled binary is itself the command and takes no script, so passing one hands systemd an argument
 * it cannot resolve. The unit was coming out as
 * `ExecStart=/srv/nouride/nouride /$bunfs/root/nouride start`.
 *
 * The bunfs path is detected by prefix rather than by asking whether it exists, because it *does*:
 * `Bun.file().exists()` and `fs.existsSync()` both answer true for a path inside the virtual
 * filesystem, so an existence check sees no difference between the two shapes.
 */
export function defaultExecStart(execPath: string, entryScript: string | undefined): string {
  const script = entryScript ?? "";
  if (!script || script.startsWith(BUNFS_PREFIX)) return `${execPath} start`;
  return `${execPath} ${script} start`;
}

export function systemdUnit(params: UnitParams): string {
  return renderTemplate(DAEMON_UNIT_TEMPLATE, unitFacts(params));
}

/**
 * The `PATH` a LaunchAgent gets: Homebrew's and the account's own bin directories first, then the system's.
 *
 * launchd gives a job `/usr/bin:/bin:/usr/sbin:/sbin` and nothing else, and a `PATH=` in `.env` cannot help, because a
 * variable the process already has wins over the file. So Homebrew (`/opt/homebrew/bin` on Apple Silicon,
 * `/usr/local/bin` before it) and `~/.local/bin` were invisible to the daemon and to every command an agent ran:
 * ffmpeg, brew, a CLI somebody installed for it (finding 8 of issue #7 on nouride-releases). `home` is the account the
 * agent runs as; without one, `~/.local/bin` is left out rather than guessed.
 */
function launchdPath(home?: string): string {
  const own = home ? [`${home.replace(/(?<!\/)\/+$/, "")}/.local/bin`] : [];
  return ["/opt/homebrew/bin", "/opt/homebrew/sbin", "/usr/local/bin", ...own, "/usr/bin", "/bin", "/usr/sbin", "/sbin"].join(":");
}

export function launchdPlist(params: UnitParams & { home?: string }): string {
  // `PATH` before the operator's own env, so a PATH given there still wins.
  const env = { NOURIDE_SERVICE_KIND: "launchd", PATH: launchdPath(params.home), ...params.env };
  const entries = Object.entries(env)
    .map(([key, value]) => `    <key>${escapeXml(key)}</key>\n    <string>${escapeXml(value)}</string>`)
    .join("\n");

  // `ProgramArguments` takes an argv array, so the path is not re-parsed by a shell and a space in
  // it cannot split the command. launchd has no `ExecStartPre`, so the update guard runs first in a `sh` that then
  // execs that argv as it stands (`$0 "$@"`): without it an update that never came up on a Mac was started again
  // every ten seconds, and nothing put the previous version back. A subshell, because the guard ends with `exit`.
  const argv = ["/bin/sh", "-c", `(${guardScript(params.workingDir)}); exec "$0" "$@"`, ...params.execStart.split(" ").filter(Boolean)]
    .map((part) => `    <string>${escapeXml(part)}</string>`)
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LAUNCHD_LABEL}</string>
  <key>ProgramArguments</key>
  <array>
${argv}
  </array>
  <key>WorkingDirectory</key>
  <string>${escapeXml(params.workingDir)}</string>
  <key>EnvironmentVariables</key>
  <dict>
${entries}
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <!-- Without this, a daemon that fails at startup is respawned in a tight loop. -->
  <key>ThrottleInterval</key>
  <integer>10</integer>
  <key>ExitTimeOut</key>
  <integer>45</integer>
  <!-- 0027, as the systemd unit's UMask=0027: what the daemon and its commands create is not readable by
       every account on the Mac. Decimal, as a plist integer is. -->
  <key>Umask</key>
  <integer>23</integer>
  <!-- launchd has no journal, so the daemon's stdout has to go to a file, and launchd creates the
       file but never the directory above it: a path whose parent is missing loses the log silently
       and the operator tails something that never appears. .nouride/data is the default of data_dir;
       install.sh creates it before the job is loaded, so the first boot's log - with the one-time admin
       password - is there too. An install that moved data_dir should point these two keys at the new location. -->
  <key>StandardOutPath</key>
  <string>${escapeXml(params.workingDir)}/${LAUNCHD_LOG_FILE}</string>
  <key>StandardErrorPath</key>
  <string>${escapeXml(params.workingDir)}/${LAUNCHD_LOG_FILE}</string>
</dict>
</plist>
`;
}

/**
 * Refuse to generate a unit that runs as root, unless the operator asked for exactly that.
 *
 * This daemon executes commands chosen by a language model, reachable from a chat app. Running that
 * as root removes every remaining boundary — the exec allowlist, the workspace sandbox and the file
 * modes all assume an unprivileged user. `sudo` is on the hardline list precisely so that
 * escalation is a decision a human makes per command; installing as root makes it the default.
 *
 * That reasoning holds for a daemon installed onto a machine that has other work to do. It does not
 * hold for a machine dedicated to being operated by that agent, where the same refusal produces an
 * agent that quietly works around the host it was bought to run. So the escape hatch is a flag an
 * operator types — `--privileged`, never a default and never inferred from anything else about the
 * install.
 */
export function assertNotRoot(user: string, privileged = false): void {
  if (privileged) return;

  if (user === "root" || user === "0") {
    throw new Error(
      "refusing to generate a unit that runs as root: this daemon runs model-chosen commands, " +
        "and every other boundary in it (exec policy, workspace sandbox, 0600 file modes) assumes " +
        "an unprivileged user. Create a user for it and pass --user.",
    );
  }
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}
