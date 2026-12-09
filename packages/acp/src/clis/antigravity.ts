/**
 * Antigravity, Google's coding CLI (`agy`), in its own ACP mode. Seen on Linux with no account (agy 1.5.18): `agy acp`
 * answers its handshake and offers its sign-ins (`oauth-personal` among them), and refuses a session until signed in;
 * `agy acp --login` prints a Google link and asks for the code pasted back. Run on an account on the live box: it
 * answered, and wrote and edited files in its folder unasked on Free in its folder. A Google AI Pro or Ultra plan is what
 * it answers on.
 */

import type { CliRow, CliUse, UseLimit } from "./row.ts";
import { field, numberOf, percent, timeOf } from "./read.ts";

const WINDOWS: Readonly<Record<string, { says: string; minutes: number }>> = { weekly: { says: "weekly", minutes: 10_080 }, "5h": { says: "5-hour", minutes: 300 } };

/**
 * What `agy --print "/usage" --output-format json` prints (seen on the live box, 1.5.18, on a signed-in account): no
 * turn and no tokens, and under `command.data.groups` each group of models that share a limit, with its buckets: the
 * share of the window left from 0 to 1 and when it starts again. A window that has not begun says 1970. A group names
 * its models in a sentence, by the names its sessions offer them under, not by their ids: read from it where it has
 * that shape, and where it has not, the limit is the group's by name, which no turn's model is, so nothing is ever
 * held for a group whose models could not be read.
 *
 * It does not say whether anything is left beyond a limit: a Google plan goes on past one on AI credits where its
 * person turned them on. So nothing is said of credits here, and a group read used up passes its account over only
 * once a message was refused there (`rotation.refusedAt` in the engine).
 */
function antigravityUse(printed: string, now: number): CliUse | null {
  let answer: unknown;
  try {
    answer = JSON.parse(printed);
  } catch {
    return null;
  }
  const groups = field(answer, "command", "data", "groups");
  const limits: UseLimit[] = [];
  for (const group of Array.isArray(groups) ? groups : []) {
    const name = field(group, "name");
    const buckets = field(group, "buckets");
    if (typeof name !== "string" || name === "" || !Array.isArray(buckets)) continue;
    const said = /^Models within this group:\s*(.+)$/.exec(String(field(group, "description") ?? "").trim())?.[1];
    const named = (said ?? "").split(",").map((model) => model.trim()).filter(Boolean);
    for (const bucket of buckets) {
      const id = field(bucket, "id");
      const left = numberOf(field(bucket, "remaining_fraction"));
      if (typeof id !== "string" || id === "" || left === null) continue;
      const window = WINDOWS[String(field(bucket, "window"))];
      const resets = timeOf(field(bucket, "reset_time"));
      limits.push({
        id,
        label: window ? `${name}, ${window.says}` : name,
        models: named.length > 0 ? named : [name],
        windows: [{ usedPercent: percent((1 - left) * 100), minutes: window?.minutes ?? null, resetsAt: resets !== null && resets > now ? resets : null }],
      });
    }
  }
  return limits.length > 0 ? { limits } : null;
}

export const antigravity: CliRow = {
  id: "antigravity",
  name: "Antigravity",
  maker: "Google",
  terms: "https://antigravity.google/terms",
  ownKept: true,
  command: "agy",
  args: ["acp"],
  install: "nouride agents install antigravity",
  // Its installer leaves one file, `~/.local/bin/agy` (seen on Linux, 1.5.18).
  script: { url: "https://antigravity.google/cli/install.sh", binary: ".local/bin/agy", leaves: [".cache/antigravity"] },
  versionArgs: ["--version"],
  // Its own updater off: it is updated the way it was installed, by running the install again. And its sign-in kept
  // in its files, never the system's keyring: the files are what an account's sign-in is here (`signInFiles`), and a
  // sign-in runs in a HOME of the account's own, where macOS finds no keychain and stops on a "Keychain Not Found"
  // dialog, and a Linux desktop's keyring would hold a token no agent's folder is given.
  env: { AGY_CLI_DISABLE_AUTO_UPDATE: "true", AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "true" },
  // The modes its sessions offer (seen on the live box, 1.5.18): `default` asks before edits and commands, `accept-edits`
  // makes edits in the workspace unasked, `auto` makes edits and safe commands unasked and asks before what it cannot
  // undo, which Free in its folder answers itself. Its unasked-for-everything is a start flag, not a mode.
  // Not every install's sessions offer `auto` (1.5.14 and 1.5.20 elsewhere offered `default`, `accept-edits`, `plan`):
  // there Free in its folder is `accept-edits`, and what it still asks is answered by the preset as it is under `auto`.
  modes: { folder: ["auto", "accept-edits"], risky: "accept-edits", all: "default" },
  // Its terminal sandbox is its `auto` mode's: there its command tool takes `BypassSandbox` and its prompt says "Try
  // Sandboxed First", and a command fails at its own start where the host refuses the user namespace it makes,
  // `fork/exec …/agy: operation not permitted`, then is run again outside it (seen on the box, 1.5.18, under Nouride's
  // unit's `RestrictNamespaces=true`). `enableTerminalSandbox: false` in its settings, or `--settings`, did not change
  // that in `auto`; in `accept-edits` and `default` its tool has no `BypassSandbox`, its prompt says nothing of a
  // sandbox, and the command ran at once. Where agy finds no sandbox itself (Ubuntu 24.04's AppArmor, on the e2e VM,
  // 1.5.23) its sessions do not offer `auto`, and nothing is sandboxed.
  ownSandbox: ["folder"],
  ownSandboxNeeds: "namespace",
  ownSandboxModes: ["auto"],
  // A message sent while it works goes in as a second prompt (seen on the live box, 1.5.18): it answers the running
  // prompt and goes on in the new one; refused while it waits on a permission. It offers no `_session/steering`.
  steerByPrompt: { since: "1.5.0" },
  instructionFile: "AGENTS.md",
  // Its user skills, under its HOME and read in any folder (seen on Linux, 1.5.23: its `/skills` lists one put there,
  // with no call to a model). It has no profile folder, so they reach it only where its HOME is the agent's own.
  skillsDir: ".gemini/config/skills",
  // Its own web search comes as a call named `search_web`, of the protocol's kind `search`, which a search of files
  // is too, titled with the query and "on Web" (seen in the dev sandbox, 1.5.23): the name is what says it read the
  // web. No turn was seen to call its tool for one page, so that one is marked only where it comes as a `fetch`.
  fetches: ["search_web"],
  // Its handshake names no MCP transport, and it takes one over HTTP all the same (seen on a Mac, 1.5.17): given
  // none, an agent on it had none of Nouride's tools, and said so when asked for an automation.
  mcpHttp: true,
  // One connection per MCP server name and settings across its sessions (seen on the box, 1.5.18, and the VM, 1.5.23):
  // a conversation's server named `nouride` while another's was open became `nouride_<its own suffix>`.
  mcpSharedServers: true,
  // Every MCP tool's schema rides on each of its requests (measured in the dev sandbox, 17,175 tokens for what
  // Nouride lends an agent with every tool): it is lent the most used by name and the rest behind one entry.
  mcpEverySchema: true,
  // A Google link, then the code from the page it lands on, pasted back.
  login: ["acp", "--login"],
  loginNote: "Signs in with a Google account on a Google AI Pro or Ultra plan.",
  authenticate: ["oauth-personal"],
  // What its sign-in wrote that is the sign-in (seen on the live box, 1.5.18, with no keyring): the Google token, and
  // which sign-in it is. Beside them it wrote its log, which names the Google account, and its conversations' database.
  signInFiles: [".gemini/antigravity-cli/antigravity-oauth-token", ".gemini/antigravity-cli/cache/acp-auth-state.json"],
  // An account out of quota is said as the reply (seen on the live box, 1.5.18: "Individual quota reached", the
  // prompt ended as done, the weekly window read 100 a moment later), so the use is asked when a turn ends.
  spentAsAnswer: true,
  // Its own usage command, which makes no call to a model: the limits of each group of models, and what is left.
  readUse: { kind: "command", args: ["--print", "/usage", "--output-format", "json"], parse: antigravityUse },
};
