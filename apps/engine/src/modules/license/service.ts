/**
 * Taking a license, and putting it to use: what the License page does (`routes/license.ts`).
 *
 * One press takes the license and goes on to what it is for. On Pro that is the license alone, which the Pro plugin
 * reads from its files. On Community it is the Pro build the license brings: it is downloaded, checked and put in this
 * program's place as an update is (`modules/update`), and it is Pro that runs from the next start on, with everything
 * here as it was. A Pro that does not come up gives its place back the same way.
 *
 * A license answers to a secret made here, and that secret is on disk before it is first sent. So an answer lost on
 * its way, a restart in between and a second try all end with one license on this machine, and none with a license on
 * a machine nobody can name.
 */

import { contained, createLogger } from "@nouride/shared";
import { randomBytes } from "@nouride/runtime";
import type { LicenseBuild, LicenseChange, LicenseConnect, LicenseHeld, LicenseStatus, ProOff } from "@nouride/wire";
import { failureOutcome } from "@/modules/update/failure.ts";
import { EditionNotOffered, type DownloadSnapshot, type EditionChange, type UpdatePlan } from "@/modules/update/index.ts";
import { installTarget, type InstallFacts } from "@/modules/update/facts.ts";
import { LicenseRefused, LicenseUnreachable, type Asking, type Brought, type LicenseService, type Machine, type Offered, type Picture, type Taken, type Waiting } from "./client.ts";
import { Editions, type EditionName } from "./editions.ts";
import { attemptOn, failureOn, forgetFailure, identityOn, keepAttempt, keepFailure, keepLicense, ownerOn, type Attempt, type ChangeFailure } from "./files.ts";
import { installKind } from "./install-kind.ts";
import { keptAnswer } from "./kept-answer.ts";
import { createLicenseSource, type LicenseSource } from "./source.ts";

const log = createLogger("license");

/** The Library, until Nouverse has said where it is. */
const LIBRARY_URL = "https://app.nouverse.tech/vault/library";
/** What Nouverse says about Pro is used this long, and that it did not answer for less. */
const OFFER_KEPT_MS = 5 * 60_000;
const NO_OFFER_KEPT_MS = 30_000;
/** A license looked at within this long is not asked about again because the page was opened. */
const FRESH_MS = 60_000;
/** What this install is, read again after this long: its folder can stop being writable, and little else changes. */
const FACTS_KEPT_MS = 60_000;
/** How long a page waits for that answer before it shows what is known. */
const PAGE_WAITS_MS = 3_000;
/** How long after its code ran out a connection is still asked about: an approval can have come with no way here. */
const LATE_MS = 10 * 60_000;

/** Why no license is taken here just now, and nothing was asked of Nouverse for it. */
export type NotNow = "box" | "hosted" | "held" | "busy" | "install" | "unproven" | Exclude<LicenseBuild, "available">;

export class LicenseNotNow extends Error {
  override name = "LicenseNotNow";
  constructor(readonly why: NotNow) {
    super(`no license is taken on this install now: ${why}`);
  }
}

/** The Pro plugin's own word on the license it runs on, and a sync asked for (`boot/license.ts`). */
export interface LicensedPlugin {
  license(): LicenseHeld & { unreachable: boolean };
  /** Why Pro is off on this machine, or null while it is on. */
  proOff(): ProOff | null;
  sync(): Promise<void>;
}

export interface LicensesDeps {
  dataDir: string;
  edition: LicenseStatus["edition"];
  version: string;
  /** What this machine calls itself. */
  machine: string;
  env: Record<string, string | undefined>;
  service: LicenseService;
  facts(): Promise<InstallFacts>;
  track(): Asking["track"];
  /** What an update goes through, which a change of edition does too. */
  update: {
    pending(installDir: string): boolean;
    change(change: EditionChange): Promise<{ plan: UpdatePlan }>;
    download(): DownloadSnapshot;
  };
  /** None on Community, and on a Pro with no license. */
  plugin(): LicensedPlugin | undefined;
  /** Whose Nouride this is, where Nouverse runs it for them; undefined where it does not. */
  hostedFor(): LicenseHeld["owner"] | undefined;
  /** Pro is in place: end this process once nothing is running. */
  restart(): void;
  audit(entry: { action: string; actor: string; details: Record<string, unknown> }): void;
  timers: ReturnType<typeof setInterval>[];
  now?: () => number;
}

type Connection = NonNullable<Attempt["connect"]>;
type Standing = Pick<LicenseStatus, "license" | "build" | "unreachable">;

const FAILED: Readonly<Record<ReturnType<typeof failureOutcome>, ChangeFailure["what"]>> = { failed_download: "download", failed_verify: "check", failed_install: "install" };

/** Whether there is room for a license: none here, or one that is over, or one that was set up on other hardware. */
const hasRoom = (license: LicenseHeld | null) => license === null || license.state === "ended" || license.state === "mismatch";

export class Licenses {
  private readonly now: () => number;
  private connection: { of: Connection; state: LicenseConnect["state"]; stop: () => void } | null = null;
  private change: LicenseChange | null = null;
  private taking = false;
  private licensed: LicenseSource | null = null;
  private synced: { at: number; under: Promise<void> | null } = { at: 0, under: null };
  private takeUp: () => Promise<void> = async () => {};
  private readonly facts: (force?: boolean) => Promise<InstallFacts>;
  private readonly offered: (force?: boolean) => Promise<Offered>;
  private readonly editions: Editions;

  constructor(private readonly deps: LicensesDeps) {
    this.now = deps.now ?? Date.now;
    this.facts = keptAnswer(deps.facts, (facts) => (facts ? FACTS_KEPT_MS : 0), this.now);
    this.editions = new Editions({ dataDir: deps.dataDir, picture: (url) => deps.service.picture(url), now: this.now });
    this.offered = keptAnswer(() => this.askOffer(), (offer) => (offer ? OFFER_KEPT_MS : NO_OFFER_KEPT_MS), this.now);
  }

  /** What the page shows. `force` asks Nouverse again, as a person who pressed for it. */
  async status(force = false): Promise<LicenseStatus> {
    const facts = await this.facts(force);
    const chooses = this.chooses();
    // Asked for beside the license, not after it: two answers that take their time are waited for once.
    const offering = chooses ? this.offered(force).catch(() => null) : null;
    const inTime = soon(offering);
    const standing = await this.standing(force);
    const room = hasRoom(standing.license);
    // With no license here it is what the page is for. Beside one that holds it is there to read, and is not waited out.
    const offer = await (room ? offering : inTime);
    return {
      edition: this.deps.edition,
      proOff: this.deps.plugin()?.proOff() ?? null,
      machine: this.deps.machine,
      install: installKind(facts, this.deps.env),
      ...standing,
      connect: this.connecting(),
      change: this.changing(),
      community: chooses ? this.editions.shown("community", offer) : null,
      pro: chooses ? this.editions.shown("pro", offer) : null,
      rate: chooses ? this.editions.rate(offer) : null,
      build: standing.build ?? (room ? (offer?.build ?? null) : null),
      unreachable: standing.unreachable || (chooses && !offer),
      libraryUrl: standing.license?.libraryUrl ?? offer?.libraryUrl ?? LIBRARY_URL,
    };
  }

  /** An edition's picture by its name on the page: the dashboard asks no other host for one by itself. */
  picture(edition: EditionName, v: string): Promise<Picture | null> {
    return this.editions.picture(edition, v);
  }

  /** Take the license a code from its owner's Library opens. */
  async enterCode(code: string, actor: string): Promise<void> {
    await this.oneAtATime(async () => {
      await this.assertRoom();
      const { secret } = await this.attempt(null);
      await this.took(await this.deps.service.take(code, await this.asMachine(secret)), secret, "code", actor);
    });
  }

  /** Start taking one through its owner's account. A connection that waits already goes on, with the code it has. */
  async connect(actor: string): Promise<void> {
    if (this.connecting()?.state === "waiting") return;
    await this.oneAtATime(async () => {
      await this.assertRoom();
      const { secret } = await this.attempt(null);
      const connection = { ...(await this.deps.service.connect(await this.asMachine(secret))), actor };
      await this.attempt(connection);
      this.watch(secret, connection);
    });
  }

  /** Stop waiting for an account. The secret stays: approved all the same, the license is had by asking again. */
  async stopConnecting(): Promise<void> {
    this.connection?.stop();
    this.connection = null;
    if (attemptOn(this.deps.dataDir)) await this.attempt(null);
  }

  /** Community with a license that holds: go on to Pro, where it was not reached. */
  async upgrade(actor: string): Promise<void> {
    await this.oneAtATime(async () => {
      if (this.deps.edition !== "community" || this.source() === null) throw new LicenseNotNow("install");
      await this.assertCanChange();
      const { state } = await this.source()!.brought();
      if (state === "older" || state === "update_first" || state === "none") throw new LicenseNotNow(state);
      this.goPro(actor);
    });
  }

  /**
   * Once this daemon is up: go on with what was under way when the last one ended. `takeUp` is Pro's own way to go on
   * with a license that was just put on file, in place of the one before it.
   */
  begin(takeUp: () => Promise<void>): void {
    this.takeUp = takeUp;
    const attempt = attemptOn(this.deps.dataDir);
    if (attempt?.connect) this.watch(attempt.secret, attempt.connect);
  }

  /** The guard put Community back in Pro's place, or a person did: said on the page until it is tried again. */
  async putBack(): Promise<void> {
    await keepFailure(this.deps.dataDir, { what: "start", detail: "the Pro build did not come up on this machine, and the Community build was put back in its place" });
  }

  // ─── What there is ───

  /** Whether there is an edition to choose here: a Box's license came with it, and Nouverse chose for one it runs. */
  private chooses(): boolean {
    if (this.deps.edition === "community") return true;
    const plugin = this.deps.plugin();
    return plugin ? plugin.license().kind === "server" : this.deps.hostedFor() === undefined;
  }

  /** What the Vault has for this machine now, its shop window kept for when it does not answer. */
  private async askOffer(): Promise<Offered> {
    const offer = await this.deps.service.offer(await this.asking());
    this.editions.answered(offer);
    return offer;
  }

  private async asking(): Promise<Asking> {
    const facts = await this.facts();
    // The C library in a container is its image's, and Pro goes on the machine under it, about which it says nothing.
    const musl = facts.musl && installKind(facts, this.deps.env) !== "container";
    // Named all the same where no build is: Nouverse says there is none, and for which machines there are.
    return { version: this.deps.version, target: installTarget({ ...facts, musl }) ?? `${facts.platform}-${facts.arch}`, track: this.deps.track() };
  }

  private async asMachine(secret: string): Promise<Machine> {
    const { version, target } = await this.asking();
    return { secret, name: this.deps.machine, version, target };
  }

  private async standing(force: boolean): Promise<Standing> {
    return this.deps.edition === "pro" ? this.standingOnPro(force) : this.standingOnCommunity(force);
  }

  private async standingOnPro(force: boolean): Promise<Standing> {
    const plugin = this.deps.plugin();
    if (!plugin) {
      const owner = this.deps.hostedFor();
      const hosted: LicenseHeld = { kind: "hosted", id: null, state: "active", owner: owner ?? null, ended: null, checkedAt: null, libraryUrl: LIBRARY_URL, automaticUpdates: null };
      return { license: owner === undefined ? null : hosted, build: null, unreachable: false };
    }
    await this.refresh(plugin, force);
    const { unreachable, ...license } = plugin.license();
    return { license, build: null, unreachable };
  }

  /** Ask Nouverse about the license again when nobody has for a while, and wait for it as long as a page would. */
  private async refresh(plugin: LicensedPlugin, force: boolean): Promise<void> {
    const last = Math.max(this.synced.at, plugin.license().checkedAt ?? 0);
    if (!this.synced.under && (force || this.now() - last > FRESH_MS)) {
      this.synced.at = this.now();
      this.synced.under = plugin
        .sync()
        .catch((err: unknown) => log.warn("could not ask about the license", { error: String(err) }))
        .finally(() => (this.synced.under = null));
    }
    await soon(this.synced.under);
  }

  private async standingOnCommunity(force: boolean): Promise<Standing> {
    const identity = identityOn(this.deps.dataDir);
    if (identity?.kind !== "server") return { license: null, build: null, unreachable: false };
    const source = this.source()!;
    const unreachable = await source.brought(force).then(() => false, () => true);
    const known = source.last();
    const brought = known?.brought;
    const license: LicenseHeld = {
      kind: "server",
      id: identity.deviceId,
      state: brought ? STANDS[brought.state] : "pending",
      owner: ownerOn(this.deps.dataDir),
      ended: brought?.state === "ended" ? brought.ended : brought?.state === "unknown" ? { reason: "moved", at: null } : null,
      checkedAt: known?.at ?? null,
      libraryUrl: `${identity.appUrl.replace(/(?<!\/)\/+$/, "")}/vault/library`,
      automaticUpdates: null,
    };
    return { license, build: (brought && BRINGS[brought.state]) ?? null, unreachable };
  }

  /** Where the license on file gets its build, or null without one. A license taken since has a source of its own. */
  private source(): LicenseSource | null {
    const identity = identityOn(this.deps.dataDir);
    if (identity?.kind !== "server") return null;
    if (this.licensed?.deviceSecret !== identity.deviceSecret) this.licensed = createLicenseSource(this.deps.service, identity, () => this.asking(), this.now);
    return this.licensed;
  }

  private connecting(): LicenseConnect | null {
    if (!this.connection) return null;
    const { of, state } = this.connection;
    const { userCode, link, url, buyUrl, expiresAt } = of;
    return { userCode, link, url, buyUrl, expiresAt, state: state === "waiting" && this.now() > expiresAt ? "expired" : state };
  }

  private changing(): LicenseChange | null {
    if (this.deps.edition === "pro") return null;
    if (!this.change) {
      const failed = failureOn(this.deps.dataDir);
      return failed && { step: "failed", percent: null, failed };
    }
    if (this.change.step !== "downloading") return this.change;
    const { status, received, total } = this.deps.update.download();
    return { step: status === "ready" ? "installing" : "downloading", percent: total ? Math.floor((received / total) * 100) : null };
  }

  // ─── Whether, and then the doing ───

  /** One license at a time: two presses would each have a secret, and one of the two a license nobody can use. */
  private async oneAtATime(work: () => Promise<void>): Promise<void> {
    if (this.taking || (this.change && this.change.step !== "failed")) throw new LicenseNotNow("busy");
    this.taking = true;
    try {
      await work();
    } finally {
      this.taking = false;
    }
  }

  /** Refuse before anything is taken, where a license would have nowhere to go: taken, it is on this machine. */
  private async assertRoom(): Promise<void> {
    const { license } = await this.standing(false);
    if (identityOn(this.deps.dataDir)?.kind === "box") throw new LicenseNotNow("box");
    if (license?.kind === "hosted") throw new LicenseNotNow("hosted");
    if (!hasRoom(license)) throw new LicenseNotNow("held");
    if (this.deps.edition === "pro") return;
    await this.assertCanChange();
    const { build } = await this.offered();
    if (build !== "available") throw new LicenseNotNow(build);
  }

  private async assertCanChange(): Promise<void> {
    const facts = await this.facts(true);
    if (installKind(facts, this.deps.env) !== "self") throw new LicenseNotNow("install");
    // The build before this one is still this one's way back, and a change would put this one in its place.
    if (this.deps.update.pending(facts.installDir)) throw new LicenseNotNow("unproven");
  }

  /** The attempt on file, with the connection it waits on now. Its secret is the one already there, where there is one. */
  private async attempt(connect: Connection | null): Promise<Attempt> {
    const attempt = { secret: attemptOn(this.deps.dataDir)?.secret ?? randomBytes(32).toString("base64url"), connect };
    await keepAttempt(this.deps.dataDir, attempt);
    return attempt;
  }

  /** Ask, as often as Nouverse says, whether the account was connected. */
  private watch(secret: string, connection: Connection): void {
    this.connection?.stop();
    let asking = false;
    const look = async () => {
      if (asking) return;
      asking = true;
      try {
        await this.look(secret, connection);
      } finally {
        asking = false;
      }
    };
    const timer = setInterval(contained(log, "could not ask whether the account was connected", look), connection.pollMs);
    timer.unref?.();
    this.deps.timers.push(timer);
    this.connection = { of: connection, state: "waiting", stop: () => clearInterval(timer) };
  }

  private async look(secret: string, connection: Connection): Promise<void> {
    const polled = await this.deps.service.poll(connection.deviceCode).catch((err: unknown) => {
      if (this.now() <= connection.expiresAt + LATE_MS) return null;
      log.warn("gave up asking whether the account was connected", { error: String(err) });
      return { state: "expired" as const };
    });
    // Stopped while the answer was on its way: what it says is had by asking again, with the same secret.
    if (this.connection?.of !== connection || polled === null) return;
    if (polled.state === "pending") return this.waits(secret, connection, polled.waiting);
    if (polled.state === "approved") return this.took(polled.taken, secret, "account", connection.actor);
    this.connection.stop();
    this.connection.state = polled.state;
    await this.attempt(null);
  }

  /** Go on as long and as often as Nouverse says now: a payment takes longer than its code lived at first. */
  private async waits(secret: string, connection: Connection, waiting: Partial<Waiting>): Promise<void> {
    const next = { ...connection, ...waiting };
    if (next.expiresAt === connection.expiresAt && next.pollMs === connection.pollMs) return;
    this.watch(secret, next);
    await this.attempt(next);
  }

  private async took(taken: Taken, secret: string, via: "code" | "account", actor: string): Promise<void> {
    await keepLicense(this.deps.dataDir, taken, secret);
    this.connection?.stop();
    this.connection = null;
    this.deps.audit({ action: "license_taken", actor, details: { license: taken.identity.deviceId, via } });
    log.info("a license was taken", { license: taken.identity.deviceId, via });
    if (this.deps.edition === "community") return this.goPro(actor);
    // The plugin asks about it at once by itself.
    this.synced.at = this.now();
    await this.takeUp();
  }

  /** Community to Pro, from here on by itself: the page follows it, and the restart ends this process. */
  private goPro(actor: string): void {
    forgetFailure(this.deps.dataDir);
    this.change = { step: "downloading", percent: null };
    const { source } = this.source()!;
    void this.deps.update
      .change({ edition: "pro", source })
      .then(({ plan }) => {
        this.change = { step: "restarting", percent: null };
        this.deps.audit({ action: "edition_changed", actor, details: { to: "pro", version: plan.to } });
        this.deps.restart();
      })
      .catch(async (err: unknown) => {
        const detail = err instanceof Error ? err.message : String(err);
        const notBrought = err instanceof LicenseUnreachable || err instanceof LicenseRefused || err instanceof EditionNotOffered;
        const failed: ChangeFailure = { what: notBrought ? "download" : FAILED[failureOutcome(detail)], detail };
        log.warn("the change to Pro did not work, and Community goes on as it was", { ...failed });
        this.change = { step: "failed", percent: null, failed };
        await keepFailure(this.deps.dataDir, failed);
      });
  }
}

/** What a page waits for no longer than it does for anything here: null where it is not there by then. */
const soon = <T>(answer: Promise<T> | null): Promise<T | null> =>
  answer === null ? Promise.resolve(null) : Promise.race([answer, new Promise<null>((resolve) => setTimeout(resolve, PAGE_WAITS_MS, null).unref?.())]);

/** Where a license stands by what it brings: held back or over by Nouverse's word, moved when its secret is not its own any more. */
const STANDS: Readonly<Record<Brought["state"], LicenseHeld["state"]>> = {
  build: "active",
  older: "active",
  update_first: "active",
  none: "active",
  suspended: "suspended",
  ended: "ended",
  unknown: "ended",
};

const BRINGS: Readonly<Partial<Record<Brought["state"], LicenseBuild>>> = { build: "available", older: "older", update_first: "update_first", none: "none" };
