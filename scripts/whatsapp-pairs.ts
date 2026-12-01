#!/usr/bin/env bun
/**
 * Does WhatsApp still let this build begin to link a number? Asked once a day by `.github/workflows/whatsapp.yml`:
 *
 *   bun run scripts/whatsapp-pairs.ts                   # exit 0: a QR was offered. exit 1: none was, and why
 *   bun run scripts/whatsapp-pairs.ts --as 2.3000.1043857760   # every source made to name that app version
 *   bun run scripts/whatsapp-pairs.ts --seconds 90      # how long it waits for a QR (60 unless said)
 *
 * The bridge's own connection, on a folder made for this run and removed after it: no login, no number, nothing of an
 * account. A socket with no login is offered a QR to scan, and that offer is the whole of what is asked: it proves
 * WhatsApp accepted the app version the bridge named and answered the handshake, which is everything a linked number
 * needs too. On 2026-12-01 WhatsApp retired the version every install named and closed each socket with 405; it was
 * first heard of from a person, three and a half hours in. The bridge now finds the version by itself
 * (`packages/wa-bridge/src/client-version.ts`); what it cannot heal, a page it reads having changed or the handshake
 * having changed, is what this check is for.
 *
 * `--as` is how the check is seen to fail: WhatsApp's page and the library's repository are both answered here as
 * naming that version, so with a retired one every socket is refused, as on that day. Nothing of the bridge is
 * changed for it: the two addresses are answered in this process, before they reach the network.
 *
 * What a QR holds is never printed: it is what pairs a phone to this socket.
 */

import { appendFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** The two addresses the bridge's version comes from, as Baileys asks them. */
const PAGE = "web.whatsapp.com/sw.js";
const REPOSITORY = "raw.githubusercontent.com/WhiskeySockets/Baileys/";

/** Exits: a QR was offered, none was, the command was not understood. */
const PAIRS = 0;
const DOES_NOT_PAIR = 1;
const MISUSE = 2;

interface Asked {
  /** Every source made to name this version, for a run that must fail. */
  as?: [number, number, number];
  seconds: number;
}

function asked(argv: readonly string[]): Asked | string {
  const out: Asked = { seconds: 60 };
  for (let at = 0; at < argv.length; at += 1) {
    const flag = argv[at];
    const value = argv[at + 1];
    if (flag === "--as") {
      const parts = /^(\d+)\.(\d+)\.(\d+)$/.exec(value ?? "");
      if (!parts) return `--as takes an app version as WhatsApp writes one, like 2.3000.1043857760, not ${JSON.stringify(value ?? "")}`;
      out.as = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
      at += 1;
    } else if (flag === "--seconds") {
      if (!/^\d+$/.test(value ?? "") || Number(value) < 5) return `--seconds takes a whole number of seconds, five or more, not ${JSON.stringify(value ?? "")}`;
      out.seconds = Number(value);
      at += 1;
    } else return `unknown argument ${JSON.stringify(flag)}`;
  }
  return out;
}

/**
 * The page and the repository answered here as naming one version: the page as WhatsApp's own does (a revision in its
 * script), the repository as the library's file does (its seventh line). Everything else goes out as it would.
 */
function namingOnly(version: readonly [number, number, number]): void {
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const address = String(input instanceof Request ? input.url : input);
    if (address.includes(PAGE)) return new Response(`{"client_revision":${version[2]}}`, { status: 200 });
    if (address.includes(REPOSITORY)) return new Response(`${"\n".repeat(6)}const version = [${version.join(", ")}]\n`, { status: 200 });
    return real(input as never, init);
  }) as typeof fetch;
}

const want = asked(process.argv.slice(2));
if (typeof want === "string") {
  console.error(`whatsapp-pairs: ${want}`);
  process.exit(MISUSE);
}
if (want.as) namingOnly(want.as);

// After the addresses are answered here, since the library reads `fetch` as it is when it asks.
const { Connection } = await import("../packages/wa-bridge/src/connection.ts");

const dir = mkdtempSync(join(tmpdir(), "whatsapp-pairs-"));
/** What happened, in order, in the words the bridge used: each socket's version and where it came from, each close's reason. */
const seen: string[] = [];
const say = (line: string) => {
  seen.push(line);
  console.log(line);
};

let ended = false;
function end(code: number, verdict: string): void {
  if (ended) return;
  ended = true;
  clearTimeout(limit);
  connection.stop();
  rmSync(dir, { recursive: true, force: true });
  console.log(`\n${verdict}`);
  // The summary a person opens the run to read, where GitHub gives a run one.
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) appendFileSync(summary, [`### ${verdict}`, "", ...seen.map((line) => `- ${line}`), ""].join("\n"));
  // The socket's own close is not waited for: nothing of it is kept.
  setTimeout(() => process.exit(code), 300);
}

const connection = new Connection({
  emit: (event: { type: string; status?: string; reason?: string }) => {
    if (event.type === "qr") {
      end(PAIRS, want.as ? `WhatsApp offered a QR to a socket made to name ${want.as.join(".")}: this run was meant to fail, and that version is accepted.` : "WhatsApp offered a QR: this build can begin to link a number.");
    } else if (event.type === "status" && event.reason) say(`closed: ${event.reason}`);
  },
  note: (message: string, detail?: unknown) => {
    const told = detail as { version?: number[]; from?: string; of?: string; error?: string } | undefined;
    if (message === "connecting" && told?.version) say(`a socket opened as ${told.version.join(".")}, the version from ${told.from}`);
    else if (message === "could not ask for the version to connect as") say(`could not ask ${told?.of} for the version: ${told?.error}`);
  },
  // The bridge ends its process where it gives up, and so does this: at once, with what was seen already said.
  exit: (code: number): never => {
    end(DOES_NOT_PAIR, `The bridge gave up (exit ${code}) before WhatsApp offered a QR.`);
    process.exit(DOES_NOT_PAIR);
  },
});

const limit = setTimeout(() => end(DOES_NOT_PAIR, `No QR in ${want.seconds} seconds: this build cannot begin to link a number.`), want.seconds * 1_000);
// A key of the right length for a folder that holds nothing: the bridge keeps a login under one, and there is none.
await connection.start(dir, "0".repeat(64));
