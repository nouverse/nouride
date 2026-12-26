/**
 * The License page: the license this Nouride holds, and taking one (`modules/license`).
 *
 * An admin's, all of it: what is taken here decides which program runs from the next start on, and what is read says
 * whose account the license is on. Each answers with the whole of what the page shows, so a page that pressed something
 * shows what came of it at once, and goes on asking `GET /license` while something is under way.
 *
 * A refusal says what the person can do about it, which is the only part of it they need: whether Nouverse turned the
 * license down, could not be asked, or was never asked because nothing here could take one now.
 */

import type { LicenseStatus } from "@nouride/wire";
import type { Context } from "hono";
import { LicenseNotNow, LicenseRefused, LicenseUnreachable, type NotNow, type Refusal } from "@/modules/license/index.ts";
import { atLeast, type Principal } from "@/modules/users/auth.ts";
import type { ControlApp, ControlDeps, ControlEnv } from "../types.ts";
import { jsonBody } from "../payloads.ts";
import { NOT_RUNNING } from "../plain.ts";

type LicenseContext = Context<{ Variables: { principal: Principal }; Bindings: ControlEnv }>;
type Service = NonNullable<ControlDeps["licenses"]>;

/** Nouverse said no, and to what. */
const REFUSED: Readonly<Record<Refusal, string>> = {
  not_found: "No license has this code. Check it, or make a new one in your Nouverse Library.",
  on_machine: "This license is on another machine. Choose Move in your Nouverse Library first, then enter the new code here.",
  licensed:
    "Nouverse gave this Nouride another license before, and its answer did not arrive here. Enter that license's code again, or connect your Nouverse account, which finds it.",
  expired: "This code has run out. Make a new one in your Nouverse Library, and enter that one.",
  suspended: "This license is suspended. Write to Nouverse about it, at contact@nouverse.tech.",
  retired: "This license has ended, so its code opens nothing any more. Your Nouverse Library says why.",
  invalid: "Nouverse could not read that. Check the code, and try again.",
  limited: "There were too many tries from your network in the last hour. Try again later.",
};

/** Nothing was asked of Nouverse: this Nouride could not take a license now. */
const NOT_NOW: Readonly<Record<NotNow, string>> = {
  box: "This is a Nouride Box, and its license came with it. My Box shows whose it is.",
  hosted: "Nouverse runs this Nouride for you, its license included. There is none to add.",
  held: "This Nouride has a license already.",
  busy: "This Nouride is taking a license just now. Wait until it is done.",
  install: "This Nouride cannot change to Pro by itself. The License page says how it is done here.",
  unproven: "Nouride was updated a few minutes ago, and is still making sure the new version runs. Try again in ten minutes.",
  older: "The newest Pro is older than the Nouride that runs here, so it could not go on with what is on this one. Try again once a newer Pro is out.",
  update_first: "This Nouride has to be updated before it can change to Pro. Open Update first, then come back here.",
  none: "There is no Pro for this kind of machine, so a license would do nothing here.",
};

const UNREACHABLE = "Nouverse could not be reached. Check this machine's internet connection, and try again.";

export function registerLicenseRoutes(control: ControlApp, deps: ControlDeps): void {
  control.get("/license", (c) => answer(c, deps, async () => {}, c.req.query("force") === "1"));

  /** An edition's picture, by the `v` that names it: another picture has another address, so a browser may keep what it got. */
  control.get("/license/picture/:edition", (c) =>
    held(c, deps, async (licenses) => {
      const edition = c.req.param("edition");
      const picture = edition === "community" || edition === "pro" ? await licenses.picture(edition, c.req.query("v") ?? "") : null;
      if (!picture) return c.json({ error: "no such picture" }, 404);
      return new Response(picture.bytes, { headers: { "content-type": picture.type, "cache-control": "private, max-age=86400" } });
    }),
  );

  /** A code from the Library. */
  control.post("/license/code", async (c) => {
    const code = (await jsonBody(c))?.code;
    if (typeof code !== "string" || !code.trim()) return c.json({ error: "code is required", plain: "Enter the code from your Nouverse Library." }, 400);
    return answer(c, deps, (licenses, actor) => licenses.enterCode(code.trim(), actor));
  });

  /** Through a Nouverse account: what comes back holds a code to look for there, and `DELETE` stops waiting for it. */
  control.post("/license/connect", (c) => answer(c, deps, (licenses, actor) => licenses.connect(actor)));
  control.delete("/license/connect", (c) => answer(c, deps, (licenses) => licenses.stopConnecting()));

  /** Community with a license, going on to Pro where that was not reached. */
  control.post("/license/upgrade", (c) => answer(c, deps, (licenses, actor) => licenses.upgrade(actor)));
}

/** What most of them do: the work, and then the page as it is after it. */
const answer = (c: LicenseContext, deps: ControlDeps, work: (licenses: Service, actor: string) => Promise<void>, force = false): Promise<Response> =>
  held(c, deps, async (licenses, actor) => {
    await work(licenses, actor);
    return c.json((await licenses.status(force)) satisfies LicenseStatus);
  });

/** Held to an admin, and answered with why not where it could not be done. */
async function held(c: LicenseContext, deps: ControlDeps, work: (licenses: Service, actor: string) => Promise<Response>): Promise<Response> {
  const principal = c.get("principal");
  if (!atLeast(principal, "admin")) return c.json({ error: "admin only" }, 403);
  if (!deps.licenses) return c.json({ error: "licenses are not available in this process", plain: NOT_RUNNING }, 501);
  try {
    return await work(deps.licenses, principal.actor);
  } catch (err) {
    if (err instanceof LicenseRefused) return c.json({ error: err.message, plain: REFUSED[err.refusal] }, 409);
    if (err instanceof LicenseNotNow) return c.json({ error: err.message, plain: NOT_NOW[err.why] }, 409);
    if (err instanceof LicenseUnreachable) return c.json({ error: err.message, plain: UNREACHABLE }, 424);
    throw err;
  }
}
