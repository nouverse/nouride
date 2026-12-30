/**
 * A credential file sent off this machine (0.7.17): the command asks first, under the agent's secret guard.
 *
 * `scp .env server:`, `curl -F file=@.env …`, `gh gist create .env`: each puts what the file holds somewhere nothing of
 * Nouride's reaches, where masking means nothing. Rare in real work and real when it happens — a deploy that copies an
 * `.env` across — so it asks, once, at every approval level: the question `tools/held-secrets.ts` asks for a credential
 * sent in chat, which is the switch that turns both off. A commit or a push is `git-guard.ts`'s.
 */

import { basename, join, readPlainTextFile } from "@nouride/runtime";
import { commandsSeen } from "@nouride/policy";
import { entryOf, type GateAsk } from "@nouride/shared";
import { credentialKind, holdsCredentials } from "@/modules/tools/credential-files.ts";
import { saysLittle } from "@/modules/tools/credential-words.ts";
import { namesWritten } from "@/modules/tools/git-writers.ts";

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

/** Those that take a folder with all it holds, and the folders that hold little but credentials. */
const COPIES = new Set(["scp", "sftp", "rsync", "rclone", "gsutil", "aws", "kubectl"]);
const OF_CREDENTIALS = /(?:^|\/)\.(?:ssh|aws|gnupg|kube|config\/gh)$/;

/** Whether a path is one of those folders, or a pattern inside one that is not for the public halves of its keys. */
function isFolderOfThem(path: string): boolean {
  const parts = path.split("/").filter((part, at) => at === 0 || (part !== "" && part !== "."));
  const isOne = (upTo: number) => OF_CREDENTIALS.test(parts.slice(Math.max(0, upTo - 2), upTo).join("/"));
  return isOne(parts.length) || (!path.endsWith(".pub") && parts.some((part, at) => /[*?[{]/.test(part) && isOne(at)));
}

/** A file of a page's words or a design's colours is no longer than this. */
const LONGEST_LOOKED_AT = 1024 * 1024;

/** Whether a file is there now with nothing of a credential in it, where its name does not say so. */
function looksEmptyOfThem(path: string): boolean {
  if (!saysLittle(path)) return false;
  try {
    const text = readPlainTextFile(path, LONGEST_LOOKED_AT);
    return text !== null && !holdsCredentials(path, text);
  } catch {
    // One that the daemon may not read is what its name says.
    return false;
  }
}

/** The credential file a command sends off this machine, or null. */
export function credentialSent(argv: readonly string[], cwd: string): string | null {
  const commands = commandsSeen(argv);
  /** Not where another command of the line writes that file first, `cp <a login> auth.json && scp auth.json …`. What the sender stands in, `sudo scp`, is no other. */
  const isNone = (path: string, sender: readonly string[]) =>
    looksEmptyOfThem(path) && !namesWritten(argv.join(" "), commands.filter((other) => !other.join(" ").includes(sender.join(" ")))).has(basename(path));
  for (const segment of commands) {
    const program = segment[0]?.replace(/^.*\//, "") ?? "";
    const subcommands = entryOf(SENDERS, program);
    if (subcommands === undefined) continue;
    if (subcommands && !subcommands.includes(segment[1] ?? "")) continue;
    for (const word of sentWords(program, segment.slice(1))) {
      const path = word.startsWith("/") ? word : join(cwd, word);
      const kind = credentialKind(path);
      if (kind === "env" || (kind === "credential" && !isNone(path, segment)) || (COPIES.has(program) && isFolderOfThem(word))) return word;
    }
  }
  return null;
}

/**
 * The local files a command hands over. curl and wget take one only where it uploads — `-F f=@.env`, `-F f=<.env`,
 * `-d @.env`, `-sT .env`, `--post-file .env` — since a URL or `-o .env` is a download; the others take any path that is
 * not on another machine (`server:/x/.env`) or an address, and not where a copy from there lands.
 */
function sentWords(program: string, args: readonly string[]): string[] {
  if (program === "curl" || program === "wget") {
    return args.flatMap((arg, i) => {
      const before = args[i - 1] ?? "";
      // A form's field: its files stand to the end of it, each with what it is sent as, and either name may hold a blank.
      const form = FORM.test(arg) || FORM.exec(before)?.[0] === before;
      const field = program === "curl" ? (form ? /^[^=]*=[@<]([\s\S]+)$/ : /^[^=\s]*=[@<]([\s\S]+)$/).exec(arg.replace(FORM, ""))?.[1] : undefined;
      if (field) return field.replace(SENT_AS, ";").split(/[,;{}"]+/).map((file) => file.replace(/^[@<]/, "")).filter(Boolean);
      const uploaded = arg.match(/(?:@|=<)([^;\s]+)/)?.[1];
      if (uploaded) return eachOf(uploaded);
      if (program === "curl" ? before === "--upload-file" || UPLOADS.exec(before)?.[1] === "" : BODY_FILE.exec(before)?.[1] === "") return eachOf(arg);
      const attached = program === "curl" ? UPLOADS.exec(arg)?.[1] : BODY_FILE.exec(arg)?.[1]?.slice(1);
      return attached ? eachOf(attached) : [];
    });
  }
  let words = args;
  if (program === "scp" || program === "sftp") {
    const signing = signingWords(args, program);
    words = args.filter((_, i) => !signing.has(i) && i !== landing(args, program));
  }
  if (program === "rsync") {
    const lands = landing(args, program);
    words = args.map((arg, i) => (i === lands ? "-" : /^(-[^-BefMT]*e|--rsh)$/.test(args[i - 1] ?? "") ? remoteShell(arg) : arg.startsWith("--rsh=") ? remoteShell(arg.slice("--rsh=".length)) : arg));
  }
  return words.filter((arg) => !arg.startsWith("-") && !arg.includes("://") && !isRemote(arg));
}

/** curl's option for a form's field, alone or behind flags that take no value, up to where the field is written on to it. */
const FORM = /^(?:-[#012346aBfgGiIjJklLMnNOpqRsSvVZ]*F|--form(?:=|$))/;
/** What a field's file is sent as: `;filename=.env` is the name it is given there, and no file of here. `;headers=@.env` is one. */
const SENT_AS = /;\s*(?:(?:filename|type|encoder)=(?:"(?:[^"\\]|\\.)*"|[^;,]*)|headers=)/g;
/** curl's `-T`, alone or behind flags that take no value (`-XPUT` is none), and the file where it is written on to it. */
const UPLOADS = /^-[#012346aBfgGiIjJklLMnNOpqRsSvVZ]*T(.*)$/;
/** wget's `--post-file` and `--body-file`, shortened too, and the file behind its equals sign. */
const BODY_FILE = /^--(?:post|body)-f(?:i(?:le?)?)?($|=.+)/;
/** The files of one such word as curl reads it: `a.txt,.env` and `{a.txt,.env}` are two, and quotes are none of a name. */
const eachOf = (word: string): string[] => [...word.split(/[,{}"]+/), word].filter(Boolean);

const isRemote = (word: string): boolean => /^[\w.@-]+:/.test(word);

/**
 * Where a copy from another machine lands, as the index of that word: nothing of this machine goes with it, whatever the
 * file is called. Null unless every source is plainly remote, so that what is not read for sure still asks.
 */
function landing(args: readonly string[], program: "scp" | "sftp" | "rsync"): number | null {
  const valued = program === "rsync" ? "BefMT" : VALUED[program];
  const operands: number[] = [];
  let options = true;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    // Where a stream is sent, and what stands there, are the shell's.
    if (/^(?:\d*|&)(?:>>?|<)$/.test(arg)) i++;
    else if (options && arg === "--") options = false;
    else if (options && arg.startsWith("-")) {
      const at = arg.startsWith("--") ? -1 : [...arg.slice(1)].findIndex((letter) => valued.includes(letter));
      if (arg === "--rsh" || (at >= 0 && at === arg.length - 2)) i++;
    } else {
      operands.push(i);
      // `scp` takes what follows its first file for files, a dash or not; `rsync` still reads options there.
      if (program !== "rsync") options = false;
    }
  }
  const lands = operands.pop();
  const fetched = operands.length > 0 && operands.every((at) => (isRemote(args[at]!) || args[at]!.includes("://")) && !/[$`]/.test(args[at]!));
  return lands !== undefined && fetched && !isRemote(args[lands]!) ? lands : null;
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
