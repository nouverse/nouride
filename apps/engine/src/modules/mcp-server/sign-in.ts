/**
 * Apps that sign in by themselves (OAuth 2.1, as MCP asks for it; `docs/SPEC.md` §7.7). An app says who it is and sends
 * its person to the dashboard. An admin reads there what asks, picks whom it acts for and what it may do, and says yes or
 * no. A yes makes a connection like every other, and the app is given short keys to it, and one that renews them.
 *
 * What stands between those steps is held here, in memory, for minutes: what was asked, and the code that tells the app of
 * a yes. A daemon that starts anew meanwhile has its person begin again in the app.
 *
 * Anybody may say they are an app, and ask. So nothing is sent to where an app wants its answer before an admin has read
 * where that is, and no part of a request says what the app may do: only the admin does.
 */

import { isLoopback } from "@nouride/mcp";
import { base64Url, createHash, randomBytes, randomHex, sha256Text } from "@nouride/runtime";
import { createLogger } from "@nouride/shared";
import type { AuditPort } from "@/commons/audit.store.ts";
import { cleanAppName, labelOf } from "./app-name.ts";
import { scopesToColumn } from "./scopes.ts";
import type { AppClient, AppKeys, AppSignInStore } from "./sign-in.store.ts";
import type { Access, McpTokenPort } from "./tokens.store.ts";

const log = createLogger("mcp.signin");

/** How long an admin has to read what asks, and an app to come for its keys once they said yes. */
const ASKED_MS = 10 * 60_000;
const CODE_MS = 2 * 60_000;
/** A code that was used is known for this long, so that a second use is told from one that never was. */
const USED_MS = 10 * 60_000;
/** An app whose answer was lost asks again at once, and gets the same one. After that, a key that was used is used. */
const LOST_MS = 30_000;
/** What waits here at once, at most (`makeRoom`). */
const MOST = 500;
const MOST_REDIRECTS = 10;
const LONGEST_REDIRECT = 2_000;
/** What an app may have carried back to it, to know its own request by. */
const LONGEST_STATE = 4_000;

/** Why an app was turned down: OAuth's own word, and a sentence for whoever makes the app. */
export interface TurnedDown {
  error: string;
  why: string;
}
const no = (error: string, why: string): TurnedDown => ({ error, why });
/** An app shows it to the person who began the sign-in, who need not be the admin that answered. */
const SAID_NO = "the answer on Nouride's page was No";

/** What an admin is shown of an app that asks. */
export interface SignInAsked {
  /** As the app calls itself: empty where it did not. */
  name: string;
  /** The site its answer goes to; null for a program on the computer the admin is at. */
  host: string | null;
  /** The connections it was let in to before, the newest first. */
  before: string[];
}

/** What an admin says yes to. `connection`: one that is there already, which the app signs in to. */
export interface Yes {
  access: Access;
  connection?: string;
  app: string | null;
  name: string | null;
  by: string;
}

/** The keys an app is given, as OAuth writes them. */
export interface Issued {
  access_token: string;
  token_type: "Bearer";
  expires_in: number;
  refresh_token: string;
  scope: string;
}

interface Request {
  client: string;
  /** What that app calls itself. */
  name: string;
  /** Whom it came from, as the limits of its address count them. */
  from: string;
  redirect: string;
  state: string | undefined;
  challenge: string;
  /** The address the app asked at: said back with the answer, so it can tell whose answer it is (RFC 9207). */
  address: string;
  until: number;
}

interface Code extends Pick<Request, "client" | "redirect" | "challenge" | "until"> {
  yes: Yes;
  /** The account its person had then: the yes was for that one. */
  account: string | null;
  /** The connection it was used for. */
  used?: string;
}

/** The name an app registers with. Some add in brackets what they call this server: "Claude Code (nouride)". */
const registeredName = (given: string): string => cleanAppName(given.trimEnd().replace(/\([^()]*\)$/, "")) || cleanAppName(given);

/** The one value a request has under a name: said twice, it is not said. */
function said(from: URLSearchParams, name: string): string | undefined {
  const all = from.getAll(name);
  return all.length === 1 ? all[0] : undefined;
}

/** `given` as an address a person may be sent back to: a site over https, or a program on their own computer. */
function redirectOf(given: unknown): URL | null {
  if (typeof given !== "string" || given.length > LONGEST_REDIRECT || /[\s\\\p{C}]/u.test(given)) return null;
  const url = URL.parse(given);
  if (!url || url.hash || given.includes("#") || url.username || url.password) return null;
  return url.protocol === "https:" || (url.protocol === "http:" && isLoopback(url.hostname)) ? url : null;
}

/** An address on the person's own computer, the only kind over plain http, without the port; any other as it is. */
const withoutPort = (given: string): string => given.replace(/^(http:\/\/(?:\[[^\]]*\]|[^/?:]*)):\d*/, "$1");

/**
 * Whether an app said beforehand that a person may be sent back to `given`: letter by letter. Of a program on the
 * person's own computer the port alone may differ, since it takes whichever is free (OAuth 2.1 §8.4.2).
 */
const isItsOwn = (client: AppClient, given: string): boolean => client.redirects.some((one) => withoutPort(one) === withoutPort(given));

/** Whether every resource a request names is this one: the address of `/mcp`, or of the site it is on. */
function isForHere(from: URLSearchParams, address: string): boolean {
  return from.getAll("resource").every((one) => {
    const url = URL.parse(one);
    return url !== null && !url.search && !url.hash && url.origin === address && ["", "/mcp"].includes(url.pathname.replace(/(?<!\/)\/+$/, ""));
  });
}

const provenBy = (challenge: string, verifier: string | undefined): boolean =>
  verifier !== undefined && /^[A-Za-z0-9._~-]{43,128}$/.test(verifier) && base64Url(createHash("sha256").update(verifier).digest()) === challenge;

/** `redirect` with an answer on it. What it has of its own stays as the app wrote it. */
function backTo(redirect: string, answer: Record<string, string | undefined>): string {
  const params = new URLSearchParams(Object.entries(answer).filter((one): one is [string, string] => one[1] !== undefined));
  return `${redirect}${redirect.includes("?") ? "&" : "?"}${params}`;
}

/**
 * Whose place among what waits one takes: the address its limits count, but of an IPv6 network (/64) the one around it
 * that a provider hands out at once (/48), and whoever has that has 65,536 of the others.
 */
const placeOf = (from: string): string => from.replace(/^((?:[\da-f]+:){3}).*\/64$/, "$1:/48");

/**
 * Room for one more in `held`: what is over goes, and past the most of them the oldest of whoever has the most there
 * (`whose`). So however much one of them sends, it is their own that makes room for it.
 */
function makeRoom<One extends { until: number }>(held: Map<string, One>, now: number, whose: (one: One) => string): void {
  for (const [key, { until }] of held) if (until <= now) held.delete(key);
  if (held.size < MOST) return;
  const [most] = [...Map.groupBy(held, ([, one]) => whose(one)).values()].sort((one, other) => other.length - one.length);
  held.delete(most![0]![0]);
}

export interface AppSignInDeps {
  store: AppSignInStore;
  tokens: Pick<McpTokenPort, "accountOf" | "awaiting" | "change" | "working" | "revoke">;
  audit: Pick<AuditPort, "record">;
  now?: () => number;
}

export class AppSignIn {
  private readonly requests = new Map<string, Request>();
  private readonly codes = new Map<string, Code>();
  /** What was answered for a key that renews, by that key. */
  private readonly answered = new Map<string, { client: string; connection: string; keys: AppKeys; until: number }>();
  private readonly now: () => number;

  constructor(private readonly deps: AppSignInDeps) {
    this.now = deps.now ?? Date.now;
  }

  /** An app says who it is and where a person is to be sent back to (RFC 7591). */
  register(body: unknown): AppClient | TurnedDown {
    const { client_name: name, redirect_uris: given } = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
    const redirects = Array.isArray(given) ? given : [];
    if (redirects.length === 0 || redirects.length > MOST_REDIRECTS || !redirects.every(redirectOf)) {
      return no("invalid_redirect_uri", `redirect_uris takes 1 to ${MOST_REDIRECTS} addresses, each https, or http on localhost, with no fragment`);
    }
    const now = this.now();
    const signingIn = [...this.requests.values(), ...this.codes.values()].filter(({ until }) => until > now).map(({ client }) => client);
    return this.deps.store.register({ name: typeof name === "string" ? registeredName(name) : "", redirects: redirects as string[] }, now, signingIn);
  }

  /**
   * What an app asks when it sends its person here, at `address` and from an address of their own (`from`): under what id
   * an admin finds it, or why it was turned down. `back` is where the app would be told so, for the person to go there or
   * not.
   */
  ask(query: URLSearchParams, address: string, from: string): { id: string } | (TurnedDown & { back?: string }) {
    const client = this.deps.store.client(said(query, "client_id") ?? "");
    if (!client) return no("invalid_client", "client_id names no app that is registered here: register again");
    const redirect = said(query, "redirect_uri") ?? "";
    if (!redirectOf(redirect) || !isItsOwn(client, redirect)) return no("invalid_request", "redirect_uri is not one this app registered");

    const state = said(query, "state");
    const refused = (error: string, why: string) => ({ error, why, back: backTo(redirect, { error, error_description: why, state, iss: address }) });
    if (query.getAll("state").length > 1 || (state?.length ?? 0) > LONGEST_STATE) return no("invalid_request", `state is said once, in at most ${LONGEST_STATE} characters`);
    if (said(query, "response_type") !== "code") return refused("unsupported_response_type", "response_type is code");
    const challenge = said(query, "code_challenge") ?? "";
    if (said(query, "code_challenge_method") !== "S256" || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) {
      return refused("invalid_request", "PKCE is required: a code_challenge, with code_challenge_method S256");
    }
    if (!isForHere(query, address)) return refused("invalid_target", `resource is ${address}/mcp`);

    const now = this.now();
    makeRoom(this.requests, now, (one) => placeOf(one.from));
    // A word, never a number: what reads an address takes digits alone for one, and would lose some of them.
    const id = `s${randomHex(16)}`;
    this.requests.set(id, { client: client.id, name: client.name, from, redirect, state, challenge, address, until: now + ASKED_MS });
    return { id };
  }

  /** What an admin is shown; null once it is over. */
  asked(id: string): SignInAsked | null {
    const request = this.waiting(id);
    if (!request) return null;
    const { hostname, host } = new URL(request.redirect);
    return { name: request.name, host: isLoopback(hostname) ? null : host, before: this.deps.store.connectionsOf(request.client) };
  }

  /** An admin's yes, or their no (null): where the browser goes with it. Null for what is over, or was answered. */
  answer(id: string, yes: Yes | null, by: string): { to: string } | null {
    const request = this.waiting(id);
    if (!request) return null;
    this.requests.delete(id);
    const { client, name, redirect, state, challenge, address } = request;
    const asked = { client, name, to: new URL(redirect).host };
    if (!yes) {
      this.deps.audit.record({ action: "mcp_sign_in_refused", actor: by, details: asked });
      return { to: backTo(redirect, { error: "access_denied", error_description: SAID_NO, state, iss: address }) };
    }
    const { person, agents, scopes, lastsDays } = yes.access;
    this.deps.audit.record({ action: "mcp_sign_in_allowed", actor: by, details: { ...asked, person, agents, scopes, lasts_days: lastsDays, ...(yes.connection ? { id: yes.connection } : {}) } });
    const code = base64Url(randomBytes(32));
    const now = this.now();
    makeRoom(this.codes, now, (one) => one.client);
    this.codes.set(sha256Text(code), { client, redirect, challenge, yes, account: this.deps.tokens.accountOf(person), until: now + CODE_MS });
    return { to: backTo(redirect, { code, state, iss: address }) };
  }

  /** Keys for the code that told an app of a yes, or for the key that renews them (OAuth's token endpoint). */
  keysFor(form: URLSearchParams, address: string): Issued | TurnedDown {
    const client = said(form, "client_id") ?? "";
    if (!this.deps.store.client(client)) return no("invalid_client", "client_id names no app that is registered here: register again");
    if (!isForHere(form, address)) return no("invalid_target", `resource is ${address}/mcp`);
    switch (said(form, "grant_type")) {
      case "authorization_code":
        return this.redeem(client, form);
      case "refresh_token":
        return this.renew(client, said(form, "refresh_token") ?? "");
      default:
        return no("unsupported_grant_type", "grant_type is authorization_code or refresh_token");
    }
  }

  /** What an app gives back: with the key that renews, its connection is over (RFC 7009). */
  giveBack(form: URLSearchParams): void {
    const now = this.now();
    const connection = this.deps.store.givenBack(said(form, "token") ?? "", said(form, "client_id") ?? "", now);
    const token = connection ? this.deps.tokens.working(connection, now) : null;
    if (token && this.deps.tokens.revoke(token.id, now)) this.deps.audit.record({ action: "mcp_token_revoked", actor: `mcp:${token.label}`, details: { id: token.id } });
  }

  private redeem(client: string, form: URLSearchParams): Issued | TurnedDown {
    const now = this.now();
    const code = this.codes.get(sha256Text(said(form, "code") ?? ""));
    const over = no("invalid_grant", "this code is not good any more, or was never this app's: sign in again");
    if (!code || code.until <= now || code.client !== client) return over;
    if (code.used) return this.usedAgain(code.used, "code");
    const redirect = said(form, "redirect_uri");
    if (redirect !== undefined && redirect !== code.redirect) return no("invalid_grant", "redirect_uri is not the one the code was sent to");
    if (!provenBy(code.challenge, said(form, "code_verifier"))) return no("invalid_grant", "code_verifier does not fit the code_challenge");
    // That account was removed since, or taken off its person: no other of theirs was said yes to.
    if (this.deps.tokens.accountOf(code.yes.access.person) !== code.account) return over;

    const connection = this.connectionFor(client, code.yes, now);
    if (!connection) return over;
    Object.assign(code, { used: connection, until: now + USED_MS });
    // Whoever was signed in to it before is not any more, and gets no answer again either.
    for (const [key, { connection: of }] of this.answered) if (of === connection) this.answered.delete(key);
    return this.issued(connection, this.deps.store.signIn(connection, client, now), now);
  }

  /** The connection an app is let in to: the one named, its own from before for the same person, or a new one. */
  private connectionFor(client: string, { access, connection, app, name, by }: Yes, now: number): string | null {
    const { store, tokens, audit } = this.deps;
    const there = connection ?? store.connectionOf(client, access.person);
    const called = name ?? store.client(client)?.name ?? "";
    const token = there ? tokens.change(there, access, now) : tokens.awaiting({ ...access, label: labelOf(called), app, name: called || null, now });
    // Named, and disconnected since the yes.
    if (!token) return null;
    const { id, person, agents, scopes, label, expiresAt } = token;
    audit.record({ action: there ? "mcp_token_changed" : "mcp_token_created", actor: by, details: { id, person, agents, scopes, label, expires_at: expiresAt } });
    return id;
  }

  private renew(client: string, value: string): Issued | TurnedDown {
    const now = this.now();
    const again = this.answered.get(sha256Text(value));
    if (again && again.until > now && again.client === client) return this.issued(again.connection, again.keys, now);
    const renewed = this.deps.store.renew(value, client, now);
    if (!renewed) return no("invalid_grant", "this refresh token is not good any more, or was never this app's: sign in again");
    if ("usedBefore" in renewed) return this.usedAgain(renewed.usedBefore, "refresh_token");
    makeRoom(this.answered, now, (one) => one.connection);
    this.answered.set(sha256Text(value), { client, ...renewed, until: now + LOST_MS });
    return this.issued(renewed.connection, renewed.keys, now);
  }

  /** What is good once came twice: one of the two who brought it is not the app, so the connection is over for both. */
  private usedAgain(connection: string, what: "code" | "refresh_token"): TurnedDown {
    const now = this.now();
    const token = this.deps.tokens.working(connection, now);
    if (token && this.deps.tokens.revoke(connection, now)) {
      log.warn("a connected app's sign-in was used twice, so the app was disconnected", { connection, what });
      this.deps.audit.record({ action: "mcp_token_revoked", actor: `mcp:${token.label}`, details: { id: connection, used_twice: what } });
    }
    return no("invalid_grant", `this ${what.replace("_", " ")} was used before, so the app was disconnected: sign in again`);
  }

  private issued(connection: string, keys: AppKeys, now: number): Issued | TurnedDown {
    const token = this.deps.tokens.working(connection, now);
    if (!token) return no("invalid_grant", "the app was disconnected: sign in again");
    return {
      access_token: keys.opens,
      token_type: "Bearer",
      expires_in: Math.max(1, Math.floor((keys.endsAt - now) / 1000)),
      refresh_token: keys.renews,
      scope: scopesToColumn(token.scopes),
    };
  }

  private waiting(id: string): Request | null {
    const request = this.requests.get(id);
    return request && request.until > this.now() ? request : null;
  }
}
