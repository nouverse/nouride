/**
 * What is asked of the Nouride this saves to, through `curl`: it brought the hook here, so it is on this computer and
 * finds its way there, through a proxy and by the certificates this computer trusts, which a runtime of its own need not.
 */

import { spawnSync } from "node:child_process";

export interface Nouride {
  /** Where it was asked for the hook: `https://nouride.example/mcp`. */
  address: string;
  /** A file for `curl` with the key in it: on the command line, every program here could read it. */
  keyFile: string;
}

export interface Answer {
  status: number;
  said: Record<string, unknown>;
}

export const keyFileOf = (key: string): string => `header = "Authorization: Bearer ${key}"\n`;

/** What a person may have `curl` do every time, in a file of theirs, and would make an answer none to read here. */
const NOT_THEIRS = ["--no-include", "--no-fail", "--output", "-"];
/** How `curl` ends at an answer that says no, where that file has it `fail-with-body`: the answer is there to read. */
const REFUSED = 22;

/** What it answers; null where nothing did in time. */
export function ask({ address, keyFile }: Nouride, what: "opening" | "save" | "end", seconds: number, body?: object): Answer | null {
  const given = body ? ["--header", "Content-Type: application/json", "--data-binary", "@-"] : [];
  const ran = spawnSync("curl", ["--config", keyFile, "--silent", "--globoff", ...NOT_THEIRS, "--max-time", String(seconds), "--write-out", "\n%{http_code}", ...given, `${address}?hook=${what}`], {
    input: body ? JSON.stringify(body) : "",
    encoding: "utf8",
    timeout: seconds * 1000 + 1000,
  });
  if (ran.status !== 0 && ran.status !== REFUSED) return null;
  const end = ran.stdout.lastIndexOf("\n");
  let said: unknown;
  try {
    said = JSON.parse(ran.stdout.slice(0, end));
  } catch {
    // A page of something that stands in front of it.
  }
  return { status: Number(ran.stdout.slice(end + 1)), said: said && typeof said === "object" ? (said as Record<string, unknown>) : {} };
}
