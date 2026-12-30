/**
 * A credential file sent off this machine (0.7.17): the command asks first, under the agent's secret guard.
 *
 * `scp .env server:`, `curl -F file=@.env …`, `gh gist create .env`: each puts what the file holds somewhere nothing of
 * Nouride's reaches, where masking means nothing. Rare in real work and real when it happens — a deploy that copies an
 * `.env` across — so it asks, once, at every approval level: the question `tools/held-secrets.ts` asks for a credential
 * sent in chat, which is the switch that turns both off. A commit or a push is `git-guard.ts`'s.
 */

import { join } from "@nouride/runtime";
import { commandsSeen } from "@nouride/policy";
import { entryOf, type GateAsk } from "@nouride/shared";
import { credentialKind } from "@/modules/tools/credential-files.ts";

/** Programs that send a file they are given somewhere else, and the subcommand that does it where there is one. */
const SENDERS: Readonly<Record<string, readonly string[] | null>> = {
  scp: null,
  sftp: null,
  rsync: null,
  rclone: null,
  curl: null,
  wget: null,
  nc: null,
  ncat: null,
  netcat: null,
  socat: null,
  gh: ["gist", "release"],
  aws: ["s3"],
  gsutil: ["cp", "rsync"],
  kubectl: ["cp"],
};

/** The credential file a command sends off this machine, or null. */
export function credentialSent(argv: readonly string[], cwd: string): string | null {
  for (const segment of commandsSeen(argv)) {
    const program = segment[0]?.replace(/^.*\//, "") ?? "";
    const subcommands = entryOf(SENDERS, program);
    if (subcommands === undefined) continue;
    if (subcommands && !subcommands.includes(segment[1] ?? "")) continue;
    for (const word of sentWords(program, segment.slice(1))) {
      const kind = credentialKind(word.startsWith("/") ? word : join(cwd, word));
      if (kind === "env" || kind === "credential") return word;
    }
  }
  return null;
}

/**
 * The local files a command hands over. curl and wget take one only where it uploads — `-F f=@.env`, `-d @.env`,
 * `-T .env`, `--post-file=.env` — since a URL or `-o .env` is a download; the others take any path that is not on
 * another machine (`server:/x/.env`) or an address.
 */
function sentWords(program: string, args: readonly string[]): string[] {
  if (program === "curl" || program === "wget") {
    return args.flatMap((arg, i) => {
      const uploaded = arg.match(/@([^;,\s]+)/)?.[1];
      if (uploaded) return [uploaded];
      if (["-T", "--upload-file"].includes(args[i - 1] ?? "")) return [arg];
      return arg.match(/^--(?:post|body)-file=(.+)$/)?.slice(1) ?? [];
    });
  }
  let words = args;
  if (program === "scp" || program === "sftp") {
    const signing = signingWords(args, program);
    words = args.filter((_, i) => !signing.has(i));
  }
  if (program === "rsync") words = args.map((arg, i) => (/^(-[^-BefMT]*e|--rsh)$/.test(args[i - 1] ?? "") ? remoteShell(arg) : arg));
  return words.filter((arg) => !arg.startsWith("-") && !arg.includes("://") && !/^[\w.@-]+:/.test(arg));
}

/** The short options that take a value, so a value is not read as an option, nor an option's value as one that signs in. */
const VALUED = { scp: "cDFiJloPSX", sftp: "BbcDFiJloPRSsX", ssh: "BbcDEeFIiJLlmOoPpQRSWw" } as const;

/**
 * Where a command names the key or config it signs in with (`-i`, `-F`, `-o IdentityFile=`): read here, not sent.
 * Only before the first other word, since past it `scp` takes `-i` for a file's name and sends what follows.
 */
function signingWords(args: readonly string[], program: keyof typeof VALUED): Set<number> {
  const found = new Set<number>();
  for (let i = 0; i < args.length && args[i]!.startsWith("-") && args[i] !== "--"; i++) {
    const letters = args[i]!.match(/^-([A-Za-z0-9]+)$/)?.[1] ?? "";
    const at = [...letters].findIndex((letter) => VALUED[program].includes(letter));
    if (at < 0 || at !== letters.length - 1) continue;
    const value = args[++i];
    if (value === undefined) break;
    if (letters[at] === "i" || letters[at] === "F" || (letters[at] === "o" && /^IdentityFile=/i.test(value))) found.add(i);
  }
  return found;
}

/** `rsync -e`'s command without the key `ssh` signs in with. Another program, or quoting not read here, stays whole. */
function remoteShell(command: string): string {
  if (!/^ssh\s/.test(command) || /["'\\]/.test(command)) return command;
  const [ssh, ...args] = command.split(/\s+/);
  const signing = signingWords(args, "ssh");
  return [ssh, ...args.filter((_, i) => !signing.has(i))].join(" ");
}

/** The question for it: the secret guard's — no grant covers it, and of the levels only `trusted` answers it. */
export function credentialSendAsk(file: string): GateAsk {
  return {
    action: "ask",
    grantable: false,
    hardline: true,
    hardlineClass: "credential-out",
    reason: `it sends \`${file}\`, which holds credentials, off this machine`,
  };
}
