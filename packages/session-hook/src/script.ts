/** The one command an app is set up with on the computer it is on: a script that carries the program, and puts it in. */

import type { HookApp } from "./apps.ts";
import { programText } from "./program.macro.ts" with { type: "macro" };

/** The program, readable: whoever is about to run a script from their own server can look at what it does. */
const PROGRAM: string = programText();

const ENDS = "NOURIDE_PROGRAM";
const quoted = (word: string): string => `'${word.replaceAll("'", "'\\''")}'`;

/**
 * What `curl … | sh -s -- <key>` runs. All of it is one function, called on the last line: a script that came down only
 * in part does nothing. `address`: where it was asked for, which is where the sessions go.
 */
export function installScript(app: HookApp, address: string): string {
  return `#!/bin/sh
# Has ${app.name} save its sessions to your Nouride automatically. Its page there shows the line to run, with the key in it:
#   curl -fsSL ${quoted(`${address}?hook=${app.id}`)} | sh -s -- <key>
# With the word remove in the key's place it is taken out again.

nouride() {
  if [ -z "\${1-}" ]; then
    echo "The key is missing. Copy the whole command from ${app.name}'s page in Nouride." >&2
    return 1
  fi
  case $(uname -s) in
    MINGW* | MSYS* | CYGWIN*)
      echo "This runs on macOS, Linux and WSL, and not on Windows itself yet." >&2
      return 1
      ;;
  esac
  found=
  for js in node bun /opt/homebrew/bin/node /usr/local/bin/node "$HOME/.bun/bin/bun"; do
    js=$(command -v "$js" 2>/dev/null) || continue
    if "$js" -e 'process.exit(parseInt(process.versions.node) >= 18 ? 0 : 1)' >/dev/null 2>&1 </dev/null; then found=$js; break; fi
  done
  if [ -z "$found" ]; then
    echo "This needs Node.js 18 or later, or Bun, on this computer. Install one of them, then run it again." >&2
    return 1
  fi
  new=$(mktemp -d) || return 1
  cat > "$new/hook.mjs" <<'${ENDS}'
${PROGRAM.trimEnd()}
${ENDS}
  if [ "$1" = remove ]; then "$found" "$new/hook.mjs" take-out ${app.id} </dev/null
  else "$found" "$new/hook.mjs" put-in ${app.id} ${quoted(address)} "$1" "$found" </dev/null; fi
  came=$?
  rm -rf "$new"
  return $came
}

nouride "$@"
`;
}
