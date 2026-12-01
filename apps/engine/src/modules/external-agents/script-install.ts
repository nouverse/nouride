/**
 * A coding CLI its maker installs with a script of its own (`CliRow.script`): Antigravity, Grok Build. Run as
 * `tools run` runs an install: this user, the shared HOME, then shared with every agent. The installer leaves the CLI
 * in that HOME; it is copied into the install's `opt/<id>` and linked into its `bin` under the name it is started by.
 */

import type { CliRow } from "@nouride/acp";

/**
 * The install, its words handed in as arguments and never written into it: the script's address, where it leaves the
 * CLI under HOME, the CLI's id, `folder` or `file`, and the name it is started by. A copy, not a link into HOME: Grok's
 * installer leaves it in `~/.grok`, which is not a folder shared with every agent.
 */
const SCRIPT_INSTALL = `set -eu
curl -fsSL "$1" | bash
real=$(readlink -f "$HOME/$2" || true)
[ -f "$real" ] || { echo "the installer left nothing at ~/$2" >&2; exit 1; }
to="$(cd "$NOURIDE_BIN/.." && pwd)/opt/$3"
rm -rf "$to" && mkdir -p "$to"
if [ "$4" = folder ]; then cp -R "$(dirname "$real")/." "$to/"; else cp "$real" "$to/"; fi
ln -sfn "$to/$(basename "$real")" "$NOURIDE_BIN/$5"`;

/** The command that installs a script-installed CLI, as `tools run` runs a command. */
export function scriptInstall(row: CliRow & { script: NonNullable<CliRow["script"]> }): string[] {
  const { url, binary, folder } = row.script;
  return ["bash", "-c", SCRIPT_INSTALL, "install", url, binary, row.id, folder ? "folder" : "file", row.command];
}

/**
 * The uninstall of the same: what the install put in the install's own folders (its `opt/<id>` and the link in its
 * `bin`), and what the maker's installer left under HOME, where the agents' PATH also finds it.
 *
 * What is under HOME is taken only where it is this CLI's: the file its row names there must be the one the install
 * copied into `opt/<id>`, byte for byte. Two makers link their CLI by one name (Cursor's own is `~/.local/bin/agent`,
 * and Grok's installer links `agent` too), so that name is whichever CLI was installed last: read as written, one
 * CLI's uninstall followed it into the other's folder. Under HOME only, and a folder only where the file was a link
 * into one of its own: a file standing in `~/.local/bin` itself never takes that folder with it. Both are told by
 * real paths on both sides: `readlink -f` gives one, and a HOME reached through a link (`/var` on macOS, `/home` on
 * some Linux) compared as written matched nothing, or, worse, made a file's own folder look like another.
 *
 * Then what else the row says its installer leaves (`script.leaves`), each a path under HOME as written, never one
 * that climbs out of it: a folder or a file of the CLI's own goes, and a link goes once it points at nothing, so a
 * name another CLI holds now stays that CLI's. The sign-ins are not here: an account's is Nouride's, in the account's
 * own folder.
 */
const SCRIPT_UNINSTALL = `set -eu
left="$HOME/$1"
home=$(cd "$HOME" && pwd -P)
stood=$(cd "$(dirname "$left")" 2>/dev/null && pwd -P || true)
real=$(readlink -f "$left" 2>/dev/null || true)
to="$(cd "$NOURIDE_BIN/.." && pwd)/opt/$2"
ours=no
if [ -n "$real" ] && [ -f "$real" ] && [ -f "$to/$(basename "$real")" ] && cmp -s "$real" "$to/$(basename "$real")"; then ours=yes; fi
rm -f "$NOURIDE_BIN/$4"
rm -rf "$to"
if [ "$ours" = yes ]; then
  case "$real" in
    "$home"/*)
      if [ "$3" = folder ] && [ -n "$stood" ] && [ "$(dirname "$real")" != "$stood" ]; then rm -rf "$(dirname "$real")"; else rm -f "$real"; fi ;;
  esac
  rm -f "$left"
fi
shift 4
for also; do
  case "$also" in ""|/*|..|../*|*/..|*/../*) continue ;; esac
  [ -L "$HOME/$also" ] || rm -rf -- "$HOME/$also"
done
for also; do
  case "$also" in ""|/*|..|../*|*/..|*/../*) continue ;; esac
  if [ -L "$HOME/$also" ] && [ ! -e "$HOME/$also" ]; then rm -f -- "$HOME/$also"; fi
done`;

/** The command that takes a script-installed CLI off, run as its install was. */
export function scriptUninstall(row: CliRow & { script: NonNullable<CliRow["script"]> }): string[] {
  const { binary, folder, leaves } = row.script;
  return ["bash", "-c", SCRIPT_UNINSTALL, "uninstall", binary, row.id, folder ? "folder" : "file", row.command, ...(leaves ?? [])];
}
