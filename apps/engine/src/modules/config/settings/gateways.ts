/**
 * Chat connections, as the dashboard edits them.
 *
 * A gateway's token is written to the secret store and *named* in config.toml, never written into
 * it — invariant 3. Removing one takes it down live first, because a connection that is gone from
 * the file but still holding a socket is a connection nothing can account for.
 */

import { assertSecretName } from "@nouride/secrets";
import { createLogger } from "@nouride/shared";
import { GROUP_CONTEXT_MAX, type ConfigurableGatewayName } from "@nouride/shared";
import { holdsMoreThanLogin, removeWhatsAppLogin } from "@nouride/gateways";
import { isAbsolute, join, randomBytes, statFile } from "@nouride/runtime";
import { removeTomlKey, removeTomlTable, upsertTomlTable } from "@/modules/config/edit.ts";
import { editPackFile } from "@/modules/config/config-file.ts";
import { readConfigText } from "@/modules/config/global/index.ts";
import { editConfigFile } from "./file.ts";
import {
  GATEWAY_PLATFORMS,
  NAME_PATTERN,
  type GatewayView,
  type SaveResult,
  type SettingsDeps,
} from "./types.ts";
import { secretInventory } from "./secrets.ts";

const log = createLogger("settings");

/** A field of a connection's form a refusal names (0.8.23): the chat app, its name, its key, its own group context. */
export type GatewayField = "platform" | "name" | "token" | "tokenSecret" | "groupContextMessages";

export function gateways(deps: SettingsDeps): GatewayView[] {
  const live = deps.gatewayStatus();

  return deps.config.gateways.map((gateway) => ({
    ...gateway,
    status: live.get(gateway.id)?.status ?? null,
    // Why it is not up yet, where it said: "connecting" for half an hour reads as hung without it.
    ...(live.get(gateway.id)?.waiting ? { waiting: live.get(gateway.id)!.waiting! } : {}),
    // Whichever secret this platform actually needs — asking about `tokenSecret` on a gateway that
    // has none reports every WhatsApp instance as missing its credential. Stored or given in the environment, as the
    // connection itself reads it.
    hasCredential: deps.secrets.has(gateway.encryptionKeySecret ?? gateway.tokenSecret),
  }));
}

/**
 * Why a WhatsApp connection may not keep its login in `folder`, or null where it may. The folder goes with its
 * connection: `gateway add --session-dir` over a folder of somebody's files and then `gateway rm` deleted those, and an
 * agent at `trusted` was asked about neither. What the folder is can change after this, so the removal keeps to the
 * login's own files as well (`removeWhatsAppLogin`).
 */
function notForALogin(folder: string): string | null {
  const there = statFile(folder);
  if (there === null || (there.isDirectory && !holdsMoreThanLogin(folder))) return null;
  return `${folder} ${there.isDirectory ? "has other files in it" : "is a file"}, and a WhatsApp login needs a folder of its own, which is deleted with the connection. Give an empty one, or one that is not there yet`;
}

/**
 * Create or update one gateway instance.
 *
 * `token` is optional on an update on purpose: a form that requires the credential every time it
 * saves an unrelated field (the owning agent, say) trains people to paste secrets they did not need
 * to, and one of those pastes eventually lands in the wrong box. Omitted means "leave the stored
 * value alone", and the response says which of the two happened.
 */
export async function saveGateway(deps: SettingsDeps, input: {
  platform: string;
  name: string;
  /** Omitted leaves a connection as it is; a new one is on. */
  enabled?: boolean;
  token?: string;
  /** A stored secret to use as the token, in place of the one named for the connection. */
  tokenSecret?: string;
  agent?: string;
  actor: string;
  /** WhatsApp only; ignored elsewhere. */
  sessionDir?: string;
  /** A new one, as the dashboard's form adds it: a name a connection has already is refused, so its key is never replaced. */
  adding?: boolean;
  /**
   * Per-connection override for `[agents] group_context_messages`.
   *
   * Omitted leaves whatever the file says, the same rule `token` follows. A value equal to the
   * daemon's own default is not written unless this connection already overrides it — otherwise
   * every gateway table would grow a line restating a setting nobody changed.
   */
  groupContextMessages?: number;
}): Promise<SaveResult<GatewayField> & { heldBy?: string }> {
  const platform = input.platform as ConfigurableGatewayName;
  if (!GATEWAY_PLATFORMS.includes(platform)) {
    return { ok: false, field: "platform", error: `unknown platform "${input.platform}"` };
  }

  const name = input.name.trim().toLowerCase();
  if (!NAME_PATTERN.test(name)) {
    return {
      ok: false,
      field: "name",
      error: "name must start with a letter or digit and contain only letters, digits, - and _",
    };
  }

  const id = `${platform}:${name}`;
  const existing = deps.config.gateways.find((gateway) => gateway.id === id);

  /**
   * WhatsApp's credential is not a token.
   *
   * There is nothing to paste: pairing is a QR scan, and the secret this gateway needs is the key
   * its *session* is encrypted with. It lands under `encryption_key`, not `token` — the loader
   * reads a different field for it, so writing `token` produced a gateway that saved cleanly and
   * then could not start.
   */
  const pairs = platform === "whatsapp";
  const named = input.tokenSecret?.trim();
  if (named !== undefined) {
    const refused = refusedTokenSecret(deps, named, pairs, Boolean(input.token?.trim()));
    if (refused) return { ok: false, field: "tokenSecret", error: refused };
  }
  const secretName = pairs
    ? (existing?.encryptionKeySecret ?? `${platform}-${name}-key`)
    : (named ?? existing?.tokenSecret ?? `${platform}-${name}`);

  let token = input.token?.trim();
  if (!token && !named && !existing) {
    if (!pairs) return { ok: false, field: "token", error: "a token is required to add a gateway" };
    // Generated once, at creation, and kept. Nobody should have to run `openssl rand -hex 32` to
    // add a gateway — and generating it per boot instead would lock you out of your own session,
    // which is why the loader refuses to default it.
    token = randomBytes(32).toString("hex");
    log.info("generated a whatsapp session key", { id, secret_name: secretName });
  }

  const agent = input.agent?.trim() ?? existing?.agent ?? "";

  /**
   * The per-connection group-context override, or nothing to write.
   *
   * Refused here as well as in the loader: this path edits the file without going through it, so a
   * dashboard that sent 5000 would install a value the next boot dies on.
   *
   * A number equal to the daemon's own default is dropped rather than written, unless this
   * connection already carries an override — a form that submits its own placeholder would
   * otherwise add a redundant line to every gateway table on every unrelated save. There is no
   * "clear it" here because `upsertTomlTable` only ever writes keys: setting a connection back to
   * the daemon value pins the same number, which behaves identically.
   */
  const groupContext = input.groupContextMessages;
  if (groupContext !== undefined) {
    if (!Number.isInteger(groupContext) || groupContext < 0 || groupContext > GROUP_CONTEXT_MAX) {
      return {
        ok: false,
        field: "groupContextMessages",
        error: `group context must be a whole number between 0 (off) and ${GROUP_CONTEXT_MAX}`,
      };
    }
  }
  const groupContextOverride =
    groupContext !== undefined &&
    (groupContext !== deps.config.agents.groupContextMessages ||
      existing?.groupContextMessages !== undefined)
      ? groupContext
      : undefined;

  const values: Record<string, string | number | boolean> = {
    ...(input.enabled === undefined && existing ? {} : { enabled: input.enabled ?? true }),
    // The NAME of the secret. If this line ever renders a credential, the bug is here.
    ...(pairs ? { encryption_key: secretName } : { token: secretName }),
  };
  if (agent) values.agent = agent;
  if (groupContextOverride !== undefined) {
    values.group_context_messages = groupContextOverride;
  }
  if (platform === "telegram") values.mode = existing?.mode ?? "polling";
  if (platform === "whatsapp") {
    // Written only when given: left out, the login lives under `data_dir` (`global/paths.ts`), and
    // a line that repeated the default would pin a path the default could no longer move.
    const sessionDir = input.sessionDir?.trim();
    if (sessionDir) values.session_dir = sessionDir;
    // No `bridge_transport`: the bridge runs in this process, which is what the key left out means. A save wrote
    // `"stdio"` once, a transport that no longer exists, and later `"inproc"`, the only value left.
    if (sessionDir && isAbsolute(sessionDir) && !sessionDir.startsWith(deps.config.daemon.dataDir)) {
      log.warn("whatsapp session directory is outside the data directory", { id, sessionDir });
    }
  }

  // The running config's list is the file's now (`config/follow.ts`), so the list this same request refreshes shows
  // the change, and the next save reads its fallbacks — a ws bridge saved a moment ago — off what the loader made of
  // it. The adapter is untouched; that is what `restartRequired` is telling the caller. The connection's own group
  // context is live all the same: the pipeline reads it off the running config per message.
  //
  // An agent has one connection on each chat app, as its Connections page offers: a second bot or number on an app it
  // answers on was made from the command line all the same. Only a connection that comes to the agent is refused, new
  // or given to it; two written into the file by hand are each still edited, and still load. Asked of the file as it
  // is under the save's lock, not of the running copy: two saves at once each passed a check of the list as it was
  // before either landed, and the whole-file editor's save is the next boot's, which the running copy does not follow.
  const held: { id?: string } = {};
  let taken: { heldBy?: string } | undefined;
  const saved = await editConfigFile(deps, (source) => {
    const there = readConfigText(source, deps.configPath).gateways;
    const named = input.adding ? there.find((gateway) => gateway.id === id) : undefined;
    if (named) {
      taken = { ...(named.agent ? { heldBy: named.agent } : {}) };
      return { refused: `there is a connection ${id} already` };
    }
    if (agent && there.find((gateway) => gateway.id === id)?.agent !== agent) {
      held.id = there.find((gateway) => gateway.platform === platform && gateway.agent === agent)?.id;
      if (held.id) return { refused: `${agent} already has ${held.id}` };
    }
    const next = upsertTomlTable(source, `gateways.${platform}.${name}`, values);
    if (values.session_dir === undefined) return next;
    // The folder as the loader reads it, a path beside the file too. The one the connection has already stays its own.
    const folderIn = (list: typeof there) => list.find((gateway) => gateway.id === id)?.sessionDir;
    const folder = folderIn(readConfigText(next, deps.configPath).gateways);
    const refused = folder === undefined || folder === folderIn(there) ? null : notForALogin(folder);
    return refused ? { refused } : next;
  });
  if (taken) return { ok: false, field: "name", taken: true, ...taken, error: `there is a connection ${id} already` };
  if (held.id) {
    return {
      ok: false,
      field: "platform",
      error: `${agent} already has ${held.id}, and an agent has one connection on each chat app: change that one, or remove it first`,
    };
  }
  if (!saved.ok) return saved;
  // Stored once the save is through: a save refused above or by the file's own check used to have replaced the
  // working token with the new one all the same.
  if (token) await deps.secrets.set(secretName, token);

  const enabled = input.enabled ?? existing?.enabled ?? true;
  log.info("gateway saved", { id, enabled, actor: input.actor });
  deps.audit?.record({
    action: "gateway_configured",
    actor: input.actor,
    details: { id, enabled, credentialChanged: Boolean(token) },
  });

  return { ok: true, restartRequired: true };
}

/** Why a connection cannot take the stored secret `name` as its token, or null. */
function refusedTokenSecret(deps: SettingsDeps, name: string, pairs: boolean, withToken: boolean): string | null {
  if (pairs) return "a WhatsApp connection has no token: it is linked by scanning a code";
  if (withToken) return "give a token or the name of a saved one, not both";
  try {
    // Never the value in the message: what was typed here may be the token itself.
    assertSecretName(name, "the token's secret name");
  } catch (err) {
    return (err as Error).message;
  }
  return deps.secrets.has(name) ? null : `no secret "${name}" is saved: nouride secret set ${name} --stdin`;
}

/**
 * Forget a gateway instance, and everything that only existed for it.
 *
 * This used to keep the credential, on the reasoning that a mistaken delete should be undoable by
 * re-adding rather than by hunting for a token again. That was wrong, and the operator was right to
 * call it strange — "removed, but the credential is kept" is a confusing thing to tell someone who
 * just pressed delete, and for a paired platform it is worse than confusing:
 *
 * - The WhatsApp credential is a **session key the daemon generated**, not something anyone
 *   obtained. Keeping it preserves nothing a person could not have regenerated.
 * - The key plus `session_dir` is a **working login**. Leaving both behind means deleting a
 *   connection leaves the account still linked on disk, which is the opposite of what delete means.
 * - Re-adding overwrites the key anyway (there is no `existing` to read the old name from), so the
 *   kept copy could never decrypt that session again. It was orphaned bytes, not a safety net.
 *
 * So this removes the table, the credential, and — for a platform that pairs — the session
 * directory. A token shared with another instance is left alone; nothing else references it by
 * construction, but checking is cheaper than being wrong.
 */
export async function removeGateway(deps: SettingsDeps, id: string, actor: string, how: { keepToken?: boolean } = {}): Promise<SaveResult> {
  const existing = deps.config.gateways.find((gateway) => gateway.id === id);
  if (!existing) return { ok: false, error: `no gateway "${id}"` };

  /**
   * The live connection goes first, and for WhatsApp that ordering is the fix.
   *
   * Baileys writes `creds.enc` on every credential update, so removing the session directory while
   * the bridge is still running gets it recreated within seconds — which is what "I deleted it and
   * it is still there" was. Log out, stop the process, *then* delete what is left on disk.
   */
  const retired = await deps.retireGateway?.(id);

  const saved = await editConfigFile(deps, (source) => removeTomlTable(source, `gateways.${existing.platform}.${existing.name}`));
  if (!saved.ok) return saved;
  deps.forgetGateway?.(id);
  const channels = await dropChannels(deps, id);

  // Read off the running config, which is the file's list now: a second connection a hand edit pointed at the same
  // secret is in it, restarted or not, and keeps its credential.
  const secretName = existing.encryptionKeySecret ?? existing.tokenSecret;
  const stillUsed = secretInventory(deps).some((entry) => entry.name === secretName && entry.usedBy.length > 0);
  let credentialRemoved = false;
  // `keepToken`, for a connection that goes with its deleted agent: a token a person obtained stays in Secrets, where
  // they can delete it or name it in another connection. A session key the daemon made itself goes as it always did.
  const kept = how.keepToken === true && !existing.encryptionKeySecret;
  if (secretName && !stillUsed && !kept) {
    credentialRemoved = await deps.secrets.delete(secretName);
  }

  // The session is the login. Removed with the connection, because leaving it is how a deleted
  // gateway stays signed in.
  let sessionRemoved = false;
  // Whether it held a login, read before it goes: a folder with none was never linked, and no phone lists it.
  const hadLogin = existing.platform === "whatsapp" && existing.sessionDir !== undefined && statFile(join(existing.sessionDir, "creds.enc")) !== null;
  if (existing.platform === "whatsapp" && existing.sessionDir) {
    try {
      const { left } = removeWhatsAppLogin(existing.sessionDir);
      sessionRemoved = true;
      if (left > 0) log.warn("the whatsapp session was in a folder with other files in it, which stay", { id, dir: existing.sessionDir, left });
    } catch (err) {
      // Said, not swallowed: a session that outlives its gateway is a credential nobody is
      // tracking, and the operator should know it is still there.
      log.warn("could not remove the whatsapp session directory", {
        id,
        dir: existing.sessionDir,
        error: String(err),
      });
    }
  }

  log.info("gateway removed", {
    id,
    actor,
    credentialRemoved,
    sessionRemoved,
    stopped: retired?.stopped ?? false,
    logged_out: retired?.loggedOut ?? false,
  });
  deps.audit?.record({
    action: "gateway_removed",
    actor,
    details: {
      id,
      credentialRemoved,
      sessionRemoved,
      stopped: retired?.stopped ?? false,
      loggedOut: retired?.loggedOut ?? false,
      ...(channels.changed.length > 0 ? { agents: channels.changed } : {}),
    },
  });

  // A restart is only needed for what could not be retired live. Saying "restart required" after
  // the connection is already down and its files are gone sends the operator to do nothing.
  // A number removed without its phone being told is still listed there: said, as the place to finish removing it.
  const stillOnThePhone = hadLogin && sessionRemoved && retired?.loggedOut !== true;
  return {
    ok: true,
    restartRequired: !retired?.stopped,
    ...(stillOnThePhone ? { stillOnThePhone: true as const } : {}),
    ...(channels.kept.length > 0 ? { stillNamed: channels.kept } : {}),
  };
}

/** A removed connection's `[channels]` line out of every pack: a pack naming a connection that is gone does not load. */
async function dropChannels(deps: SettingsDeps, id: string): Promise<{ changed: string[]; kept: string[] }> {
  const changed: string[] = [];
  const kept: string[] = [];
  for (const pack of deps.packs?.() ?? []) {
    const saved = await editPackFile({ path: pack.configPath, reload: pack.reload, edit: (text) => removeTomlKey(text, "channels", id) })
      .catch((err: unknown) => ({ ok: false as const, error: String(err) }));
    if (!saved.ok) {
      kept.push(pack.agentId);
      log.warn("a removed connection is still named in an agent's [channels]", { id, agent: pack.agentId, error: saved.error });
    } else if (saved.changed) changed.push(pack.agentId);
  }
  return { changed, kept };
}
