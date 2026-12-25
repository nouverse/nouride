/**
 * A license's files, in `appliance/` beside the database: the identity this machine is licensed by (`device.json`) and
 * whose it is (`owner.json`), as `install.sh --identity` places them and the Pro plugin reads them, so one taken from
 * the dashboard is the same license as one that came with the installer. Beside them, this module's own: a license on
 * its way (`taking.json`), and a change to Pro that did not work (`change.json`).
 *
 * All of them are 0600 in a folder that is 0700, and written whole: two of them hold a secret, and one cut short by a
 * power cut would be a license nobody could read.
 */

import type { LicenseChange, LicenseHeld } from "@nouride/wire";
import { ensureDir, fileExistsSync, join, readTextFileSync, removePath, renamePath, writeTextFileAtomic } from "@nouride/runtime";
import type { Connecting, Taken } from "./client.ts";

export interface LicenseIdentity {
  deviceId: string;
  deviceSecret: string;
  endpoint: string;
  appUrl: string;
}

/** Who this machine is to Nouverse. `box`: flashed as a Nouride Box, whose identity came with it and is never replaced here. */
export type Identity = { kind: "box" } | ({ kind: "server" } & LicenseIdentity);

/** A license on its way: the secret it will answer to, and the account it is asked of, when it is. */
export interface Attempt {
  secret: string;
  connect: (Connecting & { actor: string }) | null;
}

export type ChangeFailure = NonNullable<LicenseChange["failed"]>;

const folder = (dataDir: string) => join(dataDir, "appliance");
const at = (dataDir: string, name: string) => join(folder(dataDir), name);

function read(dataDir: string, name: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(readTextFileSync(at(dataDir, name)));
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function keep(dataDir: string, name: string, value: object): Promise<void> {
  ensureDir(folder(dataDir), 0o700);
  await writeTextFileAtomic(at(dataDir, name), `${JSON.stringify(value)}\n`, { mode: 0o600 });
}

/** The identity on file, or null where there is none. A file that cannot be read as a server's is a Box's: it is left alone. */
export function identityOn(dataDir: string): Identity | null {
  if (!fileExistsSync(at(dataDir, "device.json"))) return null;
  const said = read(dataDir, "device.json") ?? {};
  const { kind, deviceId, deviceSecret, endpoint, appUrl } = said;
  if (kind !== "server" || typeof deviceId !== "string" || typeof deviceSecret !== "string" || typeof endpoint !== "string" || typeof appUrl !== "string") return { kind: "box" };
  return { kind, deviceId, deviceSecret, endpoint, appUrl };
}

export function ownerOn(dataDir: string): LicenseHeld["owner"] {
  const owner = read(dataDir, "owner.json")?.owner as { email?: unknown; name?: unknown } | undefined;
  return typeof owner?.email === "string" ? { email: owner.email, name: typeof owner.name === "string" ? owner.name : "" } : null;
}

/**
 * Keep a license just taken. What the one before it left goes first (its signed license would vouch for this one until
 * the first sync, and the note that it had ended would be read as this one's), and the identity last: until it is
 * there the attempt still is, and is taken up again with the same secret.
 */
export async function keepLicense(dataDir: string, taken: Taken, secret: string): Promise<void> {
  for (const left of ["license.jwt", "ended.json", "owner.json"]) removePath(at(dataDir, left));
  if (taken.owner) await keep(dataDir, "owner.json", { owner: taken.owner, claimedAt: null });
  const { deviceId, endpoint, appUrl, edition } = taken.identity;
  await keep(dataDir, "device.json", { deviceId, deviceSecret: secret, endpoint, appUrl, edition, kind: "server" });
  forgetAttempt(dataDir);
}

/** A connection that names no page to open is none, as one begun before an update is: what it was given is had by asking again. */
export function attemptOn(dataDir: string): Attempt | null {
  const said = read(dataDir, "taking.json");
  const connect = (said?.connect as Attempt["connect"] | undefined) ?? null;
  return typeof said?.secret === "string" ? { secret: said.secret, connect: connect?.link ? connect : null } : null;
}

export const keepAttempt = (dataDir: string, attempt: Attempt): Promise<void> => keep(dataDir, "taking.json", attempt);
const forgetAttempt = (dataDir: string): void => removePath(at(dataDir, "taking.json"));

export function failureOn(dataDir: string): ChangeFailure | null {
  return (read(dataDir, "change.json")?.failed as ChangeFailure | undefined) ?? null;
}

export const keepFailure = (dataDir: string, failed: ChangeFailure): Promise<void> => keep(dataDir, "change.json", { failed });
export const forgetFailure = (dataDir: string): void => removePath(at(dataDir, "change.json"));

/** What a license is kept as while a build that does not start beside one runs here (`modules/update/rollback.ts`). */
const ASIDE = "device.json.before-rollback";

/** Put the license aside for the build going back in. Answers how to undo it, or null where there is none to put aside. */
export function putLicenseAside(dataDir: string): (() => void) | null {
  if (identityOn(dataDir)?.kind !== "server") return null;
  renamePath(at(dataDir, "device.json"), at(dataDir, ASIDE));
  return () => renamePath(at(dataDir, ASIDE), at(dataDir, "device.json"));
}

/** A build that starts beside a license takes back the one that was put aside, unless another came since. */
export function takeLicenseBack(dataDir: string): boolean {
  if (!fileExistsSync(at(dataDir, ASIDE)) || fileExistsSync(at(dataDir, "device.json"))) return false;
  renamePath(at(dataDir, ASIDE), at(dataDir, "device.json"));
  return true;
}
