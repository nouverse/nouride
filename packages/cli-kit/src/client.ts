/**
 * The client every command that talks to a running daemon is handed.
 *
 * Port and data directory come from the same config the daemon read, so the CLI does not need its
 * own settings — and `$NOURIDE_URL` / `$NOURIDE_TOKEN` override for a remote daemon. Reading that config is the
 * install's business: whoever builds a client hands in where the daemon is (`Locate`), and nothing here opens a
 * config file.
 */

import { fileExists, join, readTextFile } from "@nouride/runtime";
import { APP_KEY } from "@nouride/shared";
import { unauthorizedMessage } from "./diagnose.ts";
import { awaitControlToken } from "./token-wait.ts";
import { aside, fail, heard } from "./ui.ts";
import { lookAtHealth } from "./wait-back.ts";

/** `wait`: answered when the work is done, however long that takes. Without it `fetch` gives up after about five minutes. */
interface PostOptions {
  wait?: true;
}

/**
 * The wire, typed at the point of use.
 *
 * Every one of these returned `Promise<any>`, which is the one annotation that is worse than none:
 * `const { secrets } = await client.get("/secrets")` compiled whatever the route actually answered,
 * so the contract between the CLI and the daemon — two separately built artefacts that talk over
 * HTTP and are upgraded independently — was the only boundary in the tree with no checking at all.
 * A renamed field in a route was a `undefined` printed to a terminal, found by reading the output.
 *
 * Generic with an `unknown` default rather than a hand-written response type per route. The routes
 * are the daemon's and their shapes live there; what the CLI needs is to *say what it expects* and be
 * held to it. `client.get<{ secrets: SecretRow[] }>("/secrets")` is checked from the destructuring
 * outwards, and a call that says nothing gets `unknown` and has to narrow — which is the honest
 * default, and the reason this is not simply `any` with extra steps.
 */
export interface Client {
  baseUrl: string;
  get<T = unknown>(path: string): Promise<T>;
  post<T = unknown>(path: string, body?: unknown, options?: PostOptions): Promise<T>;
  /**
   * Like `get`, but a failure **throws** instead of exiting the process.
   *
   * For anything polled in the background. `fail()` calls `process.exit`, so a background poll against a
   * missing endpoint killed the whole chat session — observed against a daemon that predated the
   * progress feed: every message answered `✗ not_found` and the CLI exited, while `/message` was fine.
   *
   * A `.catch()` on the caller cannot help with that, because `fail` never rejects. The distinction has
   * to live here.
   */
  softGet<T = unknown>(path: string): Promise<T>;
  /** Like `post`, throwing instead of exiting — for a process that outlives one request (`nouride acp`). */
  softPost<T = unknown>(path: string, body?: unknown, options?: PostOptions): Promise<T>;
  /** For the routes that replace a value rather than create one — retention, a stored secret. */
  put<T = unknown>(path: string, body?: unknown): Promise<T>;
  patch<T = unknown>(path: string, body?: unknown): Promise<T>;
  del<T = unknown>(path: string): Promise<T>;
  /** A response that does not end — an event stream — to read as it arrives. Throws when it cannot be opened. */
  open(path: string): Promise<ReadableStream<Uint8Array>>;
}

/**
 * The install fingerprint the daemon reports, or undefined if it cannot be read.
 *
 * Never throws: this runs while diagnosing a failure, and a diagnostic that fails is worse than one that
 * says "unknown".
 */
async function daemonInstall(baseUrl: string): Promise<string | undefined> {
  try {
    const res = await fetch(`${baseUrl}/health`);
    const body = (await res.json()) as { install?: unknown };
    return typeof body.install === "string" ? body.install : undefined;
  } catch {
    return undefined;
  }
}

/** Whether anything answered `/health` at all, and the install it named — told apart, because the two mean different things. */
async function probeInstall(baseUrl: string): Promise<{ reached: boolean; install?: string }> {
  try {
    const res = await fetch(`${baseUrl}/health`);
    const body = (await res.json().catch(() => ({}))) as { install?: unknown };
    return { reached: true, ...(typeof body.install === "string" ? { install: body.install } : {}) };
  } catch {
    return { reached: false };
  }
}

/** Where this install's daemon is, as the config it read says. */
export interface DaemonPlace {
  /** The port it listens on. */
  port: number;
  /** Its data directory, where it writes the control token. */
  dataDir: string;
  /** This install's fingerprint, as its daemon's `/health` names it. */
  install: string;
  /** Whether the config has the control API on. */
  controlEnabled: boolean;
  /** How to start the daemon on this machine, for when it cannot be reached. */
  startHint(): string;
}

/** Reads where the daemon is. `soft`: throw what went wrong rather than exit, for a caller that reports it. */
export type Locate = (options: { soft?: boolean }) => Promise<DaemonPlace>;

/**
 * Build a client against the running daemon, found by `locate`.
 *
 * Port and data directory come from the same config the daemon read, so the CLI does not need
 * its own settings — and `$NOURIDE_URL` / `$NOURIDE_TOKEN` override for a remote daemon. `url`: the address, as a command
 * was given it.
 */
export async function connectTo(locate: Locate, options: { soft?: boolean; url?: string } = {}): Promise<Client> {
  /**
   * Exit for a command the user typed; throw for `doctor`, which has its offline checks on screen by
   * now and reports them before saying it could not get in. The hint rides on the error, as in `bail`.
   */
  const stop = (message: string, hint?: string): never => {
    if (options.soft) throw Object.assign(new Error(message), { hint });
    return fail(message, hint);
  };
  // Told before the daemon is looked for: it would be refused there as a wrong token, and read as a broken install.
  if (process.env.NOURIDE_TOKEN?.startsWith(APP_KEY)) {
    stop("$NOURIDE_TOKEN holds the key of a connected app, which opens nothing here.", "Only `nouride acp` takes one. Unset it to ask this machine's own daemon.");
  }
  const place = await locate(options);
  // `||`, not `??`: `NOURIDE_URL= nouride status` means "not set", and an empty string is no URL to fetch.
  const baseUrl = options.url || process.env.NOURIDE_URL || `http://localhost:${place.port}`;

  const tokenPath = join(place.dataDir, ".control-token");
  let token = process.env.NOURIDE_TOKEN;
  if (!token) {
    const path = tokenPath;
    if (!(await fileExists(path))) {
      // Asked of `/health` before it is called missing: a daemon of this install that is starting writes it in a moment.
      const why = await awaitControlToken({
        look: () => lookAtHealth(baseUrl),
        tokenExists: () => fileExists(path),
        say: aside,
        install: place.install,
        path,
        baseUrl,
        controlEnabled: place.controlEnabled,
        startHint: () => place.startHint(),
      });
      if (why) stop(why.message, why.hint);
    }
    try {
      token = (await readTextFile(path)).trim();
    } catch (err) {
      const isPermission =
        (err as { code?: string })?.code === "EACCES" ||
        String(err).includes("EACCES") ||
        String(err).includes("permission denied");
      if (isPermission) {
        stop(
          `Permission denied reading ${path}.`,
          `The control token is restricted to the service user and group.\n` +
            `Run with sudo (\`sudo nouride <command>\`), or add your user to the service group:\n` +
            `  sudo usermod -aG nouride $USER && newgrp nouride`,
        );
      }
      throw err;
    }
  }

  /**
   * This install's token goes to this install's daemon, and to no other process.
   *
   * The port is the config's, and a wrong one — another install's config, a variable meant for something else — named
   * a process that was not this daemon, and every request carried the token read from this install's data
   * directory. `/health` says which install answers; the token is sent only when it is this one. One local request,
   * unauthenticated. A token handed in as `$NOURIDE_TOKEN` is for whatever `$NOURIDE_URL` names, and goes there.
   */
  //
  // Asked before the first request rather than here, so a command asked wrongly still says so before anything is
  // reached for. Only "this install's daemon" is remembered: `nouride acp` lives through a restart, and a refusal kept
  // was said for ever after one request made while the daemon was down. Requests made at once share one look.
  let checked: Promise<{ message: string; hint: string } | null> | undefined;
  const look = async () => {
    if (process.env.NOURIDE_TOKEN) return null;
    const answering = await probeInstall(baseUrl);
    const mine = place.install;
    if (!answering.reached) return { message: `Cannot reach the daemon at ${baseUrl}.`, hint: `Is it running? ${place.startHint()}` };
    if (answering.install === mine) return null;
    return {
      message:
        answering.install === undefined
          ? `What answers at ${baseUrl} is not this install's daemon, so its token was not sent.`
          : `The daemon at ${baseUrl} belongs to another install (${answering.install}), not this one (${mine}), so its token was not sent.`,
      hint: "Run it from the install whose daemon that is, or set $NOURIDE_URL with $NOURIDE_TOKEN for a daemon elsewhere.",
    };
  };
  const refusal = () =>
    (checked ??= look().then((why) => {
      if (why) checked = undefined;
      return why;
    }));

  const request = async (method: string, path: string, body?: unknown, soft = false, { wait }: PostOptions = {}) => {
    /**
     * Exit for a command the user typed; throw for something polled behind their back.
     *
     * Annotated on the variable, not just the return type: TypeScript only narrows control flow through
     * a `never`-returning *function expression* when the annotation is on the binding, so without this
     * every use of `res` after the catch is reported as possibly-unassigned.
     */
    const bail: (message: string, hint?: string, status?: number) => never = (
      message,
      hint,
      status,
    ) => {
      // The hint rides along on the error: `doctor` reports rather than exits, and the hint is the half
      // that says what to do about it. Dropping it turned an actionable diagnosis into a bare complaint.
      //
      // So does the status, and for a sharper reason: a background poller has to tell "this daemon has
      // no such endpoint" (permanent, stop asking) from "that request failed" (transient, try again).
      // Without it both arrive as a bare Error and the only safe reading is the pessimistic one, which
      // is how one dropped connection came to disable the progress feed for a whole session.
      if (soft) throw Object.assign(new Error(message), { hint, status });
      fail(message, hint);
    };

    const refused = await refusal();
    if (refused) bail(refused.message, refused.hint);

    let res: Response;
    try {
      // A form goes as it is, with the files in it: `fetch` writes its type, with the boundary between them.
      const form = body instanceof FormData;
      res = await fetch(`${baseUrl}/api/control${path}`, {
        method,
        headers: {
          "x-nouride-token": token,
          ...(body === undefined || form ? {} : { "content-type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: form ? body : JSON.stringify(body) }),
        ...(wait ? { timeout: false } : {}),
      });
    } catch (err) {
      // A request the daemon took up and is still working on — a memory pass filing with a slow model — ends here too
      // when the wait runs out. "Cannot reach the daemon — is it running?" sent the operator to restart one that was
      // busy doing what it was asked (live, 2026-10-21).
      if (isTimeout(err)) {
        bail(
          `The daemon at ${baseUrl} did not answer in time. It may still be working on this.`,
          "Asking again while it runs is refused, not repeated. `nouride logs -n 30` shows what it is doing.",
        );
      }
      bail(`Cannot reach the daemon at ${baseUrl}.`, `Is it running? ${place.startHint()} (${String(err)})`);
    }

    if (res.status === 401) {
      // Asked only now, and unauthenticated, so the common path pays nothing for a check that only
      // matters when something has already gone wrong.
      const { message, hint } = unauthorizedMessage({
        baseUrl,
        localInstall: place.install,
        daemonInstall: await daemonInstall(baseUrl),
        tokenPath,
      });
      bail(message, hint);
    }

    const text = await res.text();
    /**
     * Narrowed once, here, rather than asserted at every call site.
     *
     * A failing route answers `{ error, note }` and this is the only place that shape matters — so it
     * is read defensively and the rest of the body is handed back as whatever the caller declared.
     * The cast on the return is the single unchecked step in the client, and it is where the
     * responsibility moves: the caller names the shape and is checked against it from there on.
     */
    let parsed: unknown = {};
    try {
      if (text) parsed = JSON.parse(text);
    } catch {
      // Not the daemon's answer: a proxy or a tunnel in front of it, answering for a daemon that is restarting or
      // gone — nginx's HTML 502. Said as that, rather than a SyntaxError and a page of this file's source.
      bail(
        `The daemon at ${baseUrl} did not answer: something in front of it did, with ${res.status} ${res.headers.get("content-type") ?? "and no content type"}.`,
        "A proxy answers like this while the daemon restarts. Try again in a moment, or check it with `nouride status`.",
        res.status,
      );
    }
    if (!res.ok) {
      const problem = (parsed ?? {}) as { error?: unknown; note?: unknown };
      bail(
        typeof problem.error === "string" ? problem.error : `HTTP ${res.status}`,
        typeof problem.note === "string" ? problem.note : undefined,
        res.status,
      );
    }
    // A background poll is not the command's answer.
    if (!soft) heard(parsed);
    return parsed;
  };

  return {
    baseUrl,
    get: <T>(path: string) => request("GET", path) as Promise<T>,
    post: <T>(path: string, body?: unknown, options?: PostOptions) => request("POST", path, body, false, options) as Promise<T>,
    softGet: <T>(path: string) => request("GET", path, undefined, true) as Promise<T>,
    softPost: <T>(path: string, body?: unknown, options?: PostOptions) => request("POST", path, body, true, options) as Promise<T>,
    put: <T>(path: string, body?: unknown) => request("PUT", path, body) as Promise<T>,
    patch: <T>(path: string, body?: unknown) => request("PATCH", path, body) as Promise<T>,
    del: <T>(path: string) => request("DELETE", path) as Promise<T>,
    open: async (path: string) => {
      const refused = await refusal();
      if (refused) throw Object.assign(new Error(refused.message), { hint: refused.hint });
      const res = await fetch(`${baseUrl}/api/control${path}`, { headers: { "x-nouride-token": token, accept: "text/event-stream" } });
      // The status kept on the error: a follower retries a dropped stream, and must not retry a refusal for ever.
      if (!res.ok || !res.body) throw Object.assign(new Error(`the daemon answered ${res.status}`), { status: res.status });
      return res.body;
    },
  };
}

/** A wait that ran out, as `fetch` reports it on this runtime or another. */
export function isTimeout(err: unknown): boolean {
  const name = err instanceof Error ? err.name : "";
  return name === "TimeoutError" || /timed out/i.test(String(err));
}
