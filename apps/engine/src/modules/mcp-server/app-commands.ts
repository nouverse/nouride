/**
 * What of Nouride's command line a connected app may run (`nouride_run`, scope `admin`): what the scope says it changes,
 * and nothing else. A list of what is allowed, since the command line reaches everything the install holds.
 *
 * So through it an app neither makes itself another key nor answers a question put to a person, reads no conversation,
 * stops nothing and installs nothing. Its own tools have what of those it was given, held to their own scopes. What is
 * allowed is still the agent's call: what the agent's `nouride` tool refuses is refused, and what it asks about is asked.
 */

import { commandNamed, dispatchedArgv, helpAsked } from "@nouride/cli-kit";
import { entryOf } from "@nouride/shared";
import { typedCredential, type KnownNames } from "./typed-credential.ts";

/** Every action of a command, or those named: "" is the command alone. */
type Actions = "all" | readonly string[];

/** By the command's own name, as `nouride help` has it. */
export const FOR_AN_APP: Readonly<Record<string, Actions>> = {
  help: "all",
  version: "all",
  status: "all",
  agents: ["", "scan"],
  agent: "all",
  gateway: ["", "list", "status", "add", "set", "rm", "delete"],
  provider: "all",
  people: "all",
  access: "all",
  skills: "all",
  config: "all",
  mcp: ["", "ls", "list", "add", "enable", "disable", "search", "rm", "remove", "tools", "header", "logout"],
  policy: "all",
  grants: "all",
  "tool-budget": "all",
  "turn-budget": "all",
};

/** And with `secrets`, which are used by name: never `set`, whose value has a tool that writes it down nowhere. */
export const WITH_SECRETS: Readonly<Record<string, Actions>> = { secret: ["", "list", "field", "fields", "give", "take", "rm", "delete"] };

/** The flags that take a credential in the command itself. */
const IN_THE_OPEN = /^--(?:token|key|value)$/i;
const FOR_GOOD = "what is typed in a command is recorded for good";

/** Why an app may not run these words, or null where it may. */
export function notForAnApp(words: readonly string[], secrets: boolean, known: KnownNames): string | null {
  const { argv } = dispatchedArgv(words);
  // Asked how one is used, the command line prints it and runs nothing.
  const runs = argv.length > 0 && helpAsked(argv) === null;
  return (runs ? notOnTheList(argv, secrets) : null) ?? inTheOpen(argv, known);
}

function notOnTheList(argv: readonly string[], secrets: boolean): string | null {
  const command = commandNamed(argv[0]!);
  // Wherever a flag stands before it: read at its fixed place alone, `mcp -- login` was `mcp`.
  const action = argv.slice(1).find((word) => !word.startsWith("-")) ?? "";
  if (command === "secret" && secrets && action === "set") return `Keep one with \`secret_set\`: ${FOR_GOOD}.`;
  const actions = entryOf(FOR_AN_APP, command) ?? (secrets ? entryOf(WITH_SECRETS, command) : undefined);
  if (actions === "all" || actions?.includes(action)) return null;
  const said = ["nouride", command, action].filter(Boolean).join(" ");
  return `An app does not run \`${said}\`. What it may run: ${allowed(secrets)}. For anything else, ask the agent.`;
}

/** A password or key among the words, whatever command they are of. */
function inTheOpen(argv: readonly string[], known: KnownNames): string | null {
  const flag = argv.slice(0, argv.includes("--") ? argv.indexOf("--") : undefined).find((word) => IN_THE_OPEN.test(word));
  if (flag) return `Give the credential in \`stdin\`, with \`--stdin\` in place of \`${flag}\`: ${FOR_GOOD}.`;
  const typed = typedCredential(argv, known);
  if (!typed) return null;
  const { under, asName } = typed;
  if (asName) return `No secret is saved under the name given for ${under ? `\`${under}\`` : "one"}. Have it saved first, then give its name, never the password or key itself: ${FOR_GOOD}.`;
  return (
    `There is a password or key ${under ? `under \`${under}\`` : "in these words"}, and ${FOR_GOOD}. Have it saved as a secret and give that one's name: ` +
    "`--header authorization=secret:<name>`, `--env-secret API_KEY=<name>`. A command that takes `--stdin` reads it from `stdin`. What takes neither is its owner's to type, on Nouride's dashboard. " +
    "What only says which one it is, as a document's id, goes under a name that ends in `id`: `--sheet-id <id>`."
  );
}

/** The commands by name, as the tool's description and a refusal say them. */
export function allowed(secrets: boolean): string {
  return [...Object.keys(FOR_AN_APP), ...(secrets ? Object.keys(WITH_SECRETS) : [])].map((name) => `\`${name}\``).join(", ");
}
