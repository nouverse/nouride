/**
 * The daemon-wide settings the dashboard edits: connections, provider profiles, exec and spend policy,
 * mentions, group context, `config.toml` itself, and the restart that applies them.
 *
 * Split out of `api.ts`, which had grown past the size cap with every endpoint group inline, and spread
 * into `api` like the others, so `api.x()` reads the same at every call site. The payload types are `@nouride/wire`'s.
 */

import { control, post, request } from "./api.client";
import type { ConnectionProfile, GatewayInstance, ProfileUpdate, ProfileUpdated, ProviderProfileView, SteeringPolicy } from "@nouride/wire";

export const settingsApi = {
  gateways: () =>
    request<{ gateways: GatewayInstance[]; editable: boolean; groupContextDefault?: number }>(
      `${control}/gateways`,
    ),

  groupContext: () =>
    request<{ messages: number; editable: boolean }>(`${control}/group-context`),

  setGroupContext: (messages: number) =>
    post<{ ok: true; restartRequired: boolean }>(`${control}/group-context`, { messages }),

  spendPolicy: () =>
    request<{
      maxDailyCostUsd: number;
      alertThresholdPct: number;
      /** Null when nothing records usage, which is not the same as a quiet day. */
      spentTodayUsd: number | null;
      unpricedRequests: number;
      editable: boolean;
    }>(`${control}/policy/spend`),

  setDailyCostCap: (maxDailyCostUsd: number) =>
    post<{ ok: true; maxDailyCostUsd: number }>(`${control}/policy/spend`, { maxDailyCostUsd }),

  mentionSettings: () =>
    request<{ mentionsEnabled: boolean; mentionMaxHops: number; editable: boolean }>(
      `${control}/mentions`,
    ),

  setMentionSettings: (input: { mentionsEnabled?: boolean; mentionMaxHops?: number }) =>
    post<{ ok: true; mentionsEnabled: boolean; mentionMaxHops: number }>(
      `${control}/mentions`,
      input,
    ),

  /** `[queue] steer_reply` and `steer_ack`: what a person is told when they write while the agent works. */
  steeringPolicy: () => request<SteeringPolicy>(`${control}/policy/steering`),

  setSteering: (input: { reply?: boolean; ack?: boolean }) =>
    post<{ ok: true; reply: boolean; ack: boolean }>(`${control}/policy/steering`, input),

  saveGateway: (input: {
    platform: string;
    name: string;
    enabled: boolean;
    token?: string;
    agent?: string;
    sessionDir?: string;
    groupContextMessages?: number;
    /** A new connection: a name that is taken is refused rather than changed. */
    adding?: boolean;
  }) => post<{ ok: true; restartRequired: boolean }>(`${control}/gateways`, input),

  deleteGateway: (id: string) =>
    // `restartRequired` unless the daemon could take the connection down itself.
    // `stillOnThePhone` where the number's phone was not told: it may still list the device.
    request<{ ok: true; restartRequired?: boolean; stillOnThePhone?: boolean; stillNamed?: string[] }>(`${control}/gateways/${encodeURIComponent(id)}`, { method: "DELETE" }),

  /** The profile of a connection's bot: what its chat app shows now, what each field may hold, and what was last set. */
  gatewayProfile: (id: string) => request<ConnectionProfile>(`${control}/gateways/${encodeURIComponent(id)}/profile`),

  // Longer than any other call: the server gives the chat app thirty seconds to take it all, then reads it back.
  updateGatewayProfile: (id: string, change: ProfileUpdate) =>
    post<ProfileUpdated>(`${control}/gateways/${encodeURIComponent(id)}/profile`, change, { timeoutMs: 45_000 }),

  pairing: (id: string) =>
    // `loggedOut`: logged out from its phone, so no code comes until it is linked again (`linkAgain`); `tryingAgain`:
    // WhatsApp ended the link once, and its old login is being tried again first.
    request<{ status: string; linked: boolean; loggedOut: boolean; tryingAgain: boolean; qr: string | null; at?: number }>(
      `${control}/gateways/${encodeURIComponent(id)}/pairing`,
    ),

  linkAgain: (id: string) => post<{ ok: true; id: string; status: string }>(`${control}/gateways/${encodeURIComponent(id)}/link-again`, {}),

  providers: () =>
    request<{ providers: ProviderProfileView[]; editable: boolean }>(`${control}/providers`),

  saveProviderProfile: (input: {
    /** A new profile: a name that is taken is refused rather than changed. */
    adding?: boolean;
    name: string;
    kind: string;
    baseUrl: string;
    apiKey?: string;
    /** Its extra headers, all of them; a `null` value keeps the one saved under that name (`lib/extra-headers.ts`). */
    headers?: Record<string, string | null>;
  }) => post<{ ok: true; restartRequired: boolean }>(`${control}/providers`, input),

  deleteProvider: (name: string) =>
    // `keyStays`: its saved key was not deleted, because something else names it or because the deletion failed.
    request<{ ok: true; credentialRemoved?: boolean; keyStays?: "used" | "failed"; secret?: string }>(`${control}/providers/${encodeURIComponent(name)}`, { method: "DELETE" }),

  /**
   * The provider form's Test Connection, with what the form holds: `headers` as a save sends them, and `name` where it
   * edits a saved profile, whose key and header values the server uses where the form left them as saved.
   * `plain`: what a failed probe means, in the page's words (0.8.20); `error` is the server's own, for Details.
   */
  probe: (input: { kind: string; baseUrl: string; apiKey: string; name?: string; headers?: Record<string, string | null> }) =>
    post<{ ok: boolean; models: string[]; error?: string; plain?: string }>(`${control}/providers/probe`, input),

  /** A service that does not answer is given 15 seconds, and then said by name: waited for past that. */
  providerModels: (name: string) =>
    request<{ ok: boolean; models: string[]; error?: string; plain?: string }>(`${control}/providers/${encodeURIComponent(name)}/models`, { timeoutMs: 30_000 }),

  /**
   * Answers at once; the daemon restarts once nothing is running — or at once, with `now`. Followed back by `restart.ts`.
   * `plain`: when it restarts, in the page's words (0.8.20); absent from an older daemon, whose `note` is said instead.
   */
  restartDaemon: (options: { now?: boolean } = {}) => post<{ ok: boolean; supervisor: string; waiting: boolean; note: string; plain?: string }>(`${control}/restart`, options),

  readConfig: () => request<{ content: string; path: string }>(`${control}/config`),

  // `expected`: the text it was opened with. A file changed since — a card saved, an agent's notes written — is
  // refused with a 409 rather than overwritten by a tab left open.
  writeConfig: (content: string, expected?: string) =>
    post<{ ok: true; restartRequired: true }>(`${control}/config`, { content, expected }),
};
