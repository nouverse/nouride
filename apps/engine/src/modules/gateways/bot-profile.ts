/**
 * A bot's profile, updated from its connection's card: read from its platform, set there a field at a time, and what was
 * last set kept for each connection, so its card opens with it. One bot, one way, and only when somebody asks. The agent's
 * own name and headline are never written here, nor is any other connection's bot.
 */

import type { BotProfile, Gateway, ProfileChange, ProfileField, ProfileWritten } from "@nouride/shared";
import type { ConnectionProfile, ProfileUpdated } from "@nouride/wire";
import { botProfilesState } from "@/commons/daemon-state.ts";
import type { StateRows } from "@/commons/daemon-state.store.ts";

/** What was last set on a connection's bot from its card. */
export interface KeptProfile {
  /** The bot's own id on its platform: a key that is another bot's since starts afresh. */
  bot: string;
  at: number;
  name?: string;
  bio?: string;
  /**
   * The agent's cat was the picture chosen, rather than the bot's own. Once the platform took it: what it was drawn from,
   * and the picture's id there where it tells one.
   */
  cat?: { drawn?: string; id?: string };
}

/** Why there is no profile to read or change: the connection is gone, has none (a person's own number), or is not up. */
export type NoProfile = "gone" | "none" | "down";

/** What an update changes, and what its picture was drawn from. `keepPicture`: the person chose the bot's own picture. */
export interface ProfileUpdateAsked {
  change: ProfileChange;
  drawn?: string;
  keepPicture?: boolean;
}

type Profiled = Gateway & Required<Pick<Gateway, "readProfile" | "writeProfile">>;

const taken = (written: ProfileWritten, field: ProfileField): boolean => written.fields[field]?.state === "taken";

/** A renamed connection keeps what was set on its bot (`gateways/rename.ts`). */
export function renameKeptProfile(rows: StateRows, from: string, to: string): void {
  const state = botProfilesState(rows);
  const { [from]: kept, ...rest } = state.load();
  if (kept) state.save({ ...rest, [to]: kept });
}

export class BotProfiles {
  private readonly state: ReturnType<typeof botProfilesState>;

  constructor(
    rows: StateRows,
    private readonly gateways: ReadonlyMap<string, Gateway>,
    private readonly now: () => number = Date.now,
  ) {
    this.state = botProfilesState(rows);
  }

  /** What a connection's card says before it is opened: when its bot was last updated from here. Null: no profile now. */
  card(id: string): { updatedAt?: number } | null {
    const gateway = this.profiled(id);
    if (typeof gateway === "string") return null;
    const last = this.lastOn(gateway);
    return last ? { updatedAt: last.at } : {};
  }

  /** The profile as its platform shows it now, with what was last set. Throws where the platform does not answer. */
  async read(id: string): Promise<ConnectionProfile | NoProfile> {
    const gateway = this.profiled(id);
    return typeof gateway === "string" ? gateway : this.said(gateway, await gateway.readProfile());
  }

  /** The fields given, set on the platform; what it took is kept, and what it did not is not. */
  async update(id: string, asked: ProfileUpdateAsked): Promise<ProfileUpdated | NoProfile> {
    const gateway = this.profiled(id);
    if (typeof gateway === "string") return gateway;
    const written = await gateway.writeProfile(asked.change);
    this.keep(gateway, asked, written);
    return { fields: written.fields, profile: await this.after(gateway, asked, written) };
  }

  /** The connection is gone, and what was set on its bot goes with it. */
  forget(id: string): void {
    const { [id]: gone, ...rest } = this.state.load();
    if (gone) this.state.save(rest);
  }

  /** Asked for the methods, never for the platform (`Gateway.readProfile`). */
  private profiled(id: string): Profiled | NoProfile {
    const gateway = this.gateways.get(id);
    if (!gateway) return "gone";
    if (!gateway.readProfile || !gateway.writeProfile) return "none";
    return gateway.status === "connected" ? (gateway as Profiled) : "down";
  }

  private lastOn(gateway: Gateway): KeptProfile | undefined {
    const last = this.state.load()[gateway.id];
    return last && last.bot === gateway.selfId ? last : undefined;
  }

  private keep(gateway: Gateway, { change, drawn, keepPicture }: ProfileUpdateAsked, written: ProfileWritten): void {
    const bot = gateway.selfId;
    // Removed while the platform was answering: kept now, it would outlive its connection.
    if (!bot || this.gateways.get(gateway.id) !== gateway) return;
    const { cat: before, ...last } = this.lastOn(gateway) ?? {};
    const next: KeptProfile = { ...last, bot, at: this.now() };
    if (taken(written, "name")) next.name = change.name!;
    if (taken(written, "bio")) next.bio = change.bio!;
    // Chosen whether it was taken or not: refused once, it is still what the person wants there.
    const cat = taken(written, "picture") ? { drawn: drawn!, ...(written.pictureId ? { id: written.pictureId } : {}) } : keepPicture ? undefined : (before ?? {});
    if (cat) next.cat = cat;
    if (Object.values(written.fields).some((field) => field.state === "taken")) this.state.save({ ...this.state.load(), [gateway.id]: next });
  }

  /**
   * The profile once more after an update. What the platform has just taken is said as taken: its own answer to a read may
   * be a moment behind. Null where it answered nothing at all, or does not answer now.
   */
  private async after(gateway: Profiled, { change }: ProfileUpdateAsked, written: ProfileWritten): Promise<ConnectionProfile | null> {
    if (Object.values(written.fields).every((field) => field.state === "unanswered")) return null;
    const read = await gateway.readProfile().catch(() => null);
    if (!read) return null;
    return this.said(gateway, {
      ...read,
      ...(taken(written, "name") ? { name: change.name! } : {}),
      ...(taken(written, "bio") ? { bio: change.bio! } : {}),
      ...(written.pictureId ? { pictureId: written.pictureId } : {}),
    });
  }

  private said(gateway: Gateway, profile: BotProfile): ConnectionProfile {
    const answer: ConnectionProfile = { bot: gateway.selfId ?? "", now: { name: profile.name, bio: profile.bio }, limits: profile.limits };
    const last = this.lastOn(gateway);
    if (!last) return answer;
    const { at, name, bio, cat } = last;
    const drawn = cat?.id !== undefined && cat.id === profile.pictureId ? cat.drawn : undefined;
    return {
      ...answer,
      last: { at, ...(name === undefined ? {} : { name }), ...(bio === undefined ? {} : { bio }), ...(cat ? { cat: drawn === undefined ? {} : { drawn } } : {}) },
    };
  }
}
