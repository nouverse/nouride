/**
 * An app that signs in by itself, by hand and over real HTTP: it sends what OAuth has it send, or what a test has it send
 * instead. What an admin answers is said to `AppSignIn` as the dashboard's routes say it.
 */

import { createHash, randomBytes } from "node:crypto";
import type { Issued, Yes } from "@/modules/mcp-server/sign-in.ts";
import type { AppBench } from "./app-bench.ts";

/** Where the app listens for its person to come back: on the computer they are at. */
export const BACK = "http://127.0.0.1:43117/callback";

/** What a request says, part by part. One that is `undefined` is left out. */
type Said = Record<string, string | undefined>;
type Token = Issued & { error?: string; error_description?: string };

const form = (said: Said): URLSearchParams => new URLSearchParams(Object.entries(said).filter((one): one is [string, string] => one[1] !== undefined));
export const challengeOf = (verifier: string): string => createHash("sha256").update(verifier).digest("base64url");
export const newVerifier = (): string => randomBytes(32).toString("base64url");

/** A request to the daemon, at the address the app has for it: a proxy's in front, where `headers` says there is one. */
export function appAt(b: Pick<AppBench, "url">, headers: Record<string, string> = {}) {
  const at = (where: string, init: RequestInit = {}) => fetch(new URL(where, b.url), { redirect: "manual", ...init, headers: { ...headers, ...(init.headers as Record<string, string> | undefined) } });
  const json = async <T>(response: Response) => ({ status: response.status, ...((await response.json()) as T) });
  return {
    at,
    registers: async (body: unknown = { client_name: "Zed", redirect_uris: [BACK] }) =>
      json<{ client_id: string; client_name?: string; redirect_uris?: string[]; error?: string; error_description?: string }>(await at("/oauth/register", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) })),
    /** The person's browser, sent here. `id`: what an admin is asked under. */
    asks: async (client: string, said: Said = {}, more = "") => {
      const query = form({ response_type: "code", client_id: client, redirect_uri: BACK, state: "its-own", code_challenge: challengeOf(newVerifier()), code_challenge_method: "S256", ...said });
      const response = await at(`/oauth/authorize?${query}${more}`);
      const location = response.headers.get("location");
      return { status: response.status, location, id: /[?&]asked=(s[0-9a-f]+)$/.exec(location ?? "")?.[1] ?? null, page: await response.text() };
    },
    /** For its keys, or for new ones. */
    comes: async (said: Said, more = "") => json<Token>(await at("/oauth/token", { method: "POST", body: `${form(said)}${more}` })),
    givesBack: async (said: Said) => (await at("/oauth/revoke", { method: "POST", body: form(said) })).status,
  };
}
export type App = ReturnType<typeof appAt>;

/** An admin's yes: Mira's, to nova, that may ask agents, for a quarter, unless said otherwise. */
export const yes = ({ access, ...given }: Partial<Omit<Yes, "access">> & { access?: Partial<Yes["access"]> } = {}): Yes => ({
  access: { person: "mira", agents: ["nova"], scopes: ["agents"], lastsDays: 90, ...access },
  app: null,
  name: null,
  by: "mira",
  ...given,
});

/** What the browser is sent back to the app with. */
export const broughtBack = (to: string): Record<string, string> => Object.fromEntries(new URL(to).searchParams);

/** An app that has its yes, with the code that tells it so: it has not come for its keys yet. */
export async function letIn(b: AppBench, { app = appAt(b), client, said = yes() }: { app?: App; client?: string; said?: Yes } = {}) {
  const its = client ?? (await app.registers()).client_id;
  const verifier = newVerifier();
  const { id } = await app.asks(its, { code_challenge: challengeOf(verifier) });
  const { code } = broughtBack(b.signIn.answer(id!, said, said.by)!.to);
  /** What it comes with for its keys. */
  const grant = { grant_type: "authorization_code", client_id: its, code: code!, code_verifier: verifier, redirect_uri: BACK };
  return { app, client: its, grant };
}

/** An app that is signed in: its keys, and which of the connections is its own. */
export async function signedIn(b: AppBench, given: Parameters<typeof letIn>[1] = {}) {
  const { app, client, grant } = await letIn(b, given);
  const keys = await app.comes(grant);
  if (keys.status !== 200) throw new Error(`not signed in: ${JSON.stringify(keys)}`);
  return { app, client, grant, keys, id: b.tokens.opens(keys.access_token, b.now())!.id };
}

/** New keys for the one that renews. */
export const renews = (app: App, client: string, value: string) => app.comes({ grant_type: "refresh_token", client_id: client, refresh_token: value });
