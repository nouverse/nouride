/**
 * How this client talks to the daemon — the transport, not the endpoint list.
 *
 * Split out of `api.ts` when that file hit its line budget, and it is the seam that was already
 * there: everything here is about credentials, timeouts and error shape, and none of it changes when
 * a route is added. Two callers now — `api.ts` and `api.setup.ts` — which is the other reason it
 * could not stay private to one of them.
 *
 * Same-origin in production (the engine serves this SPA), proxied by Vite in dev — so paths are
 * always root-relative and there is no base URL to configure.
 *
 * Authentication is a cookie the browser holds and never reads: the session token is `httpOnly`, so
 * there is no token in `localStorage` for a script on this page to find. `credentials: "same-origin"`
 * is what carries it, and it is on every request rather than on the ones that seemed to need it.
 */

import { changing, holdAnswer, MARK_HEADER, takeAnswer } from "./answers";

export const control = "/api/control";

export class ApiError extends Error {
  override name = "ApiError";
  constructor(
    readonly status: number,
    /** What the page says: the reply's `plain` where it has one (0.8.20), else its `error`. */
    message: string,
    /** What to do about it, where the route says — `POST /restart` refused with no supervisor, say. Never beside a `plain`, which says it. */
    readonly note?: string,
    /**
     * What went wrong in the server's own terms, shown under Details (0.8.19): where the daemon gave no words of its
     * own, the page says something went wrong, and the route and its status are for whoever runs the server; beside a
     * `plain` (0.8.20), the route's own `error` and `note`.
     */
    readonly detail?: string,
    /**
     * The route's own `error` and `note` where the message is its `plain` (0.8.20): what the CLI prints for the same
     * reply, and what code that tells one refusal from another reads, as a mission's delete over unsaved work does.
     */
    readonly server?: { error?: string; note?: string },
  ) {
    super(message);
  }
}

/**
 * What a page says of a failure, and what goes under Details (0.8.20). The route's everyday words where it gave them,
 * its own under Details; else its error and what to do about it, as the page always said them.
 */
export function failureWords(error: unknown): { said: string; detail: string | null } {
  if (!(error instanceof Error)) return { said: String(error), detail: null };
  const note = "note" in error && typeof error.note === "string" ? error.note : null;
  const detail = "detail" in error && typeof error.detail === "string" ? error.detail : null;
  return { said: note ? `${error.message}: ${note}` : error.message, detail };
}

/**
 * How long a read waits before it is treated as a failure.
 *
 * A daemon under enough load to stop answering leaves `fetch` pending forever, and a query with
 * `retry: false` then sits in `isPending` for as long as the tab is open — a spinner that never
 * resolves and never explains itself. That is what a wedged box looked like from the browser: a
 * loading state indistinguishable from a slow one. Fifteen seconds is far longer than most reads here
 * legitimately take, and turning a hang into an error is what lets the page say so. One that works for
 * longer says how long where it is called.
 */
const TIMEOUT_MS = 15_000;

/**
 * How long a change waits, where its call does not say. The daemon goes on with it whatever the page says, so one given
 * up on early was reported as failed, pressed again and made twice: a script tried from its panel, a skill installed.
 */
const CHANGE_TIMEOUT_MS = 60_000;

interface CustomRequestInit extends RequestInit {
  timeoutMs?: number;
}

/**
 * Told the moment a request finds the daemon not answering — nothing came back, or a proxy answered for it — so the
 * restart follower (`restart.ts`) can hold the page's queries before a retry turns into an error on screen. Not for
 * `/api/health`: that is how the follower looks, and its silence is expected.
 *
 * `slow` is this client's own clock running out, which is not the daemon's silence: a route that works for minutes ran
 * past it while every other request was answered, and the page said Nouride was restarting.
 */
export type Unreachable = "silent" | "slow";

let onUnreachable: ((how: Unreachable) => void) | null = null;

export function whenUnreachable(listener: (how: Unreachable) => void): void {
  onUnreachable = listener;
}

/**
 * Told when the daemon answers a request of the dashboard's with 401, on any route but the sign-in's own: the session
 * ended while the page was open (signed out elsewhere, expired, another Nouride on the same host name taking its
 * cookie). Who is signed in was asked once and kept for half a minute, so the page went on believing it was signed in:
 * every list failed and it sat on its loading picture, where the sign-in page belonged.
 */
let onSignedOut: (() => void) | null = null;

export function whenSignedOut(listener: () => void): void {
  onSignedOut = listener;
}

/** The routes that ask who is signed in, or sign somebody in: under the control API's own `auth`. */
const signsIn = (path: string): boolean => path.startsWith(control) && path.slice(control.length).startsWith("/auth/");

/** Whether a 401 on this path says the session ended: not the routes that ask who is signed in, or sign somebody in. */
export const endsSession = (path: string, status: number): boolean => status === 401 && !signsIn(path);

/** Whether nothing came back, or a proxy answered for the daemon. */
export const notAnswering = (status: number): boolean => status === 0 || (status >= 502 && status <= 504) || (status >= 520 && status <= 527);

/**
 * Whether an answer is a refusal. `/health` answers 503 when degraded but still returns the payload — that body is
 * exactly what the dashboard needs to show, so a non-2xx is not automatically an error. Only there: every other 503 is
 * a refusal — "nouride is starting", or a part of the daemon that is not wired — and read as data it was a body of the
 * wrong shape.
 */
const refused = (path: string, status: number): boolean => (status < 200 || status > 299) && !(status === 503 && path === "/api/health");

/**
 * What a refusal is thrown as.
 *
 * A non-2xx carries the server's own `error` string when there is one. Those messages are written for
 * the person reading them — "this is the only admin", "that config would not parse" — and replacing
 * them with an HTTP status here would throw away the only useful half. Where a route wrote one for the command line
 * (a section of the config file, a flag), it gives the page's own words as `plain` too, and those are what is said.
 */
function refusal(path: string, status: number, body: { error?: string; note?: string; plain?: string }): ApiError {
  // A reply written for the command line carries the page's words beside it (0.8.20): those are said, the route's
  // own go under Details, a line each, as the CLI prints them.
  if (body.plain) {
    const server = { ...(body.error ? { error: body.error } : {}), ...(body.note ? { note: body.note } : {}) };
    return new ApiError(status, body.plain, undefined, [body.error, body.note].filter(Boolean).join("\n"), server);
  }
  if (body.error) return new ApiError(status, body.error, body.note);
  // What is too long for one request is turned down before any route sees it, by the server or a proxy, with no word why.
  const said = status === 413 ? "That is too much to send at once. Send fewer files, or smaller ones." : "the server could not do that";
  return new ApiError(status, said, body.note, `${path} answered ${status}`);
}

/**
 * Every request in one place, so the credential rule and the error shape cannot drift apart. A read whose answer is on
 * its way with another one waits for that (`answers.ts`), and is answered or refused the same.
 */
export async function request<T>(path: string, init?: CustomRequestInit): Promise<T> {
  const reads = (init?.method ?? "GET") === "GET";
  if (!reads) changing();
  const coming = reads ? takeAnswer(path) : undefined;
  const brought = coming && (await coming);
  if (brought) {
    if (refused(path, brought.status)) throw refusal(path, brought.status, brought.data as Parameters<typeof refusal>[2]);
    return brought.data as T;
  }
  const timeout = init?.timeoutMs ?? (reads ? TIMEOUT_MS : CHANGE_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      credentials: "same-origin",
      signal: init?.signal ?? AbortSignal.timeout(timeout),
      headers: {
        accept: "application/json",
        // Never for `FormData`: the browser has to set the content type itself, because only it knows
        // the multipart boundary it generated. Setting it here silently produces a body the server
        // cannot parse — and the error arrives as "expected a multipart form", pointing at the wrong end.
        ...(init?.body && !(init.body instanceof FormData)
          ? { "content-type": "application/json" }
          : {}),
        ...init?.headers,
      },
    });
  } catch (err) {
    const slow = err instanceof DOMException && err.name === "TimeoutError";
    if (path !== "/api/health") onUnreachable?.(slow ? "slow" : "silent");
    if (slow) throw new ApiError(0, `Nouride did not answer within ${timeout / 1000} seconds`);
    throw new ApiError(0, "cannot reach Nouride");
  }
  if (notAnswering(res.status) && path !== "/api/health") onUnreachable?.("silent");
  if (endsSession(path, res.status)) onSignedOut?.();

  if (refused(path, res.status)) throw refusal(path, res.status, (await res.json().catch(() => ({}))) as Parameters<typeof refusal>[2]);
  const answer = (await res.json()) as T;
  if (reads) holdAnswer(path, answer, res.headers.get(MARK_HEADER));
  return answer;
}
/** A POST with a JSON body, which is every write in this API — including whole-document replacements. */
export const post = <T,>(path: string, body?: unknown, options?: { timeoutMs?: number }): Promise<T> =>
  request<T>(path, {
    method: "POST",
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    ...(options?.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),
  });
